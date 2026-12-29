"""Trusted adapters installed by the repository maintainer, never by uploaded code."""
from __future__ import annotations
import copy
import json
from pathlib import Path
import shutil
import subprocess
from dataclasses import dataclass
from typing import Any, Callable
from .contracts import ModelManifest, validate_result

PROJECT_ROOT = Path(__file__).resolve().parents[1]


def demo_adapter(manifest: ModelManifest, parameters: dict[str, Any]) -> dict[str, Any]:
    """Use exactly the same educational ODE implementation as the browser."""
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js 20+ is required for the shared demo engine. Install Node.js and restart the API.")
    command = [node, str(PROJECT_ROOT / "backend" / "run_demo.mjs")]
    run = subprocess.run(command, input=json.dumps(parameters, allow_nan=False), text=True,
                         capture_output=True, cwd=PROJECT_ROOT, timeout=45, check=False)
    if run.returncode != 0:
        # Error text is bounded and the command/path cannot come from a manifest.
        raise RuntimeError("Demo engine failed: " + run.stderr.strip()[-800:])
    if len(run.stdout) > 8 * 1024 * 1024:
        raise RuntimeError("Demo result exceeds the 8 MiB result limit.")
    return validate_result(json.loads(run.stdout))


def replay_adapter(manifest: ModelManifest, parameters: dict[str, Any]) -> dict[str, Any]:
    if parameters:
        raise ValueError("Replay records are immutable; parameter overrides require a solver adapter.")
    result = copy.deepcopy(manifest.replayResult)
    return validate_result(result)


@dataclass(frozen=True)
class Adapter:
    run: Callable[[ModelManifest, dict[str, Any]], dict[str, Any]]
    description: str
    kinds: tuple[str, ...]


# To add your laboratory solver, import its trusted adapter here and add one key.
# Do not import modules, shell commands, paths, or Python source from a JSON manifest.
ADAPTERS: dict[str, Adapter] = {
    "demo": Adapter(demo_adapter, "Shared browser/Node educational 0D ODE with analytic 1D illustration", ("coupled",)),
    "replay": Adapter(replay_adapter, "Read a validated, immutable result package; no solver execution", ("0D", "1D", "3D", "coupled")),
}
