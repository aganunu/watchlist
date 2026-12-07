"""Watchlist APK and physical Android acceptance through ADB."""

import argparse
import os
from pathlib import Path
import re
import subprocess
import tempfile

APP = "io.github.aganunu.watchlistnative.staging"
NAMESPACE = "io.github.aganunu.watchlistnative"
RUNNER = NAMESPACE + ".UpdateVerifierFixture"
FIXTURES = {
    "embedded-engine": "PASS: Android embedded engine, loopback auth, crash restart and idle reclaim",
    "dpad": "PASS: native center, right and left keys, playback position and Back",
    "episode-journal": "PASS: episode journal isolation, reopen, progress and stale receipt",
}
OPEN_MEDIA = ("open-mp4-dpad", "spring-dpad", "cosmos-dpad", "xiph-dpad", "sintel-dpad")


def output(*command, timeout=30):
    argv = [*map(str, command)]
    if os.name == "nt" and Path(argv[0]).suffix.lower() in {".bat", ".cmd"}:
        if any(c in arg for arg in argv for c in '%!&|<>^"'):
            raise ValueError("SDK batch tool paths cannot contain Windows shell metacharacters.")
        argv = ["cmd.exe", "/d", "/c", subprocess.list2cmdline(argv)]
    return subprocess.run(argv, check=True, text=True,
                          capture_output=True, timeout=timeout).stdout.strip()


def sha_signers(tool, apk):
    verification = output(tool, "verify", "--print-certs", apk, timeout=60)
    values = re.findall(r"^Signer #[0-9]+ certificate SHA-256 digest: ([0-9a-f]{64})$", verification,
                        flags=re.I | re.M)
    if not values:
        raise ValueError("No verified APK signing certificate.")
    return sorted(value.lower() for value in values)


def check_update(args, adb, installed):
    badging = output(args.aapt, "dump", "badging", args.apk)
    release = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)'", badging, re.M)
    if not release or release.group(1) != APP:
        raise ValueError("Candidate is not the Watchlist test application.")
    detail = adb("shell", "dumpsys", "package", APP)
    previous = re.search(r"^\s*versionCode=([0-9]+)\b", detail, re.M)
    if not previous or int(release.group(2)) <= int(previous.group(1)):
        raise ValueError("Candidate APK must be newer than the existing package.")
    current = next((value.removeprefix("package:") for value in installed.splitlines()
                    if value.startswith("package:") and value.endswith("/base.apk")), None)
    if not current:
        raise ValueError("Can't identify installed base.apk.")
    with tempfile.TemporaryDirectory(prefix="watchlist-xiaomi-") as directory:
        prior_apk = Path(directory) / "base.apk"
        adb("pull", current, prior_apk, timeout=120)
        if sha_signers(args.apksigner, prior_apk) != sha_signers(args.apksigner, args.apk):
            raise ValueError("APK signing certificates differ. Existing installation preserved.")
    return int(previous.group(1)), int(release.group(2))


def preflight_instrumentation(args, adb):
    if not args.test_apk:
        return
    badging = output(args.aapt, "dump", "badging", args.test_apk)
    if not re.search(rf"^package: name='{re.escape(APP)}\.test'", badging, re.M):
        raise ValueError("Wrong package for the Watchlist instrumentation APK.")
    manifest = output(args.aapt, "dump", "xmltree", args.test_apk, "AndroidManifest.xml")
    if not re.search(rf'\btargetPackage[^=]*="{re.escape(APP)}"', manifest):
        raise ValueError("Instrumentation target does not match the Watchlist application.")
    candidate = sha_signers(args.apksigner, args.test_apk)
    if args.apk and sha_signers(args.apksigner, args.apk) != candidate:
        raise ValueError("Instrumentation certificate differs from the app candidate.")
    # Probe the existing test package without an uninstall or a mutation.
    installed = adb("shell", "pm", "list", "packages", APP + ".test")
    packages = [APP + ".test"] if "package:" + APP + ".test" in installed.splitlines() else []
    if not args.apk:
        packages.append(APP)
    with tempfile.TemporaryDirectory(prefix="watchlist-xiaomi-test-") as directory:
        for package in packages:
            paths = adb("shell", "pm", "path", package).splitlines()
            base = next((p.removeprefix("package:") for p in paths if p.startswith("package:") and p.endswith("/base.apk")), None)
            if not base:
                raise ValueError("Can't identify installed base.apk for " + package)
            local = Path(directory) / (package + ".apk")
            adb("pull", base, local, timeout=120)
            if sha_signers(args.apksigner, local) != candidate:
                raise ValueError("Existing package has a different instrumentation signer: " + package)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--adb", default="adb")
    parser.add_argument("--serial", help="ADB serial. Required if more than one device is attached.")
    parser.add_argument("--apk", type=Path, help="Optional same-signer Watchlist APK to install with -r.")
    parser.add_argument("--test-apk", type=Path, help="Optional matching instrumentation APK to install with -r.")
    parser.add_argument("--verify-upgrade", action="store_true", help="Verify package, version and signer before replacing installed APK.")
    parser.add_argument("--preflight-only", action="store_true", help="Check the requested update and test APK without installing.")
    parser.add_argument("--aapt", default="aapt")
    parser.add_argument("--apksigner", default="apksigner")
    parser.add_argument("--suite", choices=["engine","full"], default="engine")
    parser.add_argument("--open-media", choices=OPEN_MEDIA, help="Optional real, licensed online Media3 fixture.")
    parser.add_argument("--report", type=Path, help="Write results to a new UTF-8 file.")
    args = parser.parse_args()
    command = [args.adb] + (["-s", args.serial] if args.serial else [])
    if args.verify_upgrade and not args.apk:
        parser.error("--verify-upgrade requires --apk.")
    if args.preflight_only and not args.verify_upgrade:
        parser.error("--preflight-only requires --verify-upgrade.")

    def adb(*parts, timeout=30):
        return output(*command, *parts, timeout=timeout)

    def report(line):
        print(line)
        if args.report:
            with args.report.open("a", encoding="utf-8") as file:
                file.write(line + "\n")

    if args.report:
        with args.report.open("x", encoding="utf-8") as file:
            file.write("Watchlist physical Android acceptance\n")
    try:
        report("Device platform: " + adb("shell","getprop","ro.build.version.release"))
        report("Advertised ABIs: " + adb("shell","getprop","ro.product.cpu.abilist"))
        upgrade = None
        if args.verify_upgrade:
            upgrade = check_update(args,adb,adb("shell","pm","path",APP))
            report(f"Upgrade preflight passed from {upgrade[0]} to {upgrade[1]} with matching signer.")
        preflight_instrumentation(args, adb)
        if args.preflight_only:
            report("PASS: update preflight. No packages installed.")
            return
        if args.apk:
            report(adb("install","-r",args.apk.resolve(strict=True),timeout=120))
        if args.test_apk:
            report(adb("install","-r","-t",args.test_apk.resolve(strict=True),timeout=120))
        report(adb("shell","pm","path",APP))
        if upgrade:
            installed = adb("shell","dumpsys","package",APP)
            if not re.search(rf"^\s*versionCode={upgrade[1]}\b",installed,re.M):
                raise ValueError("The installed version did not change to the expected candidate.")
            report(f"Upgrade installed expected version {upgrade[1]}.")
        if args.suite=="full":
            adb("shell","am","force-stop",APP)
            report(adb("shell","am","start","-W","-n",f"{APP}/{NAMESPACE}.MainActivity",timeout=60))
            report(adb("shell","dumpsys","meminfo",APP))
        modes = ["embedded-engine"] if args.suite=="engine" else list(FIXTURES)
        if args.open_media:
            modes.append(args.open_media)
        for mode in modes:
            result = adb("shell","am","instrument","-w","-r","-e","fixture",mode,f"{APP}.test/{RUNNER}",timeout=120)
            report(result)
            if FIXTURES.get(mode,FIXTURES["dpad"]) not in result or not re.search(r"^INSTRUMENTATION_CODE: -1\s*$", result, re.M):
                raise ValueError("Physical fixture failed: " + mode)
        if args.suite=="full":
            report(adb("shell","dumpsys","meminfo",APP))
        report("PASS: selected physical Android checks.")
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError, OSError) as error:
        detail = getattr(error,"stderr",None) or getattr(error,"stdout",None) or str(error)
        report("FAIL: " + detail)
        raise SystemExit(1) from None
    finally:
        if args.suite == "full" and not args.preflight_only:
            try:
                report(adb("logcat", "-d", "-t", "800", "-s", "WatchlistStartup:I", "WatchlistEngine:I", "*:S"))
            except (subprocess.SubprocessError, OSError):
                report("Couldn't collect the bounded startup and engine logs.")


if __name__ == "__main__":
    main()
