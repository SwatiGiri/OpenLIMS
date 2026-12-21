"""Process one locked inbox record per transaction. No network I/O while locked."""

import logging
import time
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, insert, select, update
from sqlalchemy.orm import Session

from ...db import engine
from ...inventory import LAB_TIMEZONE
from ...models import Instrument, LabUser, Sample
from ...schemas import Transition
from ...workflow import advance_workflow
from .. import events
from .contract import Event
from .schema_v1 import audit, inbox, issues, items, jobs, plates, results, runs, sources

logger = logging.getLogger(__name__)


def utc(dt):
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def issue(db, row, reason, item=None):
    db.execute(insert(issues).values(event=row.id, reason=reason, item_id=item))
    return "review"


def reconcile(db, row, event, job, run_id, src, instrument, start):
    expected = (
        db.execute(
            select(items).where(items.c.job_id == job.id).order_by(items.c.sample_id)
        )
        .mappings()
        .all()
    )
    reports = {r.worklist_item_id: r for r in event.results}
    duplicate = len(reports) != len(event.results) or len(
        {r.well for r in event.results}
    ) != len(event.results)
    if (
        duplicate
        or reports.keys() - {i.id for i in expected}
        or any(
            i.id in reports
            and (reports[i.id].well != i.well or reports[i.id].sample_id != i.accession)
            for i in expected
        )
    ):
        return issue(
            db,
            row,
            "Unknown, duplicate or mismatched sample or well. Entire report held.",
        )
    if job.calibration != [
        str(instrument.calibrated_on),
        str(instrument.calibration_expires_on),
    ] or not (
        instrument.calibrated_on
        <= utc(start).astimezone(LAB_TIMEZONE).date()
        <= event.occurred_at.astimezone(LAB_TIMEZONE).date()
        <= instrument.calibration_expires_on
    ):
        return issue(
            db, row, "Calibration changed or invalid at execution. Review report."
        )
    actor = db.get(LabUser, src.actor_id)
    overall = "completed"
    for item in expected:
        result = reports.get(item.id)
        sample = db.scalar(
            select(Sample).where(Sample.id == item.sample_id).with_for_update(of=Sample)
        )
        run = sample.run
        status = result.status if result else "MISSING"
        detail = result.error_message if result else "No result reported"
        link = None
        target = job.target if status == "SUCCESS" else job.failure_target
        if (
            not run
            or run.id != item.workflow_run_id
            or run.revision != item.revision
            or sample.accession != item.accession
        ):
            status, detail = "HELD", "Sample changed after worklist creation"
        elif status == "SUCCESS" and detail:
            status = "HELD"
        elif result and target:
            step = run.workflow.step_details[run.current_step]
            try:
                advance_workflow(
                    run,
                    Transition(
                        revision=item.revision,
                        to_step=target,
                        note=f"WL-{job.id} · {instrument.instrument_id} · {event.run_id} · {item.well} · {status}",
                        instrument_id=instrument.id
                        if step.get("instrument_type")
                        else None,
                        reagent_lot_id=job.lot_id,
                    ),
                    actor,
                    db,
                )
            except ValueError as exc:
                status, detail = "HELD", str(exc)
            else:
                db.flush()
                link = run.events[-1].id
                events.progress(db, sample)
        elif status == "SUCCESS":
            status, detail = "HELD", "Operator review requested"
        if status != "SUCCESS":
            overall = "partial"
            issue(db, row, detail or "Reported failure", item.id)
        db.execute(
            insert(results).values(
                run_id=run_id,
                item_id=item.id,
                event=row.id,
                status=status,
                detail=detail,
                workflow_event=link,
            )
        )
    return overall


def process(db, row):
    event = Event.model_validate(row.payload)
    src = (
        db.execute(
            select(sources)
            .where(sources.c.id == row.source_id)
            .with_for_update(read=True)
        )
        .mappings()
        .one()
    )
    instrument = db.get(Instrument, src.instrument_id, with_for_update={"read": True})
    job = (
        db.execute(
            select(jobs)
            .where(jobs.c.id == event.worklist_id, jobs.c.source_id == src.id)
            .with_for_update()
        )
        .mappings()
        .first()
    )
    if (
        not src.enabled
        or not job
        or instrument.instrument_id != event.instrument_id
        or event.protocol != job.protocol
    ):
        return issue(
            db,
            row,
            "Disabled source, unknown worklist, instrument or protocol mismatch",
        )
    expected_plates = dict(
        db.execute(
            select(plates.c.side, plates.c.barcode).where(plates.c.job_id == job.id)
        ).all()
    )
    if expected_plates != {
        "source": event.source_plate,
        "destination": event.destination_plate,
    }:
        return issue(
            db, row, "Plate barcode mismatch. Check worklist before continuing."
        )
    if job.status not in ("claimed", "running", "paused") or event.occurred_at < utc(
        job.created_at
    ) - timedelta(minutes=5):
        return issue(db, row, "Unclaimed, closed or stale worklist")
    run = (
        db.execute(
            select(runs).where(
                runs.c.source_id == src.id, runs.c.external_id == event.run_id
            )
        )
        .mappings()
        .first()
    )
    kind = event.event_type.split(".")[-1]
    if kind == "error":
        return issue(db, row, event.message or "Instrument error")
    if kind == "started":
        if run or job.status != "claimed":
            return issue(db, row, "Unexpected run start")
        db.execute(
            insert(runs).values(
                job_id=job.id,
                source_id=src.id,
                external_id=event.run_id,
                status="running",
                started=event.occurred_at,
                last_event_at=event.occurred_at,
            )
        )
        state = "running"
    else:
        if (
            not run
            or run.job_id != job.id
            or event.occurred_at < utc(run.last_event_at)
        ):
            return issue(db, row, "Missing or mismatched run start")
        changes = {"last_event_at": event.occurred_at}
        if kind == "paused" and job.status == "running":
            state = "paused"
        elif kind == "resumed" and job.status == "paused":
            state = "running"
        elif kind in ("aborted", "failed"):
            state = kind
            issue(db, row, event.message or f"Run {kind}")
            changes["ended"] = event.occurred_at
        elif kind == "completed" and job.status == "running":
            state = reconcile(db, row, event, job, run.id, src, instrument, run.started)
            changes["ended"] = event.occurred_at
        else:
            return issue(db, row, "Out-of-order run state")
        db.execute(
            update(runs).where(runs.c.id == run.id).values(status=state, **changes)
        )
    db.execute(update(jobs).where(jobs.c.id == job.id).values(status=state))
    return "processed" if state in ("running", "paused", "completed") else "review"


def tick(db):
    # Serialize per source, including while an earlier event waits for retry.
    earlier = inbox.alias()
    active = ["queued", "retry"]
    row = (
        db.execute(
            select(inbox)
            .where(
                inbox.c.status.in_(active),
                inbox.c.due <= func.now(),
                ~select(earlier.c.id)
                .where(
                    earlier.c.source_id == inbox.c.source_id,
                    earlier.c.status.in_(active),
                    earlier.c.id < inbox.c.id,
                )
                .exists(),
            )
            .order_by(inbox.c.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        .mappings()
        .first()
    )
    if not row:
        return False
    count = row.attempts + 1
    due = datetime.now(UTC)
    try:
        with db.begin_nested():
            state = process(db, row)
    except Exception as exc:  # noqa: BLE001 - isolate failed reports and database outages
        state = "dead" if count >= 5 else "retry"
        logger.error(
            "inbound_worker_error event=%s type=%s", row.id, type(exc).__name__
        )
        due += timedelta(seconds=5 * 2**count)
    db.execute(
        update(inbox)
        .where(inbox.c.id == row.id)
        .values(status=state, attempts=count, due=due)
    )
    db.execute(
        insert(audit).values(source_id=row.source_id, event=row.id, action=state)
    )
    return True


if __name__ == "__main__":
    while True:
        try:
            with Session(engine) as session, session.begin():
                busy = tick(session)
            if not busy:
                time.sleep(1)
        except Exception as exc:  # noqa: BLE001 - isolate failed reports and database outages
            logger.error("inbound_worker_error type=%s", type(exc).__name__)
            time.sleep(5)
