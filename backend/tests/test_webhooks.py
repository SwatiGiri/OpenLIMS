"""Unit contracts plus PostgreSQL checks in the isolated CI stack."""

import base64
import hmac
import json
import os
import unittest
from types import SimpleNamespace as NS
from unittest.mock import Mock, patch
from uuid import uuid4

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from test_access import Client

from app.db import engine
from app.integrations import events, security, worker
from app.integrations.api import Create
from app.seed import DEMO_ADMIN_EMAIL, DEMO_LAB_EMAIL


class Contracts(unittest.TestCase):
    def test_reject_unsafe_config(self):
        for url in (
            "http://example.org",
            "https://localhost",
            "https://169.254.169.254",
            "https://example.org?secret=value",
            "https://user:secret@example.org",
            "https://example.org:8443",
            "https://example.org/#x",
        ):
            with self.subTest(url=url), self.assertRaises(ValueError):
                Create(name="Test", events=["batch.created"], url=url)
        for kinds in (["bad"], ["batch.created"] * 2, []):
            with self.assertRaises(ValueError):
                Create(name="Test", events=kinds, url="https://example.org")

    def test_dns_checks_all_answers(self):
        for ip in (
            "127.0.0.1",
            "169.254.169.254",
            "10.1.1.1",
            "192.168.1.1",
            "224.1.1.1",
        ):
            with (
                patch(
                    "socket.getaddrinfo",
                    return_value=[(("8.8.8.8", 443),), ((ip, 443),)],
                ),
                self.assertRaises(security.UnsafeDestination),
            ):
                security.resolve("example.org")

    @patch.dict(os.environ, {"OPENLIMS_WEBHOOK_KEY": "x" * 40})
    def test_rotation_and_wire_signature(self):
        salts = [uuid4(), uuid4()]
        payload = events.event("webhook.test", "test", {"synthetic": True})
        body, headers = security.signed_request(payload, salts)
        self.assertEqual(json.loads(body), payload)
        self.assertEqual(headers["webhook-id"], payload["id"])
        signatures = headers["webhook-signature"].split()
        self.assertEqual(len(set(signatures)), 2)
        for salt, signature in zip(salts, signatures, strict=True):
            key = base64.b64decode(security.encoded_secret(salt).removeprefix("whsec_"))
            message = (
                payload["id"].encode()
                + b"."
                + headers["webhook-timestamp"].encode()
                + b"."
                + body
            )
            self.assertEqual(
                signature,
                "v1," + base64.b64encode(hmac.digest(key, message, "sha256")).decode(),
            )

    def test_retry_policy(self):
        for code in (200, 202, 204):
            self.assertEqual(worker.outcome(code, 8, 8), ("delivered", None))
        for code in (301, 400, 401, 403, 404, 422):
            self.assertEqual(worker.outcome(code, 1, 8), ("dead_letter", None))
        for code in (None, 408, 429, 500, 503):
            self.assertEqual(worker.outcome(code, 1, 8, "120"), ("retrying", 120))
            self.assertEqual(worker.outcome(code, 8, 8), ("dead_letter", None))
        self.assertEqual(
            worker.outcome(None, 1, 8, blocked=True), ("dead_letter", None)
        )

    def test_bulk_snapshots(self):
        session = Mock()
        samples = [
            NS(
                id=i,
                accession=f"TEST-{i}",
                sample_type="blood",
                container_type="tube",
                received_at=None,
            )
            for i in range(1000)
        ]
        events.publish(session, *(events.registration(s) for s in samples))
        session.execute.assert_called_once()
        session.commit.assert_not_called()
        snapshots = json.loads(session.execute.call_args.args[1]["events"])
        self.assertEqual(len({e["id"] for e in snapshots}), 1000)

    def test_batch_snapshot(self):
        session = Mock()
        batch = NS(id=21, name="B1", step="review", sample_ids=[1, 4], created_at=None)
        events.batch_created(session, batch, NS(id=2, code="test", version=3))
        payload = json.loads(session.execute.call_args.args[1]["events"])[0]
        self.assertEqual(payload["type"], "batch.created")
        self.assertEqual(payload["data"]["sample_ids"], [1, 4])
        self.assertEqual(payload["data"]["workflow_version"], 3)

    @patch.dict(os.environ, {"OPENLIMS_WEBHOOK_KEY": "x" * 40})
    def test_transport_pins_address_and_does_not_follow_redirects(self):
        with (
            patch.object(security, "resolve", return_value=("8.8.8.8", 443)),
            patch("socket.socket") as socket,
            patch("ssl.create_default_context") as context,
            patch("http.client.HTTPSConnection") as conn,
        ):
            response = conn.return_value.getresponse.return_value
            response.status = 302
            response.getheader.return_value = None
            result = security.send(
                "https://example.org/test", {"id": "test"}, [uuid4()]
            )
            self.assertEqual(result, (302, None))
            raw = socket.return_value.__enter__.return_value
            raw.connect.assert_called_once_with(("8.8.8.8", 443))
            context.return_value.wrap_socket.assert_called_once_with(
                raw, server_hostname="example.org"
            )
            conn.return_value.request.assert_called_once()
            self.assertEqual(
                conn.return_value.request.call_args.args[:2], ("POST", "/test")
            )

    def test_terminal_event_and_privacy(self):
        for status in ("failed", "completed"):
            session = Mock()
            workflow = NS(
                version=1, code="INTAKE", step_details={"final": {"status": status}}
            )
            change = NS(from_step="review", occurred_at=None, note="private reason")
            run = NS(
                id=2,
                workflow=workflow,
                workflow_id=5,
                current_step="final",
                revision=3,
                events=[change],
            )
            sample = NS(
                id=1, accession="A", sample_type="blood", container_type="tube", run=run
            )
            events.progress(session, sample)
            encoded = session.execute.call_args.args[1]["events"]
            self.assertNotIn(change.note, encoded)
            snapshots = json.loads(encoded)
            self.assertEqual(
                [e["type"] for e in snapshots],
                ["sample.step_changed", "sample." + status],
            )
            self.assertEqual(snapshots[1]["data"]["revision"], 3)

    def test_definition_and_availability(self):
        session = Mock()
        session.scalar.side_effect = [1, 2, 3]
        workflow = NS(
            id=1,
            code="INTAKE",
            name="Intake",
            initial_step="start",
            active=True,
            version=1,
        )
        events.definition(session, workflow)
        workflow.version = 2
        events.definition(session, workflow)
        workflow.active = False
        events.definition(session, workflow, True)
        self.assertEqual(
            [
                json.loads(call.args[1]["events"])[0]["type"]
                for call in session.execute.call_args_list
            ],
            [
                "workflow.published",
                "workflow.version_published",
                "workflow.deactivated",
            ],
        )


@unittest.skipUnless(
    os.getenv("OPENLIMS_TEST_URL") and os.getenv("OPENLIMS_WEBHOOK_CI"),
    "Isolated database without a live worker required.",
)
class Integration(unittest.TestCase):
    def test_delivery(self):
        delivery_engine = create_engine(
            engine.url.set(
                username="openlims_delivery",
                password=os.environ["WEBHOOK_WORKER_PASSWORD"],
            )
        )
        self.addCleanup(delivery_engine.dispose)
        self.enterContext(patch.object(worker, "engine", delivery_engine))
        url = os.environ["OPENLIMS_TEST_URL"]
        admin, lab = Client(url), Client(url)
        self.assertEqual(admin.login(DEMO_ADMIN_EMAIL)[0], 200)
        self.assertEqual(lab.login(DEMO_LAB_EMAIL)[0], 200)
        self.assertEqual(lab.request("GET", "/webhooks")[0], 403)

        def call(method, path="", body=None, expected=200):
            status, data = admin.request(method, "/webhooks" + path, body)
            self.assertEqual(status, expected, data)
            return data

        uid = uuid4().hex
        settings = {
            "name": uid,
            "url": f"https://example.org/{uid}",
            "events": ["sample.registered"],
            "sample_type": "blood",
        }
        created = call("POST", "", settings, 201)
        endpoint = "/" + created["id"]
        self.assertNotIn("secret", call("GET", endpoint))
        self.assertNotEqual(
            call("POST", endpoint + "/rotate-secret")["secret"], created["secret"]
        )

        self.assertFalse(call("GET", endpoint)["active"])
        call("POST", endpoint + "/enable", expected=409)
        call("POST", endpoint + "/test", expected=202)
        with patch.object(worker, "send", return_value=(204, None)):
            self.assertTrue(worker.process_one())
        call("POST", endpoint + "/enable")
        edit = {key: value for key, value in settings.items() if key != "url"}
        edit["revision"] = call("GET", endpoint)["revision"]
        call("PATCH", endpoint, edit)
        call("PATCH", endpoint, edit, expected=409)

        def queue():
            return call("GET", "/deliveries?endpoint=" + created["id"])

        sample = {
            "accession": uid.upper(),
            "sample_type": "blood",
            "container_type": "tube",
        }
        self.assertEqual(lab.request("POST", "/samples", sample)[0], 201)
        self.assertEqual(
            lab.request(
                "POST", "/samples/import", [sample, dict(sample, accession="X" + uid)]
            )[0],
            409,
        )
        self.assertEqual(
            lab.request(
                "POST",
                "/samples",
                dict(sample, accession="Y" + uid, sample_type="other"),
            )[0],
            201,
        )
        self.assertEqual(len(queue()), 2)
        delivery = "/deliveries/" + str(queue()[0]["id"])
        snapshot = call("GET", delivery)["payload"]
        with patch.object(worker, "send", return_value=(503, None)):
            self.assertTrue(worker.process_one())
        self.assertEqual(queue()[0]["status"], "retrying")
        call("POST", delivery + "/retry", expected=202)
        with patch.object(worker, "send", return_value=(401, None)):
            self.assertTrue(worker.process_one())
        self.assertEqual(queue()[0]["status"], "dead_letter")
        call("POST", delivery + "/retry", expected=202)
        with patch.object(worker, "send", return_value=(204, None)) as send:
            self.assertTrue(worker.process_one())
            self.assertEqual(send.call_args.args[1], snapshot)
        detail = call("GET", delivery)
        self.assertEqual(detail["status"], "delivered")
        self.assertEqual(len(detail["history"]), 3)
        call("POST", endpoint + "/test", expected=202)
        claim = worker.claim()
        with Session(engine) as session, session.begin():
            session.execute(
                text(
                    "UPDATE webhook_deliveries SET next_at=now()-interval '1 minute',attempts=8 WHERE id=:id"
                ),
                {"id": claim["id"]},
            )
        with patch.object(worker, "send") as send:
            worker.process_one()
            send.assert_not_called()
        self.assertEqual(queue()[0]["status"], "dead_letter")
        call("POST", endpoint + "/disable")
        self.assertFalse(worker.process_one())
        call("POST", endpoint + "/enable")
        call("POST", endpoint + "/test", expected=202)
        with patch.object(worker, "send", return_value=(200, None)):
            self.assertTrue(worker.process_one())
        self.assertEqual(queue()[0]["event_type"], "webhook.test")
        call("POST", endpoint + "/disable")

    def test_rollback(self):
        event = events.event("batch.created", "batches/test", {})
        with Session(engine) as session:
            events.publish(session, event)
            session.rollback()
            self.assertIsNone(
                session.scalar(
                    text("SELECT id FROM integration_events WHERE id=:id"),
                    {"id": event["id"]},
                )
            )
