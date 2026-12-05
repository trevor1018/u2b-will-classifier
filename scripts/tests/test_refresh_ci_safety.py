"""Offline tests for refresh.py's CI safety guards (no network, no API spend).

Run:  python -m pytest scripts/tests   (or: python -m unittest discover scripts/tests)
Needs the scripts/requirements.txt deps installed (httpx, python-dotenv, anthropic).
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS))

import anthropic  # noqa: E402

import refresh  # noqa: E402


def video(vid: str, title: str) -> dict:
    return {
        "id": vid,
        "snippet": {"title": title, "description": "", "publishedAt": "2026-01-01T00:00:00Z"},
        "statistics": {"viewCount": "1"},
    }


def classified(i: int) -> dict:
    return {
        "caseName": f"Case {i}",
        "country": "日本",
        "city": "東京",
        "lat": 35.0 + i / 100,
        "lon": 139.0 + i / 100,
        "caseType": "murder",
        "status": "solved",
    }


class FakeMessages:
    def __init__(self, behaviour):
        self.behaviour = behaviour
        self.calls = 0

    def create(self, **kwargs):
        self.calls += 1
        return self.behaviour(self.calls)


class FakeAnthropic:
    messages: FakeMessages

    def __init__(self, *args, **kwargs):
        pass


class RefreshSafetyTest(unittest.TestCase):
    N_CACHED = 20

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.output = self.dir / "cases.json"
        self.raw = self.dir / "raw_videos.json"
        self.cls_cache = self.dir / "classifications.json"

        self.videos = [video(f"v{i:02d}", f"Video {i}") for i in range(self.N_CACHED)]
        self.raw.write_text(json.dumps(self.videos), encoding="utf-8")
        self.cache = {v["id"]: classified(i) for i, v in enumerate(self.videos)}
        self.cls_cache.write_text(json.dumps(self.cache), encoding="utf-8")

        patches = [
            mock.patch.object(refresh, "OUTPUT", self.output),
            mock.patch.object(refresh, "RAW_CACHE", self.raw),
            mock.patch.object(refresh, "CLASSIFICATION_CACHE", self.cls_cache),
            mock.patch.object(refresh, "YT_API_KEY", "dummy-yt"),
            mock.patch.object(refresh, "ANTHROPIC_API_KEY", "dummy-anthropic"),
            # Nominatim is free but still network — never hit it from tests.
            mock.patch.object(refresh, "geocode_missing_coords", return_value=0),
            mock.patch.object(refresh, "fallback_to_mock", side_effect=AssertionError("mock fallback called")),
            mock.patch.dict(os.environ, {}, clear=False),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        os.environ.pop("CI", None)
        os.environ.pop("GITHUB_ACTIONS", None)

    # -- helpers ---------------------------------------------------------
    def run_main(self, *argv: str) -> int:
        with mock.patch.object(sys, "argv", ["refresh.py", *argv]):
            return refresh.main()

    def write_previous(self, videos=None, cache=None) -> str:
        payload = refresh.build_payload(videos or self.videos, cache or self.cache)
        text = json.dumps(payload, ensure_ascii=False, indent=2)
        self.output.write_text(text, encoding="utf-8")
        return text

    def add_new_videos(self, n: int) -> list[str]:
        new = [video(f"new{i}", f"New {i}") for i in range(n)]
        self.raw.write_text(json.dumps(self.videos + new), encoding="utf-8")
        return [v["id"] for v in new]

    def fake_llm(self, behaviour) -> FakeMessages:
        msgs = FakeMessages(behaviour)
        FakeAnthropic.messages = msgs
        p = mock.patch.object(anthropic, "Anthropic", FakeAnthropic)
        p.start()
        self.addCleanup(p.stop)
        return msgs

    # -- missing YouTube key ---------------------------------------------
    def test_ci_missing_youtube_key_exits_2_without_writing(self):
        before = self.write_previous()
        os.environ["CI"] = "true"
        with mock.patch.object(refresh, "YT_API_KEY", ""):
            self.assertEqual(self.run_main(), 2)
        self.assertEqual(self.output.read_text(encoding="utf-8"), before)

    def test_no_mock_flag_missing_youtube_key_exits_2(self):
        with mock.patch.object(refresh, "YT_API_KEY", ""):
            self.assertEqual(self.run_main("--no-mock"), 2)
        self.assertFalse(self.output.exists())

    def test_local_missing_key_never_overwrites_real_cases_with_mock(self):
        before = self.write_previous()
        with mock.patch.object(refresh, "YT_API_KEY", ""):
            self.assertEqual(self.run_main(), 2)
        self.assertEqual(self.output.read_text(encoding="utf-8"), before)

    def test_local_missing_key_still_uses_mock_on_fresh_checkout(self):
        with mock.patch.object(refresh, "YT_API_KEY", ""), \
                mock.patch.object(refresh, "fallback_to_mock") as fb:
            self.assertEqual(self.run_main(), 0)
        fb.assert_called_once()

    # -- fatal LLM errors ------------------------------------------------
    def test_credit_exhausted_writes_partial_payload_and_exits_3(self):
        self.write_previous()
        new_ids = self.add_new_videos(3)

        def boom(_n):
            raise Exception(
                "Error code: 400 - {'type': 'error', 'error': {'type': "
                "'invalid_request_error', 'message': 'Your credit balance is "
                "too low to access the Anthropic API.'}}"
            )

        msgs = self.fake_llm(boom)
        self.assertEqual(self.run_main(), 3)
        self.assertEqual(msgs.calls, 1, "should bail on the first fatal error")
        cases = {c["id"]: c for c in json.loads(self.output.read_text(encoding="utf-8"))["cases"]}
        self.assertEqual(len(cases), self.N_CACHED + 3)
        self.assertEqual(cases["v00"]["caseName"], "Case 0")
        for vid in new_ids:
            self.assertEqual(cases[vid]["caseType"], "other")

    def test_authentication_error_class_is_fatal(self):
        self.add_new_videos(2)

        class AuthenticationError(Exception):
            pass

        def boom(_n):
            raise AuthenticationError("Error code: 401 - invalid x-api-key")

        msgs = self.fake_llm(boom)
        self.assertEqual(self.run_main(), 3)
        self.assertEqual(msgs.calls, 1)

    def test_ci_missing_anthropic_key_with_new_videos_exits_3(self):
        self.add_new_videos(1)
        os.environ["CI"] = "true"
        with mock.patch.object(refresh, "ANTHROPIC_API_KEY", ""):
            self.assertEqual(self.run_main(), 3)
        self.assertTrue(self.output.exists())

    def test_local_missing_anthropic_key_is_not_an_error(self):
        self.add_new_videos(1)
        with mock.patch.object(refresh, "ANTHROPIC_API_KEY", ""):
            self.assertEqual(self.run_main(), 0)

    # -- non-fatal per-video failures ------------------------------------
    def test_per_video_parse_failure_is_reported_but_not_fatal(self):
        self.add_new_videos(2)

        class Reply:
            def __init__(self, text):
                self.content = [type("B", (), {"text": text})()]

        def flaky(n):
            return Reply("not json" if n == 1 else json.dumps(classified(99)))

        msgs = self.fake_llm(flaky)
        os.environ["GITHUB_ACTIONS"] = "true"
        with mock.patch("sys.stdout") as out:
            self.assertEqual(self.run_main(), 0)
        self.assertEqual(msgs.calls, 2)
        printed = "".join(str(c.args[0]) for c in out.write.call_args_list if c.args)
        self.assertIn("::warning", printed)
        self.assertIn("new0", printed)

    # -- happy path ------------------------------------------------------
    def test_all_cached_rewrites_identical_payload(self):
        before = self.write_previous()
        self.fake_llm(lambda n: self.fail("LLM must not be called when all cached"))
        self.assertEqual(self.run_main(), 0)
        after = json.loads(self.output.read_text(encoding="utf-8"))
        self.assertEqual(after["cases"], json.loads(before)["cases"])

    # -- sanity guard ----------------------------------------------------
    def test_guard_refuses_case_count_drop(self):
        bigger = self.videos + [video(f"old{i}", f"Old {i}") for i in range(5)]
        before = self.write_previous(videos=bigger)
        self.assertEqual(self.run_main(), 4)
        self.assertEqual(self.output.read_text(encoding="utf-8"), before)
        self.assertEqual(self.run_main("--allow-shrink"), 0)
        self.assertEqual(len(json.loads(self.output.read_text(encoding="utf-8"))["cases"]), self.N_CACHED)

    def test_guard_allows_small_drop(self):
        # 20 -> 19 is 95%: allowed (a deleted video shouldn't block the week).
        self.write_previous()
        self.raw.write_text(json.dumps(self.videos[:-1]), encoding="utf-8")
        self.assertEqual(self.run_main(), 0)

    def test_guard_refuses_mass_coordinate_loss(self):
        before = self.write_previous()
        stripped = {
            vid: {**cl, "lat": None, "lon": None, "country": None}
            for vid, cl in self.cache.items()
        }
        self.cls_cache.write_text(json.dumps(stripped), encoding="utf-8")
        self.assertEqual(self.run_main("--skip-classify"), 4)
        self.assertEqual(self.output.read_text(encoding="utf-8"), before)

    def test_check_payload_sanity_thresholds(self):
        def payload(n_cases, n_without_coords=0):
            return {"cases": [
                {"id": str(i), "lat": None if i < n_without_coords else 1.0, "lon": 1.0}
                for i in range(n_cases)
            ]}

        prev = payload(100)
        self.assertIsNone(refresh.check_payload_sanity(payload(95), prev))
        self.assertIn("drop", refresh.check_payload_sanity(payload(94), prev))
        self.assertIsNone(refresh.check_payload_sanity(payload(100, 10), prev))
        self.assertIn("coordinates", refresh.check_payload_sanity(payload(100, 11), prev))
        self.assertIsNone(refresh.check_payload_sanity(payload(3), None))


if __name__ == "__main__":
    unittest.main()
