"""Search API checks against a disposable, migrated demo stack."""

import os
import unittest
from urllib.parse import urlencode
from uuid import uuid4

from test_access import Client

from app.seed import DEMO_ADMIN_EMAIL, DEMO_LAB_EMAIL


@unittest.skipUnless(
    os.getenv("OPENLIMS_TEST_URL"), "Requires a disposable demo stack."
)
class SearchTests(unittest.TestCase):
    def setUp(self):
        self.url = os.environ["OPENLIMS_TEST_URL"].rstrip("/")
        self.lab = Client(self.url)
        self.assertEqual(self.lab.login(DEMO_LAB_EMAIL)[0], 200)

    def search(self, q, client=None, **params):
        path = "/search?" + urlencode(dict(q=q, **params))
        status, result = (client or self.lab).request("GET", path)
        self.assertEqual(status, 200, result)
        return result

    def test_account_scope_and_validation(self):
        self.assertEqual(Client(self.url).request("GET", "/search?q=admin")[0], 401)
        self.assertEqual(self.lab.request("GET", "/search?q=admin&kind=user")[0], 403)
        self.assertEqual(self.search(DEMO_ADMIN_EMAIL)["items"], [])
        admin = Client(self.url)
        self.assertEqual(admin.login(DEMO_ADMIN_EMAIL)[0], 200)
        item = self.search(DEMO_ADMIN_EMAIL.upper(), admin)["items"][0]
        self.assertEqual(item["kind"], "user")
        self.assertEqual(item["detail"], DEMO_ADMIN_EMAIL)
        self.assertEqual(set(item), {"kind", "id", "title", "detail"})
        self.assertEqual(self.search("  ")["items"], [])
        for params in ("limit=101", "offset=-1", "kind=unknown", "limit=0"):
            self.assertEqual(self.lab.request("GET", "/search?q=x&" + params)[0], 422)

    def test_matching_and_live_step_updates(self):
        tag = "S-" + uuid4().hex[:12].upper()
        status, sample = self.lab.request(
            "POST",
            "/samples",
            {
                "accession": tag,
                "sample_type": "blood",
                "container_type": "96-well-plate",
            },
        )
        self.assertEqual(status, 201)
        terms = f"blood {tag.lower()} plate"
        self.assertEqual(
            self.search(terms + " unassigned")["items"][0]["id"], sample["id"]
        )
        workflows = self.search("sample-intake review v1", kind="workflow")["items"]
        workflow = next(
            w for w in workflows if w["detail"].startswith("sample-intake · v1")
        )
        status, _ = self.lab.request(
            "POST",
            f"/samples/{sample['id']}/workflow",
            {
                "workflow_id": workflow["id"],
            },
        )
        self.assertEqual(status, 201)
        self.assertFalse(self.search(terms + " unassigned")["items"])
        self.assertEqual(
            self.search(terms + " intake in progress")["items"][0]["title"], tag
        )
        status, _ = self.lab.request(
            "POST",
            f"/samples/{sample['id']}/transitions",
            {
                "revision": 1,
                "to_step": "review",
            },
        )
        self.assertEqual(status, 200)
        self.assertFalse(self.search(tag + " intake")["items"])
        self.assertIn(
            sample["id"],
            [
                row["id"]
                for row in self.search("review", kind="sample", limit=100)["items"]
            ],
        )

    def test_literal_substrings_ranking_and_pagination(self):
        tag = uuid4().hex[:10].upper()
        for number in ("A-" + tag, tag + "-X", tag):
            status, _ = self.lab.request(
                "POST",
                "/reagents",
                {
                    "name": "Buffer " + tag + "%_!",
                    "reagent_type": "Wash",
                    "lot_number": number,
                    "expires_on": "2030-01-01",
                },
            )
            self.assertEqual(status, 201)
        first = self.search(tag, limit=2)
        self.assertTrue(first["has_more"])
        self.assertEqual(
            [row["detail"] for row in first["items"]],
            [f"Lot {tag} · Wash", f"Lot {tag}-X · Wash"],
        )
        last = self.search(tag, offset=2, limit=2)
        self.assertFalse(last["has_more"])
        self.assertEqual(last["items"][0]["detail"], f"Lot A-{tag} · Wash")
        self.assertEqual(len(self.search(tag + "%_!")["items"]), 3)
        self.assertFalse(self.search(tag + "_X")["items"])
        self.assertFalse(self.search(tag, kind="instrument")["items"])
