import argparse
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .db import engine
from .models import LabUser, Sample, Workflow
from .schemas import Transition
from .workflow import DEMO_EMAIL, advance_workflow, assign_workflow, demo_user

SAMPLE_INTAKE = {
    "code": "sample-intake",
    "version": 1,
    "name": "Sample intake",
    "description": "Check a sample at intake, then review the record and capture the outcome.",
    "initial_step": "intake",
    "steps": {
        "intake": {
            "label": "Intake check",
            "status": "in-progress",
            "next": ["review", "failed"],
        },
        "review": {
            "label": "Review",
            "status": "in-progress",
            "next": ["complete", "failed"],
        },
        "complete": {"label": "Completed", "status": "completed", "next": []},
        "failed": {"label": "Failed", "status": "failed", "next": []},
    },
}


def seed_examples(session: Session) -> None:
    actor = demo_user(session)
    workflow = session.scalar(
        select(Workflow).where(
            Workflow.code == SAMPLE_INTAKE["code"],
            Workflow.version == SAMPLE_INTAKE["version"],
        )
    )
    now = datetime.now(UTC)
    samples = [
        ("OL-1004", "plasma", "tube", 0, []),
        ("OL-1003", "blood", "tube", 1, [("review", "Intake record checked.")]),
        (
            "OL-1002",
            "tissue",
            "tube",
            2,
            [("review", None), ("complete", "Record reviewed.")],
        ),
        (
            "OL-1001",
            "plasma",
            "96-well-plate",
            3,
            [("failed", "Sample label was unreadable.")],
        ),
    ]

    for accession, sample_type, container_type, days_ago, transitions in samples:
        received_at = now - timedelta(days=days_ago, minutes=40)
        sample_id = session.scalar(
            insert(Sample)
            .values(
                accession=accession,
                sample_type=sample_type,
                container_type=container_type,
                received_by_id=actor.id,
                received_at=received_at,
                expires_on=(now + timedelta(days=7 - days_ago)).date(),
            )
            .on_conflict_do_nothing(index_elements=[Sample.accession])
            .returning(Sample.id)
        )
        if sample_id is None or not transitions:
            continue

        run = assign_workflow(session.get(Sample, sample_id), workflow, actor)
        session.add(run)
        for step, note in transitions:
            advance_workflow(
                run, Transition(revision=run.revision, to_step=step, note=note), actor
            )
        for index, event in enumerate(run.events, start=1):
            event.occurred_at = received_at + timedelta(minutes=index * 10)


def seed(include_examples: bool) -> None:
    with Session(engine) as session, session.begin():
        session.execute(
            insert(LabUser)
            .values(name="Demo Lab User", email=DEMO_EMAIL)
            .on_conflict_do_nothing(index_elements=[LabUser.email])
        )
        session.execute(
            insert(Workflow)
            .values(**SAMPLE_INTAKE)
            .on_conflict_do_nothing(index_elements=[Workflow.code, Workflow.version])
        )
        if include_examples:
            seed_examples(session)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed OpenLIMS for local development.")
    parser.add_argument(
        "--examples", action="store_true", help="Add synthetic sample records."
    )
    seed(parser.parse_args().examples)
