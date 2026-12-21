from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import selectinload

from .auth import CurrentUser, LabOperator
from .db import Database
from .integrations import events
from .models import Batch, BatchMember, Sample
from .schemas import BatchCreate, BatchView

router = APIRouter(prefix="/api/batches")


def batch_view(batch: Batch) -> BatchView:
    return BatchView(
        id=batch.id,
        name=batch.name,
        workflow_id=batch.workflow_id,
        step=batch.step,
        created_at=batch.created_at,
        created_by=batch.created_by.name,
        sample_ids=[member.sample_id for member in batch.members],
    )


@router.get("")
def list_batches(session: Database, _user: CurrentUser) -> list[BatchView]:
    query = select(Batch).options(selectinload(Batch.members)).order_by(Batch.id.desc())
    return [batch_view(batch) for batch in session.scalars(query)]


@router.post("", status_code=201)
def create_batch(body: BatchCreate, session: Database, actor: LabOperator) -> BatchView:
    # Lock in a stable order using the same sample locks as workflow transitions.
    query = (
        select(Sample)
        .where(Sample.id.in_(body.sample_ids))
        .order_by(Sample.id)
        .with_for_update(of=Sample)
        .options(selectinload(Sample.run))
    )
    samples = session.scalars(query).all()
    if len(samples) != len(body.sample_ids):
        raise HTTPException(404, "One or more samples were not found.")
    if any(
        not sample.run
        or sample.run.workflow_id != body.workflow_id
        or sample.run.current_step != body.step
        for sample in samples
    ):
        raise HTTPException(
            409,
            "Samples must share the selected workflow version and step. Refresh and try again.",
        )

    statement = (
        insert(Batch)
        .values(**body.model_dump(exclude={"sample_ids"}), created_by_id=actor.id)
        .on_conflict_do_nothing(index_elements=[Batch.name])
        .returning(Batch.id)
    )
    batch_id = session.scalar(statement)
    if batch_id is None:
        raise HTTPException(409, "That batch name is already in use.")
    session.add_all(BatchMember(batch_id=batch_id, sample_id=s.id) for s in samples)
    session.flush()
    result = batch_view(session.get(Batch, batch_id))
    events.batch_created(session, result, samples[0].run.workflow)
    session.commit()
    return result
