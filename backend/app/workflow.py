from sqlalchemy import select
from sqlalchemy.orm import Session

from .inventory import lab_today, matches_type
from .models import (
    Instrument,
    LabUser,
    ReagentLot,
    Sample,
    Workflow,
    WorkflowEvent,
    WorkflowRun,
)
from .schemas import Transition
from .state_machine import move_state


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


def advance_workflow(
    run: WorkflowRun, transition: Transition, actor: LabUser, session: Session
) -> None:
    if run.revision != transition.revision:
        raise StaleRunError(
            "This sample has already moved. Review the updated workflow and try again."
        )

    destination_id = move_state(
        run.workflow.statechart, run.current_step, transition.to_step
    )
    current = run.workflow.step_details[run.current_step]
    destination = run.workflow.step_details[destination_id]
    failed = destination["status"] == "failed"
    if failed and not transition.note:
        raise ValueError("Enter a reason for marking this sample as failed.")

    reagent_type = current.get("reagent_type")
    instrument_type = current.get("instrument_type")
    lot = None
    instrument = None
    if transition.reagent_lot_id is not None:
        if not reagent_type:
            raise ValueError("This step does not use a reagent lot.")
        lot = session.scalar(
            select(ReagentLot)
            .where(
                ReagentLot.id == transition.reagent_lot_id,
                matches_type(ReagentLot.reagent_type, reagent_type),
            )
            .with_for_update(read=True)
        )
    if transition.instrument_id is not None:
        if not instrument_type:
            raise ValueError("This step does not use an instrument.")
        instrument = session.scalar(
            select(Instrument)
            .where(
                Instrument.id == transition.instrument_id,
                matches_type(Instrument.instrument_type, instrument_type),
            )
            .with_for_update(read=True)
        )

    today = lab_today()
    needs_lot = (reagent_type and not failed) or transition.reagent_lot_id is not None
    needs_instrument = (
        instrument_type and not failed
    ) or transition.instrument_id is not None
    if needs_lot and (lot is None or lot.expires_on < today):
        raise ValueError(f"Choose an active reagent lot of type {reagent_type}.")
    if needs_instrument and (
        instrument is None or instrument.calibration_expires_on < today
    ):
        raise ValueError(f"Choose an active instrument of type {instrument_type}.")

    run.events.append(
        WorkflowEvent(
            revision=run.revision + 1,
            from_step=run.current_step,
            to_step=destination_id,
            actor=actor,
            note=transition.note or None,
            volume_ul=transition.volume_ul,
            concentration_ng_ul=transition.concentration_ng_ul,
            reagent_lot=lot,
            instrument=instrument,
            instrument_calibrated_on=instrument.calibrated_on if instrument else None,
            instrument_calibration_expires_on=(
                instrument.calibration_expires_on if instrument else None
            ),
        )
    )
    run.current_step = destination_id
    run.revision += 1
