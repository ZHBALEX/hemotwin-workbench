"""Bounded asynchronous jobs, with a snapshot of each submitted model/version."""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import threading
from typing import Any
from uuid import uuid4
from .adapters import Adapter
from .contracts import ModelManifest, validate_result


def now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class Jobs:
    def __init__(self, adapters: dict[str, Adapter]):
        self.adapters = adapters
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="hemotwin")
        self.lock = threading.RLock()
        self.jobs: dict[str, dict[str, Any]] = {}

    def submit(self, model: ModelManifest, parameters: dict[str, Any]) -> dict[str, Any]:
        with self.lock:
            active = sum(j["status"] in {"queued", "running"} for j in self.jobs.values())
            if active >= 16:
                raise OverflowError("The local job queue is full (16 active jobs). Wait for a job to finish.")
            while len(self.jobs) >= 32:
                oldest = next((key for key, j in self.jobs.items() if j["status"] in {"succeeded", "failed"}), None)
                if oldest is None:
                    raise OverflowError("The local job store is full.")
                self.jobs.pop(oldest)
            job_id = uuid4().hex
            job = {"id": job_id, "modelId": model.id, "modelVersion": model.version,
                   "adapter": model.adapter, "parameters": parameters.copy(), "status": "queued", "progress": 0,
                   "createdAt": now(), "startedAt": None, "completedAt": None, "result": None, "error": None}
            self.jobs[job_id] = job
            self.pool.submit(self._run, job_id, model.model_copy(deep=True), parameters.copy())
            return {"id": job_id, "status": "queued", "pollUrl": f"/api/jobs/{job_id}"}

    def _run(self, job_id: str, model: ModelManifest, parameters: dict[str, Any]) -> None:
        with self.lock:
            self.jobs[job_id].update(status="running", progress=0.1, startedAt=now())
        try:
            result = validate_result(self.adapters[model.adapter].run(model, parameters))
            with self.lock:
                self.jobs[job_id].update(status="succeeded", progress=1, result=result, completedAt=now())
        except Exception as exc:
            # Exceptions become explicit failed jobs, never plausible fabricated result curves.
            with self.lock:
                self.jobs[job_id].update(status="failed", progress=0, error=str(exc)[:1200], completedAt=now())

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self.lock:
            job = self.jobs.get(job_id)
            return dict(job) if job else None

    def list(self) -> list[dict[str, Any]]:
        with self.lock:
            return [{key: value for key, value in job.items() if key != "result"}
                    for job in reversed(list(self.jobs.values()))]

    def close(self) -> None:
        self.pool.shutdown(wait=True, cancel_futures=True)
