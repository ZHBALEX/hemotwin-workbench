"""Bounded, data-only manifests and result validation for the local API."""
from __future__ import annotations
import math
import re
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ID_PATTERN = r"^[a-z0-9][a-z0-9-]{0,63}$"
MAX_SAMPLES = 20_000
REQUIRED_SIGNALS = ("heartRate", "systolicPressure", "diastolicPressure", "map", "cardiacOutput", "bloodVolume", "bloodLoss")
SIGNAL_RANGES = {"heartRate": (0,400), "systolicPressure": (0,500), "diastolicPressure": (0,500), "map": (0,500), "cardiacOutput": (0,50), "bloodVolume": (0,15000), "bloodLoss": (0,15000), "spo2": (0,100), "venousPressure": (0,100), "strokeVolume": (0,500), "arterialVolume": (0,15000), "venousVolume": (0,15000), "systemicResistance": (0,100), "compensationIndex": (0,1)}
EXPECTED_UNITS = {"time": "s", "pressure": "mmHg", "flow": "mL/s", "volume": "mL", "cardiacOutput": "L/min"}


def safe_text(value: Any, name: str, limit: int = 2000) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError(f"{name} must be nonempty text, at most {limit} characters.")
    if any(ord(c) < 32 and c not in "\n\t" for c in value) or "<" in value or ">" in value:
        raise ValueError(f"{name} must be plain text, without markup or control characters.")
    return value


def finite_number(value: Any, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{name} must be a finite number.")
    return float(value)


def validate_result(data: Any) -> dict[str, Any]:
    """Check the shared v1 data contract; never import or execute result content."""
    if not isinstance(data, dict):
        raise ValueError("Result must be a JSON object.")
    if data.get("schemaVersion") != "1.0":
        raise ValueError("schemaVersion must be '1.0'.")
    if not isinstance(data.get("id"), str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}", data["id"]):
        raise ValueError("Result id must be a safe 1-80 character identifier.")
    safe_text(data.get("name"), "Result name", 160)
    if data.get("kind") not in {"0D", "1D", "3D", "coupled"}:
        raise ValueError("kind must be 0D, 1D, 3D, or coupled.")
    if data.get("source") not in {"synthetic", "imported", "solver"}:
        raise ValueError("source must be synthetic, imported, or solver.")
    if not isinstance(data.get("description"), str) or len(data["description"]) > 2000:
        raise ValueError("description must be plain text up to 2000 characters.")
    if data["description"]:
        safe_text(data["description"], "Result description")
    units = data.get("units")
    if not isinstance(units, dict) or any(units.get(k) != v for k, v in EXPECTED_UNITS.items()):
        raise ValueError("Units must include s, mmHg, mL/s, mL, and cardiacOutput L/min.")
    if units.get("heartRate", "bpm") != "bpm" or units.get("saturation", "%") != "%":
        raise ValueError("Optional heartRate/saturation units must be bpm/%.")
    provenance = data.get("provenance")
    if not isinstance(provenance, dict):
        raise ValueError("provenance is required.")
    for field in ("solver", "version"):
        safe_text(provenance.get(field), f"provenance.{field}", 200)
    if provenance.get("validation") not in {"demo-only", "verification-only", "research"}:
        raise ValueError("provenance.validation is unsupported.")
    if not isinstance(provenance.get("notes"), str):
        raise ValueError("provenance.notes must be plain text.")
    if provenance["notes"]:
        safe_text(provenance["notes"], "provenance.notes", 4000)
    times = data.get("time")
    if not isinstance(times, list) or not 2 <= len(times) <= MAX_SAMPLES:
        raise ValueError(f"time must contain between 2 and {MAX_SAMPLES} samples.")
    previous = -math.inf
    for value in times:
        value = finite_number(value, "time sample")
        if value < 0 or value > 86400 or value <= previous:
            raise ValueError("time must be nonnegative and strictly increasing.")
        previous = value
    signals = data.get("signals")
    if not isinstance(signals, dict) or any(key not in signals for key in REQUIRED_SIGNALS):
        raise ValueError("Required signals are missing.")
    if len(signals) > 32:
        raise ValueError("A result may contain at most 32 signal arrays.")
    for key, values in signals.items():
        if key not in SIGNAL_RANGES:
            raise ValueError("Unknown signal; extend the shared contract before use.")
        if not isinstance(values, list) or len(values) != len(times):
            raise ValueError(f"signals.{key} must match time length.")
        for value in values:
            if value is None:
                continue
            value = finite_number(value, f"signals.{key}")
            low, high = SIGNAL_RANGES[key]
            if not low <= value <= high:
                raise ValueError(f"signals.{key} must be within {low}..{high}.")
    for index, (sbp, dbp, mean) in enumerate(zip(signals["systolicPressure"], signals["diastolicPressure"], signals["map"])):
        if sbp is not None and dbp is not None and (sbp < dbp or (mean is not None and not dbp-0.01 <= mean <= sbp+0.01)):
            raise ValueError("Pressures must satisfy diastolic <= mean <= systolic.")
    if "parameters" in data:
        parameters = data["parameters"]
        if not isinstance(parameters, dict):
            raise ValueError("parameters must be an object.")
        for key, value in parameters.items():
            if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,79}", key) or key in {"constructor", "prototype"}:
                raise ValueError("Unsafe parameter key.")
            if value is None or isinstance(value, bool):
                continue
            if isinstance(value, str):
                if value:
                    safe_text(value, f"parameters.{key}", 200)
            else:
                finite_number(value, f"parameters.{key}")
    quality = data.get("quality", {})
    if not isinstance(quality, dict):
        raise ValueError("quality must be an object.")
    if "quality" in data and "abpMissingRanges" not in quality:
        raise ValueError("quality.abpMissingRanges is required when quality is supplied.")
    ranges = quality.get("abpMissingRanges", [])
    if not isinstance(ranges, list) or len(ranges) > 200:
        raise ValueError("abpMissingRanges must be an array with at most 200 intervals.")
    for pair in ranges:
        if not isinstance(pair, list) or len(pair) != 2:
            raise ValueError("Missing intervals require [startSeconds, endSeconds].")
        start, end = [finite_number(v, "Missing interval") for v in pair]
        if start < 0 or end > 86400 or start > end:
            raise ValueError("Missing intervals must be ordered seconds within 0..86400.")
    return data


class Parameters(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    scenarioId: str | None = Field(default=None, min_length=1, max_length=64)
    durationMinutes: float | None = Field(default=None, ge=1, le=60)
    heartRateBaseline: float | None = Field(default=None, ge=45, le=140)
    initialBloodVolumeMl: float | None = Field(default=None, ge=2000, le=8000)
    bleedRateMlMin: float | None = Field(default=None, ge=0, le=150)
    resistanceFactor: float | None = Field(default=None, ge=0.5, le=2)
    complianceFactor: float | None = Field(default=None, ge=0.5, le=2)
    sourceControlMinute: float | None = Field(default=None, ge=0, le=60)

    @field_validator("scenarioId")
    @classmethod
    def validate_scenario(cls, value: str | None) -> str | None:
        if value is not None and value not in {"stable", "hemorrhage", "dropout", "source-control"}:
            raise ValueError("Unknown synthetic scenario ID.")
        return value

    @model_validator(mode="after")
    def reject_null_numbers(self) -> "Parameters":
        for name in self.model_fields_set:
            if getattr(self, name) is None and name != "sourceControlMinute":
                raise ValueError(f"{name} cannot be null.")
        return self

    def supplied(self) -> dict[str, Any]:
        return self.model_dump(exclude_unset=True)


class ModelManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=ID_PATTERN)
    name: str = Field(min_length=1, max_length=160)
    version: str = Field(min_length=1, max_length=64)
    kind: Literal["0D", "1D", "3D", "coupled"]
    description: str = Field(min_length=1, max_length=2000)
    adapter: str = Field(pattern=ID_PATTERN)
    defaultParameters: Parameters = Field(default_factory=Parameters)
    replayResult: dict[str, Any] | None = None

    @field_validator("name", "version", "description")
    @classmethod
    def validate_text(cls, value: str) -> str:
        return safe_text(value, "Manifest text")

    @model_validator(mode="after")
    def validate_replay(self) -> "ModelManifest":
        if self.adapter == "replay":
            if self.replayResult is None:
                raise ValueError("The replay adapter requires replayResult.")
            validate_result(self.replayResult)
            if self.replayResult["kind"] != self.kind:
                raise ValueError("Manifest kind must match replay result kind.")
            if self.defaultParameters.model_fields_set:
                raise ValueError("Replay models cannot have parameter overrides.")
        elif self.replayResult is not None:
            raise ValueError("replayResult is accepted only for the replay adapter.")
        return self


class JobRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    modelId: str = Field(pattern=ID_PATTERN)
    parameters: Parameters = Field(default_factory=Parameters)
