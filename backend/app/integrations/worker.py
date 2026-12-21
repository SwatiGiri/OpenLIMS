"""Run with python -m app.integrations.worker."""

import json
import logging
import random
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from pathlib import Path
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session

from ..db import engine
from .security import UnsafeDestination, signing_key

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


def send(url, payload, salts):
    # Bound the entire attempt, including name resolution and slow headers.
    try:
        result = subprocess.run(
            [sys.executable, "-m", "app.integrations.security"],
            input=json.dumps([url, payload, [str(s) if s else None for s in salts]]),
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=25,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise TimeoutError from exc
    if result.returncode == 2:
        raise UnsafeDestination
    if result.returncode:
        raise OSError("Webhook delivery failed")
    return json.loads(result.stdout)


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
            WHERE (h.active OR e.event_type='webhook.test') AND d.next_at<=now()
            AND NOT EXISTS (SELECT 1 FROM webhook_deliveries busy
                 WHERE busy.endpoint_id=d.endpoint_id AND busy.status='processing'
                 AND busy.next_at>now())
            ORDER BY d.next_at,d.id LIMIT 1 FOR UPDATE OF d,h SKIP LOCKED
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
        # Recheck after taking the endpoint lock in case another poll committed
        # a lease between our first query snapshot and row locking.
        if session.scalar(
            text("""SELECT EXISTS (SELECT 1 FROM webhook_deliveries
            WHERE endpoint_id=(SELECT endpoint_id FROM webhook_deliveries WHERE id=:id)
            AND status='processing' AND next_at>now())"""),
            {"id": row.id},
        ):
            return None
        if row.attempts >= row.max_attempts:
            session.execute(
                text("""UPDATE webhook_deliveries SET status='dead_letter',
                next_at=NULL,lease=NULL,error='Attempt limit reached before reclaim'
                WHERE id=:id"""),
                {"id": row.id},
            )
            log.warning("webhook_dead_letter delivery=%s", row.id)
            return None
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
            processed = process_one()
            Path("/tmp/openlims-worker-ready").touch()
            if not processed:
                time.sleep(2)
        except Exception as exc:  # noqa: BLE001 - isolate worker failures and avoid logging parameters
            log.error("webhook_worker_error %s", type(exc).__name__)
            time.sleep(5)


if __name__ == "__main__":
    signing_key("startup")
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda _: run(), range(4)))
