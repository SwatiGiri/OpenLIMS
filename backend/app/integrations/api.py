"""Administrator controls. A URL change requires a new endpoint and key."""

import json
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from ..auth import Admin, require_admin
from ..db import Database
from ..models import LabUser
from ..schemas import SampleType
from .events import EVENTS, event, publish
from .security import encoded_secret, validate_url

router = APIRouter(prefix="/api/webhooks", tags=["Webhooks"])


def write_admin(session: Database, actor: Admin):
    current = session.get(
        LabUser, actor.id, populate_existing=True, with_for_update={"read": True}
    )
    if current is None:
        raise HTTPException(401, "Sign in to continue.")
    return require_admin(current)


WriteAdmin = Annotated[LabUser, Depends(write_admin)]
TESTED = """EXISTS (SELECT 1 FROM webhook_deliveries t
        JOIN integration_events e ON e.id=t.event_id
        WHERE t.endpoint_id=h.id AND t.status='delivered' AND e.event_type='webhook.test')"""


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    events: list[str] = Field(min_length=1, max_length=len(EVENTS))
    workflow_code: str | None = Field(default=None, min_length=1, max_length=60)
    sample_type: SampleType | None = None
    max_attempts: int = Field(default=8, ge=1, le=8)

    @field_validator("events")
    @classmethod
    def check_events(cls, value):
        if len(set(value)) != len(value) or set(value) - set(EVENTS):
            raise ValueError("Select unique supported events.")
        return value


class Edit(Settings):
    revision: int = Field(ge=1)


class Create(Settings):
    url: str = Field(max_length=2048)
    _valid = field_validator("url")(validate_url)


def audit(session, actor, endpoint, action, details=None):
    session.execute(
        text("""INSERT INTO webhook_audit(actor_id,endpoint_id,action,details)
        VALUES (:actor,:endpoint,:action,CAST(:details AS jsonb))"""),
        {
            "actor": actor.id,
            "endpoint": endpoint,
            "action": action,
            "details": json.dumps(details or {}),
        },
    )
    session.commit()


def lock(session, endpoint):
    row = session.execute(
        text("SELECT revision FROM webhook_endpoints WHERE id=:id FOR UPDATE"),
        {"id": endpoint},
    ).first()
    if not row:
        raise HTTPException(404, "Endpoint not found.")
    return row.revision


def configure(session, endpoint, body):
    session.execute(
        text("DELETE FROM webhook_subscriptions WHERE endpoint_id=:id"),
        {"id": endpoint},
    )
    session.execute(
        text("""INSERT INTO webhook_subscriptions(endpoint_id,event_type,workflow_code,sample_type)
              VALUES (:id,:kind,:workflow,:sample)"""),
        [
            {
                "id": endpoint,
                "kind": k,
                "workflow": body.workflow_code,
                "sample": body.sample_type,
            }
            for k in body.events
        ],
    )


@router.get("/event-types")
def catalog(_actor: Admin):
    return EVENTS


@router.get("")
def endpoints(session: Database, _actor: Admin):
    return [
        dict(row)
        for row in session.execute(
            text(f"""
        SELECT h.id,h.name,h.url,h.active,h.max_attempts,h.overlap_until,h.revision,{TESTED} AS tested,
          array_agg(s.event_type ORDER BY s.event_type) AS events,
          s.workflow_code,s.sample_type,
          (SELECT max(d.delivered_at) FROM webhook_deliveries d WHERE d.endpoint_id=h.id) AS last_success,
          (SELECT count(*) FROM webhook_deliveries d WHERE d.endpoint_id=h.id
             AND d.status IN ('retrying','dead_letter')) AS failures
        FROM webhook_endpoints h JOIN webhook_subscriptions s ON s.endpoint_id=h.id
        GROUP BY h.id,s.workflow_code,s.sample_type ORDER BY h.name
    """)
        ).mappings()
    ]


@router.post("", status_code=201)
def create(body: Create, session: Database, actor: WriteAdmin):
    endpoint, salt = uuid4(), uuid4()
    try:
        secret = encoded_secret(salt)
    except (RuntimeError, OSError):
        raise HTTPException(
            503, "Configure the webhook signing key before adding endpoints."
        )
    try:
        session.execute(
            text("""INSERT INTO webhook_endpoints(id,name,url,salt,max_attempts)
            VALUES (:id,:name,:url,:salt,:limit)"""),
            {
                "id": endpoint,
                "name": body.name,
                "url": body.url,
                "salt": salt,
                "limit": body.max_attempts,
            },
        )
    except IntegrityError:
        raise HTTPException(409, "Endpoint name or URL already exists.")
    configure(session, endpoint, body)
    audit(session, actor, endpoint, "created", body.model_dump())
    return {"id": endpoint, "secret": secret}


@router.patch("/{endpoint}")
def update(endpoint: UUID, body: Edit, session: Database, actor: WriteAdmin):
    if lock(session, endpoint) != body.revision:
        raise HTTPException(
            409,
            "Another admin changed this endpoint. Reopen the editor for current settings.",
        )
    try:
        session.execute(
            text(
                "UPDATE webhook_endpoints SET revision=revision+1,name=:name,max_attempts=:limit WHERE id=:id"
            ),
            {"id": endpoint, "name": body.name, "limit": body.max_attempts},
        )
    except IntegrityError:
        raise HTTPException(409, "Endpoint name already exists.")
    configure(session, endpoint, body)
    audit(session, actor, endpoint, "updated", body.model_dump())
    return {"id": endpoint}


@router.post("/{endpoint}/rotate-secret")
def rotate(endpoint: UUID, session: Database, actor: WriteAdmin):
    lock(session, endpoint)
    salt = uuid4()
    secret = encoded_secret(salt)
    session.execute(
        text("""UPDATE webhook_endpoints SET previous_salt=salt,salt=:salt,
        overlap_until=now()+interval '24 hours' WHERE id=:id"""),
        {"id": endpoint, "salt": salt},
    )
    audit(session, actor, endpoint, "rotated")
    return {"secret": secret}


@router.post("/{endpoint}/test", status_code=202)
def test_event(endpoint: UUID, session: Database, actor: WriteAdmin):
    lock(session, endpoint)
    snapshot = event("webhook.test", "test", {"synthetic": True})
    publish(session, snapshot, target=endpoint)
    audit(session, actor, endpoint, "tested", {"event_id": snapshot["id"]})
    return {"event_id": snapshot["id"]}


@router.get("/audit")
def changes(session: Database, _actor: Admin):
    return [
        dict(r)
        for r in session.execute(
            text("""SELECT a.*,u.name AS actor,h.name AS endpoint
       FROM webhook_audit a JOIN lab_users u ON a.actor_id=u.id JOIN webhook_endpoints h ON a.endpoint_id=h.id
       ORDER BY a.id DESC LIMIT 100""")
        ).mappings()
    ]


LIST = """SELECT d.id,d.event_id,d.endpoint_id,d.status,d.attempts,d.response_code,
          d.next_at,d.error,d.delivered_at,h.name,e.event_type,e.subject,e.occurred_at
          FROM webhook_deliveries d JOIN webhook_endpoints h ON h.id=d.endpoint_id
          JOIN integration_events e ON e.id=d.event_id """


@router.get("/deliveries")
def deliveries(
    session: Database,
    _actor: Admin,
    status: str | None = None,
    endpoint: UUID | None = None,
    before: int | None = Query(None, gt=0),
):
    args = {
        k: v
        for k, v in {"status": status, "endpoint": endpoint, "before": before}.items()
        if v is not None
    }
    conditions = {
        "status": "d.status=:status",
        "endpoint": "d.endpoint_id=:endpoint",
        "before": "d.id<:before",
    }
    where = " WHERE " + " AND ".join(conditions[k] for k in args) if args else ""
    return [
        dict(r)
        for r in session.execute(
            text(LIST + where + " ORDER BY d.id DESC LIMIT 50"), args
        ).mappings()
    ]


@router.get("/deliveries/{delivery}")
def detail(delivery: int, session: Database, _actor: Admin):
    row = (
        session.execute(text(LIST + " WHERE d.id=:id"), {"id": delivery})
        .mappings()
        .first()
    )
    if not row:
        raise HTTPException(404, "Delivery not found.")
    payload = session.scalar(
        text("SELECT payload FROM integration_events WHERE id=:id"),
        {"id": row.event_id},
    )
    history = session.execute(
        text("""SELECT attempted_at,response_code,error FROM webhook_delivery_attempts
                   WHERE delivery_id=:id ORDER BY id DESC"""),
        {"id": delivery},
    ).mappings()
    return dict(row, payload=payload, history=[dict(r) for r in history])


@router.post("/deliveries/{delivery}/retry", status_code=202)
def retry(delivery: int, session: Database, actor: WriteAdmin):
    endpoint = session.scalar(
        text("""UPDATE webhook_deliveries d SET status='pending',attempts=0,
        next_at=now(),error=NULL,response_code=NULL FROM webhook_endpoints h
        WHERE d.id=:id AND h.id=d.endpoint_id AND (h.active OR EXISTS
          (SELECT 1 FROM integration_events e WHERE e.id=d.event_id AND e.event_type='webhook.test'))
          AND d.status IN ('retrying','dead_letter')
        RETURNING d.endpoint_id"""),
        {"id": delivery},
    )
    if not endpoint:
        raise HTTPException(409, "Choose a failed delivery for an enabled endpoint.")
    audit(session, actor, endpoint, "retried", {"delivery_id": delivery})
    return {"id": delivery}


@router.post("/{endpoint}/enable")
def enable(endpoint: UUID, session: Database, actor: WriteAdmin):
    return toggle(endpoint, "enable", session, actor)


@router.post("/{endpoint}/disable")
def disable(endpoint: UUID, session: Database, actor: WriteAdmin):
    return toggle(endpoint, "disable", session, actor)


def toggle(endpoint, action, session, actor):
    lock(session, endpoint)
    if action == "enable" and not session.scalar(
        text(f"SELECT {TESTED} FROM webhook_endpoints h WHERE h.id=:id"),
        {"id": endpoint},
    ):
        raise HTTPException(
            409, "Send a successful test event before enabling this endpoint."
        )
    session.execute(
        text(
            "UPDATE webhook_endpoints SET active=:active,revision=revision+1 WHERE id=:id"
        ),
        {"active": action == "enable", "id": endpoint},
    )
    audit(session, actor, endpoint, action)
    return {"id": endpoint}


@router.get("/{endpoint}")
def get_endpoint(endpoint: UUID, session: Database, actor: Admin):
    for row in endpoints(session, actor):
        if row["id"] == endpoint:
            return row
    raise HTTPException(404, "Endpoint not found.")
