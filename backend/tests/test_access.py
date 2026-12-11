"""Exercise the permissions against a disposable local OpenLIMS demo stack."""

import json
import os
import unittest
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4

from app.seed import DEMO_ADMIN_EMAIL, DEMO_LAB_EMAIL, DEMO_PASSWORD


class Client:
    def __init__(self, origin):
        self.origin = origin
        self.cookies = CookieJar()
        self.opener = build_opener(HTTPCookieProcessor(self.cookies))

    def request(self, method, path, body=None, origin=None):
        data = json.dumps(body).encode() if body is not None else None
        request = Request(
            self.origin + "/api" + path,
            data=data,
            method=method,
            headers={
                "Content-Type": "application/json",
                "Origin": self.origin if origin is None else origin,
            },
        )
        try:
            response = self.opener.open(request, timeout=10)
        except HTTPError as error:
            response = error

        with response:
            content = response.read()
            return response.status, json.loads(content) if content else None

    def login(self, email, password=DEMO_PASSWORD):
        return self.request(
            "POST", "/auth/login", {"email": email, "password": password}
        )


@unittest.skipUnless(
    os.getenv("OPENLIMS_TEST_URL"), "Set OPENLIMS_TEST_URL to a disposable demo stack."
)
class AccessTests(unittest.TestCase):
    def setUp(self):
        origin = os.environ["OPENLIMS_TEST_URL"].rstrip("/")
        self.anonymous = Client(origin)
        self.lab = Client(origin)
        self.admin = Client(origin)
        self.assertEqual(self.lab.login(DEMO_LAB_EMAIL)[0], 200)
        self.assertEqual(self.admin.login(DEMO_ADMIN_EMAIL)[0], 200)

    def test_roles_are_checked_by_api(self):
        self.assertEqual(self.anonymous.request("GET", "/samples")[0], 401)
        self.assertEqual(self.lab.request("GET", "/admin/users")[0], 403)
        self.assertEqual(self.lab.request("POST", "/admin/users", {})[0], 403)
        self.assertEqual(self.admin.request("GET", "/samples")[0], 200)

        sample = {
            "accession": "ACL-" + uuid4().hex[:10],
            "sample_type": "other",
            "container_type": "tube",
        }
        self.assertEqual(self.admin.request("POST", "/samples", sample)[0], 403)
        self.assertEqual(
            self.lab.request(
                "POST", "/samples", sample, origin="http://untrusted.example"
            )[0],
            403,
        )
        status, registered = self.lab.request("POST", "/samples", sample)
        self.assertEqual(status, 201)
        path = f"/samples/{registered['id']}"
        self.assertEqual(registered["received_by"]["name"], "Demo Lab User")
        status, workflows = self.lab.request("GET", "/workflows")
        self.assertEqual(status, 200)
        assignment = {"workflow_id": workflows[0]["id"]}
        self.assertEqual(
            self.admin.request("POST", path + "/workflow", assignment)[0], 403
        )
        self.assertEqual(
            self.lab.request("POST", path + "/workflow", assignment)[0], 201
        )
        transition = {"revision": 1, "to_step": "review"}
        self.assertEqual(
            self.admin.request("POST", path + "/transitions", transition)[0], 403
        )
        status, updated = self.lab.request("POST", path + "/transitions", transition)
        self.assertEqual(status, 200)
        self.assertEqual(updated["run"]["events"][-1]["actor"]["name"], "Demo Lab User")

    def test_role_changes_apply_to_existing_sessions(self):
        account = {
            "name": "Access test user",
            "email": uuid4().hex + "@openlims.example",
            "password": DEMO_PASSWORD,
            "role": "lab_user",
        }
        self.assertEqual(
            self.admin.request(
                "POST", "/admin/users", {**account, "role": "lab_manager"}
            )[0],
            422,
        )
        status, created = self.admin.request("POST", "/admin/users", account)
        self.assertEqual(status, 201)
        self.assertNotIn("password_hash", created)
        self.assertEqual(self.admin.request("POST", "/admin/users", account)[0], 409)

        new_user = Client(self.admin.origin)
        self.assertEqual(new_user.login(account["email"])[0], 200)
        self.assertEqual(new_user.request("GET", "/admin/users")[0], 403)
        sample = {
            "accession": "ACL-" + uuid4().hex[:10],
            "sample_type": "other",
            "container_type": "tube",
        }
        status, registered = new_user.request("POST", "/samples", sample)
        self.assertEqual(status, 201)
        self.assertEqual(registered["received_by"]["name"], account["name"])

        path = f"/admin/users/{created['id']}"
        self.assertEqual(self.admin.request("PATCH", path, {"role": "admin"})[0], 200)
        self.assertEqual(new_user.request("GET", "/admin/users")[0], 200)
        self.assertEqual(new_user.request("POST", "/samples", sample)[0], 403)
        self.assertEqual(new_user.request("PATCH", path, {"role": "lab_user"})[0], 409)
        self.assertEqual(
            self.admin.request("PATCH", path, {"role": "lab_user"})[0], 200
        )
        self.assertEqual(new_user.request("GET", "/admin/users")[0], 403)

    def test_logout_revokes_session(self):
        replay = Client(self.lab.origin)
        for cookie in self.lab.cookies:
            replay.cookies.set_cookie(cookie)
        self.assertEqual(replay.request("GET", "/auth/me")[0], 200)
        self.assertEqual(self.lab.request("POST", "/auth/logout", {})[0], 204)
        self.assertEqual(replay.request("GET", "/auth/me")[0], 401)
        self.assertEqual(self.lab.login(DEMO_LAB_EMAIL, "incorrect")[0], 401)
