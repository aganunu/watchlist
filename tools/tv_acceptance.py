"""Run scoped physical Watchlist STAGING acceptance via Android Debug Bridge."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "android"))
from verify_update import EXPECTED_PACKAGE, inspect, validate_update

COMPONENT = EXPECTED_PACKAGE + "/io.github.aganunu.watchlistnative.MainActivity"
TEST_PACKAGE = EXPECTED_PACKAGE + ".test"
RUNNER = TEST_PACKAGE + "/io.github.aganunu.watchlistnative.UpdateVerifierFixture"
KEYS = {name.lower(): "KEYCODE_DPAD_" + name for name in ("UP", "DOWN", "LEFT", "RIGHT", "CENTER")}
KEYS.update(back="KEYCODE_BACK", pageup="KEYCODE_PAGE_UP", pagedown="KEYCODE_PAGE_DOWN")
PNG = bytes.fromhex("89504e470d0a1a0a")
PLAYBACK = re.compile(
    r"WatchlistPlayback:\s+(first-frame|seek|state=\d+|error=\d+|open-timeout|rate-limit retryMs=\d+|"
    r"http=\d{3} rangeStart=\d+ requestedLength=-?\d+ contentLength=-?\d+|"
    r"return ready=(?:true|false) ended=(?:true|false) journaled=(?:true|false)|"
    r"source=(?:https|embedded-torrserver|torrserver|bundled) target=(?:none|verified) format=(?:hls|mp4|webm|auto))"
    r" posMs=(-?\d+) durationMs=(-?\d+)\s*$"
)


def playback_events(lines):
    matches = [PLAYBACK.search(line) for line in lines]
    return [dict(event=match[1], positionMs=int(match[2]), durationMs=int(match[3]))
            for match in matches if match]


def has_playback_evidence(events, mode):
    source = {"dpad": "bundled", "torrent-dpad": "torrserver",
              "embedded-torrent-dpad": "embedded-torrserver"}.get(mode, "https")
    starts = [index for index,row in enumerate(events) if row["event"].startswith("source="+source+" ")]
    if len(starts)<2:
        return False
    initial = events[starts[-2]:starts[-1]]
    reopened = events[starts[-1]:]
    if mode == "embedded-torrent-dpad" and (
        not any(re.match(r"http=206 rangeStart=[1-9][0-9]* ", row["event"]) for row in initial)
        or not any(row["event"] == "first-frame" for row in reopened)
    ):
        return False
    return (any(row["event"] == "first-frame" for row in initial)
            and sum(row["event"] == "seek" for row in initial) >= 2
            and any(row["event"] == "state=3" for row in reopened))


def run(argv, timeout=30):
    return subprocess.check_output([str(arg) for arg in argv], stderr=subprocess.PIPE, timeout=timeout)


def decode(payload):
    return payload.decode("utf-8", errors="replace")


def select(adb, serial):
    devices = [line.split()[0] for line in decode(run([adb, "devices"])).splitlines()
               if re.fullmatch(r"[^\s]+\s+device", line)]
    remote = [value for value in devices if re.fullmatch(r"\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}", value)]
    if not serial and len(remote) == 1:
        return remote[0]
    if serial not in devices or serial not in remote:
        raise ValueError("Select exactly one connected physical IPv4 ADB device with --serial.")
    return serial


class Television:
    def __init__(self, adb, serial, output):
        self.adb = adb
        self.serial = select(adb, serial)
        self.output = output

    def execute(self, *args, timeout=30):
        return run([self.adb, "-s", self.serial, *args], timeout)

    def shell(self, *args, timeout=30):
        return decode(self.execute("shell", shlex.join(args), timeout=timeout))

    def installed(self):
        dump = self.shell("dumpsys", "package", EXPECTED_PACKAGE)
        version = re.search(r"^\s*versionCode=(\d+)\b", dump, re.M)
        name = re.search(r"^\s*versionName=([^\r\n]+)", dump, re.M)
        installed = re.search(r"^\s*firstInstallTime=([^\r\n]+)", dump, re.M)
        if not (version and name and installed):
            raise ValueError("Watchlist STAGING package is required for in-place acceptance.")
        return dict(versionCode=int(version[1]), versionName=name[1], firstInstallTime=installed[1])

    def upgrade(self, apk, tools):
        locations = self.shell("pm", "path", EXPECTED_PACKAGE).splitlines()
        if len(locations) != 1 or not re.fullmatch(r"package:/[A-Za-z0-9._/+=~-]+/base\.apk", locations[0]):
            raise ValueError("Could not verify the single installed base APK.")
        before = self.installed()
        with tempfile.TemporaryDirectory(prefix="watchlist-installed-") as directory:
            installed = Path(directory) / "base.apk"
            self.execute("pull", locations[0].removeprefix("package:"), installed, timeout=120)
            old, new = inspect(installed, tools), inspect(apk, tools)
        if old[0] != before["versionCode"]:
            raise ValueError("The installed version changed during verification.")
        validate_update(old, new)
        if "Success" not in decode(self.execute("install", "-r", apk, timeout=180)):
            raise ValueError("ADB did not confirm the update.")
        after = self.installed()
        if after["versionCode"] != new[0] or after["firstInstallTime"] != before["firstInstallTime"]:
            raise ValueError("Post-update version or original install time did not match.")
        return after

    def confirm_foreground(self):
        window = self.shell("dumpsys", "window")
        focus = next((line for line in window.splitlines() if "mCurrentFocus=" in line), "")
        accepted={COMPONENT,EXPECTED_PACKAGE+"/.MainActivity"}
        if not any(component in focus for component in accepted):
            raise ValueError("The Watchlist main screen is outside the foreground. Stopped the D-pad sequence.")

    def screenshot(self, name):
        # Xiaomi prints vendor diagnostics before the PNG on exec-out.
        raw = self.execute("exec-out", "screencap", "-p", timeout=15)
        start = raw.find(PNG)
        if start < 0:
            raise ValueError("ADB returned no PNG.")
        end = raw.find(bytes.fromhex("0000000049454e44ae426082"), start)
        if end < 0:
            raise ValueError("ADB returned an incomplete PNG.")
        path = self.output / (name + ".png")
        path.write_bytes(raw[start:end + 12])
        return path.name

    def install_fixture(self, apk, tools):
        if "package:"+TEST_PACKAGE in self.shell("pm","list","packages",TEST_PACKAGE).splitlines():
            raise ValueError("The test runner already exists. Omit --test-apk to reuse it.")
        aapt=tools/("aapt.exe" if os.name=="nt" else "aapt")
        badging=decode(run([aapt,"dump","badging",apk]))
        package=re.search(r"^package: name='([^']+)'",badging,re.M)
        if not package or package[1]!=TEST_PACKAGE:
            raise ValueError("The fixture APK must be the Watchlist instrumentation package.")
        if "Success" not in decode(self.execute("install",apk,timeout=120)):
            raise ValueError("ADB did not install the verified instrumentation package.")

    def playback(self, mode, torrent):
        args = ["am", "instrument", "-w", "-r", "-e", "fixture", mode]
        if mode in {"torrent-dpad", "embedded-torrent-dpad"}:
            args.extend(["-e", "torrent", torrent])
        result = self.shell(*args, RUNNER, timeout=120)
        if "PASS: native center" not in result or not re.search(r"^INSTRUMENTATION_CODE: -1\s*$", result, re.M):
            stage=re.search(r"Native remote stage timed out: ([a-z ]{1,60})", result)
            suffix=": "+stage[1].strip() if stage else ""
            raise ValueError("The native playback fixture did not pass"+suffix+".")
        return "PASS"

    def events(self, since):
        lines = self.shell("logcat","-b","main","-d","-v","epoch","-s","WatchlistPlayback:D").splitlines()
        def current(line):
            stamp=re.match(r"^\s*([0-9]{9,12})\.[0-9]+\s",line)
            return stamp and int(stamp[1])>=since
        return playback_events(line for line in lines if current(line))


ENGINE_ORIGIN = "https://watchlist-engine.invalid"
EXTERNAL_TORRSERVER = "http://127.0.0.1:8090"


def torrent_url(value):
    origin = ENGINE_ORIGIN if value.startswith(ENGINE_ORIGIN + "/") else EXTERNAL_TORRSERVER
    if not re.fullmatch(re.escape(origin) + r"/stream/[A-Za-z0-9_.~-]+\.(?:mp4|webm|mkv)"
                        r"\?link=[a-f0-9]{40}&index=[1-9][0-9]{0,5}&play", value):
        raise argparse.ArgumentTypeError("Expected an exact external loopback or embedded TorrServer file stream.")
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sdk = Path(os.environ.get("ANDROID_HOME") or Path(os.environ.get("LOCALAPPDATA", "")) / "Android" / "Sdk")
    executable = "adb.exe" if os.name == "nt" else "adb"
    parser.add_argument("--adb", default=shutil.which(executable) or sdk / "platform-tools" / executable)
    parser.add_argument("--serial")
    parser.add_argument("--output", type=Path, required=True, help="New directory for screenshots and report.")
    parser.add_argument("--apk", type=Path, help="Optional verified in-place STAGING update.")
    parser.add_argument("--build-tools", type=Path, default=sdk / "build-tools" / "35.0.0")
    parser.add_argument("--steps", nargs="+", choices=KEYS, default=[])
    parser.add_argument("--test-apk", type=Path, help="Optional Watchlist instrumentation APK installed for this run only.")
    parser.add_argument("--playback", choices=["dpad", "open-mp4-dpad", "spring-dpad", "cosmos-dpad", "tears-dpad", "xiph-dpad", "sintel-dpad", "torrent-dpad", "embedded-torrent-dpad"])
    parser.add_argument("--torrent", type=torrent_url)
    options = parser.parse_args()
    torrent_modes = {"torrent-dpad": EXTERNAL_TORRSERVER, "embedded-torrent-dpad": ENGINE_ORIGIN}
    expected_origin = torrent_modes.get(options.playback)
    if bool(expected_origin) != bool(options.torrent):
        parser.error("--torrent is required only for the two TorrServer playback modes")
    if expected_origin and not options.torrent.startswith(expected_origin + "/"):
        parser.error("The stream origin must match the selected TorrServer playback mode")
    if options.test_apk and not options.playback:
        parser.error("--test-apk requires a playback mode")
    options.output.mkdir(parents=True, exist_ok=False)
    report = {"startedAt": datetime.now(timezone.utc).isoformat(), "screenshots": []}
    tv = since = None
    fixture_installed=False
    try:
        tv = Television(options.adb, options.serial, options.output)
        report["serial"] = tv.serial
        features = tv.shell("pm", "list", "features")
        if "android.software.leanback" not in features and "android.hardware.type.television" not in features:
            raise ValueError("The selected device does not advertise Android TV.")
        report["installedBefore"] = tv.installed()
        if options.apk:
            report["installedAfter"] = tv.upgrade(options.apk, options.build_tools)
        epoch = tv.shell("date","+%s").strip()
        if not re.fullmatch(r"[0-9]{9,12}",epoch):
            raise ValueError("Unexpected device log timestamp.")
        since=int(epoch)
        tv.shell("am", "start", "-W", "-n", COMPONENT)
        tv.confirm_foreground()
        report["screenshots"].append(tv.screenshot("00-start"))
        for index, key in enumerate(options.steps, 1):
            tv.confirm_foreground()
            tv.shell("input", "keyevent", KEYS[key])
            tv.confirm_foreground()
            report["screenshots"].append(tv.screenshot(f"{index:02d}-{key}"))
        if options.playback:
            if options.test_apk:
                tv.install_fixture(options.test_apk,options.build_tools)
                fixture_installed=True
            report["playback"] = tv.playback(options.playback, options.torrent)
        report["result"] = "PASS"
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        # A failed command may contain a private media URL. Do not print argv.
        report["result"] = "FAIL"
        report["reason"] = str(error) if isinstance(error, ValueError) else type(error).__name__
    finally:
        if tv and since:
            try:
                report["playbackEvents"] = tv.events(since)
                if options.playback and report["result"] == "PASS":
                    for _ in range(4):
                        if has_playback_evidence(report["playbackEvents"],options.playback):
                            break
                        time.sleep(.25)
                        report["playbackEvents"] = tv.events(since)
                    else:
                        report.update(result="FAIL", reason="Missing Media3 first-frame, seek or reopen evidence.")
            except (OSError, subprocess.SubprocessError):
                report.update(result="FAIL", reason="Could not collect Media3 events.")
        if fixture_installed:
            try:
                if "Success" not in decode(tv.execute("uninstall",TEST_PACKAGE)):
                    raise ValueError("ADB did not confirm removal of this run's test package.")
            except (OSError,ValueError,subprocess.SubprocessError):
                report.update(result="FAIL", reason="Could not remove this run's test package.")
        (options.output / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(report["result"] + " " + str(options.output / "report.json"))
    return int(report["result"] != "PASS")


if __name__ == "__main__":
    raise SystemExit(main())
