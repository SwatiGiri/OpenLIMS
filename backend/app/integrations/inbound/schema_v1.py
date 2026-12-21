"""Frozen schema for migration 0011. Add subsequent changes in new migrations."""

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Index,
    Table,
    Text,
    func,
)
from sqlalchemy import Column as C
from sqlalchemy import ForeignKey as FK
from sqlalchemy import Integer as I
from sqlalchemy import String as S
from sqlalchemy import UniqueConstraint as Unique

from ...models import Base


def table(name, *fields):
    return Table(
        name,
        Base.metadata,
        C("id", I, primary_key=True),
        *fields,
        C(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
    )


def ref(name, target, optional=False):
    return C(name, I, FK(target + ".id"), nullable=optional)


sources = table(
    "integration_sources",
    ref("instrument_id", "instruments"),
    ref("actor_id", "lab_users"),
    C("name", S(80), unique=True, nullable=False),
    C("salt", S(36), nullable=False),
    C("enabled", Boolean, nullable=False),
    C("heartbeat", DateTime(timezone=True)),
    Unique("instrument_id"),
)
jobs = table(
    "instrument_worklists",
    ref("batch_id", "batches"),
    ref("source_id", "integration_sources"),
    ref("created_by", "lab_users"),
    ref("lot_id", "reagent_lots", True),
    C("protocol", S(100), nullable=False),
    C("target", S(50)),
    C("failure_target", S(50)),
    C("calibration", JSON, nullable=False),
    C("status", S(30), nullable=False),
)
plates = table(
    "plates",
    ref("job_id", "instrument_worklists"),
    C("barcode", S(80), nullable=False, unique=True),
    C("side", S(16), nullable=False),
    Unique("job_id", "side"),
)
items = table(
    "worklist_items",
    ref("job_id", "instrument_worklists"),
    ref("sample_id", "samples"),
    ref("workflow_run_id", "workflow_runs"),
    C("revision", I, nullable=False),
    C("accession", S(40), nullable=False),
    C("well", S(4), nullable=False),
    Unique("job_id", "sample_id"),
    Unique("job_id", "well"),
)
wells = table(
    "plate_wells",
    ref("plate_id", "plates"),
    ref("item_id", "worklist_items"),
    C("well", S(4), nullable=False),
    Unique("plate_id", "well"),
    Unique("plate_id", "item_id"),
)
runs = table(
    "instrument_runs",
    ref("source_id", "integration_sources"),
    ref("job_id", "instrument_worklists"),
    C("external_id", S(80), nullable=False),
    C("status", S(32), nullable=False),
    C("started", DateTime(timezone=True)),
    C("last_event_at", DateTime(timezone=True), nullable=False),
    C("ended", DateTime(timezone=True)),
    Unique("source_id", "external_id"),
    Unique("job_id"),
)
inbox = table(
    "inbound_events",
    ref("source_id", "integration_sources"),
    C("event_id", S(36), nullable=False),
    C("payload", JSON, nullable=False),
    C("original", Text, nullable=False),
    C("digest", S(64), nullable=False),
    C("status", S(32), nullable=False),
    C("attempts", I, nullable=False),
    C("due", DateTime(timezone=True), server_default=func.now(), nullable=False),
    Unique("source_id", "event_id"),
)
Index("inbound_due", inbox.c.status, inbox.c.due, inbox.c.id)
results = table(
    "instrument_results",
    ref("run_id", "instrument_runs"),
    ref("item_id", "worklist_items"),
    ref("event", "inbound_events"),
    C("status", S(24), nullable=False),
    C("detail", Text, nullable=False),
    ref("workflow_event", "workflow_events", True),
    Unique("run_id", "item_id"),
)
issues = table(
    "integration_exceptions",
    ref("event", "inbound_events"),
    ref("item_id", "worklist_items", True),
    C("reason", Text, nullable=False),
    C("resolution", Text),
    ref("resolved_by", "lab_users", True),
    C("resolved_at", DateTime(timezone=True)),
)
audit = table(
    "inbound_event_attempts",
    ref("event", "inbound_events", True),
    ref("source_id", "integration_sources"),
    ref("actor_id", "lab_users", True),
    C("action", Text, nullable=False),
)
tables = [sources, jobs, plates, items, wells, runs, inbox, results, issues, audit]
