"""Run with python -m app.integrations.worker."""

import logging
import random
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session

from ..db import engine
from .security import UnsafeDestination, send, signing_key

log = logging.getLogger("webhooks")
DELAYS = (30, 120, 600, 1800, 7200, 21600, 43200)


def retry_delay(header):
    if not header:
        return 0
    try:
        if header.isdecimal():
            return min(int(header), 86400)
        return min(
            86400,
            max(0, (parsedate_to_datetime(header) - datetime.now(UTC)).total_seconds()),
        )
    except (ValueError, TypeError, OverflowError):
        return 0


def outcome(code, attempt, limit, header=None, blocked=False):
    if code and 200 <= code < 300:
        return "delivered", None
    if blocked or attempt >= limit or (code and code not in (408, 429) and code < 500):
        return "dead_letter", None
    return "retrying", max(
        retry_delay(header), DELAYS[attempt - 1] * random.uniform(0.9, 1.1)
    )


def claim():
    with Session(engine) as session, session.begin():
        row = (
            session.execute(
                text("""
            SELECT d.id,d.status,d.attempts,h.url,h.max_attempts,h.salt,
                CASE WHEN h.overlap_until>now() THEN h.previous_salt END AS previous,
                e.payload
            FROM webhook_deliveries d JOIN webhook_endpoints h ON h.id=d.endpoint_id
            JOIN integration_events e ON e.id=d.event_id
            WHERE h.active AND d.next_at<=now()
            ORDER BY d.next_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED
        """)
            )
            .mappings()
            .first()
        )
        if not row:
            return None
        if row.status == "processing":
            session.execute(
                text("""INSERT INTO webhook_delivery_attempts(delivery_id,error)
                                  VALUES (:id,'Lease expired before acknowledgement')"""),
                {"id": row.id},
            )
        lease = uuid4()
        session.execute(
            text("""UPDATE webhook_deliveries SET lease=:lease,status='processing',
                next_at=now()+interval '2 minutes',attempts=attempts+1 WHERE id=:id"""),
            {"id": row.id, "lease": lease},
        )
        return dict(row, lease=lease)


def process_one():
    job = claim()
    if not job:
        return False
    code = error = header = None
    blocked = False
    try:
        code, header = send(job["url"], job["payload"], [job["salt"], job["previous"]])
        if not 200 <= code < 300:
            error = f"HTTP {code}"
    except UnsafeDestination:
        error = "Destination blocked"
        blocked = True
    except (OSError, HTTPException, ValueError) as exc:
        # Never store remote bodies, URLs, credentials or error strings.
        error = type(exc).__name__
    status, delay = outcome(
        code, job["attempts"] + 1, job["max_attempts"], header, blocked
    )
    with Session(engine) as session, session.begin():
        result = session.execute(
            text("""
            UPDATE webhook_deliveries SET lease=NULL,status=:status,response_code=:code,error=:error,
              delivered_at=CASE WHEN :status='delivered' THEN now() END,
              next_at=now()+CAST(:delay AS double precision)*interval '1 second'
            WHERE id=:id AND lease=:lease RETURNING id
        """),
            {
                "id": job["id"],
                "lease": job["lease"],
                "status": status,
                "code": code,
                "error": error,
                "delay": delay,
            },
        )
        if result.scalar_one_or_none() is not None:
            session.execute(
                text("""INSERT INTO webhook_delivery_attempts(delivery_id,response_code,error)
                      VALUES (:id,:code,:error)"""),
                {"id": job["id"], "code": code, "error": error},
            )
            if status == "dead_letter":
                log.warning("webhook_dead_letter delivery=%s", job["id"])
    return True


def run():
    while True:
        try:
            if not process_one():
                time.sleep(2)
        except Exception as exc:  # noqa: BLE001 - isolate worker failures and avoid logging parameters
            log.error("webhook_worker_error %s", type(exc).__name__)
            time.sleep(5)


if __name__ == "__main__":
    signing_key("startup")
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda _: run(), range(4)))
