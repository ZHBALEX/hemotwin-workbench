"""Local manifest registry, persisted with an atomic replace under a lock."""
from __future__ import annotations
import json
import os
from pathlib import Path
import tempfile
import threading
from .contracts import ModelManifest

BUILTIN = {
    "id": "demo-circulation", "name": "Synthetic circulation demo", "version": "1.0.0",
    "kind": "coupled", "description": "Educational forward 0D model and analytic 1D illustration. Synthetic data; not a clinical model.",
    "adapter": "demo", "defaultParameters": {"scenarioId": "hemorrhage", "durationMinutes": 30},
}


class Registry:
    def __init__(self, directory: Path):
        self.directory = directory
        self.path = directory / "models.json"
        self.lock = threading.RLock()
        self.models: dict[str, ModelManifest] = {}
        if self.path.exists():
            if self.path.stat().st_size > 32 * 1024 * 1024:
                raise RuntimeError("Registry exceeds 32 MiB. Inspect it manually before restarting.")
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            if not isinstance(raw, list) or len(raw) > 100:
                raise RuntimeError("Registry must contain at most 100 manifests.")
            for entry in raw:
                model = ModelManifest.model_validate(entry)
                if model.id in self.models:
                    raise RuntimeError("Registry contains duplicate model IDs.")
                self.models[model.id] = model
        else:
            model = ModelManifest.model_validate(BUILTIN)
            self.models[model.id] = model

    def list(self) -> list[ModelManifest]:
        with self.lock:
            return [m.model_copy(deep=True) for m in self.models.values()]

    def get(self, model_id: str) -> ModelManifest | None:
        with self.lock:
            model = self.models.get(model_id)
            return model.model_copy(deep=True) if model else None

    def _persist(self, next_models: dict[str, ModelManifest]) -> None:
        self.directory.mkdir(parents=True, exist_ok=True)
        encoded = json.dumps([m.model_dump(exclude_unset=True) for m in next_models.values()],
                             ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        if len(encoded.encode("utf-8")) > 32 * 1024 * 1024:
            raise ValueError("Registry would exceed 32 MiB; remove unused replay packages.")
        handle, temporary = tempfile.mkstemp(prefix=".models-", suffix=".json", dir=self.directory)
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as stream:
                stream.write(encoded)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, self.path)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)

    def add(self, model: ModelManifest) -> None:
        with self.lock:
            if model.id in self.models:
                raise KeyError("Model ID already exists. Use a new ID for a new version.")
            if len(self.models) >= 100:
                raise ValueError("Registry is limited to 100 models.")
            next_models = {**self.models, model.id: model.model_copy(deep=True)}
            self._persist(next_models)
            self.models = next_models

    def delete(self, model_id: str) -> bool:
        with self.lock:
            if model_id not in self.models:
                return False
            next_models = {k: v for k, v in self.models.items() if k != model_id}
            self._persist(next_models)
            self.models = next_models
            return True
