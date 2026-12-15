"""Batch membership and progress against a disposable demo stack."""

import os
import unittest
from uuid import uuid4

from app.seed import DEMO_ADMIN_EMAIL, DEMO_LAB_EMAIL
from test_access import Client


@unittest.skipUnless(os.getenv("OPENLIMS_TEST_URL"), "Requires a disposable demo stack.")
class BatchTests(unittest.TestCase):
    def test_batch_tracks_members_across_steps(self):
        url = os.environ["OPENLIMS_TEST_URL"].rstrip("/")
        lab, admin = Client(url), Client(url)
        self.assertEqual(lab.request("GET", "/batches")[0], 401)
        self.assertEqual(lab.login(DEMO_LAB_EMAIL)[0], 200)
        self.assertEqual(admin.login(DEMO_ADMIN_EMAIL)[0], 200)
        workflows = lab.request("GET", "/workflows")[1]
        workflow = next(w for w in workflows if w["code"] == "sample-intake" and w["version"] == 1)
        ids = []
        for _ in range(3):
            status, sample = lab.request("POST", "/samples", {
                "accession": "B-" + uuid4().hex[:10],
                "sample_type": "other",
                "container_type": "tube",
            })
            self.assertEqual(status, 201)
            ids.append(sample["id"])
        body = dict(name=uuid4().hex, workflow_id=workflow["id"], step="intake", sample_ids=ids)
        self.assertEqual(admin.request("POST", "/batches", body)[0], 403)
        self.assertEqual(lab.request("POST", "/batches", body)[0], 409)
        for sample_id in ids:
            status, sample = lab.request("POST", f"/samples/{sample_id}/workflow", {
                "workflow_id": workflow["id"],
            })
            self.assertEqual(status, 201)
        for invalid in ([ids[0]], [ids[0], ids[0]]):
            self.assertEqual(lab.request("POST", "/batches", dict(body, sample_ids=invalid))[0], 422)
        status, batch = lab.request("POST", "/batches", body)
        self.assertEqual(status, 201)
        self.assertEqual(batch["sample_ids"], ids)
        self.assertEqual(lab.request("POST", "/batches", body)[0], 409)
        for sample_id in ids[:2]:
            status, moved = lab.request("POST", f"/samples/{sample_id}/transitions", {
                "revision": 1, "to_step": "review",
            })
            self.assertEqual(status, 200)
            self.assertEqual(moved["current_step"], "review")
        body["name"] = uuid4().hex
        self.assertEqual(lab.request("POST", "/batches", body)[0], 409)
        body.update(step="review", sample_ids=ids[:2])
        self.assertEqual(lab.request("POST", "/batches", body)[0], 201)
        self.assertIn(batch, admin.request("GET", "/batches")[1])
        steps = {s["id"]: s["current_step"] for s in lab.request("GET", "/samples")[1]}
        self.assertEqual([steps[i] for i in ids], ["review", "review", "intake"])
