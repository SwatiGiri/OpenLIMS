import asyncio
import json
import os
import sys
import unittest
from copy import deepcopy
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import create_engine, func, select, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from starlette.requests import Request

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from connectors.hamilton.agent import headers
from simulators.hamilton.simulate import report

from app.integrations.inbound import api, worker
from app.integrations.inbound.schema_v1 import inbox, issues, jobs, results
from app.inventory import lab_today
from app.models import Base, Batch, BatchMember, Instrument, LabUser, Sample, Workflow
from app.seed import SAMPLE_INTAKE
from app.workflow import assign_workflow


@compiles(JSONB, "sqlite")
def json_sqlite(*args, **kwargs):
    return "JSON"


class Inbound(unittest.TestCase):
    def setUp(self):
        context = patch.dict(os.environ, OPENLIMS_WEBHOOK_KEY="a" * 32)
        context.start()
        self.addCleanup(context.stop)
        if os.getenv("OPENLIMS_INBOUND_CI") == "1":
            connection = worker.engine.connect()
            self.addCleanup(connection.close)
            tx = connection.begin()
            self.addCleanup(tx.rollback)
            self.db = db = Session(connection, join_transaction_mode="create_savepoint")
        else:
            engine = create_engine(
                "sqlite://",
                connect_args={"check_same_thread": False},
                poolclass=StaticPool,
            )
            Base.metadata.create_all(engine)
            self.db = db = Session(engine)
        self.addCleanup(db.close)
        self.user = user = LabUser(
            name="Operator", email="test@example.org", role="lab_user"
        )
        flow = Workflow(**{**SAMPLE_INTAKE, "code": "synthetic-inbound"})
        flow.step_details = deepcopy(flow.step_details)
        flow.step_details["intake"].update(
            instrument_type="Liquid handler",
            protocol="Synthetic v1",
            success_step="review",
        )
        self.failure_step = None
        if self._testMethodName == "test_demo_workflow_and_contract":
            from app.workflow_authoring import WorkflowSource

            demo = WorkflowSource.model_validate_json(
                (
                    Path(__file__).resolve().parents[2]
                    / "simulators/hamilton/workflow.json"
                ).read_text()
            )
            flow.step_details = {k: v.model_dump() for k, v in demo.steps.items()}
            flow.initial_step = demo.initial_step
            flow.statechart = demo.statechart.model_dump(exclude_defaults=True)
            self.failure_step = "investigation"
        ins = Instrument(
            instrument_id="SIM",
            instrument_type="Liquid handler",
            calibrated_on=lab_today() - timedelta(days=2),
            calibration_expires_on=lab_today() + timedelta(days=20),
        )
        db.add_all([user, flow, ins])
        db.flush()
        batch = Batch(
            name="Test",
            workflow_id=flow.id,
            step=flow.initial_step,
            created_by_id=user.id,
        )
        db.add(batch)
        db.flush()
        self.bid = batch.id
        self.ids = []
        for n in range(96):
            sample = Sample(
                accession=f"S{n}",
                sample_type="other",
                container_type="tube",
                received_by_id=user.id,
            )
            db.add(assign_workflow(sample, flow, user))
            db.flush()
            self.ids.append(sample.id)
            db.add(BatchMember(batch_id=batch.id, sample_id=sample.id))
        db.commit()
        self.src = api.register(
            api.Connection(name="Simulator", instrument_id=ins.id), db, user
        )
        self.job = self.plan(self.ids, "A")
        self.job["instrument_id"] = "SIM"
        self.sent = []
        publish = worker.events.publish

        def capture(session, *changes):
            if os.getenv("OPENLIMS_INBOUND_CI") == "1":
                publish(session, *changes)
            self.sent.extend(changes)

        mock = patch(
            "app.integrations.events.publish",
            side_effect=capture,
        )
        mock.start()
        self.addCleanup(mock.stop)

    def plan(self, ids, plate):
        jid = api.plan(
            self.bid,
            api.Plan(
                source_id=self.src["id"],
                sample_ids=ids,
                source_plate=plate + "1",
                destination_plate=plate + "2",
                protocol="Synthetic v1",
                target="review",
                failure_target=self.failure_step,
            ),
            self.db,
            self.user,
        )["id"]
        asyncio.run(
            api.claim(jid, self.request(b"", f"worklists/{jid}/claim"), self.db)
        )
        return api.view(jid, self.db, self.user)

    def request(self, body, path="events", key=None):
        path = "/api/inbound/v1/" + path
        h = headers(key or self.src["secret"], self.src["id"], "POST", path, body)

        async def read():
            return {"type": "http.request", "body": body}

        return Request(
            {
                "type": "http",
                "method": "POST",
                "path": path,
                "headers": [(k.lower().encode(), v.encode()) for k, v in h.items()],
            },
            read,
        )

    def push(self, event, key=None):
        return asyncio.run(
            api.receive(self.request(json.dumps(event).encode(), key=key), self.db)
        )

    def tick(self):
        self.assertTrue(worker.tick(self.db))
        self.db.commit()
        self.assertNotIn("retry", self.db.scalars(select(inbox.c.status)).all())

    def test_partial_duplicate_and_reprocessing(self):
        for kind in ["started", "paused", "resumed", "completed"]:
            event = report(self.job, "R1", kind, ["B03", "F08"])
            self.push(event)
            self.push(event)
            self.tick()
        self.assertEqual(len(self.sent), 94)
        self.assertEqual(self.db.scalar(select(func.count()).select_from(issues)), 2)
        self.assertEqual(api.dashboard(self.db, self.user)["jobs"][0]["passed"], 94)
        self.push(event)
        self.assertFalse(worker.tick(self.db))
        self.assertEqual(len(self.plan([self.ids[14], self.ids[67]], "B")["items"]), 2)
        with self.assertRaises(HTTPException):
            self.push({**event, "protocol": "Changed"})

    def test_invalid_signature(self):
        with self.assertRaises(HTTPException) as e:
            self.push(report(self.job, "R1", "started"), "invalid")
        self.assertEqual(e.exception.status_code, 401)

    def test_mismatched_report(self):
        self.push(report(self.job, "R1", "started"))
        self.tick()
        event = report(self.job, "R1", "completed")
        event["results"][0]["sample_id"] = "unknown"
        self.push(event)
        self.tick()
        self.assertEqual(self.db.scalar(select(jobs.c.status)), "review")
        self.assertFalse(self.sent)

    def test_rollback(self):
        self.push(report(self.job, "R1", "started"))
        self.tick()
        self.push(report(self.job, "R1", "completed"))
        with patch.object(worker.events, "progress", side_effect=RuntimeError("fail")):
            worker.tick(self.db)
            self.db.commit()
        self.assertEqual(self.db.get(Sample, self.ids[0]).run.revision, 1)
        self.assertIsNone(self.db.scalar(select(results.c.id)))
        self.db.execute(update(inbox).values(due=func.now()))
        self.tick()
        self.assertEqual(len(self.sent), 96)

    def test_stale_and_missing(self):
        self.push(report(self.job, "R1", "started"))
        self.tick()
        self.db.get(Sample, self.ids[0]).run.revision += 1
        self.db.commit()
        self.push(report(self.job, "R1", "completed", missing=["A02"]))
        self.tick()
        self.assertEqual(len(self.sent), 94)
        rows = api.view(self.job["id"], self.db, self.user)["items"]
        self.assertEqual([i.status for i in rows[:2]], ["HELD", "MISSING"])
        exc = self.db.scalar(select(issues.c.id))
        api.resolve(exc, api.Resolution(note="Reviewed"), self.db, self.user)
        with self.assertRaises(HTTPException):
            api.resolve(exc, api.Resolution(note="Overwrite"), self.db, self.user)

    def test_revocation_and_replay_window(self):
        event = report(self.job, "R1", "started")
        with patch("connectors.hamilton.agent.time.time", return_value=1):
            old = self.request(json.dumps(event).encode())
        with self.assertRaises(HTTPException):
            asyncio.run(api.receive(old, self.db))
        new = api.configure(self.src["id"], "rotate", self.db, self.user)
        with self.assertRaises(HTTPException):
            self.push(event)
        self.push(event, new["secret"])
        api.configure(self.src["id"], "disable", self.db, self.user)
        with self.assertRaises(HTTPException):
            self.push(event, new["secret"])
        self.tick()
        self.assertEqual(self.db.scalar(select(inbox.c.status)), "review")

    def test_abort_and_late_completion(self):
        for kind in ("started", "aborted", "completed"):
            self.push(report(self.job, "R1", kind))
            self.tick()
        self.assertFalse(self.sent)
        self.assertEqual(self.db.scalar(select(jobs.c.status)), "aborted")

    def test_calibration_change(self):
        self.push(report(self.job, "R1", "started"))
        self.tick()
        self.db.scalar(
            select(Instrument).where(Instrument.instrument_id == "SIM")
        ).calibrated_on = lab_today()
        self.push(report(self.job, "R1", "completed"))
        self.tick()
        self.assertFalse(self.sent)

    def test_asgi(self):
        from app.auth import current_user
        from app.db import database_session
        from app.main import app

        async def http(path, body=None):
            method = "GET" if body is None else "POST"
            h = headers(self.src["secret"], self.src["id"], method, path, body or b"")
            scope = {
                "type": "http",
                "http_version": "1.1",
                "method": method,
                "path": path,
                "query_string": b"",
                "scheme": "http",
                "headers": [(k.lower().encode(), v.encode()) for k, v in h.items()],
            }
            received = []
            first = True

            async def read():
                nonlocal first
                if first:
                    first = False
                    return {"type": "http.request", "body": body or b""}
                await asyncio.Event().wait()

            async def send(message):
                received.append(message)

            await app(scope, read, send)
            return received[0]["status"], json.loads(
                b"".join(msg.get("body", b"") for msg in received)
            )

        with patch.dict(
            app.dependency_overrides,
            {database_session: lambda: self.db, current_user: lambda: self.user},
        ):
            self.assertEqual(
                asyncio.run(http("/api/inbound/v1/heartbeat", b""))[0], 200
            )
            self.assertEqual(asyncio.run(http("/api/batches", b"{}"))[0], 403)
            self.assertEqual(
                asyncio.run(
                    http(
                        "/api/inbound/v1/events",
                        json.dumps(report(self.job, "R1", "started")).encode(),
                    )
                )[0],
                202,
            )
            self.tick()
            code, data = asyncio.run(http("/api/instrument-runs"))
            self.assertEqual(code, 200)
            self.assertEqual(data["jobs"][0]["status"], "running")
            self.assertNotIn("salt", data["sources"][0])

    def test_plate_and_policy_mismatch(self):
        with self.assertRaises(HTTPException) as e:
            api.plan(
                self.bid,
                api.Plan(
                    source_id=self.src["id"],
                    protocol="Wrong",
                    source_plate="PL1",
                    destination_plate="PL2",
                    sample_ids=self.ids,
                ),
                self.db,
                self.user,
            )
        self.assertEqual(e.exception.status_code, 409)
        self.push({**report(self.job, "R1", "started"), "source_plate": "Wrong"})
        self.tick()
        self.assertEqual(self.db.scalar(select(inbox.c.status)), "review")

    def test_relay_survives_restart(self):
        from tempfile import TemporaryDirectory

        from connectors.hamilton import agent
        from simulators.hamilton import simulate

        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for folder in ("archive", "incoming", "rejected"):
                (root / folder).mkdir()
            manifest = root / "WL.json"
            manifest.write_text(
                json.dumps(jsonable_encoder({**self.job, "simulation_only": True}))
            )
            with (
                patch.object(
                    sys,
                    "argv",
                    [
                        "simulate",
                        str(manifest),
                        "--seconds",
                        "0",
                        "--csv",
                        "--duplicate",
                        "--fail",
                        "B03",
                        "F08",
                    ],
                ),
                patch("builtins.print"),
            ):
                simulate.main()
            local = agent.queue(root)
            agent.collect(local, root)
            with (
                patch.object(agent, "call", side_effect=OSError("Disconnected")),
                self.assertRaises(OSError),
            ):
                agent.deliver(local)
            local.close()
            local = agent.queue(root)
            self.addCleanup(local.close)
            with patch.object(
                agent,
                "call",
                side_effect=lambda route, body: self.push(json.loads(body)),
            ):
                agent.deliver(local)
            self.assertEqual(
                local.execute(
                    "select count(*) from events where state='accepted'"
                ).fetchone()[0],
                4,
            )
            self.tick()
            self.tick()
            self.assertFalse(worker.tick(self.db))
            self.assertEqual(len(self.sent), 94)

    def test_demo_workflow_and_contract(self):
        from app.integrations.inbound.contract import Event

        base = Path(__file__).resolve().parents[2]
        self.assertEqual(
            json.loads((base / "contracts/instrument-events/v1.json").read_text()),
            Event.model_json_schema(),
        )
        db = self.db
        for kind in ("started", "completed"):
            self.push(report(self.job, "SIM-1", kind, ["B03", "F08"]))
            self.tick()
        self.assertEqual(
            sum(e["data"]["current_step"] == "review" for e in self.sent), 94
        )
        self.assertEqual(
            sum(e["data"]["current_step"] == "investigation" for e in self.sent), 2
        )
        record = db.get(Sample, self.ids[14]).run.events[-1]
        self.assertEqual(record.instrument.instrument_id, "SIM")
        self.assertEqual(record.actor.name, "Integration · Simulator")
