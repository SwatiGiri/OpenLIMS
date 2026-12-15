import os
import unittest
from datetime import date
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from openpyxl import load_workbook

from app.sample_import import parse_sheet
from app.seed import DEMO_ADMIN_EMAIL, DEMO_LAB_EMAIL
from test_access import Client


class SheetTests(unittest.TestCase):
    def test_template_and_validation(self):
        template = Path(__file__).resolve().parents[2] / "frontend/public/sample-template.xlsx"
        book = load_workbook(template)
        sheet = book.active
        self.assertEqual(sheet["B7"].number_format, "@")
        self.assertEqual(len(sheet.data_validations.dataValidation), 2)
        for i, row in enumerate([
            ["0001", "Plasma", "96-well plate", date(2029, 2, 1)],
            ["ol-2", "Blood", "Tube", None],
            ["A", "bad", "tube", "2026-02-30"],
            ["=1+1", "Other", "Other", None],
            [123, "Tissue", "Tube", None],
        ], 7):
            for j, value in enumerate(row, 2):
                sheet.cell(i, j).value = value
        buffer = BytesIO()
        book.save(buffer)
        rows = parse_sheet(buffer.getvalue())
        self.assertEqual(len(rows), 5)
        self.assertEqual(rows[0].row, 7)
        self.assertEqual(rows[0].sample.accession, "0001")
        self.assertEqual(rows[0].sample.expires_on, date(2029, 2, 1))
        self.assertEqual(rows[0].sample.container_type, "96-well-plate")
        self.assertEqual(rows[1].sample.accession, "OL-2")
        self.assertEqual([len(row.errors) for row in rows], [0, 0, 2, 2, 1])
        with self.assertRaises(HTTPException):
            parse_sheet(b"invalid")


@unittest.skipUnless(os.getenv("OPENLIMS_TEST_URL"), "Use a disposable demo stack.")
class RegistrationTests(unittest.TestCase):
    def test_registration(self):
        url = os.environ["OPENLIMS_TEST_URL"]
        lab, admin = Client(url), Client(url)
        path = "/samples/import"
        check = path + "/validate"
        self.assertEqual(lab.login(DEMO_LAB_EMAIL)[0], 200)
        self.assertEqual(admin.login(DEMO_ADMIN_EMAIL)[0], 200)
        prefix = "UP-" + uuid4().hex[:8].upper()
        entries = [[f"{prefix}-{i}", "Tissue", "Tube", ""] for i in range(1000)]
        self.assertEqual(admin.request("POST", check, entries[:2])[0], 403)
        self.assertEqual(lab.request("POST", check, entries + entries[:1])[0], 422)
        status, duplicates = lab.request("POST", check, [entries[0], [entries[0][0].lower(), "", "", "bad"]])
        self.assertEqual(status, 200)
        self.assertTrue(all(row["errors"] for row in duplicates))
        status, rows = lab.request("POST", check, entries)
        self.assertEqual(status, 200)
        self.assertFalse(any(row["errors"] for row in rows))
        samples = [row["sample"] for row in rows]
        self.assertEqual(admin.request("POST", path, samples[:2])[0], 403)
        self.assertEqual(lab.request("POST", path, samples[:1])[0], 201)
        self.assertEqual(lab.request("POST", path, samples[:2])[0], 409)
        _, retry = lab.request("POST", check, entries[:2])
        self.assertTrue(retry[0]["errors"])
        self.assertFalse(retry[1]["errors"])
        samples[0]["accession"] += "-NEW"
        status, saved = lab.request("POST", path, samples)
        self.assertEqual(status, 201)
        self.assertEqual(len(saved), 1000)
        self.assertTrue(all(row["status"] == "unassigned" for row in saved))
        self.assertEqual(lab.request("GET", f"/samples/{saved[0]['id']}")[1]["received_by"]["name"], "Demo Lab User")
