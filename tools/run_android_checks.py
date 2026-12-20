#!/usr/bin/env python3
"""Run the Android policy, TV patch and updater checks without Gradle.

This mirrors the ``android-native`` CI job: it compiles the pure-Java policy
classes with ``javac``, runs the packaged TV patch and TV layout fixtures with
Node and then executes the updater Python tests. It needs a JDK 17+, Node and a
Chrome/Chromium/Edge browser, but not the Android SDK, so it is safe to run on a
developer machine before a full build.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "android"
SOURCES = ANDROID / "app" / "src" / "main" / "java" / "io" / "github" / "aganunu" / "watchlistnative"
TESTS = ANDROID / "tests"


def find_javac() -> Path:
    candidates = []
    java_home = os.environ.get("JAVA_HOME")
    if java_home:
        candidates.append(Path(java_home) / "bin" / "javac.exe" if os.name == "nt" else Path(java_home) / "bin" / "javac")
        candidates.append(Path(java_home) / "bin" / "javac")
    on_path = shutil.which("javac")
    if on_path:
        candidates.append(Path(on_path))
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise SystemExit("javac not found. Install JDK 17 or 21 and set JAVA_HOME.")


def run(command: list[str], cwd: Path) -> None:
    print("+ " + " ".join(str(part) for part in command), flush=True)
    subprocess.run(command, cwd=cwd, check=True)


def main() -> int:
    javac = find_javac()
    java = javac.with_name("java.exe" if os.name == "nt" else "java")
    with tempfile.TemporaryDirectory(prefix="watchlist-android-tests-") as directory:
        classes = Path(directory)
        run(
            [
                str(javac),
                "-encoding", "UTF-8",
                "-d", str(classes),
                str(SOURCES / "StreamPolicy.java"),
                str(SOURCES / "PlayerOverlayPolicy.java"),
                str(SOURCES / "NativePlaybackPolicy.java"),
                str(SOURCES / "TorrentMp4Index.java"),
                str(SOURCES / "PosterPolicy.java"),
                str(TESTS / "StreamPolicyTest.java"),
                str(TESTS / "PlayerOverlayPolicyTest.java"),
                str(TESTS / "NativePlaybackPolicyTest.java"),
                str(TESTS / "TorrentMp4IndexTest.java"),
                str(TESTS / "PosterPolicyTest.java"),
            ],
            ROOT,
        )
        run([str(java), "-cp", str(classes), "StreamPolicyTest"], ROOT)
        run([str(java), "-cp", str(classes), "PlayerOverlayPolicyTest"], ROOT)
        run([str(java), "-cp", str(classes), "NativePlaybackPolicyTest"], ROOT)
        run([str(java), "-cp", str(classes), "io.github.aganunu.watchlistnative.TorrentMp4IndexTest"], ROOT)
        run([str(java), "-cp", str(classes), "io.github.aganunu.watchlistnative.PosterPolicyTest"], ROOT)
    run([sys.executable, "-B", "-m", "unittest", "discover", "-s", str(TESTS), "-p", "test_native_bundle.py"], ROOT)
    run(["node", str(TESTS / "test_tv_patch.cjs")], ROOT)
    run(["node", str(TESTS / "test_tv_layout_browser.cjs")], ROOT)
    run(["node", str(TESTS / "test_cinema_candidate_browser.cjs")], ROOT)
    run(["node", str(ROOT / "tests" / "cinema-detail-browser.cjs")], ROOT)
    run(["node", str(ROOT / "tests" / "cinema-artwork-browser.cjs")], ROOT)
    run(["node", str(ROOT / "tests" / "commons-browse-browser.cjs")], ROOT)
    run(["node", str(ROOT / "tests" / "commons-quality-browser.cjs")], ROOT)
    run([sys.executable, "-B", "-m", "unittest", "discover", "-s", str(TESTS), "-p", "test_snapshot_build.py"], ROOT)
    run(
        [
            sys.executable, "-B", "-m", "unittest", "discover",
            "-s", str(TESTS), "-p", "test_*update.py",
        ],
        ROOT,
    )
    run(
        [
            sys.executable, "-B", "-m", "unittest", "discover",
            "-s", str(ROOT / "tests"), "-p", "test_share_apk.py",
        ],
        ROOT,
    )
    print("Android policy checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
