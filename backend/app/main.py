import os
from datetime import datetime

from fastapi import FastAPI, HTTPException, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, contains_eager, selectinload

from . import (
    admin,
    auth,
    batches,
    inventory,
    reporting,
    sample_import,
    search,
    workflow_authoring,
)
from .auth import Admin, CurrentUser, LabOperator
from .db import Database
from .integrations import events
from .integrations.api import router as webhook_router
from .integrations.inbound.api import router as inbound_router
from .models import Sample, Workflow, WorkflowEvent, WorkflowRun
from .schemas import (
    SampleCreate,
    SampleDetail,
    SampleView,
    StepRequirements,
    Transition,
    WorkflowAssignment,
    WorkflowRequirements,
    WorkflowView,
)
from .workflow import StaleRunError, advance_workflow, assign_workflow

app = FastAPI(title="OpenLIMS")
app.include_router(auth.router)
app.include_router(webhook_router)
app.include_router(inbound_router)
app.include_router(batches.router)
app.include_router(sample_import.router)
app.include_router(admin.router)
app.include_router(inventory.router)
app.include_router(search.router)
app.include_router(reporting.router)
app.include_router(workflow_authoring.router)

origins = {
    os.environ[key].rstrip("/")
    for key in ("OPENLIMS_ORIGIN", "OPENLIMS_CUSTOM_ORIGIN")
    if os.getenv(key)
}
if auth.DEMO_MODE:
    origins.update(
        f"http://{host}:{port}"
        for host in ("localhost", "127.0.0.1")
        for port in (5173, 8000)
    )


@app.middleware("http")
async def protect_browser_requests(request: Request, call_next):
    if not request.url.path.startswith("/api/"):
        return await call_next(request)

    if (
        request.method not in {"GET", "HEAD", "OPTIONS"}
        and request.headers.get("origin") not in origins
        and not (
            request.url.path.startswith("/api/inbound/v1/")
            and "origin" not in request.headers
        )
    ):
        response = JSONResponse(
            {"detail": "This request must come from the OpenLIMS workspace."},
            status_code=403,
        )
    else:
        response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError):
    if request.url.path.startswith(("/api/auth/", "/api/admin/", "/api/webhooks")):
        # Validation responses can otherwise echo credentials from the request.
        details = [
            {key: issue[key] for key in ("type", "loc", "msg")}
            for issue in error.errors()
        ]
        return JSONResponse({"detail": details}, status_code=422)

    return await request_validation_exception_handler(request, error)


@app.get("/api/health")
def health(session: Database) -> dict[str, str]:
    session.execute(text("SELECT 1"))
    return {"status": "ok"}


def sample_view(sample: Sample, last_event_at: datetime | None = None) -> SampleView:
    step = (
        sample.run.workflow.step_details[sample.run.current_step]
        if sample.run
        else None
    )
    return SampleView(
        id=sample.id,
        accession=sample.accession,
        sample_type=sample.sample_type,
        container_type=sample.container_type,
        received_at=sample.received_at,
        completed_at=last_event_at if step and step["status"] == "completed" else None,
        expires_on=sample.expires_on,
        status=step["status"] if step else "unassigned",
        current_step_label=step["label"] if step else None,
        workflow_id=sample.run.workflow_id if sample.run else None,
        current_step=sample.run.current_step if sample.run else None,
    )


def sample_detail(sample: Sample) -> SampleDetail:
    return SampleDetail(
        **sample_view(
            sample,
            sample.run.events[-1].occurred_at
            if sample.run and sample.run.events
            else None,
        ).model_dump(),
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
def list_workflows(session: Database, _user: CurrentUser) -> list[WorkflowView]:
    return list(
        session.scalars(
            select(Workflow).order_by(Workflow.name, Workflow.version.desc())
        )
    )


@app.post("/api/workflows/{workflow_id}/versions", status_code=201)
def publish_workflow_requirements(
    workflow_id: int, body: WorkflowRequirements, session: Database, _actor: Admin
) -> WorkflowView:
    workflow = workflow_authoring.editable_workflow(workflow_id, session, lock=True)

    steps = dict(workflow.step_details)
    for step_id, requirements in body.steps.items():
        step = steps.get(step_id)
        if (
            step is None
            or step["status"] != "in-progress"
            or not workflow.statechart["states"][step_id].get("transitions")
        ):
            raise HTTPException(
                422, "Requirements can only be set on steps that can be processed."
            )
        try:
            requirements.validate_routing(
                {
                    target
                    for target in workflow.steps[step_id]["next"]
                    if steps[target]["status"] == "in-progress"
                }
            )
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        if StepRequirements.model_validate(step) != requirements:
            steps[step_id] = {**step, **requirements.model_dump()}
    if steps == workflow.step_details:
        raise HTTPException(
            422, "Change at least one step requirement before publishing."
        )

    new_version = Workflow(
        code=workflow.code,
        version=workflow.version + 1,
        name=workflow.name,
        description=workflow.description,
        initial_step=workflow.initial_step,
        active=workflow.active,
        statechart=workflow.statechart,
        step_details=steps,
    )
    session.add(new_version)
    session.flush()
    events.definition(session, new_version)
    result = WorkflowView.model_validate(new_version)
    session.commit()
    return result


@app.get("/api/samples")
def list_samples(session: Database, _user: CurrentUser) -> list[SampleView]:
    query = (
        select(Sample, WorkflowEvent.occurred_at)
        .outerjoin(Sample.run)
        .outerjoin(
            WorkflowEvent,
            (WorkflowEvent.run_id == WorkflowRun.id)
            & (WorkflowEvent.revision == WorkflowRun.revision),
        )
        .options(contains_eager(Sample.run))
        .order_by(Sample.received_at.desc(), Sample.id.desc())
    )
    return [sample_view(sample, when) for sample, when in session.execute(query)]


@app.post("/api/samples", status_code=201)
def register_sample(
    body: SampleCreate, session: Database, actor: LabOperator
) -> SampleDetail:
    statement = (
        insert(Sample)
        .values(**body.model_dump(), received_by_id=actor.id)
        .on_conflict_do_nothing(index_elements=[Sample.accession])
        .returning(Sample.id)
    )
    sample_id = session.scalar(statement)
    if sample_id is None:
        raise HTTPException(409, "A sample with this ID already exists.")

    sample = get_sample(session, sample_id)
    events.publish(session, events.registration(sample))
    result = sample_detail(sample)
    session.commit()
    return result


@app.get("/api/samples/{sample_id}")
def read_sample(sample_id: int, session: Database, _user: CurrentUser) -> SampleDetail:
    return sample_detail(get_sample(session, sample_id))


@app.post("/api/samples/{sample_id}/workflow", status_code=201)
def start_run(
    sample_id: int, body: WorkflowAssignment, session: Database, actor: LabOperator
) -> SampleDetail:
    sample = get_sample(session, sample_id, lock=True)
    if sample.run is not None:
        raise HTTPException(409, "This sample already has a workflow.")

    workflow = session.get(Workflow, body.workflow_id, with_for_update={"read": True})
    if workflow is None:
        raise HTTPException(404, "Workflow not found.")
    if not workflow.active:
        raise HTTPException(
            409, "This workflow is inactive. Choose an active workflow."
        )

    session.add(assign_workflow(sample, workflow, actor))
    session.flush()
    events.progress(session, sample)
    result = sample_detail(sample)
    session.commit()
    return result


@app.post("/api/samples/{sample_id}/transitions")
def record_transition(
    sample_id: int, body: Transition, session: Database, actor: LabOperator
) -> SampleDetail:
    sample = get_sample(session, sample_id, lock=True)
    if sample.run is None:
        raise HTTPException(409, "Assign a workflow before moving this sample.")

    try:
        advance_workflow(sample.run, body, actor, session)
    except StaleRunError as exc:
        raise HTTPException(409, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    session.flush()
    events.progress(session, sample)
    result = sample_detail(sample)
    session.commit()
    return result
