from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import LabUser, Sample, Workflow, WorkflowEvent, WorkflowRun
from .schemas import Transition

DEMO_EMAIL = "lab-user@openlims.example"


def demo_user(session: Session) -> LabUser:
    actor = session.scalar(select(LabUser).where(LabUser.email == DEMO_EMAIL))
    if actor is None:
        raise RuntimeError(
            "Seed the demo lab user with python -m app.seed before starting the API."
        )
    return actor


def assign_workflow(sample: Sample, workflow: Workflow, actor: LabUser) -> WorkflowRun:
    run = WorkflowRun(
        sample=sample,
        workflow=workflow,
        current_step=workflow.initial_step,
        revision=1,
    )
    run.events.append(
        WorkflowEvent(revision=1, to_step=workflow.initial_step, actor=actor)
    )
    return run


class StaleRunError(ValueError):
    pass


def advance_workflow(run: WorkflowRun, transition: Transition, actor: LabUser) -> None:
    if run.revision != transition.revision:
        raise StaleRunError(
            "This sample has already moved. Review the updated workflow and try again."
        )

    current = run.workflow.steps[run.current_step]
    if transition.to_step not in current["next"]:
        raise ValueError("That step is unavailable from the sample’s current step.")

    destination = run.workflow.steps[transition.to_step]
    if destination["status"] == "failed" and not transition.note:
        raise ValueError("Enter a reason for marking this sample as failed.")

    run.events.append(
        WorkflowEvent(
            revision=run.revision + 1,
            from_step=run.current_step,
            to_step=transition.to_step,
            actor=actor,
            note=transition.note or None,
            volume_ul=transition.volume_ul,
            concentration_ng_ul=transition.concentration_ng_ul,
        )
    )
    run.current_step = transition.to_step
    run.revision += 1
