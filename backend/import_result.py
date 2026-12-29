"""Register a data-only result package: python -m backend.import_result result.json --id my-result."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from .contracts import ModelManifest, validate_result


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate and register an existing HemoTwin result as an immutable replay model.")
    parser.add_argument("file", type=Path)
    parser.add_argument("--id", required=True, help="Lowercase letters, digits, and hyphens; use a fresh ID for a new version.")
    parser.add_argument("--name", help="Display name; defaults to the result name.")
    parser.add_argument("--version", default="1.0.0")
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    if args.file.stat().st_size > 8 * 1024 * 1024:
        parser.error("Result file exceeds 8 MiB.")
    try:
        result = validate_result(json.loads(args.file.read_text(encoding="utf-8")))
        manifest = ModelManifest.model_validate({"id": args.id, "name": args.name or result["name"], "version": args.version,
            "kind": result["kind"], "adapter": "replay", "description": "Imported result replay; source provenance is retained.", "replayResult": result})
        payload = json.dumps(manifest.model_dump(exclude_unset=True), allow_nan=False, ensure_ascii=False).encode("utf-8")
        if len(payload) > 8 * 1024 * 1024:
            parser.error("Manifest plus result exceeds the 8 MiB API limit.")
        request = Request(args.api.rstrip("/") + "/api/models", data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(request, timeout=15) as response:
            print(response.read().decode("utf-8"))
    except HTTPError as exc:
        parser.exit(1, f"API rejected the model ({exc.code}): {exc.read().decode('utf-8')[:2000]}\n")
    except (ValueError, OSError, URLError) as exc:
        parser.exit(1, f"Import failed: {exc}\n")


if __name__ == "__main__":
    main()
