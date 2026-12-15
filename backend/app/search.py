"""Permission-scoped, paginated PostgreSQL workspace search."""

from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import text

from .auth import CurrentUser
from .db import Database
from .models import UserRole

router = APIRouter(tags=["search"])
Kind = Literal["sample", "workflow", "batch", "reagent", "instrument", "user"]


class SearchResult(BaseModel):
    kind: Kind
    id: int
    title: str
    detail: str


class SearchPage(BaseModel):
    items: list[SearchResult]
    has_more: bool


# Sample status comes from the current workflow step. Find candidates for the
# longest term using either index, then check all terms against the joined row.
SAMPLE = """
    SELECT 'sample' AS kind, s.id, s.accession AS title,
           concat_ws(' · ', s.sample_type, replace(s.container_type, '-plate', ' plate'),
                     replace(status, '-', ' '), label) AS detail,
           ARRAY[s.accession, s.sample_type, s.container_type, status, label] AS keys,
           concat_ws(' ', s.document, status, label) AS document
    FROM (
        SELECT id FROM search_samples WHERE document ILIKE :first ESCAPE '!'
        UNION
        SELECT r.sample_id FROM workflows w
        CROSS JOIN LATERAL jsonb_each(w.steps) step
        JOIN workflow_runs r ON r.workflow_id = w.id AND r.current_step = step.key
        WHERE (step.value->>'status' || ' ' || (step.value->>'label')) ILIKE :first ESCAPE '!'
        UNION
        SELECT id FROM samples s
        WHERE 'unassigned' ILIKE :first ESCAPE '!'
          AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.sample_id = s.id)
    ) candidates
    JOIN search_samples s USING (id)
    LEFT JOIN workflow_runs r ON r.sample_id = s.id
    LEFT JOIN workflows w ON w.id = r.workflow_id
    CROSS JOIN LATERAL (
        SELECT coalesce(w.steps->r.current_step->>'status', 'unassigned') AS status,
               w.steps->r.current_step->>'label' AS label
    ) current_state
"""

SOURCES = {
    "sample": SAMPLE,
    "workflow": """
        SELECT 'workflow' AS kind, w.id, w.name AS title,
               w.code || ' · v' || w.version || CASE WHEN w.active THEN '' ELSE ' · Inactive' END AS detail,
               ARRAY[w.name, w.code, w.description] || ARRAY(
                   SELECT value->>'label' FROM jsonb_each(w.steps)
               ) AS keys, w.document
        FROM search_workflows w
    """,
    "batch": """
        SELECT 'batch' AS kind, b.id, b.name AS title,
               w.name || ' · v' || w.version AS detail, ARRAY[b.name] AS keys, b.document
        FROM search_batches b JOIN workflows w ON w.id = b.workflow_id
    """,
    "reagent": """
        SELECT 'reagent' AS kind, l.id, l.name AS title,
               'Lot ' || l.lot_number || ' · ' || l.reagent_type AS detail,
               ARRAY[l.name, l.lot_number, l.reagent_type] AS keys, l.document
        FROM search_reagent_lots l
    """,
    "instrument": """
        SELECT 'instrument' AS kind, i.id, i.instrument_id AS title, i.instrument_type AS detail,
               ARRAY[i.instrument_id, i.instrument_type] AS keys, i.document
        FROM search_instruments i
    """,
    "user": """
        SELECT 'user' AS kind, u.id, u.name AS title, u.email AS detail,
               ARRAY[u.name, u.email] AS keys, u.document
        FROM search_lab_users u
    """,
}


def escape_like(value: str) -> str:
    return value.replace("!", "!!").replace("%", "!%").replace("_", "!_")


@router.get("/api/search")
def search(
    session: Database,
    user: CurrentUser,
    q: str = Query(min_length=1, max_length=254),
    kind: Kind | None = None,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=2_147_483_647),
) -> SearchPage:
    if kind == "user" and user.role != UserRole.ADMIN:
        raise HTTPException(403, "Only administrators can search accounts.")
    terms = sorted(set(q.split()), key=len, reverse=True)
    if not terms:
        return SearchPage(items=[], has_more=False)
    if len(terms) > 20 or "\x00" in q:
        raise HTTPException(422, "Enter up to 20 search terms without null characters.")

    # Only fixed SQL fragments go into the statement. Never query accounts for lab users.
    sources = " UNION ALL ".join(
        sql
        for name, sql in SOURCES.items()
        if (kind is None or kind == name)
        and (name != "user" or user.role == UserRole.ADMIN)
    )
    patterns = {
        f"term{i}": "%" + escape_like(term) + "%" for i, term in enumerate(terms)
    }
    filters = " AND ".join(f"document ILIKE :{key} ESCAPE '!'" for key in patterns)
    statement = text(f"""
        SELECT kind, id, title, detail FROM ({sources}) records
        WHERE {filters}
        ORDER BY (
            SELECT min(CASE WHEN lower(field) = lower(:query) THEN 0
                            WHEN field ILIKE :prefix ESCAPE '!' THEN 1 ELSE 2 END)
            FROM unnest(keys) field
        ), lower(title), kind, id DESC
        LIMIT :page_size OFFSET :offset
    """)
    rows = (
        session.execute(
            statement,
            {
                **patterns,
                "first": patterns["term0"],
                "query": q.strip(),
                "prefix": escape_like(q.strip()) + "%",
                "page_size": limit + 1,
                "offset": offset,
            },
        )
        .mappings()
        .all()
    )
    return SearchPage(
        items=[SearchResult(**row) for row in rows[:limit]], has_more=len(rows) > limit
    )
