"""Run packaged TorrServer instrumentation on an already provisioned Android TV."""

import argparse
from pathlib import Path
import subprocess

APP = "io.github.aganunu.watchlistnative.staging"
RUNNER = "io.github.aganunu.watchlistnative.UpdateVerifierFixture"
PASS = "PASS: Android embedded engine, loopback auth, crash restart and idle reclaim"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--adb", default="adb")
    parser.add_argument("--serial", help="ADB serial. Required if more than one device is attached.")
    parser.add_argument("--apk", type=Path, help="Optional same-signer Watchlist APK to install with -r.")
    parser.add_argument("--test-apk", type=Path, help="Optional matching instrumentation APK to install with -r.")
    args = parser.parse_args()
    command = [args.adb] + (["-s", args.serial] if args.serial else [])

    def run(*parts, timeout=30):
        result = subprocess.run([*command, *map(str, parts)], check=True,
                                text=True, capture_output=True, timeout=timeout)
        return result.stdout.strip()

    print("Device platform:", run("shell", "getprop", "ro.build.version.release"))
    print("Advertised ABIs:", run("shell", "getprop", "ro.product.cpu.abilist"))
    for apk in (args.apk, args.test_apk):
        if apk:
            print(run("install", "-r", apk.resolve(strict=True), timeout=120))
    print(run("shell", "pm", "path", APP))
    report = run("shell", "am", "instrument", "-w", "-e", "fixture", "embedded-engine",
                 f"{APP}.test/{RUNNER}", timeout=90)
    print(report)
    if PASS not in report or "INSTRUMENTATION_CODE: -1" not in report:
        raise SystemExit("Embedded Android acceptance did not pass.")


if __name__ == "__main__":
    try:
        main()
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        raise SystemExit(f"ADB failed: {error.stderr or error.stdout or error}") from None
