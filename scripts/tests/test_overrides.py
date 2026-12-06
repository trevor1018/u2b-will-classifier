"""Offline tests for the overrides layer (stdlib only, no network).

Run:  python -m unittest discover scripts/tests -p "test_overrides.py"
"""
from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import apply_overrides as cli  # noqa: E402
from overrides import OverrideError, apply_overrides, load_overrides  # noqa: E402


def case(vid: str, **kw) -> dict:
    base = {"id": vid, "caseName": "x", "country": "日本", "city": "東京",
            "lat": 35.0, "lon": 139.0, "crimeYear": 1990, "resolveYear": None,
            "caseType": "murder", "status": "cold"}
    base.update(kw)
    return base


class ApplyOverridesTest(unittest.TestCase):
    def setUp(self):
        self.warnings: list[str] = []

    def apply(self, cases, overrides):
        return apply_overrides(cases, overrides, warn=self.warnings.append)

    def test_applies_fields_and_ignores_underscore_keys(self):
        cases = [case("a")]
        n = self.apply(cases, {"a": {"lat": 35.6985, "lon": 139.77, "status": "solved",
                                     "_why": "typo", "_src": "note"}})
        self.assertEqual(n, 1)
        self.assertEqual(cases[0]["lat"], 35.6985)
        self.assertEqual(cases[0]["status"], "solved")
        self.assertNotIn("_why", cases[0])

    def test_idempotent(self):
        cases = [case("a")]
        ov = {"a": {"crimeYear": 1999, "resolveYear": 2025}}
        self.assertEqual(self.apply(cases, ov), 1)
        snapshot = copy.deepcopy(cases)
        self.assertEqual(self.apply(cases, ov), 0)
        self.assertEqual(cases, snapshot)

    def test_null_year_is_applied(self):
        cases = [case("a", resolveYear=1991)]
        self.apply(cases, {"a": {"resolveYear": None}})
        self.assertIsNone(cases[0]["resolveYear"])

    def test_null_city_is_applied(self):
        cases = [case("a", city="不詳")]
        self.apply(cases, {"a": {"city": None}})
        self.assertIsNone(cases[0]["city"])

    def test_unknown_id_warns_and_continues(self):
        cases = [case("a")]
        self.assertEqual(self.apply(cases, {"zzz": {"country": "香港"}, "a": {"country": "香港"}}), 1)
        self.assertEqual(len(self.warnings), 1)
        self.assertIn("zzz", self.warnings[0])

    def test_moving_multipin_case_requires_points(self):
        pts = [{"lat": 1.0, "lon": 2.0}]
        with self.assertRaises(OverrideError):
            self.apply([case("a", points=pts)], {"a": {"lat": 3.0, "lon": 4.0}})

        cases = [case("a", points=pts)]
        self.apply(cases, {"a": {"lat": 3.0, "lon": 4.0, "points": None}})
        self.assertNotIn("points", cases[0])

        new_pts = [{"lat": 3.0, "lon": 4.0, "label": "x"}]
        cases = [case("a", points=pts)]
        self.apply(cases, {"a": {"lat": 3.0, "lon": 4.0, "points": new_pts}})
        self.assertEqual(cases[0]["points"], new_pts)

    def test_rejects_bad_entries(self):
        bad = [
            {"a": {"viewCount": 1}},                  # field not overridable
            {"a": {"lat": 1.0}},                      # lat without lon
            {"a": {"lat": 91, "lon": 0}},             # out of range
            {"a": {"caseType": "homicide"}},          # unknown vocabulary
            {"a": {"status": "closed"}},
            {"a": {"crimeYear": "1990"}},
            {"a": {"country": ""}},
            {"a": {"country": None}},                 # only city may be cleared
            {"a": {"city": "  "}},
            {"a": {"points": []}},
            {"a": {"_why": "notes only"}},
        ]
        for ov in bad:
            with self.subTest(ov=ov), self.assertRaises(OverrideError):
                self.apply([case("a")], ov)


class CommittedDataTest(unittest.TestCase):
    def test_overrides_file_is_valid(self):
        self.assertTrue(load_overrides())

    def test_cases_json_is_in_sync(self):
        self.assertEqual(cli.main(["--check"]), 0)

    def test_cli_rewrites_only_overridden_cases(self):
        # A real override id, so the committed overrides.json hits the fixture.
        vid = next(iter(load_overrides()))
        payload = {"generatedAt": "t", "cases": [case(vid), case("b")]}
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "cases.json"
            p.write_text(cli.dump(payload), encoding="utf-8")
            self.assertEqual(cli.main(["--cases", str(p), "--check"]), 1)
            self.assertEqual(cli.main(["--cases", str(p)]), 0)
            self.assertEqual(cli.main(["--cases", str(p), "--check"]), 0)
            out = json.loads(p.read_text(encoding="utf-8"))
            self.assertEqual(out["generatedAt"], "t")
            self.assertEqual(out["cases"][1], case("b"))


if __name__ == "__main__":
    unittest.main()
