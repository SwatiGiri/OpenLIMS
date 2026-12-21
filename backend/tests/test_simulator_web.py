import json
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from simulators.hamilton.web import Conflict, Simulator


class BrowserSimulator(unittest.TestCase):
    def setUp(self):
        self.job = {
            "id": 1,
            "status": "pending",
            "protocol": "Synthetic v1",
            "plates": {"source": "IN", "destination": "OUT"},
            "items": [
                {"id": i, "well": f"A{i:02}", "accession": f"SIM-{i}"}
                for i in range(1, 13)
            ],
        }
        self.events = []
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.sim = Simulator(self.db, self.api)
        self.drop = False

    def api(self, path, body=None):
        if path == "worklists":
            return [1] if self.job["status"] == "pending" else []
        if path == "heartbeat":
            return {"instrument_id": "TEST"}
        if path == "worklists/1":
            return self.job.copy()
        if path == "worklists/1/claim":
            self.assertEqual(self.job["status"], "pending")
            self.job["status"] = "claimed"
            return {}
        self.assertEqual(path, "events")
        self.events.append(json.loads(body))
        if self.drop and len(self.events) == 2:
            raise OSError("Simulated lost ACK")
        return {}

    def test_preview_and_submit(self):
        self.assertEqual(self.sim.listing()["pending"], [1])
        self.sim.detail(1)
        for invalid in [["A13"], ["A03", "A03"]]:
            with self.assertRaises(Conflict):
                self.sim.submit(1, {"mode": "completed", "failed": invalid})
        self.assertEqual(self.job["status"], "pending")
        self.sim.submit(1, {"mode": "completed", "failed": ["A03", "A08"]})
        self.assertEqual(
            [r["well"] for r in self.events[1]["results"] if r["status"] == "FAILED"],
            ["A03", "A08"],
        )
        with self.assertRaises(Conflict):
            self.sim.submit(1, {"mode": "completed", "failed": []})
        self.assertEqual(len(self.events), 2)

    def test_retry_reuses_event(self):
        self.drop = True
        with self.assertRaises(OSError):
            self.sim.submit(1, {"mode": "completed", "failed": []})
        restarted = Simulator(self.db, self.api)
        self.assertEqual(restarted.listing()["recent"], [1])
        self.assertEqual(restarted.deliver(1)["delivery"]["sent"], 2)
        self.assertEqual(self.events[1], self.events[2])

    def test_abort(self):
        self.sim.submit(1, {"mode": "aborted", "failed": []})
        self.assertEqual(self.events[1]["event_type"], "instrument.run.aborted")
        self.assertNotIn("results", self.events[1])
