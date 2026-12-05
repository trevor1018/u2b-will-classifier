"""Validate frontend/public/data/followups/*.json against the follow-up
timeline data contract.

Each file holds the researched follow-up timeline for one case and is named
<videoId>.json, where videoId is the case `id` in cases.json. Checks:

  - required fields and types (top level, events, sources); no unknown keys
  - id matches the file name and exists in cases.json
  - dates are YYYY-MM-DD / YYYY-MM / YYYY and agree with datePrecision
  - events are sorted ascending by date
  - every event has >= 1 source, every source URL is https
  - afterVideo agrees with the case's publishedAt in cases.json (an event
    whose date range straddles the publish date may be either value)
  - noFollowupFound agrees with the events: true means no afterVideo events,
    false means at least one

Usage:
  python scripts/validate_followups.py            # validate every file
  python scripts/validate_followups.py ID [ID...] # validate only these ids

Exits non-zero when any file has an error.
"""
import calendar
import json
import re
import sys
from datetime import date
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "frontend/public/data"
FOLLOWUPS = DATA / "followups"

TOP_REQUIRED = {
    "id": str,
    "caseName": str,
    "researchedAt": str,
    "statusAsOf": str,
    "currentStatus": str,
    "events": list,
    "noFollowupFound": bool,
}
TOP_OPTIONAL = {"notes": str}
EVENT_REQUIRED = {
    "date": str,
    "datePrecision": str,
    "title": str,
    "detail": str,
    "afterVideo": bool,
    "sources": list,
}
SOURCE_REQUIRED = {"title": str, "publisher": str, "url": str, "lang": str}
SOURCE_OPTIONAL = {"publishedAt": (str, type(None))}

DATE_RE = {
    "day": re.compile(r"^\d{4}-\d{2}-\d{2}$"),
    "month": re.compile(r"^\d{4}-\d{2}$"),
    "year": re.compile(r"^\d{4}$"),
}


def parse_range(value):
    """Return (precision, first_day, last_day) for a contract date, or None."""
    for precision, pattern in DATE_RE.items():
        if not pattern.match(value):
            continue
        parts = [int(p) for p in value.split("-")]
        try:
            if precision == "day":
                d = date(*parts)
                return precision, d, d
            if precision == "month":
                y, m = parts
                last = calendar.monthrange(y, m)[1]
                return precision, date(y, m, 1), date(y, m, last)
            (y,) = parts
            return precision, date(y, 1, 1), date(y, 12, 31)
        except ValueError:
            return None
    return None


def check_fields(obj, required, optional, where, errors):
    if not isinstance(obj, dict):
        errors.append(f"{where}: expected an object")
        return False
    for key, typ in required.items():
        if key not in obj:
            errors.append(f"{where}: missing required field '{key}'")
        elif not isinstance(obj[key], typ):
            errors.append(f"{where}: '{key}' has wrong type {type(obj[key]).__name__}")
        elif typ is str and not obj[key].strip():
            errors.append(f"{where}: '{key}' is empty")
    for key, typ in optional.items():
        if key in obj and not isinstance(obj[key], typ):
            errors.append(f"{where}: '{key}' has wrong type {type(obj[key]).__name__}")
    unknown = set(obj) - set(required) - set(optional)
    if unknown:
        errors.append(f"{where}: unknown field(s) {sorted(unknown)}")
    return True


def validate(path, cases_by_id):
    errors = []
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return [f"cannot parse JSON: {exc}"]
    if not check_fields(doc, TOP_REQUIRED, TOP_OPTIONAL, "top level", errors):
        return errors

    case_id = doc.get("id")
    if case_id != path.stem:
        errors.append(f"id {case_id!r} does not match file name {path.stem!r}")
    case = cases_by_id.get(case_id)
    if case is None:
        errors.append(f"id {case_id!r} not found in cases.json")
    published = None
    if case is not None:
        published = date.fromisoformat(case["publishedAt"][:10])

    for key in ("researchedAt", "statusAsOf"):
        value = doc.get(key)
        if isinstance(value, str) and (parse_range(value) or (None,))[0] != "day":
            errors.append(f"'{key}' must be a valid YYYY-MM-DD date, got {value!r}")

    events = doc.get("events") if isinstance(doc.get("events"), list) else []
    prev_start = None
    after_count = 0
    for i, event in enumerate(events):
        where = f"events[{i}]"
        if not check_fields(event, EVENT_REQUIRED, {}, where, errors):
            continue
        value = event.get("date")
        rng = parse_range(value) if isinstance(value, str) else None
        if rng is None:
            errors.append(f"{where}: invalid date {value!r}")
        else:
            precision, start, end = rng
            if event.get("datePrecision") != precision:
                errors.append(
                    f"{where}: datePrecision {event.get('datePrecision')!r} "
                    f"does not match date {value!r} ({precision})"
                )
            if prev_start is not None and start < prev_start:
                errors.append(f"{where}: date {value!r} is earlier than the previous event")
            prev_start = start
            after = event.get("afterVideo")
            if published is not None and isinstance(after, bool):
                if start > published and not after:
                    errors.append(f"{where}: date {value!r} is after video publish {published} but afterVideo is false")
                elif end <= published and after:
                    errors.append(f"{where}: date {value!r} is not after video publish {published} but afterVideo is true")
        if event.get("afterVideo") is True:
            after_count += 1

        sources = event.get("sources") if isinstance(event.get("sources"), list) else []
        if not sources:
            errors.append(f"{where}: needs at least one source")
        for j, src in enumerate(sources):
            swhere = f"{where}.sources[{j}]"
            if not check_fields(src, SOURCE_REQUIRED, SOURCE_OPTIONAL, swhere, errors):
                continue
            url = src.get("url")
            if isinstance(url, str) and not re.match(r"^https://[^\s/]+\.[^\s/]+", url):
                errors.append(f"{swhere}: url must be an absolute https URL, got {url!r}")
            pub = src.get("publishedAt")
            if isinstance(pub, str) and parse_range(pub) is None:
                errors.append(f"{swhere}: invalid publishedAt {pub!r}")

    nff = doc.get("noFollowupFound")
    if nff is True and after_count:
        errors.append(f"noFollowupFound is true but {after_count} event(s) have afterVideo true")
    if nff is False and not after_count:
        errors.append("noFollowupFound is false but no event has afterVideo true")
    return errors


def main(argv):
    cases = json.loads((DATA / "cases.json").read_text(encoding="utf-8"))["cases"]
    cases_by_id = {c["id"]: c for c in cases}
    if argv:
        paths = [FOLLOWUPS / f"{case_id}.json" for case_id in argv]
    else:
        paths = sorted(FOLLOWUPS.glob("*.json"))
    if not paths:
        print(f"no follow-up files found in {FOLLOWUPS}")
        return 0
    failed = 0
    for path in paths:
        if not path.exists():
            print(f"FAIL {path.name}: file not found")
            failed += 1
            continue
        errors = validate(path, cases_by_id)
        if errors:
            failed += 1
            print(f"FAIL {path.name}")
            for err in errors:
                print(f"  - {err}")
    print(f"{len(paths) - failed}/{len(paths)} follow-up files valid")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
