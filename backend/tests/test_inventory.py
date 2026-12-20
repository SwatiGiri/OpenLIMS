"""Exercise inventory and workflow requirements against a disposable demo stack."""

import os
import unittest
from datetime import timedelta
from uuid import uuid4

from app.db import engine
from app.inventory import lab_today
from app.models import Workflow
from app.seed import DEMO_ADMIN_EMAIL, DEMO_LAB_EMAIL, SAMPLE_INTAKE
from sqlalchemy.orm import Session
from test_access import Client


@unittest.skipUnless(
    os.getenv("OPENLIMS_TEST_URL"), "Set OPENLIMS_TEST_URL to a disposable demo stack."
)
class InventoryTests(unittest.TestCase):
    def setUp(self):
        origin = os.environ["OPENLIMS_TEST_URL"].rstrip("/")
        self.lab = Client(origin)
        self.admin = Client(origin)
        self.assertEqual(self.lab.login(DEMO_LAB_EMAIL)[0], 200)
        self.assertEqual(self.admin.login(DEMO_ADMIN_EMAIL)[0], 200)
        self.tag = uuid4().hex[:10]
        self.today = lab_today()
        self.reagent = {
            "name": "Test reagent",
            "reagent_type": "Buffer " + self.tag,
            "lot_number": "TEST-" + self.tag,
            "expires_on": self.day(0),
        }
        self.instrument = {
            "instrument_id": "TEST-" + self.tag,
            "instrument_type": "Reader " + self.tag,
            "calibrated_on": self.day(-10),
            "calibration_expires_on": self.day(0),
        }

    def day(self, offset):
        return (self.today + timedelta(days=offset)).isoformat()

    def request(self, method, path, body=None, *, status=200, client=None):
        response_status, result = (client or self.lab).request(method, path, body)
        self.assertEqual(response_status, status, result)
        return result

    def test_registration_and_active_type_filters(self):
        self.request("GET", "/reagents", status=401, client=Client(self.lab.origin))
        self.request("GET", "/instruments", client=self.admin)
        self.request("POST", "/reagents", self.reagent, status=403, client=self.admin)
        self.request(
            "POST", "/reagents", {**self.reagent, "expires_on": ""}, status=422
        )
        self.request(
            "POST", "/reagents", {**self.reagent, "reagent_type": " "}, status=422
        )

        first_lot = self.request("POST", "/reagents", self.reagent, status=201)
        second_lot = self.request(
            "POST",
            "/reagents",
            {**self.reagent, "lot_number": self.tag + "-2", "expires_on": self.day(1)},
            status=201,
        )
        expired_lot = self.request(
            "POST",
            "/reagents",
            {**self.reagent, "lot_number": self.tag + "-3", "expires_on": self.day(-1)},
            status=201,
        )
        self.assertFalse(expired_lot["active"])
        self.request(
            "POST",
            "/reagents",
            {
                **self.reagent,
                "lot_number": " " + first_lot["lot_number"].lower(),
                "reagent_type": "Other",
            },
            status=409,
        )
        matches = self.request(
            "GET",
            "/reagents?active_only=true&reagent_type=BUFFER%20" + self.tag.upper(),
        )
        self.assertEqual(
            [lot["id"] for lot in matches], [first_lot["id"], second_lot["id"]]
        )

        self.request(
            "POST",
            "/instruments",
            {**self.instrument, "calibration_expires_on": self.day(-11)},
            status=422,
        )
        self.request(
            "POST",
            "/instruments",
            {
                **self.instrument,
                "calibrated_on": self.day(1),
                "calibration_expires_on": self.day(2),
            },
            status=422,
        )
        active = self.request("POST", "/instruments", self.instrument, status=201)
        inactive = self.request(
            "POST",
            "/instruments",
            {
                **self.instrument,
                "instrument_id": self.tag + "-2",
                "calibration_expires_on": self.day(-1),
            },
            status=201,
        )
        self.assertFalse(inactive["active"])
        self.request(
            "POST",
            "/instruments",
            {**self.instrument, "instrument_id": active["instrument_id"].lower()},
            status=409,
        )
        matches = self.request(
            "GET",
            "/instruments?active_only=true&instrument_type=READER%20"
            + self.tag.upper(),
        )
        self.assertEqual([instrument["id"] for instrument in matches], [active["id"]])

    def test_workflow_requirements_and_calibration_history(self):
        with Session(engine) as session, session.begin():
            workflow = Workflow(
                **{
                    **SAMPLE_INTAKE,
                    "code": "test-inventory-" + self.tag,
                    "name": "Test inventory " + self.tag,
                }
            )
            session.add(workflow)
            session.flush()
            old_id = workflow.id

        legacy = self.assigned_sample(old_id, "OLD")
        publish = f"/workflows/{old_id}/versions"
        requirements = {
            "reagent_type": self.reagent["reagent_type"],
            "instrument_type": self.instrument["instrument_type"],
        }
        config = {"steps": {"intake": requirements}}
        self.request("POST", publish, config, status=403)
        self.request(
            "POST",
            publish,
            {"steps": {"complete": requirements}},
            status=422,
            client=self.admin,
        )
        workflow = self.request("POST", publish, config, status=201, client=self.admin)
        self.assertEqual(workflow["version"], 2)
        self.request("POST", publish, config, status=409, client=self.admin)

        lot = self.request("POST", "/reagents", self.reagent, status=201)
        wrong_lot = self.request(
            "POST",
            "/reagents",
            {
                **self.reagent,
                "lot_number": self.tag + "-wrong",
                "reagent_type": "Other",
            },
            status=201,
        )
        expired_lot = self.request(
            "POST",
            "/reagents",
            {
                **self.reagent,
                "lot_number": self.tag + "-expired",
                "expires_on": self.day(-1),
            },
            status=201,
        )
        instrument = self.request("POST", "/instruments", self.instrument, status=201)
        inactive_instrument = self.request(
            "POST",
            "/instruments",
            {
                **self.instrument,
                "instrument_id": self.tag + "-expired",
                "calibration_expires_on": self.day(-1),
            },
            status=201,
        )
        wrong_instrument = self.request(
            "POST",
            "/instruments",
            {
                **self.instrument,
                "instrument_id": self.tag + "-wrong",
                "instrument_type": "Other",
            },
            status=201,
        )

        self.request(
            "POST", legacy + "/transitions", {"revision": 1, "to_step": "review"}
        )

        sample = self.assigned_sample(workflow["id"], "PASS")
        transition = sample + "/transitions"
        move = {"revision": 1, "to_step": "review"}
        self.request("POST", transition, move, status=422)
        self.request(
            "POST", transition, {**move, "reagent_lot_id": lot["id"]}, status=422
        )
        for invalid in (wrong_lot, expired_lot):
            self.request(
                "POST",
                transition,
                {
                    **move,
                    "reagent_lot_id": invalid["id"],
                    "instrument_id": instrument["id"],
                },
                status=422,
            )
        for invalid in (wrong_instrument, inactive_instrument):
            self.request(
                "POST",
                transition,
                {**move, "reagent_lot_id": lot["id"], "instrument_id": invalid["id"]},
                status=422,
            )
        self.assertEqual(self.request("GET", sample)["run"]["revision"], 1)

        selected = {
            **move,
            "reagent_lot_id": lot["id"],
            "instrument_id": instrument["id"],
        }
        result = self.request("POST", transition, selected)
        self.request("POST", transition, selected, status=409)
        event = result["run"]["events"][-1]
        self.assertEqual(event["instrument_id"], instrument["id"])
        self.assertEqual(event["reagent_lot_id"], lot["id"])
        self.assertEqual(event["reagent_lot"]["lot_number"], lot["lot_number"])
        self.assertEqual(
            event["instrument"]["instrument_id"], instrument["instrument_id"]
        )
        self.assertEqual(event["instrument_calibrated_on"], self.day(-10))
        self.assertEqual(event["instrument_calibration_expires_on"], self.day(0))

        update = {"calibrated_on": self.day(0), "calibration_expires_on": self.day(30)}
        calibration_path = f"/instruments/{inactive_instrument['id']}/calibration"
        self.request("PATCH", calibration_path, update, status=403, client=self.admin)
        self.assertTrue(self.request("PATCH", calibration_path, update)["active"])
        self.request("PATCH", f"/instruments/{instrument['id']}/calibration", update)
        self.assertEqual(self.request("GET", sample)["run"]["events"][-1], event)
        self.request(
            "POST",
            transition,
            {"revision": 2, "to_step": "complete", "instrument_id": instrument["id"]},
            status=422,
        )
        self.request("POST", transition, {"revision": 2, "to_step": "complete"})

        failed = self.assigned_sample(workflow["id"], "FAIL")
        self.request(
            "POST",
            failed + "/transitions",
            {"revision": 1, "to_step": "failed"},
            status=422,
        )
        result = self.request(
            "POST",
            failed + "/transitions",
            {"revision": 1, "to_step": "failed", "note": "Inventory unavailable"},
        )
        self.assertEqual(result["status"], "failed")
        self.assertIsNone(result["run"]["events"][-1]["reagent_lot"])

    def assigned_sample(self, workflow_id, suffix):
        sample = self.request(
            "POST",
            "/samples",
            {
                "accession": f"INV-{self.tag}-{suffix}",
                "sample_type": "other",
                "container_type": "tube",
            },
            status=201,
        )
        path = f"/samples/{sample['id']}"
        self.request(
            "POST", path + "/workflow", {"workflow_id": workflow_id}, status=201
        )
        return path
