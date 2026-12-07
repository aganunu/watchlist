"""Checks for physical acceptance input and the redacted playback evidence."""
import argparse
import unittest
from unittest.mock import patch

from tools import tv_acceptance as tv


class TelevisionAcceptanceTest(unittest.TestCase):
    def test_select_ignores_emulators_and_offline_devices(self):
        listing = b"List of devices attached\n192.168.0.15:5555 device\n192.168.0.22:5555 offline\nemulator-5580 device\n"
        with patch.object(tv, "run", return_value=listing):
            self.assertEqual(tv.select("adb", None), "192.168.0.15:5555")
            with self.assertRaises(ValueError):
                tv.select("adb", "emulator-5580")

    def test_local_stream_is_exact(self):
        url = "http://127.0.0.1:8090/stream/Licensed.S01E02.mp4?link=" + "a" * 40 + "&index=2&play"
        self.assertEqual(tv.torrent_url(url), url)
        for value in (url + "&cmd=x", url.replace("8090", "8000"), url.replace("S01", "S%2f01")):
            with self.assertRaises(argparse.ArgumentTypeError):
                tv.torrent_url(value)

    def test_playback_evidence_requires_https_or_torrent_source_and_reopen(self):
        lines = [
            "WatchlistPlayback: source=torrserver target=none format=mp4 posMs=0 durationMs=-1",
            "WatchlistPlayback: http=206 rangeStart=5 requestedLength=-1 contentLength=1000 posMs=5000 durationMs=23000",
            "WatchlistPlayback: first-frame posMs=5000 durationMs=23000",
            "WatchlistPlayback: seek posMs=10000 durationMs=23000",
            "WatchlistPlayback: seek posMs=5000 durationMs=23000",
            "WatchlistPlayback: source=torrserver target=none format=mp4 posMs=0 durationMs=-1",
            "WatchlistPlayback: state=3 posMs=5000 durationMs=23000",
            "WatchlistPlayback: illegal https://example.test/secret?token=hidden posMs=0 durationMs=-1",
        ]
        rows = tv.playback_events(lines)
        self.assertEqual(len(rows), len(lines) - 1)
        self.assertIn("http=206", rows[1]["event"])
        self.assertTrue(tv.has_playback_evidence(rows, "torrent-dpad"))
        self.assertFalse(tv.has_playback_evidence(rows[:-1], "torrent-dpad"))
        self.assertFalse(tv.has_playback_evidence(rows, "xiph-dpad"))

    def test_embedded_stream_evidence_requires_its_own_range_and_decoded_reopen(self):
        url = tv.ENGINE_ORIGIN + "/stream/Fixture.S01E02.mp4?link=" + "a" * 40 + "&index=2&play"
        self.assertEqual(tv.torrent_url(url), url)
        for value in (url.replace(".invalid", ".invalid.example"), url + "&auth=x", url.replace("index=2", "index=0")):
            with self.assertRaises(argparse.ArgumentTypeError):
                tv.torrent_url(value)
        flags = {"positionMs": 5000, "durationMs": 23000}
        events = ["source=embedded-torrserver target=none format=mp4",
                  "http=206 rangeStart=500 requestedLength=-1 contentLength=1000",
                  "first-frame", "seek", "seek",
                  "source=embedded-torrserver target=none format=mp4", "state=3", "first-frame"]

        def accepted(values, mode="embedded-torrent-dpad"):
            return tv.has_playback_evidence([dict(event=event, **flags) for event in values], mode)

        self.assertTrue(accepted(events))
        self.assertFalse(accepted(events, "torrent-dpad"))
        self.assertFalse(accepted(events[:1] + events[2:]))
        self.assertFalse(accepted([event.replace("rangeStart=500", "rangeStart=0") for event in events]))
        self.assertFalse(accepted(events[:-1]))

    def test_instrumentation_requests_raw_mode_and_checks_exact_success_code(self):
        instance = object.__new__(tv.Television)
        stream = tv.ENGINE_ORIGIN + "/stream/Fixture.mp4?link=" + "a" * 40 + "&index=1&play"
        marker = "PASS: native center, right and left keys, playback position and Back"
        with patch.object(instance, "shell", return_value=marker + "\nINSTRUMENTATION_CODE: -1\n") as shell:
            self.assertEqual(instance.playback("embedded-torrent-dpad", stream), "PASS")
            self.assertEqual(shell.call_args.args[:6], ("am", "instrument", "-w", "-r", "-e", "fixture"))
        for result in (marker, marker + "\nINSTRUMENTATION_CODE: -10\n"):
            with patch.object(instance, "shell", return_value=result):
                with self.assertRaisesRegex(ValueError, "fixture did not pass"):
                    instance.playback("embedded-torrent-dpad", stream)
