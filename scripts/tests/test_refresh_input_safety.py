"""Offline tests for refresh.py's untrusted-input handling (no network, no API spend).

Covers classifier-reply validation and keeping the YouTube API key out of
request URLs and error messages.
Run:  python -m pytest scripts/tests   (or: python -m unittest discover scripts/tests)
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest import mock

import httpx

SCRIPTS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS))

import refresh  # noqa: E402

SECRET = "AIzaSy-test-secret-key"


class SanitizeClassificationTest(unittest.TestCase):
    def test_valid_reply_is_kept(self):
        raw = {
            "caseName": "Case", "country": "日本", "city": "東京",
            "lat": 35.6, "lon": 139.7, "crimeYear": 1999, "resolveYear": 2001,
            "caseType": "murder", "status": "solved", "tags": ["懸案"],
        }
        self.assertEqual(refresh.sanitize_classification(raw), raw)

    def test_html_in_year_is_dropped(self):
        out = refresh.sanitize_classification(
            {"caseName": "x", "crimeYear": "<img src=x onerror=alert(1)>", "resolveYear": "1990s"}
        )
        self.assertNotIn("crimeYear", out)
        self.assertNotIn("resolveYear", out)

    def test_years_are_coerced_to_int(self):
        out = refresh.sanitize_classification({"crimeYear": "1987", "resolveYear": 2003.0})
        self.assertEqual(out, {"crimeYear": 1987, "resolveYear": 2003})
        for bad in (True, 12, 99999, 1987.5, None, [1987]):
            self.assertNotIn("crimeYear", refresh.sanitize_classification({"crimeYear": bad}))

    def test_bad_coords_drop_the_pair(self):
        for lat, lon in (("35", 139.0), (35.0, None), (95.0, 10.0), (10.0, 181.0),
                         (float("nan"), 1.0), (True, 1.0)):
            out = refresh.sanitize_classification({"lat": lat, "lon": lon})
            self.assertNotIn("lat", out)
            self.assertNotIn("lon", out)
        self.assertEqual(refresh.sanitize_classification({"lat": 1, "lon": -2}),
                         {"lat": 1.0, "lon": -2.0})

    def test_non_string_fields_and_tags_are_dropped(self):
        out = refresh.sanitize_classification(
            {"caseName": {"x": 1}, "city": 5, "status": ["solved"], "tags": ["a", 3, None, "b"]}
        )
        self.assertEqual(out, {"tags": ["a", "b"]})
        self.assertNotIn("tags", refresh.sanitize_classification({"tags": "a,b"}))

    def test_valid_points_are_kept_unchanged(self):
        points = [
            {"lat": 27.1753, "lon": 78.0098, "country": "印度", "city": "阿格拉", "label": "故事 1"},
            {"lat": 21.87, "lon": -78.49, "city": "加勒比海", "label": "中點"},
        ]
        self.assertEqual(refresh.sanitize_classification({"points": points}), {"points": points})

    def test_invalid_points_are_dropped(self):
        out = refresh.sanitize_classification({"points": [
            {"lat": "35", "lon": 139.0},
            {"lat": 95.0, "lon": 10.0},
            {"lat": 10.0},
            "not a point",
            {"lat": 1, "lon": 2, "label": "<b>x</b>", "city": 5, "country": None},
        ]})
        self.assertEqual(out, {"points": [{"lat": 1.0, "lon": 2.0, "label": "<b>x</b>"}]})

    def test_points_omitted_when_none_valid(self):
        for bad in ([], [{"lat": None, "lon": 1}], "points", [3]):
            self.assertNotIn("points", refresh.sanitize_classification({"points": bad}))

    def test_non_dict_reply_yields_empty(self):
        for bad in ([], "text", 3, None):
            self.assertEqual(refresh.sanitize_classification(bad), {})

    def test_build_payload_never_emits_invalid_year(self):
        video = {"id": "v1", "snippet": {"title": "t"}, "statistics": {}}
        payload = refresh.build_payload(
            [video], {"v1": {"caseName": "c", "crimeYear": "<b>x</b>", "country": "日本"}}
        )
        case = next(c for c in payload["cases"] if c["id"] == "v1")
        self.assertIsNone(case["crimeYear"])


class YouTubeKeyTest(unittest.TestCase):
    def run_get(self, handler):
        with mock.patch.object(refresh, "YT_API_KEY", SECRET):
            with httpx.Client(transport=httpx.MockTransport(handler)) as client:
                return refresh.yt_get(client, "videos", {"part": "snippet", "id": "a"})

    def test_key_is_sent_as_header_not_query(self):
        seen = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["url"] = str(request.url)
            seen["header"] = request.headers.get("X-Goog-Api-Key")
            return httpx.Response(200, json={"items": []})

        self.assertEqual(self.run_get(handler), {"items": []})
        self.assertNotIn(SECRET, seen["url"])
        self.assertNotIn("key=", seen["url"])
        self.assertEqual(seen["header"], SECRET)

    def test_http_error_message_has_no_key(self):
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(403, json={"error": {"message": f"bad key {SECRET}"}})

        with self.assertRaises(refresh.YouTubeAPIError) as ctx:
            self.run_get(handler)
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertNotIn(SECRET, str(ctx.exception))
        self.assertIn("403", str(ctx.exception))
        self.assertIsNone(ctx.exception.__cause__)
        self.assertTrue(ctx.exception.__suppress_context__)

    def test_transport_error_message_has_no_key(self):
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError(f"boom {SECRET}", request=request)

        with self.assertRaises(refresh.YouTubeAPIError) as ctx:
            self.run_get(handler)
        self.assertNotIn(SECRET, str(ctx.exception))

    def test_missing_playlist_404_still_returns_partial(self):
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(404, json={"error": {"message": "not found"}})

        with mock.patch.object(refresh, "YT_API_KEY", SECRET):
            with httpx.Client(transport=httpx.MockTransport(handler)) as client:
                self.assertEqual(refresh.fetch_playlist_video_ids(client, "UUMOx"), [])


if __name__ == "__main__":
    unittest.main()
