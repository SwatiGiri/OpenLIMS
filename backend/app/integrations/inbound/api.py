"""Signed machine API and session-authenticated workspace controls."""

import hashlib
import hmac
import time
from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, ValidationError
from sqlalchemy import func, insert, select, update
from sqlalchemy.exc import IntegrityError

from ...auth import Admin, CurrentUser, LabOperator
from ...db import Database
from ...inventory import lab_today
from ...models import Batch, Instrument, LabUser, ReagentLot, Sample, Workflow
from ..api import WriteAdmin
from ..security import signing_key
from .contract import Event, Strict
from .schema_v1 import (
    audit,
    inbox,
    issues,
    items,
    jobs,
    plates,
    results,
    runs,
    sources,
    wells,
)

router = APIRouter(prefix="/api", tags=["Instrument runs"])
machine = "/inbound/v1"


def record(db, source, action, actor=None, event=None):
    db.execute(
        insert(audit).values(
            source_id=source, actor_id=actor, action=action, event=event
        )
    )


def secret(salt):
    return signing_key("inbound/" + salt).hex()


class Connection(Strict):
    name: str = Field(min_length=1, max_length=80)
    instrument_id: int = Field(gt=0)


@router.post("/integration-sources", status_code=201)
def register(body: Connection, db: Database, user: WriteAdmin):
    if not db.get(Instrument, body.instrument_id):
        raise HTTPException(404, "Unknown instrument.")
    salt = str(uuid4())
    actor = LabUser(
        name="Integration · " + body.name,
        email=f"{salt}@service.invalid",
        role="manager",
    )
    try:
        db.add(actor)
        db.flush()
        sid = db.scalar(
            insert(sources)
            .values(**body.model_dump(), actor_id=actor.id, salt=salt, enabled=True)
            .returning(sources.c.id)
        )
        record(db, sid, "Registered", user.id)
        key = secret(salt)
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "Instrument or source name already registered.")
    return {"id": sid, "secret": key}


@router.post("/integration-sources/{sid}/{action}")
def configure(
    sid: int,
    action: Literal["rotate", "disable", "enable"],
    db: Database,
    user: WriteAdmin,
):
    salt = str(uuid4())
    values = {"salt": salt} if action == "rotate" else {"enabled": action == "enable"}
    if not db.scalar(
        update(sources)
        .where(sources.c.id == sid)
        .values(**values)
        .returning(sources.c.id)
    ):
        raise HTTPException(404, "Source not found.")
    record(db, sid, action, user.id)
    result = {"id": sid, "secret": secret(salt)} if action == "rotate" else {"id": sid}
    db.commit()
    return result


class Plan(Strict):
    source_id: int = Field(gt=0)
    protocol: str = Field(min_length=1, max_length=100)
    target: str | None = None
    failure_target: str | None = None
    lot_id: int | None = None
    sample_ids: list[int] = Field(min_length=1, max_length=96)
    source_plate: str = Field(min_length=1, max_length=80)
    destination_plate: str = Field(min_length=1, max_length=80)


@router.post("/batches/{bid}/worklists", status_code=201)
def plan(bid: int, body: Plan, db: Database, user: LabOperator):
    batch = db.get(Batch, bid)
    ids = set(body.sample_ids)
    if (
        not batch
        or len(ids) != len(body.sample_ids)
        or not ids.issubset({m.sample_id for m in batch.members})
    ):
        raise HTTPException(422, "Select distinct members of this batch.")
    instrument = db.scalar(
        select(Instrument)
        .join(sources, sources.c.instrument_id == Instrument.id)
        .where(sources.c.id == body.source_id, sources.c.enabled)
        .with_for_update(read=True)
    )
    step = db.get(Workflow, batch.workflow_id).steps[batch.step]
    if (step.get("protocol") and step["protocol"] != body.protocol) or (
        body.target != step.get("success_step")
        or body.failure_target != step.get("exception_step")
    ):
        raise HTTPException(
            409, "Use the protocol and routing published for this workflow version."
        )
    today = lab_today()
    if (
        not instrument
        or not instrument.calibrated_on <= today <= instrument.calibration_expires_on
        or (step.get("instrument_type") or instrument.instrument_type).casefold()
        != instrument.instrument_type.casefold()
    ):
        raise HTTPException(
            409, "Choose an enabled, calibrated instrument matching the step."
        )
    lot = db.get(ReagentLot, body.lot_id) if body.lot_id else None
    if step.get("reagent_type"):
        if (
            not lot
            or lot.reagent_type.casefold() != step["reagent_type"].casefold()
            or lot.expires_on < today
        ):
            raise HTTPException(409, "Choose an active lot matching the workflow step.")
    elif body.lot_id is not None:
        raise HTTPException(422, "This step does not use a reagent.")
    for target in [body.target, body.failure_target]:
        if target is not None and (
            target not in step["next"]
            or db.get(Workflow, batch.workflow_id).steps[target]["status"]
            != "in-progress"
        ):
            raise HTTPException(
                422, "Only allowed, non-terminal transitions can be automated."
            )
    if body.target and body.target == body.failure_target:
        raise HTTPException(422, "Choose distinct success and exception steps.")
    rows = db.scalars(
        select(Sample)
        .where(Sample.id.in_(ids))
        .order_by(Sample.id)
        .with_for_update(of=Sample)
    ).all()
    if step["status"] != "in-progress" or any(
        not s.run
        or s.run.current_step != batch.step
        or s.run.workflow_id != batch.workflow_id
        for s in rows
    ):
        raise HTTPException(409, "Selected samples must still be at the batch step.")
    if db.scalar(
        select(items.c.id)
        .join(jobs)
        .where(
            items.c.sample_id.in_(ids),
            jobs.c.status.in_(["pending", "claimed", "running", "paused"]),
        )
    ):
        raise HTTPException(409, "A sample already has an outstanding worklist.")
    jid = db.scalar(
        insert(jobs)
        .values(
            batch_id=bid,
            source_id=body.source_id,
            protocol=body.protocol,
            created_by=user.id,
            lot_id=body.lot_id,
            target=body.target,
            failure_target=body.failure_target,
            calibration=[
                str(instrument.calibrated_on),
                str(instrument.calibration_expires_on),
            ],
            status="pending",
        )
        .returning(jobs.c.id)
    )
    try:
        pids = [
            db.scalar(
                insert(plates)
                .values(job_id=jid, barcode=code.upper(), side=side)
                .returning(plates.c.id)
            )
            for side, code in [
                ("source", body.source_plate),
                ("destination", body.destination_plate),
            ]
        ]
    except IntegrityError:
        raise HTTPException(409, "Use two new, distinct plate IDs.")
    for i, s in enumerate(rows):
        well = f"{'ABCDEFGH'[i // 12]}{i % 12 + 1:02}"
        iid = db.scalar(
            insert(items)
            .values(
                job_id=jid,
                sample_id=s.id,
                workflow_run_id=s.run.id,
                revision=s.run.revision,
                accession=s.accession,
                well=well,
            )
            .returning(items.c.id)
        )
        db.execute(
            insert(wells), [{"plate_id": p, "item_id": iid, "well": well} for p in pids]
        )
    record(db, body.source_id, f"Created WL-{jid}", user.id)
    db.commit()
    return {"id": jid}


async def authenticate(request, db):
    h = request.headers
    stamp = h.get("x-timestamp", "")
    sid = h.get("x-source", "")
    denied = HTTPException(401, "Invalid source or signature.")
    if (
        not stamp.isascii()
        or not stamp.isdigit()
        or len(stamp) > 11
        or abs(time.time() - int(stamp)) > 300
        or not sid.isascii()
        or not sid.isdigit()
        or len(sid) > 9
    ):
        raise denied
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > 262144:
            raise HTTPException(413, "Report exceeds 256 KiB.")
        data.extend(chunk)
    source = (
        db.execute(
            select(sources)
            .where(sources.c.id == int(sid), sources.c.enabled)
            .with_for_update(read=not request.url.path.endswith("/heartbeat"))
        )
        .mappings()
        .first()
    )
    if not source:
        raise denied
    signed = f"{stamp}\n{request.method}\n{request.url.path}\n".encode() + data
    expected = hmac.digest(secret(source.salt).encode(), signed, "sha256").hex()
    if not hmac.compare_digest(expected.encode(), h.get("x-signature", "").encode()):
        raise denied
    return source, bytes(data)


@router.post(machine + "/events", status_code=202)
async def receive(request: Request, db: Database):
    src, raw = await authenticate(request, db)
    try:
        event = Event.model_validate_json(raw)
    except ValidationError:
        raise HTTPException(422, "Invalid instrument event.")
    if "\x00" in raw.decode("utf-8") or b"\\u0000" in raw:
        raise HTTPException(422, "Invalid text in report.")
    if event.occurred_at > datetime.now(UTC) + timedelta(minutes=5):
        raise HTTPException(422, "Check instrument clock.")
    payload = event.model_dump(mode="json")
    eid = str(event.event_id)
    try:
        db.execute(
            insert(inbox).values(
                source_id=src.id,
                event_id=eid,
                payload=payload,
                original=raw.decode("utf-8"),
                digest=hashlib.sha256(raw).hexdigest(),
                status="queued",
                attempts=0,
            )
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        row = (
            db.execute(
                select(inbox).where(
                    inbox.c.source_id == src.id, inbox.c.event_id == eid
                )
            )
            .mappings()
            .one()
        )
        if row.payload != payload:
            db.execute(
                insert(issues).values(
                    event=row.id, reason="Conflicting reuse of event ID"
                )
            )
            db.commit()
            raise HTTPException(409, "Conflicting event ID.")
        return {"event_id": eid, "status": row.status}
    return {"event_id": eid, "status": "queued"}


@router.get(machine + "/events/{eid}")
async def status(eid: UUID, request: Request, db: Database):
    src, _ = await authenticate(request, db)
    state = db.scalar(
        select(inbox.c.status).where(
            inbox.c.source_id == src.id, inbox.c.event_id == str(eid)
        )
    )
    if not state:
        raise HTTPException(404, "Unknown event.")
    return {"status": state}


@router.post(machine + "/heartbeat")
async def heartbeat(request: Request, db: Database):
    src, _ = await authenticate(request, db)
    db.execute(
        update(sources).where(sources.c.id == src.id).values(heartbeat=func.now())
    )
    db.commit()
    return {"instrument_id": db.get(Instrument, src.instrument_id).instrument_id}


@router.get(machine + "/worklists")
async def pending(request: Request, db: Database):
    src, _ = await authenticate(request, db)
    return list(
        db.scalars(
            select(jobs.c.id)
            .where(jobs.c.source_id == src.id, jobs.c.status == "pending")
            .order_by(jobs.c.id)
        )
    )


@router.post(machine + "/worklists/{jid}/claim")
async def claim(jid: int, request: Request, db: Database):
    src, _ = await authenticate(request, db)
    if not db.scalar(
        update(jobs)
        .where(jobs.c.id == jid, jobs.c.source_id == src.id, jobs.c.status == "pending")
        .values(status="claimed")
        .returning(jobs.c.id)
    ):
        raise HTTPException(409, "Worklist unavailable.")
    record(db, src.id, f"Claimed WL-{jid}")
    db.commit()
    return {"id": jid}


def details(db, job):
    return {
        **job,
        "plates": dict(
            db.execute(
                select(plates.c.side, plates.c.barcode).where(plates.c.job_id == job.id)
            ).all()
        ),
        "items": db.execute(
            select(
                items.c.id,
                items.c.accession,
                items.c.well,
                results.c.status,
                results.c.detail,
                results.c.workflow_event,
            )
            .outerjoin(results, results.c.item_id == items.c.id)
            .where(items.c.job_id == job.id)
            .order_by(items.c.id)
        )
        .mappings()
        .all(),
        "run": db.execute(select(runs).where(runs.c.job_id == job.id))
        .mappings()
        .first(),
    }


@router.get(machine + "/worklists/{jid}")
async def fetch(jid: int, request: Request, db: Database):
    src, _ = await authenticate(request, db)
    job = (
        db.execute(select(jobs).where(jobs.c.id == jid, jobs.c.source_id == src.id))
        .mappings()
        .first()
    )
    if not job:
        raise HTTPException(404, "Unknown worklist.")
    return details(db, job)


@router.get("/instrument-runs")
def dashboard(db: Database, user: CurrentUser):
    connections = (
        db.execute(
            select(
                sources.c.id,
                sources.c.instrument_id,
                sources.c.name,
                sources.c.enabled,
                sources.c.heartbeat,
                Instrument.instrument_id.label("code"),
                Instrument.instrument_type,
            ).join(Instrument, Instrument.id == sources.c.instrument_id)
        )
        .mappings()
        .all()
    )
    history = (
        db.execute(
            select(
                jobs,
                runs.c.external_id,
                func.count(results.c.id).label("total"),
                func.count(results.c.id)
                .filter(results.c.status == "SUCCESS")
                .label("passed"),
            )
            .outerjoin(runs, runs.c.job_id == jobs.c.id)
            .outerjoin(results, results.c.run_id == runs.c.id)
            .group_by(jobs.c.id, runs.c.external_id)
            .order_by(jobs.c.id.desc())
            .limit(100)
        )
        .mappings()
        .all()
    )
    return {
        "sources": connections,
        "jobs": history,
        "issues": db.execute(
            select(issues, inbox.c.source_id, items.c.accession)
            .join(inbox, issues.c.event == inbox.c.id)
            .outerjoin(items, items.c.id == issues.c.item_id)
            .order_by(issues.c.resolved_at.is_not(None), issues.c.id.desc())
            .limit(500)
        )
        .mappings()
        .all(),
        "events": db.execute(
            select(
                inbox.c.id,
                inbox.c.source_id,
                inbox.c.event_id,
                inbox.c.created_at,
                inbox.c.attempts,
                inbox.c.status,
                inbox.c.payload["event_type"].as_string().label("kind"),
            )
            .order_by(inbox.c.id.desc())
            .limit(100)
        )
        .mappings()
        .all(),
        "audit": db.execute(
            select(audit, LabUser.name)
            .outerjoin(LabUser, LabUser.id == audit.c.actor_id)
            .order_by(audit.c.id.desc())
            .limit(100)
        )
        .mappings()
        .all(),
    }


@router.get("/instrument-runs/{jid}")
def view(jid: int, db: Database, user: CurrentUser):
    job = db.execute(select(jobs).where(jobs.c.id == jid)).mappings().first()
    if not job:
        raise HTTPException(404, "Unknown worklist.")
    return details(db, job)


@router.get("/inbound-events/{key}")
def payload(key: int, db: Database, user: Admin):
    data = (
        db.execute(
            select(inbox.c.payload, inbox.c.original, inbox.c.digest).where(
                inbox.c.id == key
            )
        )
        .mappings()
        .first()
    )
    if not data:
        raise HTTPException(404, "Unknown event.")
    return data


@router.post("/inbound-events/{key}/retry")
def retry(key: int, db: Database, user: WriteAdmin):
    sid = db.scalar(
        update(inbox)
        .where(inbox.c.id == key, inbox.c.status.in_(["dead", "retry"]))
        .values(status="queued", due=func.now(), attempts=0)
        .returning(inbox.c.source_id)
    )
    if not sid:
        raise HTTPException(409, "Only transient or exhausted failures can be retried.")
    record(db, sid, "Retry requested", user.id, key)
    db.commit()
    return {"id": key}


class Resolution(Strict):
    note: str = Field(min_length=1, max_length=500)


@router.post("/integration-exceptions/{key}/resolve")
def resolve(key: int, body: Resolution, db: Database, user: LabOperator):
    eid = db.scalar(
        update(issues)
        .where(issues.c.id == key, issues.c.resolution.is_(None))
        .values(resolution=body.note, resolved_by=user.id, resolved_at=func.now())
        .returning(issues.c.event)
    )
    if not eid:
        raise HTTPException(409, "Exception unavailable.")
    record(
        db,
        db.scalar(select(inbox.c.source_id).where(inbox.c.id == eid)),
        f"Resolved exception {key}",
        user.id,
        eid,
    )
    db.commit()
    return {"id": key}


@router.post("/instrument-runs/{jid}/cancel")
def cancel(jid: int, db: Database, user: LabOperator, body: Resolution):
    sid = db.scalar(
        update(jobs)
        .where(
            jobs.c.id == jid,
            jobs.c.status.in_(["pending", "claimed", "running", "paused"]),
        )
        .values(status="cancelled")
        .returning(jobs.c.source_id)
    )
    if not sid:
        raise HTTPException(409, "Worklist already closed.")
    db.execute(
        update(runs)
        .where(runs.c.job_id == jid)
        .values(status="cancelled", ended=func.now())
    )
    record(db, sid, f"Cancelled WL-{jid} · {body.note}", user.id)
    db.commit()
    return {"id": jid}
