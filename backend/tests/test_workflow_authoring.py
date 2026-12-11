import copy
import io
import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from app.seed import DEMO_ADMIN_EMAIL, DEMO_LAB_EMAIL
from app.workflow_authoring import WorkflowSource, generate_source
from fastapi import HTTPException
from pydantic import ValidationError
from test_access import Client


def make_state(state_id, status, *destinations):
    return {
        "id": state_id,
        "label": state_id.title(),
        "status": status,
        "next": list(destinations),
        "reagent_type": None,
        "instrument_type": None,
    }


def workflow_source():
    return {
        "code": "authoring-" + uuid4().hex,
        "name": "Workflow authoring test",
        "description": "Review sample records and send corrections back for another review.",
        "initial_step": "review",
        "states": [
            make_state("review", "in-progress", "correct", "approved", "rejected"),
            make_state("correct", "in-progress", "review"),
            make_state("approved", "completed"),
            make_state("rejected", "failed"),
        ],
    }


class SourceTests(unittest.TestCase):
    def test_workflow_graph_rejects_invalid_or_unusable_states(self):
        self.assertEqual(
            WorkflowSource.model_validate(workflow_source()).initial_step, "review"
        )
        cases = [
            (make_state("review", "completed"), "unique"),
            (
                make_state("correct", "in-progress", "correct"),
                "path to a terminal state",
            ),
            (make_state("correct", "in-progress", "missing"), "unknown state"),
            (make_state("correct", "in-progress"), "outgoing transition"),
            (
                make_state("correct", "in-progress", "review", "review"),
                "duplicate transitions",
            ),
            (make_state("rejected", "failed", "review"), "Terminal state"),
            (make_state("archived", "completed"), "unreachable"),
        ]
        for state, message in cases:
            with self.subTest(message=message):
                source = workflow_source()
                for index, existing in enumerate(source["states"]):
                    if existing["id"] == state["id"] and message != "unique":
                        source["states"][index] = state
                        break
                else:
                    source["states"].append(state)
                with self.assertRaisesRegex(ValidationError, message):
                    WorkflowSource.model_validate(source)

    def test_generation_requires_a_key(self):
        with (
            patch.dict(os.environ, {"OPENROUTER_API_KEY": ""}),
            self.assertRaises(HTTPException) as error,
        ):
            generate_source("Review sample records.")
        self.assertEqual(error.exception.status_code, 503)

    @patch.dict(
        os.environ, {"OPENROUTER_API_KEY": "test-key", "OPENROUTER_MODEL": "test/model"}
    )
    @patch("app.workflow_authoring.urlopen")
    def test_generation_requests_structured_output_and_validates_reply(
        self, openrouter
    ):
        def reply(workflow, clarification=None):
            content = json.dumps({"workflow": workflow, "clarification": clarification})
            openrouter.return_value = io.BytesIO(
                json.dumps(
                    {
                        "choices": [
                            {"finish_reason": "stop", "message": {"content": content}}
                        ],
                    }
                ).encode()
            )

        source = workflow_source()
        reply(source)
        description = (
            "Review records, return corrections to review, and approve or reject."
        )
        self.assertEqual(json.loads(generate_source(description)), source)
        request = openrouter.call_args.args[0]
        self.assertEqual(request.get_header("Authorization"), "Bearer test-key")
        payload = json.loads(request.data)
        self.assertEqual(payload["model"], "test/model")
        self.assertEqual(
            payload["messages"][-1], {"role": "user", "content": description}
        )
        self.assertEqual(payload["response_format"]["type"], "json_schema")
        self.assertTrue(payload["response_format"]["json_schema"]["strict"])

        invalid = copy.deepcopy(source)
        invalid["states"][0]["next"] = ["unknown"]
        reply(invalid)
        with self.assertRaises(HTTPException) as error:
            generate_source(description)
        self.assertEqual(error.exception.status_code, 502)
        self.assertIn("unknown state", error.exception.detail)

        reply(None, "What are the final states?")
        with self.assertRaises(HTTPException) as error:
            generate_source("Review records.")
        self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(error.exception.detail, "What are the final states?")


@unittest.skipUnless(
    os.getenv("OPENLIMS_TEST_URL"), "Set OPENLIMS_TEST_URL to a disposable demo stack."
)
class AuthoringTests(unittest.TestCase):
    def test_admin_publishes_and_lab_user_runs_the_definition(self):
        origin = os.environ["OPENLIMS_TEST_URL"].rstrip("/")
        anonymous, admin, lab = Client(origin), Client(origin), Client(origin)
        self.assertEqual(admin.login(DEMO_ADMIN_EMAIL)[0], 200)
        self.assertEqual(lab.login(DEMO_LAB_EMAIL)[0], 200)

        path = "/admin/workflows"
        body = {"source": json.dumps(workflow_source())}
        self.assertEqual(anonymous.request("POST", path, body)[0], 401)
        self.assertEqual(lab.request("POST", path, body)[0], 403)
        self.assertEqual(
            lab.request("POST", path + "/draft", {"description": "Review records."})[0],
            403,
        )
        self.assertEqual(admin.request("POST", path, {"source": "{ bad JSON"})[0], 422)
        self.assertEqual(
            admin.request("POST", path + "/draft", {"description": " "})[0], 422
        )
        status, workflow = admin.request("POST", path, body)
        self.assertEqual(status, 201, workflow)
        self.assertEqual(workflow["version"], 1)
        self.assertEqual(admin.request("POST", path, body)[0], 409)
        self.assertIn(workflow, lab.request("GET", "/workflows")[1])

        status, sample = lab.request(
            "POST",
            "/samples",
            {
                "accession": "AUTHORING-" + uuid4().hex[:12],
                "sample_type": "other",
                "container_type": "tube",
            },
        )
        self.assertEqual(status, 201, sample)
        path = f"/samples/{sample['id']}"
        status, assigned = lab.request(
            "POST", path + "/workflow", {"workflow_id": workflow["id"]}
        )
        self.assertEqual(status, 201, assigned)
        self.assertEqual(assigned["run"]["current_step"], "review")
        self.assertEqual(
            lab.request(
                "POST", path + "/transitions", {"revision": 1, "to_step": "rejected"}
            )[0],
            422,
        )

        for revision, destination in enumerate(
            ("correct", "review", "approved"), start=1
        ):
            status, sample = lab.request(
                "POST",
                path + "/transitions",
                {
                    "revision": revision,
                    "to_step": destination,
                },
            )
            self.assertEqual(status, 200, sample)
            self.assertEqual(sample["run"]["current_step"], destination)
        self.assertEqual(sample["status"], "completed")
        self.assertEqual(len(sample["run"]["events"]), 4)
