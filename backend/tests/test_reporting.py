"""Run against an isolated, migrated demo stack."""

import os
import unittest
from datetime import UTC, datetime

from app.auth import DEMO_ADMIN_EMAIL, DEMO_LAB_EMAIL, DEMO_MANAGER_EMAIL
from test_access import Client


@unittest.skipUnless(
    os.getenv("OPENLIMS_TEST_URL"), "Requires a disposable demo stack."
)
class ReportTests(unittest.TestCase):
    def test_manager_reports_and_boundaries(self):
        client = Client(os.environ["OPENLIMS_TEST_URL"].rstrip("/"))
        self.assertEqual(client.request("GET", "/reports/audit")[0], 401)
        self.assertEqual(client.login(DEMO_LAB_EMAIL)[0], 200)
        self.assertEqual(client.request("GET", "/reports/audit")[0], 403)
        self.assertEqual(client.request("GET", "/reports/activity")[0], 403)
        self.assertEqual(client.login(DEMO_MANAGER_EMAIL)[1]["role"], "manager")
        for path in ("/samples", "/workflows", "/batches", "/reagents", "/instruments"):
            self.assertEqual(client.request("GET", path)[0], 200)
        for path in ("/admin/users", "/search?kind=user&q=test"):
            self.assertEqual(client.request("GET", path)[0], 403)
        for path in ("/samples", "/reagents", "/batches", "/admin/workflows"):
            self.assertEqual(client.request("POST", path, {})[0], 403)

        status, page = client.request("GET", "/reports/audit?q=OL-1002&limit=1")
        self.assertEqual(status, 200, page)
        self.assertTrue(page["has_more"])
        sample = page["items"][0]
        self.assertEqual(sample["action"], "Review → Completed")
        self.assertEqual(sample["workflow"], "Sample intake · v1")
        self.assertEqual(sample["actor"], "Demo Lab User")

        def utc_day(row):
            return (
                datetime.fromisoformat(row["occurred_at"])
                .astimezone(UTC)
                .date()
                .isoformat()
            )

        day = utc_day(sample)
        status, daily = client.request("GET", "/reports/audit?date=" + day)
        self.assertEqual(status, 200, daily)
        self.assertTrue(daily["items"])
        self.assertTrue(all(utc_day(row) == day for row in daily["items"]))
        _, details = client.request("GET", f"/samples/{sample['sample_id']}")
        _, rows = client.request("GET", "/samples")
        row = next(r for r in rows if r["id"] == sample["sample_id"])
        self.assertEqual(row["completed_at"], details["completed_at"])
        self.assertEqual(details["completed_at"], sample["occurred_at"])
        self.assertTrue(
            all(not r["completed_at"] for r in rows if r["status"] != "completed")
        )
        _, older = client.request("GET", "/reports/audit?q=OL-1002&offset=1")
        self.assertEqual([item["revision"] for item in older["items"]], [2, 1, 0])

        self.assertEqual(client.login(DEMO_ADMIN_EMAIL)[0], 200)
        self.assertEqual(client.request("GET", "/reports/audit")[0], 200)
        status, days = client.request("GET", "/reports/activity?days=7")
        self.assertEqual(status, 200, days)
        self.assertEqual(len(days), 7)
        self.assertGreaterEqual(sum(d["received"] for d in days), 4)
        self.assertGreaterEqual(sum(d["assigned"] for d in days), 3)
        self.assertGreaterEqual(sum(d["transitions"] for d in days), 3)
        for path in (
            "audit?date=invalid",
            "activity?days=31",
            "audit?offset=-1",
            "audit?limit=101",
        ):
            self.assertEqual(client.request("GET", "/reports/" + path)[0], 422)
