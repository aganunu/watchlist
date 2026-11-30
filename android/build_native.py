"""Build a staging-only Watchlist APK from the canonical web entry."""
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "android"
WINDOWS = os.name == "nt"


def compatible_java(env):
    candidates = [env.get("JAVA_HOME")]
    java_on_path = shutil.which("javac")
    if java_on_path:
        candidates.append(Path(java_on_path).resolve().parent.parent)
    if WINDOWS:
        installations = Path(env.get("ProgramFiles", r"C:\Program Files")) / "Microsoft"
        candidates.extend(sorted(installations.glob("jdk-17*"), reverse=True))
        candidates.extend(sorted(installations.glob("jdk-21*"), reverse=True))
    for name in candidates:
        if not name:
            continue
        jdk = Path(name)
        java = jdk / "bin" / ("java.exe" if WINDOWS else "java")
        if not java.is_file() or not (jdk / "bin" / ("javac.exe" if WINDOWS else "javac")).is_file():
            continue
        result = subprocess.run([java, "-version"], capture_output=True, text=True, check=False, timeout=10)
        if result.returncode == 0 and re.search(r'version "(17|21)[.]', result.stderr + result.stdout):
            return jdk
    raise SystemExit("JDK 17 or 21 is required for Gradle 8.9. Set JAVA_HOME or install a supported JDK.")


def platform_sdk(env):
    candidates = [env.get("ANDROID_HOME"), env.get("ANDROID_SDK_ROOT")]
    candidates.append(Path(env.get("LOCALAPPDATA", "")) / "Android" / "Sdk" if WINDOWS else Path.home() / "Android" / "Sdk")
    for name in filter(None, candidates):
        path = Path(name)
        if (path / "platforms" / "android-35" / "android.jar").is_file():
            return path
    raise SystemExit("Android SDK Platform 35 is required. Set ANDROID_HOME to the Android SDK directory.")


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python android/build_native.py <synthetic staging-base.js>")
    base = Path(sys.argv[1]).resolve(strict=True)
    if base.name != "staging-base.js" or base.stat().st_size > 1_000_000:
        raise SystemExit("Provide the bounded staging-base.js synthetic fixture from the staging repository.")
    env = os.environ.copy()
    jdk = compatible_java(env)
    sdk = platform_sdk(env)
    env.update(JAVA_HOME=str(jdk), ANDROID_HOME=str(sdk), ANDROID_SDK_ROOT=str(sdk))
    env["PATH"] = str(jdk / "bin") + os.pathsep + env["PATH"]
    env["WATCHLIST_STAGING_SOURCE_REF"] = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True,
    ).strip()
    with tempfile.TemporaryDirectory(prefix="watchlist-native-") as directory:
        bundle = Path(directory)
        subprocess.run(["node", ROOT / "tools" / "build_staging.cjs", bundle, "--native"], cwd=ROOT, env=env, check=True)
        shutil.copyfile(base, bundle / "staging-base.js")
        args = ["--no-daemon", "--console=plain", f"-PwatchlistBundle={bundle}", ":app:assembleDebug"]
        runner = ["cmd.exe", "/d", "/c", subprocess.list2cmdline(["gradlew.bat", *args])] if WINDOWS else ["./gradlew", *args]
        subprocess.run(runner, cwd=ANDROID, env=env, check=True)
    apk = ANDROID / "app" / "build" / "outputs" / "apk" / "debug" / "app-debug.apk"
    with ZipFile(apk) as data:
        shell = data.read("assets/native-bundle/index.html")
        source_marker = b'content="' + env["WATCHLIST_STAGING_SOURCE_REF"].encode("ascii") + b'"'
        if source_marker not in shell or b"beta30-staging-playback-1" not in shell or b"owiqnzkavzjqbckstegc" in shell:
            raise SystemExit("APK staging marker or source provenance check failed.")
    with apk.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    print(f"{apk} [{digest}]")


if __name__ == "__main__":
    main()
