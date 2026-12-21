"""Explicit event snapshots. The caller owns the transaction."""

import json
from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import text

EVENTS = (
    "sample.registered",
    "sample.workflow_assigned",
    "sample.step_changed",
    "sample.completed",
    "sample.failed",
    "workflow.published",
    "workflow.version_published",
    "workflow.activated",
    "workflow.deactivated",
    "batch.created",
)


def event(kind, subject, data, when=None):
    return {
        "id": str(uuid4()),
        "type": kind,
        "source": "openlims",
        "specversion": "1.0",
        "schema_version": "1.0",
        "subject": subject,
        "time": (when or datetime.now(UTC)).isoformat(),
        "data": data,
    }


def publish(session, *events, target=None):
    # One statement per operation even for 1,000 registrations. Persist the
    # recipient set here so future subscribers never inherit a backlog.
    session.execute(
        text("""
        WITH saved AS (
          INSERT INTO integration_events(id,event_type,subject,occurred_at,payload)
          SELECT (e->>'id')::uuid,e->>'type',e->>'subject',(e->>'time')::timestamptz,e
          FROM jsonb_array_elements(CAST(:events AS jsonb)) e
          RETURNING id,event_type,payload
        )
        INSERT INTO webhook_deliveries(event_id,endpoint_id)
        SELECT s.id,h.id FROM saved s JOIN webhook_subscriptions sub
          ON sub.event_type=s.event_type
        JOIN webhook_endpoints h ON h.id=sub.endpoint_id AND h.active
        WHERE (sub.workflow_code IS NULL OR sub.workflow_code=s.payload->'data'->>'workflow_code')
          AND (sub.sample_type IS NULL OR sub.sample_type=s.payload->'data'->>'sample_type')
        UNION ALL
        SELECT id,CAST(:target AS uuid) FROM saved WHERE CAST(:target AS uuid) IS NOT NULL
    """),
        {"events": json.dumps(events), "target": target},
    )


def sample_data(sample):
    return {
        "sample_id": sample.id,
        "accession": sample.accession,
        "sample_type": sample.sample_type,
        "container_type": sample.container_type,
    }


def registration(sample):
    return event(
        "sample.registered",
        f"samples/{sample.id}",
        sample_data(sample),
        sample.received_at,
    )


def progress(session, sample):
    run = sample.run
    change = run.events[-1]
    status = run.workflow.step_details[run.current_step]["status"]
    data = dict(
        **sample_data(sample),
        workflow_id=run.workflow_id,
        workflow_code=run.workflow.code,
        workflow_version=run.workflow.version,
        run_id=run.id,
        revision=run.revision,
        previous_step=change.from_step,
        current_step=run.current_step,
        status=status,
    )
    kinds = ["workflow_assigned" if run.revision == 1 else "step_changed"]
    if status in ("completed", "failed"):
        kinds.append(status)
    publish(
        session,
        *(
            event("sample." + kind, f"samples/{sample.id}", data, change.occurred_at)
            for kind in kinds
        ),
    )


def definition(session, workflow, availability=False):
    kind = (
        ("activated" if workflow.active else "deactivated")
        if availability
        else ("published" if workflow.version == 1 else "version_published")
    )
    data = {"workflow_code": workflow.code, "active": workflow.active}
    data["revision"] = session.scalar(
        text("SELECT nextval('workflow_notification_revision')")
    )
    if not availability:
        data.update(
            workflow_id=workflow.id,
            name=workflow.name,
            workflow_version=workflow.version,
            initial_step=workflow.initial_step,
        )
    publish(session, event("workflow." + kind, f"workflows/{workflow.code}", data))


def batch_created(session, batch, workflow):
    publish(
        session,
        event(
            "batch.created",
            f"batches/{batch.id}",
            {
                "batch_id": batch.id,
                "batch_name": batch.name,
                "workflow_id": workflow.id,
                "workflow_code": workflow.code,
                "workflow_version": workflow.version,
                "step": batch.step,
                "sample_count": len(batch.sample_ids),
                "sample_ids": batch.sample_ids,
            },
            batch.created_at,
        ),
    )
