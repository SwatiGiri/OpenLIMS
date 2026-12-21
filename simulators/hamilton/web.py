"""Loopback-only UI for synthetic reports. Start from the repository root."""

import argparse
import json
import os
import re
import sqlite3
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from uuid import uuid4

from connectors.hamilton.agent import call

from .simulate import report


class Conflict(Exception):
    pass


class Simulator:
    def __init__(self, db, api=call):
        self.db = db
        self.api = api
        self.db.execute("""create table if not exists simulations(
          job integer primary key, run text unique, payload text, claimed integer default 0,
          sent integer default 0)""")

    def listing(self):
        info = self.api("heartbeat", b"")
        pending = self.api("worklists")
        recent = [
            r[0]
            for r in self.db.execute(
                "select job from simulations where claimed=1 order by rowid desc limit 30"
            )
        ]
        return {
            "instrument": info["instrument_id"],
            "pending": pending,
            "recent": recent,
        }

    def detail(self, jid):
        job = self.api(f"worklists/{jid}")
        row = self.db.execute(
            "select payload,sent from simulations where job=? and claimed=1", (jid,)
        ).fetchone()
        if row:
            events = json.loads(row[0])
            job["delivery"] = {
                "sent": row[1],
                "kind": events[-1]["event_type"],
                "run": events[0]["run_id"],
                "failed": [
                    r["well"]
                    for r in events[-1].get("results", [])
                    if r["status"] == "FAILED"
                ],
            }
        elif job["status"] != "pending":
            raise Conflict("This worklist is no longer available. Refresh the list.")
        return job

    def submit(self, jid, body):
        job = self.detail(jid)
        if job["status"] != "pending" or "delivery" in job:
            raise Conflict("Already submitted. Refresh to see the current status.")
        failed = body.get("failed")
        mode = body.get("mode")
        valid = {r["well"] for r in job["items"]}
        if (
            not isinstance(failed, list)
            or not all(isinstance(w, str) and w in valid for w in failed)
            or len(set(failed)) != len(failed)
            or mode not in ("completed", "aborted")
            or (mode == "aborted" and failed)
        ):
            raise Conflict("Select only occupied wells on this plate.")
        job["instrument_id"] = self.api("heartbeat", b"")["instrument_id"]
        run = "SIM-" + uuid4().hex[:12].upper()
        events = [report(job, run, "started"), report(job, run, mode, failed)]
        # Persist both IDs before claiming. Only the successful claimant may deliver.
        with self.db:
            self.db.execute(
                "insert into simulations(job,run,payload) values(?,?,?) on conflict(job) do update set run=excluded.run,payload=excluded.payload where claimed=0",
                (jid, run, json.dumps(events)),
            )
        self.api(f"worklists/{jid}/claim", b"")
        with self.db:
            self.db.execute("update simulations set claimed=1 where job=?", (jid,))
        return self.deliver(jid)

    def deliver(self, jid):
        row = self.db.execute(
            "select payload,sent from simulations where job=? and claimed=1", (jid,)
        ).fetchone()
        if not row:
            raise Conflict("No saved submission for this worklist.")
        for pos, event in enumerate(json.loads(row[0])[row[1] :], row[1] + 1):
            self.api("events", json.dumps(event).encode())
            with self.db:
                self.db.execute("update simulations set sent=? where job=?", (pos, jid))
        return self.detail(jid)


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data, kind="application/json"):
        raw = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        )
        self.end_headers()
        self.wfile.write(raw)

    def route(self):
        host = "127.0.0.1:" + str(self.server.server_port)
        if self.headers.get("Host") != host:
            return self.reply(403, {"error": "Use the local simulator address."})
        sim = self.server.sim
        if self.path == "/" and self.command == "GET":
            page = Path(__file__).with_name("panel.html").read_bytes()
            return self.reply(
                200,
                page.replace(b"__WORKSPACE__", self.server.workspace.encode()),
                "text/html",
            )
        if self.headers.get("X-Simulator") != "1":
            return self.reply(403, {"error": "Use the simulator page."})
        try:
            if self.path == "/worklists" and self.command == "GET":
                return self.reply(200, sim.listing())
            match = re.fullmatch(r"/worklists/([1-9][0-9]{0,8})(/retry)?", self.path)
            if not match:
                return self.reply(404, {"error": "Unknown worklist."})
            jid = int(match[1])
            if self.command == "GET":
                return self.reply(200, sim.detail(jid))
            if (
                self.headers.get("Origin") != "http://" + host
                or self.headers.get_content_type() != "application/json"
            ):
                return self.reply(403, {"error": "Invalid request origin."})
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 4096:
                raise ValueError()
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                return self.reply(400, {"error": "Expected a JSON object."})
            return self.reply(
                200, sim.deliver(jid) if match[2] else sim.submit(jid, body)
            )
        except Conflict as exc:
            self.reply(409, {"error": str(exc)})
        except HTTPError as exc:
            self.reply(
                502,
                {
                    "error": f"OpenLIMS returned {exc.code}. Refresh to check the worklist before retrying."
                },
            )
        except (OSError, sqlite3.Error):
            self.reply(
                503,
                {
                    "error": "Connection interrupted. Refresh and check recent runs for a saved submission."
                },
            )
        except ValueError:
            self.reply(400, {"error": "Invalid request data."})

    do_GET = route
    do_POST = route


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--port", type=int, default=5176)
    parser.add_argument("--workspace", default="http://127.0.0.1:5174")
    args = parser.parse_args()
    base = os.environ.get("OPENLIMS_URL", "http://127.0.0.1:8000")
    if (
        not re.fullmatch(r"http://127[.]0[.]0[.]1:[0-9]{1,5}", args.workspace)
        or urlsplit(base).hostname != "127.0.0.1"
    ):
        parser.error("Use a local simulation workspace and API.")
    os.umask(0o077)
    args.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    marker = args.directory / "scope"
    scope = base + "#" + os.environ["SOURCE_ID"]
    if marker.exists() and marker.read_text() != scope:
        parser.error("Select a separate directory for each simulation source.")
    marker.write_text(scope)
    with HTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.workspace = args.workspace
        server.sim = Simulator(sqlite3.connect(args.directory / "runs.db"))
        server.serve_forever()


if __name__ == "__main__":
    main()
