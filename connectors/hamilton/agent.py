"""Synthetic report relay. Uses only the standard library and the signed API."""

import argparse
import csv
import hmac
import io
import json
import os
import sqlite3
import time
from pathlib import Path
from urllib import error, parse, request


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def headers(key, sid, method, path, body):
    stamp = str(int(time.time()))
    content = f"{stamp}\n{method}\n{path}\n".encode() + body
    return {
        "X-Source": str(sid),
        "X-Timestamp": stamp,
        "X-Signature": hmac.digest(key.encode(), content, "sha256").hex(),
        "Content-Type": "application/json",
    }


def call(route, body=None):
    base = os.environ.get("OPENLIMS_URL", "http://127.0.0.1:8000").rstrip("/")
    url = parse.urlsplit(base)
    if url.scheme != "https" and not (
        url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1")
    ):
        raise ValueError("HTTPS required outside loopback")
    path = "/api/inbound/v1/" + route
    auth = headers(
        os.environ["SOURCE_SECRET"],
        os.environ["SOURCE_ID"],
        "POST" if body is not None else "GET",
        path,
        body or b"",
    )
    req = request.Request(base + path, data=body, headers=auth)
    with request.build_opener(NoRedirect()).open(req, timeout=15) as r:
        return json.load(r)


def queue(root):
    db = sqlite3.connect(root / "queue.db")
    db.execute(
        "create table if not exists events(id integer primary key, name text unique, body blob, state text default 'pending')"
    )
    return db


def translate(file):
    """Read only the fictional simulator's documented v1 report layout."""
    if file.is_symlink() or file.stat().st_size > 262144:
        raise ValueError("Invalid report file")
    raw = file.read_bytes()
    if file.suffix == ".json":
        return raw
    rows = csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
    marker, metadata = next(rows)
    data = json.loads(metadata)
    if (
        marker != "OpenLIMS-SIM-1"
        or not isinstance(data, dict)
        or data.get("event_type") != "instrument.run.completed"
        or "results" in data
    ):
        raise ValueError("Unexpected report layout")
    if next(rows) != ["Item", "Barcode", "Well", "Outcome", "Reason"]:
        raise ValueError("Unexpected headings")
    data["results"] = [
        {
            "worklist_item_id": int(item),
            "sample_id": barcode,
            "well": well,
            "status": status,
            "error_message": reason,
        }
        for item, barcode, well, status, reason in rows
    ]
    return json.dumps(data).encode()


def collect(db, root):
    for file in sorted((root / "incoming").iterdir()):
        if file.suffix not in (".csv", ".json") or not file.is_file():
            continue
        try:
            raw = translate(file)
        except (ValueError, StopIteration, csv.Error):
            file.replace(root / "rejected" / file.name)
            print("Rejected malformed simulation report", flush=True)
            continue
        with db:
            db.execute(
                "insert or ignore into events(name,body) values(?,?)", (file.name, raw)
            )
            if (
                db.execute(
                    "select body from events where name=?", (file.name,)
                ).fetchone()[0]
                != raw
            ):
                file.replace(root / "rejected" / file.name)
                continue
        file.replace(root / "archive" / file.name)


def deliver(db):
    for key, body in db.execute(
        "select id,body from events where state='pending' order by id"
    ).fetchall():
        try:
            call("events", body)
            state = "accepted"
        except error.HTTPError as exc:
            if exc.code not in (409, 413, 422):
                raise
            state = "rejected"
            print("Rejected local event", key, exc.code, flush=True)
        with db:
            db.execute("update events set state=? where id=?", (state, key))


def download(root, jid, instrument):
    job = call(f"worklists/{jid}")
    if job["status"] == "pending":
        call(f"worklists/{jid}/claim", b"")
    elif job["status"] != "claimed":
        raise ValueError("Worklist no longer available")
    job.update(instrument_id=instrument, status="claimed", simulation_only=True)
    path = root / f"WL-{jid}.json"
    path.with_suffix(".tmp").write_text(json.dumps(job, indent=2))
    path.with_suffix(".tmp").replace(path)
    print("Simulation manifest", path)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--claim", type=int)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    root = args.directory
    for folder in ("archive", "incoming", "rejected"):
        (root / folder).mkdir(parents=True, exist_ok=True)
    identity = root / "source"
    scope = (
        os.environ.get("OPENLIMS_URL", "http://127.0.0.1:8000")
        + "#"
        + os.environ["SOURCE_ID"]
    )
    if identity.exists() and identity.read_text() != scope:
        raise ValueError("Use a separate directory for each source and server")
    identity.write_text(scope)
    db = queue(root)
    delay = 2
    heartbeat = 0
    while True:
        collect(db, root)
        try:
            if time.monotonic() >= heartbeat or args.claim:
                info = call("heartbeat", b"")
                print("Pending worklists", call("worklists"), flush=True)
                if args.claim:
                    download(root, args.claim, info["instrument_id"])
                    args.claim = None
                heartbeat = time.monotonic() + 30
            deliver(db)
            delay = 2
        except OSError as exc:
            print(
                "Relay unavailable",
                type(exc).__name__,
                getattr(exc, "code", ""),
                flush=True,
            )
            if args.once:
                raise
            delay = min(60, delay * 2)
        if args.once:
            break
        time.sleep(delay)


if __name__ == "__main__":
    main()
