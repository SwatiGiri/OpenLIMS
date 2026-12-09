import os
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from .db import database_session, engine
from .models import Sample, Workflow, WorkflowRun
from .schemas import (
    SampleCreate,
    SampleDetail,
    SampleView,
    Transition,
    WorkflowAssignment,
    WorkflowView,
)
from .workflow import StaleRunError, advance_workflow, assign_workflow, demo_user

Database = Annotated[Session, Depends(database_session)]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if os.getenv("OPENLIMS_DEMO_MODE") != "1":
        raise RuntimeError(
            "This build requires OPENLIMS_DEMO_MODE=1 for its local demo user."
        )
    with Session(engine) as session:
        demo_user(session)
    yield


app = FastAPI(title="OpenLIMS", lifespan=lifespan)


@app.get("/api/health")
def health(session: Database) -> dict[str, str]:
    session.execute(text("SELECT 1"))
    return {"status": "ok"}


def sample_view(sample: Sample) -> SampleView:
    step = sample.run.workflow.steps[sample.run.current_step] if sample.run else None
    return SampleView(
        id=sample.id,
        accession=sample.accession,
        sample_type=sample.sample_type,
        container_type=sample.container_type,
        received_at=sample.received_at,
        expires_on=sample.expires_on,
        status=step["status"] if step else "unassigned",
        current_step_label=step["label"] if step else None,
    )


def sample_detail(sample: Sample) -> SampleDetail:
    return SampleDetail(
        **sample_view(sample).model_dump(),
        received_by=sample.received_by,
        run=sample.run,
    )


def get_sample(session: Session, sample_id: int, *, lock: bool = False) -> Sample:
    query = (
        select(Sample)
        .where(Sample.id == sample_id)
        .options(selectinload(Sample.run).selectinload(WorkflowRun.events))
    )
    if lock:
        # Serialize assignment and transitions for this sample before reading its run.
        query = query.with_for_update(of=Sample)

    sample = session.scalar(query)
    if sample is None:
        raise HTTPException(404, "Sample not found.")
    return sample


@app.get("/api/workflows")
def list_workflows(session: Database) -> list[WorkflowView]:
    return list(
        session.scalars(
            select(Workflow).order_by(Workflow.name, Workflow.version.desc())
        )
    )


@app.get("/api/samples")
def list_samples(session: Database) -> list[SampleView]:
    query = (
        select(Sample)
        .options(selectinload(Sample.run))
        .order_by(Sample.received_at.desc(), Sample.id.desc())
    )
    return [sample_view(sample) for sample in session.scalars(query)]


@app.post("/api/samples", status_code=201)
def register_sample(body: SampleCreate, session: Database) -> SampleDetail:
    statement = (
        insert(Sample)
        .values(**body.model_dump(), received_by_id=demo_user(session).id)
        .on_conflict_do_nothing(index_elements=[Sample.accession])
        .returning(Sample.id)
    )
    sample_id = session.scalar(statement)
    if sample_id is None:
        raise HTTPException(409, "A sample with this ID already exists.")

    result = sample_detail(get_sample(session, sample_id))
    session.commit()
    return result


@app.get("/api/samples/{sample_id}")
def read_sample(sample_id: int, session: Database) -> SampleDetail:
    return sample_detail(get_sample(session, sample_id))


@app.post("/api/samples/{sample_id}/workflow", status_code=201)
def start_run(
    sample_id: int, body: WorkflowAssignment, session: Database
) -> SampleDetail:
    sample = get_sample(session, sample_id, lock=True)
    if sample.run is not None:
        raise HTTPException(409, "This sample already has a workflow.")

    workflow = session.get(Workflow, body.workflow_id)
    if workflow is None:
        raise HTTPException(404, "Workflow not found.")

    session.add(assign_workflow(sample, workflow, demo_user(session)))
    session.flush()
    result = sample_detail(sample)
    session.commit()
    return result


@app.post("/api/samples/{sample_id}/transitions")
def record_transition(
    sample_id: int, body: Transition, session: Database
) -> SampleDetail:
    sample = get_sample(session, sample_id, lock=True)
    if sample.run is None:
        raise HTTPException(409, "Assign a workflow before moving this sample.")

    try:
        advance_workflow(sample.run, body, demo_user(session))
    except StaleRunError as exc:
        raise HTTPException(409, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    session.flush()
    result = sample_detail(sample)
    session.commit()
    return result
