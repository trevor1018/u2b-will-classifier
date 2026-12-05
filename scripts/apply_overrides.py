"""Apply scripts/overrides.json to the committed cases.json, offline.

No API keys, no network: produces (or checks) a data-fix diff that touches
only the overridden cases.

Usage:
    python scripts/apply_overrides.py          # rewrite cases.json in place
    python scripts/apply_overrides.py --check  # exit 1 if applying would change anything
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

sys.path.insert(0, str(Path(__file__).resolve().parent))
from overrides import OverrideError, apply_overrides  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CASES_PATH = ROOT / "frontend" / "public" / "data" / "cases.json"


def dump(payload: dict) -> str:
    # Must match refresh.py's writer byte-for-byte so untouched cases don't diff.
    return json.dumps(payload, ensure_ascii=False, indent=2)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--check", action="store_true",
                   help="Don't write; exit 1 if cases.json is not up to date with overrides.json")
    p.add_argument("--cases", type=Path, default=CASES_PATH, help=argparse.SUPPRESS)
    args = p.parse_args(argv)

    original = args.cases.read_text(encoding="utf-8")
    payload = json.loads(original)
    try:
        changed = apply_overrides(payload["cases"])
    except OverrideError as e:
        print(f"✗ {e}", file=sys.stderr)
        return 2
    updated = dump(payload)

    if args.check:
        if updated != original:
            print(f"✗ {changed} case(s) in {args.cases.name} differ from overrides.json — "
                  "run: python scripts/apply_overrides.py", file=sys.stderr)
            return 1
        print("✓ cases.json is up to date with overrides.json")
        return 0

    if updated != original:
        args.cases.write_text(updated, encoding="utf-8")
    print(f"✓ applied overrides: {changed} case(s) changed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
