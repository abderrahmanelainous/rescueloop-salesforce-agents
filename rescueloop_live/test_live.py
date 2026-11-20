import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from .api import create_app
from .runs import RunConflict, Runs
from .salesforce import Salesforce

ORIGIN = {"Origin": "http://127.0.0.1:5173"}


def sample_agent(node, state):
    report = {"agent": node, "engine": "Test double"}
    result = {"reports": [*state["reports"], report]}
    if node == "compliance":
        result["decision"] = "REINVESTIGATE"
    return result


def await_status(runs, run_id, status):
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        run = runs.get(run_id)
        if run["status"] in (status, "failed"):
            if run["status"] != status:
                raise AssertionError(runs.events(run_id, 0)[-1])
            return run
        time.sleep(0.03)
    raise AssertionError(f"Run never reached {status}")


class LivePipelineTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)

    def test_restart_and_resume_preserve_the_checkpoint(self):
        runs = Runs(self.directory, lambda _: self.fail("Unexpected Salesforce query"), sample_agent)
        try:
            first = runs.start(False)
            paused = await_status(runs, first["id"], "awaiting_review")
            self.assertRegex(first["submission_key"], r"^NX-LIVE-[0-9A-F]{32}$")
            self.assertFalse(runs.events(first["id"], 0)[-1]["data"]["salesforce_write_authorized"])
        finally:
            runs.close()

        def do_not_repeat(node, state):
            self.fail(f"Resuming repeated {node}")

        restarted = Runs(self.directory, lambda _: self.fail("Unexpected Salesforce query"), do_not_repeat)
        try:
            stored = restarted.get(first["id"])
            self.assertEqual(stored["interrupt_id"], paused["interrupt_id"])
            self.assertEqual(stored["status"], "awaiting_review")
            restarted.resume(first["id"], paused["interrupt_id"], "APPROVE_REVIEW")
            with self.assertRaises(RunConflict):
                restarted.resume(first["id"], paused["interrupt_id"], "REJECT")
            final = await_status(restarted, first["id"], "completed")
            events = restarted.events(first["id"], 0)
            self.assertEqual(final["last_event_id"], events[-1]["id"])
            self.assertEqual(events[-1]["data"]["approval_status"], "REVIEW_APPROVED")
            self.assertFalse(events[-1]["data"]["salesforce_write_performed"])
            nodes = [event["data"]["node"] for event in events if event["type"] == "node_completed"]
            self.assertEqual(nodes, ["evidence", "technical", "sales_ops", "marketing", "compliance", "human_review"])
        finally:
            restarted.close()

    def test_sse_cursor_review_validation_and_local_origin(self):
        with TestClient(create_app(self.directory, agent=sample_agent)) as client:
            endpoint = "/api/live/runs"
            self.assertEqual(client.post(endpoint, json={}).status_code, 403)
            self.assertEqual(client.post(endpoint, json={"verify_salesforce": True}, headers=ORIGIN).status_code, 409)
            run = client.post(endpoint, json={}, headers=ORIGIN).json()
            paused = await_status(client.app.state.runs, run["id"], "awaiting_review")
            path = endpoint + "/" + run["id"]
            payload = {"decision": "REJECT", "interrupt_id": paused["interrupt_id"]}
            self.assertEqual(client.post(path + "/review", json={**payload, "decision": "WRITE"}, headers=ORIGIN).status_code, 422)
            self.assertEqual(client.post(path + "/review", json=payload, headers=ORIGIN).status_code, 202)
            await_status(client.app.state.runs, run["id"], "completed")
            stream = client.get(path + "/events", headers={"Last-Event-ID": str(paused["last_event_id"])})
            self.assertIn("text/event-stream", stream.headers["content-type"])
            entries = [json.loads(line.removeprefix("data: ")) for line in stream.text.splitlines() if line.startswith("data: ")]
            self.assertEqual(entries[0]["type"], "review_submitted")
            self.assertEqual(entries[-1]["data"]["approval_status"], "REJECTED")
            self.assertNotIn("run_created", [entry["type"] for entry in entries])

    def test_agent_error_stops_execution_without_leaking_exception(self):
        def failing_agent(node, state):
            raise RuntimeError("private implementation detail")

        runs = Runs(self.directory, lambda _: self.fail("Unexpected Salesforce query"), failing_agent)
        try:
            run = runs.start(False)
            await_status(runs, run["id"], "failed")
            events = runs.events(run["id"], 0)
            self.assertEqual(events[-1]["data"]["node"], "technical")
            self.assertNotIn("private implementation detail", json.dumps(events))
            self.assertNotIn("review_required", [event["type"] for event in events])
        finally:
            runs.close()

    def test_empty_lead_lookup_does_not_assert_missing_membership(self):
        observed = []
        real_client = httpx.Client

        def handler(request):
            observed.append((request.method, request.url.params.get("q")))
            query = request.url.params.get("q", "")
            if request.url.path == "/services/data/":
                return httpx.Response(200, json=[{"version": "66.0"}])
            if "FROM Lead " in query:
                self.assertRegex(query, r"Submission_Key__c = 'NX-LIVE-[0-9A-F]{32}'")
                return httpx.Response(200, json={"done": True, "records": []})
            if "FROM Campaign " in query:
                return httpx.Response(200, json={"done": True, "records": [{"Id": "701000000000001AAA"}]})
            self.fail("Membership must only be checked against a resolved Lead and Campaign")

        sf = Salesforce()
        sf.session = ("https://demo.my.salesforce.com", "test-fixture-only")
        transport = httpx.MockTransport(handler)
        def inspect_evidence(node, state):
            self.assertTrue(state["evidence"]["crm_evidence_verified"])
            self.assertEqual(state["evidence"]["source"], "salesforce_api")
            return sample_agent(node, state)

        with patch("rescueloop_live.salesforce.httpx.Client", side_effect=lambda **kw: real_client(transport=transport, **kw)):
            runs = Runs(self.directory, sf.verify, inspect_evidence)
            try:
                run = runs.start(True)
                await_status(runs, run["id"], "awaiting_review")
                finished = [entry["data"] for entry in runs.events(run["id"], 0) if entry["type"] == "node_completed"]
            finally:
                runs.close()
        self.assertEqual(finished[0]["node"], "evidence")
        result = finished[0]["output"]
        self.assertEqual([method for method, _ in observed], ["GET", "GET", "GET"])
        self.assertFalse(result["lead_found"])
        self.assertTrue(result["campaign_found"])
        self.assertIsNone(result["campaign_association_missing"])
        self.assertNotIn("test-fixture-only", json.dumps(result))


if __name__ == "__main__":
    unittest.main()
