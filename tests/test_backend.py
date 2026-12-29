"""Functional API checks: persistence, safe imports, jobs, origin checks and failure behavior."""
from pathlib import Path
import copy
import tempfile
import time
import unittest
from fastapi.testclient import TestClient
from backend.adapters import ADAPTERS, Adapter
from backend.app import create_app


def result_fixture():
    return {"schemaVersion": "1.0", "id": "fixture", "name": "Synthetic fixture", "kind": "0D",
            "source": "synthetic", "description": "Test-only synthetic data.",
            "units": {"time": "s", "pressure": "mmHg", "flow": "mL/s", "volume": "mL", "cardiacOutput": "L/min"},
            "provenance": {"solver": "test", "version": "1", "validation": "demo-only", "notes": "Synthetic fixture."},
            "time": [0, 1, 2], "signals": {"heartRate": [72, 72, 72], "systolicPressure": [120, None, 120],
            "diastolicPressure": [80, None, 80], "map": [93, None, 93], "cardiacOutput": [5, 5, 5],
            "bloodVolume": [5000, 5000, 5000], "bloodLoss": [0, 0, 0], "spo2": [98, 98, 98]}, "parameters": {},
            "quality": {"abpMissingRanges": [[0.5, 1.5]]}}


def replay_manifest(model_id="replay-test"):
    return {"id": model_id, "name": "Replay test", "version": "1.0", "kind": "0D", "description": "A synthetic test fixture.",
            "adapter": "replay", "replayResult": result_fixture()}


def wait_job(client, job_id):
    end = time.monotonic() + 8
    while time.monotonic() < end:
        response = client.get(f"/api/jobs/{job_id}")
        assert response.status_code == 200, response.text
        job = response.json()
        if job["status"] in {"succeeded", "failed"}:
            return job
        time.sleep(0.02)
    raise AssertionError("Job did not complete within eight seconds.")


class BackendTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name)
        self.client = TestClient(create_app(self.path))
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        self.temp.cleanup()

    def test_registry_and_replay_job_persist_then_delete(self):
        self.assertEqual(self.client.get("/api/health").json()["status"], "ok")
        response = self.client.post("/api/models", json=replay_manifest())
        self.assertEqual(response.status_code, 201, response.text)
        self.assertNotIn("replayResult", response.json()["model"])
        response = self.client.post("/api/jobs", json={"modelId": "replay-test", "parameters": {}})
        self.assertEqual(response.status_code, 202, response.text)
        job = wait_job(self.client, response.json()["id"])
        self.assertEqual(job["status"], "succeeded", job)
        self.assertIsNone(job["result"]["signals"]["map"][1])
        self.assertEqual(job["result"]["source"], "synthetic")
        with TestClient(create_app(self.path)) as restarted:
            self.assertIn("replay-test", [m["id"] for m in restarted.get("/api/models").json()["models"]])
            self.assertEqual(restarted.delete("/api/models/replay-test").status_code, 200)
            self.assertEqual(restarted.delete("/api/models/missing").status_code, 404)

    def test_invalid_units_lengths_and_nonfinite_are_rejected(self):
        for mutate in (
            lambda r: r["units"].update(pressure="Pa"),
            lambda r: r["signals"]["heartRate"].pop(),
            lambda r: r["time"].__setitem__(1, 0),
            lambda r: r.update(name="<script>bad</script>"),
        ):
            manifest = replay_manifest()
            mutate(manifest["replayResult"])
            response = self.client.post("/api/models", json=manifest)
            self.assertEqual(response.status_code, 422, response.text)
        payload = '{"modelId":"demo-circulation","parameters":{"bleedRateMlMin":NaN}}'
        self.assertEqual(self.client.post("/api/jobs", content=payload, headers={"Content-Type": "application/json"}).status_code, 422)

    def test_unknown_adapter_and_commands_cannot_be_registered(self):
        manifest = replay_manifest()
        manifest.pop("replayResult")
        manifest["adapter"] = "uploaded-python"
        self.assertEqual(self.client.post("/api/models", json=manifest).status_code, 422)
        manifest["adapter"] = "demo"
        manifest["kind"] = "coupled"
        manifest["command"] = "echo unsafe"
        self.assertEqual(self.client.post("/api/models", json=manifest).status_code, 422)

    def test_duplicate_ids_and_replay_overrides_are_rejected(self):
        self.client.post("/api/models", json=replay_manifest())
        self.assertEqual(self.client.post("/api/models", json=replay_manifest()).status_code, 409)
        response = self.client.post("/api/jobs", json={"modelId": "replay-test", "parameters": {"heartRateBaseline": 80}})
        self.assertEqual(response.status_code, 422)

    def test_origin_policy_blocks_external_writes_and_accepts_configured_ui(self):
        response = self.client.post("/api/jobs", json={"modelId": "demo-circulation"}, headers={"Origin": "https://untrusted.example"})
        self.assertEqual(response.status_code, 403)
        response = self.client.options("/api/models", headers={"Origin": "http://localhost:8080", "Access-Control-Request-Method": "POST"})
        self.assertEqual(response.headers.get("access-control-allow-origin"), "http://localhost:8080")

    def test_failed_solver_is_reported_as_failed_without_result(self):
        def fails(manifest, parameters):
            raise RuntimeError("Intentional solver failure")
        custom = {**ADAPTERS, "fail": Adapter(fails, "Test failure", ("0D",))}
        with TestClient(create_app(self.path / "failure", custom)) as client:
            manifest = {"id": "broken", "name": "Broken test", "version": "1", "kind": "0D", "description": "Failure check", "adapter": "fail"}
            self.assertEqual(client.post("/api/models", json=manifest).status_code, 201)
            response = client.post("/api/jobs", json={"modelId": "broken"})
            job = wait_job(client, response.json()["id"])
            self.assertEqual(job["status"], "failed")
            self.assertIsNone(job["result"])
            self.assertIn("Intentional solver failure", job["error"])

    def test_shared_javascript_engine_runs_in_real_job(self):
        if not (Path(__file__).resolve().parents[1] / "src" / "engine.js").exists():
            self.skipTest("Shared engine is still being built")
        response = self.client.post("/api/jobs", json={"modelId": "demo-circulation", "parameters": {"scenarioId": "stable", "durationMinutes": 2}})
        self.assertEqual(response.status_code, 202, response.text)
        job = wait_job(self.client, response.json()["id"])
        self.assertEqual(job["status"], "succeeded", job)
        self.assertEqual(job["result"]["provenance"]["validation"], "demo-only")
        self.assertTrue(all(v == 0 for v in job["result"]["signals"]["bloodLoss"]))


if __name__ == "__main__":
    unittest.main()
