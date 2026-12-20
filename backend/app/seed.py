import argparse
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .auth import (
    DEMO_ADMIN_EMAIL,
    DEMO_LAB_EMAIL,
    DEMO_MANAGER_EMAIL,
    DEMO_MODE,
    password_hasher,
)
from .db import engine
from .models import LabUser, Sample, UserRole, Workflow
from .schemas import Transition
from .workflow import advance_workflow, assign_workflow

DEMO_PASSWORD = "openlims-demo-only"


SAMPLE_INTAKE = {
    "code": "sample-intake",
    "version": 1,
    "name": "Sample intake",
    "description": "Check a sample at intake, then review the record and capture the outcome.",
    "initial_step": "intake",
    "statechart": {
        "states": {
            "intake": {
                "initial": True,
                "transitions": [
                    {"event": "send-for-review", "target": "review"},
                    {"event": "fail", "target": "failed"},
                ],
            },
            "review": {
                "transitions": [
                    {"event": "complete", "target": "complete"},
                    {"event": "fail", "target": "failed"},
                ],
            },
            "complete": {"final": True},
            "failed": {"final": True},
        }
    },
    "step_details": {
        "intake": {"label": "Intake check", "status": "in-progress"},
        "review": {"label": "Review", "status": "in-progress"},
        "complete": {"label": "Completed", "status": "completed"},
        "failed": {"label": "Failed", "status": "failed"},
    },
}


def seed_examples(session: Session, actor: LabUser) -> None:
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
                run,
                Transition(revision=run.revision, to_step=step, note=note),
                actor,
                session,
            )
        for index, event in enumerate(run.events, start=1):
            event.occurred_at = received_at + timedelta(minutes=index * 10)


def seed_demo_accounts(session: Session) -> LabUser:
    for name, email, role in (
        ("Demo Lab User", DEMO_LAB_EMAIL, UserRole.LAB_USER),
        ("Demo Admin", DEMO_ADMIN_EMAIL, UserRole.ADMIN),
        ("Demo Manager", DEMO_MANAGER_EMAIL, UserRole.MANAGER),
    ):
        account = session.scalar(
            select(LabUser).where(LabUser.email == email).with_for_update()
        )
        if account is not None and account.password_hash is not None:
            continue
        password_hash = password_hasher.hash(DEMO_PASSWORD)
        session.execute(
            insert(LabUser)
            .values(name=name, email=email, role=role, password_hash=password_hash)
            .on_conflict_do_update(
                index_elements=[LabUser.email],
                set_={"password_hash": password_hash},
                where=LabUser.password_hash.is_(None),
            )
        )
    return session.scalar(select(LabUser).where(LabUser.email == DEMO_LAB_EMAIL))


def seed(include_examples: bool) -> None:
    if include_examples and not DEMO_MODE:
        raise RuntimeError(
            "Set OPENLIMS_DEMO_MODE=1 to seed demo accounts and samples."
        )
    with Session(engine) as session, session.begin():
        session.execute(
            insert(Workflow)
            .values(**SAMPLE_INTAKE)
            .on_conflict_do_nothing(index_elements=[Workflow.code, Workflow.version])
        )
        if include_examples:
            seed_examples(session, seed_demo_accounts(session))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed OpenLIMS for local development.")
    parser.add_argument(
        "--examples",
        action="store_true",
        help="Add local demo accounts and synthetic sample records.",
    )
    seed(parser.parse_args().examples)
