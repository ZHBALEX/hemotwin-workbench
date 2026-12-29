"""Run: python -m backend (loopback only by default). Open /docs for API examples."""
from __future__ import annotations
from contextlib import asynccontextmanager
import os
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
from .adapters import ADAPTERS, Adapter
from .contracts import JobRequest, ModelManifest
from .jobs import Jobs
from .registry import Registry

MAX_BODY_BYTES = 8 * 1024 * 1024
DEFAULT_ORIGINS = (
    "http://localhost:8080", "http://127.0.0.1:8080",
    "http://localhost:5173", "http://127.0.0.1:5173",
)


def configured_origins() -> list[str]:
    raw = os.environ.get("HEMOTWIN_ALLOWED_ORIGINS", ",".join(DEFAULT_ORIGINS))
    origins = [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]
    normalized = []
    for origin in origins:
        parsed = urlsplit(origin)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.path or parsed.query or parsed.fragment or parsed.username:
            raise RuntimeError("HEMOTWIN_ALLOWED_ORIGINS must contain exact http(s) origins, not paths, credentials, or '*'.")
        normalized.append(f"{parsed.scheme.lower()}://{parsed.netloc.lower()}")
    return normalized


def summary(model: ModelManifest) -> dict:
    data = model.model_dump(exclude_unset=True, exclude={"replayResult"})
    data.setdefault("defaultParameters", {})
    data["hasReplayResult"] = model.replayResult is not None
    data["resultSamples"] = len(model.replayResult["time"]) if model.replayResult else None
    return data


def create_app(data_directory: Path | None = None, adapters: dict[str, Adapter] | None = None) -> FastAPI:
    adapter_registry = dict(adapters or ADAPTERS)
    directory = data_directory or Path(os.environ.get("HEMOTWIN_DATA_DIR", Path(__file__).parent / "data"))
    registry = Registry(directory)
    jobs = Jobs(adapter_registry)
    origins = configured_origins()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        yield
        jobs.close()

    app = FastAPI(title="HemoTwin local research API", version="1.0.0", lifespan=lifespan,
                  description="Synthetic and research results only. No authentication; bind to loopback, not the public internet.")
    app.state.registry = registry
    app.state.jobs = jobs
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "[::1]", "testserver"])
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=False,
                       allow_methods=["GET", "POST", "DELETE", "OPTIONS"], allow_headers=["Content-Type"])

    @app.middleware("http")
    async def bound_requests(request: Request, call_next):
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            origin = request.headers.get("origin")
            own_origin = str(request.base_url).rstrip("/")
            if origin and origin not in origins and origin != own_origin:
                return JSONResponse({"detail": "Origin is not allowed for local API writes."}, status_code=403)
            try:
                length = int(request.headers.get("content-length", "0"))
            except ValueError:
                return JSONResponse({"detail": "Invalid content length."}, status_code=400)
            if length < 0 or length > MAX_BODY_BYTES:
                return JSONResponse({"detail": "Request exceeds the 8 MiB payload limit."}, status_code=413)
            body = bytearray()
            async for chunk in request.stream():
                body.extend(chunk)
                if len(body) > MAX_BODY_BYTES:
                    return JSONResponse({"detail": "Request exceeds the 8 MiB payload limit."}, status_code=413)
            request._body = bytes(body)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        # Do not echo a large replay payload (or an invalid input) back to the client.
        errors = [{"location": list(e["loc"]), "message": e["msg"]} for e in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": "Invalid request data.", "errors": errors})

    @app.get("/api/health")
    def health():
        return {"status": "ok", "apiVersion": "1.0", "mode": "local-research", "modelCount": len(registry.list()),
                "adapters": list(adapter_registry), "authentication": "none-loopback-only", "jobPersistence": "memory"}

    @app.get("/api/adapters")
    def available_adapters():
        return {"adapters": [{"id": key, "description": value.description, "kinds": list(value.kinds)}
                             for key, value in adapter_registry.items()]}

    @app.get("/api/models")
    def list_models():
        return {"models": [summary(m) for m in registry.list()]}

    @app.post("/api/models", status_code=status.HTTP_201_CREATED)
    def register_model(model: ModelManifest):
        adapter = adapter_registry.get(model.adapter)
        if adapter is None:
            raise HTTPException(422, "Adapter is not installed in the trusted server allowlist.")
        if model.kind not in adapter.kinds:
            raise HTTPException(422, "Model kind is unsupported by this adapter.")
        try:
            registry.add(model)
        except KeyError as exc:
            raise HTTPException(409, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        return {"model": summary(model)}

    @app.delete("/api/models/{model_id}")
    def delete_model(model_id: str):
        if not registry.delete(model_id):
            raise HTTPException(404, "Model not found.")
        return {"deleted": model_id}

    @app.post("/api/jobs", status_code=status.HTTP_202_ACCEPTED)
    def create_job(request: JobRequest):
        model = registry.get(request.modelId)
        if model is None:
            raise HTTPException(404, "Model not found.")
        if model.adapter not in adapter_registry:
            raise HTTPException(422, "The stored adapter is not installed on this server.")
        parameters = {**model.defaultParameters.supplied(), **request.parameters.supplied()}
        if model.adapter == "replay" and parameters:
            raise HTTPException(422, "Replay models do not accept parameter overrides.")
        try:
            return jobs.submit(model, parameters)
        except OverflowError as exc:
            raise HTTPException(429, str(exc)) from exc

    @app.get("/api/jobs")
    def list_jobs():
        return {"jobs": jobs.list()}

    @app.get("/api/jobs/{job_id}")
    def get_job(job_id: str):
        job = jobs.get(job_id)
        if job is None:
            raise HTTPException(404, "Job not found or evicted from the bounded in-memory store.")
        return job

    return app


app = create_app()
