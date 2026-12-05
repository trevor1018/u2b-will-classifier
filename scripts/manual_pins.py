"""Retired: manual coordinate fixes now live in scripts/overrides.json.

The former PINS (which patched the gitignored classification cache) were
migrated there. Overrides are applied at the end of every refresh.py build
and offline with:

    python scripts/apply_overrides.py          # write cases.json
    python scripts/apply_overrides.py --check  # verify it is up to date
"""
import sys

if __name__ == "__main__":
    print(__doc__)
    sys.exit(1)
