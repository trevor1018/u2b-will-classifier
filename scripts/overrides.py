"""Hand-verified corrections to classified case fields.

`scripts/overrides.json` maps a video id to the fields that must win over
whatever the LLM / geocoder / cache produced:

    { "<videoId>": { "<field>": value, ..., "_why": "...", "_src": "url-or-note" } }

Keys starting with `_` are review notes and are never applied. Applying is
idempotent, so it runs at the end of every `refresh.py` build and offline via
`apply_overrides.py` against the committed cases.json.

Kept free of third-party imports so the offline apply path needs nothing but
the standard library.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

OVERRIDES_PATH = Path(__file__).resolve().parent / "overrides.json"

KNOWN_CASE_TYPES = {
    "murder", "missing", "serial", "cult", "fraud", "robbery", "escape",
    "disaster", "mystery", "kidnap", "curio", "other",
}
KNOWN_STATUSES = {"solved", "cold", "partial", "exonerated", "ongoing", "unknown"}

ALLOWED_FIELDS = (
    "caseName", "country", "city", "lat", "lon", "points",
    "crimeYear", "resolveYear", "caseType", "status",
)


class OverrideError(ValueError):
    """The overrides file is malformed or contradicts the case data."""


def _is_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _check_point(vid: str, p: Any) -> None:
    if not isinstance(p, dict) or not _is_number(p.get("lat")) or not _is_number(p.get("lon")):
        raise OverrideError(f"{vid}: each point needs numeric lat/lon, got {p!r}")


def _check_field(vid: str, field: str, value: Any) -> None:
    if field in ("caseName", "country"):
        ok = isinstance(value, str) and value.strip() != ""
    elif field == "city":
        # null clears a generic / unknown city (e.g. 不詳, or city == country).
        ok = value is None or (isinstance(value, str) and value.strip() != "")
    elif field == "lat":
        ok = _is_number(value) and -90 <= value <= 90
    elif field == "lon":
        ok = _is_number(value) and -180 <= value <= 180
    elif field in ("crimeYear", "resolveYear"):
        ok = value is None or (isinstance(value, int) and not isinstance(value, bool))
    elif field == "caseType":
        ok = value in KNOWN_CASE_TYPES
    elif field == "status":
        ok = value in KNOWN_STATUSES
    elif field == "points":
        if value is None:
            return
        if not isinstance(value, list) or not value:
            raise OverrideError(f"{vid}: points must be a non-empty list or null")
        for p in value:
            _check_point(vid, p)
        return
    else:  # pragma: no cover - guarded by ALLOWED_FIELDS
        ok = False
    if not ok:
        raise OverrideError(f"{vid}: invalid value for {field}: {value!r}")


def validate_overrides(overrides: Any) -> dict[str, dict[str, Any]]:
    if not isinstance(overrides, dict):
        raise OverrideError("overrides must be a JSON object keyed by video id")
    for vid, entry in overrides.items():
        if not isinstance(entry, dict):
            raise OverrideError(f"{vid}: override must be an object")
        fields = [k for k in entry if not k.startswith("_")]
        if not fields:
            raise OverrideError(f"{vid}: override sets no fields")
        for k in fields:
            if k not in ALLOWED_FIELDS:
                raise OverrideError(
                    f"{vid}: field {k!r} is not overridable (allowed: {', '.join(ALLOWED_FIELDS)})"
                )
            _check_field(vid, k, entry[k])
        if ("lat" in entry) != ("lon" in entry):
            raise OverrideError(f"{vid}: lat and lon must be overridden together")
    return overrides


def load_overrides(path: Path = OVERRIDES_PATH) -> dict[str, dict[str, Any]]:
    if not path.exists():
        return {}
    return validate_overrides(json.loads(path.read_text(encoding="utf-8")))


def apply_overrides(
    cases: list[dict[str, Any]],
    overrides: dict[str, dict[str, Any]] | None = None,
    *,
    warn=None,
) -> int:
    """Apply overrides to `cases` in place. Returns how many cases changed.

    Override ids missing from `cases` are reported through `warn` (stderr by
    default) and skipped. Moving a multi-pin case (`lat`/`lon` on a case that
    has `points`) without also overriding `points` raises OverrideError, since
    the map draws the points, not lat/lon.
    """
    if overrides is None:
        overrides = load_overrides()
    else:
        validate_overrides(overrides)
    if warn is None:
        def warn(msg: str) -> None:
            print(f"⚠ overrides: {msg}", file=sys.stderr)

    by_id = {c.get("id"): c for c in cases}
    changed = 0
    for vid, entry in overrides.items():
        case = by_id.get(vid)
        if case is None:
            warn(f"{vid} is not in the data; skipped")
            continue
        fields = {k: v for k, v in entry.items() if not k.startswith("_")}
        if ("lat" in fields or "lon" in fields) and case.get("points") and "points" not in fields:
            raise OverrideError(
                f"{vid}: overrides lat/lon on a case with points; "
                "also override points (or set it to null)"
            )
        before = json.dumps(case, ensure_ascii=False, sort_keys=True)
        for k, v in fields.items():
            if k == "points" and v is None:
                case.pop("points", None)
            else:
                case[k] = v
        if json.dumps(case, ensure_ascii=False, sort_keys=True) != before:
            changed += 1
    return changed
