"""Read-only sample audit trail and activity for the current laboratory."""

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import text

from .auth import CurrentUser
from .db import Database
from .models import UserRole


def require_reports(user: CurrentUser) -> None:
    if user.role not in {UserRole.ADMIN, UserRole.MANAGER}:
        raise HTTPException(403, "Manager or admin access is required.")


router = APIRouter(
    prefix="/api/reports",
    tags=["reporting"],
    dependencies=[Depends(require_reports)],
)


class Entry(BaseModel):
    sample_id: int
    accession: str
    occurred_at: datetime
    actor: str
    action: str
    workflow: str | None
    revision: int


class AuditPage(BaseModel):
    items: list[Entry]
    has_more: bool


# Use the assigned version for step names, even after a new version is published.
EVENTS = """
    SELECT s.id AS sample_id, s.accession, s.received_at AS occurred_at,
           u.name AS actor, 'Received' AS action, NULL AS workflow, 0 AS revision
    FROM samples s JOIN lab_users u ON u.id = s.received_by_id
    UNION ALL
    SELECT s.id, s.accession, e.occurred_at, u.name,
           CASE WHEN e.from_step IS NULL THEN 'Assigned'
                ELSE w.steps->e.from_step->>'label' END
           || ' → ' || (w.steps->e.to_step->>'label'),
           w.name || ' · v' || w.version, e.revision
    FROM workflow_events e
    JOIN workflow_runs r ON r.id = e.run_id
    JOIN samples s ON s.id = r.sample_id
    JOIN workflows w ON w.id = r.workflow_id
    JOIN lab_users u ON u.id = e.actor_id
"""


@router.get("/audit")
def audit(
    session: Database,
    q: Annotated[str, Query(max_length=120)] = "",
    day: Annotated[date | None, Query(alias="date")] = None,
    offset: Annotated[int, Query(ge=0, le=2147483647)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> AuditPage:
    rows = (
        session.execute(
            text(
                f"""
            SELECT * FROM ({EVENTS}) events
            WHERE (CAST(:day AS date) IS NULL OR (occurred_at AT TIME ZONE 'UTC')::date = :day)
              AND (:term = '' OR strpos(lower(concat_ws(' ', accession, actor, action, workflow)),
                         lower(:term)) > 0)
            ORDER BY occurred_at DESC, sample_id DESC, revision DESC
            LIMIT :limit OFFSET :offset
            """
            ),
            {"day": day, "term": q.strip(), "offset": offset, "limit": limit + 1},
        )
        .mappings()
        .all()
    )
    return AuditPage(
        items=[Entry(**row) for row in rows[:limit]], has_more=len(rows) > limit
    )


class Activity(BaseModel):
    date: str
    received: int
    assigned: int
    transitions: int


@router.get("/activity")
def activity(
    session: Database, days: Annotated[int, Query(ge=1, le=30)] = 14
) -> list[Activity]:
    rows = session.execute(
        text("""
            WITH dates AS (
              SELECT (now() AT TIME ZONE 'UTC')::date - n AS day
              FROM generate_series(0, :days - 1) n
            ), events AS (
              SELECT received_at AS at, 0 AS revision FROM samples
              WHERE received_at >= (SELECT min(day) FROM dates) AT TIME ZONE 'UTC'
              UNION ALL
              SELECT occurred_at, revision FROM workflow_events
              WHERE occurred_at >= (SELECT min(day) FROM dates) AT TIME ZONE 'UTC'
            )
            SELECT day::text AS date,
                   count(*) FILTER (WHERE revision = 0) AS received,
                   count(*) FILTER (WHERE revision = 1) AS assigned,
                   count(*) FILTER (WHERE revision > 1) AS transitions
            FROM dates LEFT JOIN events ON day = (at AT TIME ZONE 'UTC')::date
            GROUP BY day ORDER BY day
        """),
        {"days": days},
    ).mappings()
    return [Activity(**row) for row in rows]
