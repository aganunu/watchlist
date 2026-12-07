"""Build a staging-only Watchlist APK from the canonical web entry."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

from verify_update import inspect
from native_bundle import stamp_bundle, verify_bundle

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


SIGNER_ENV = (
    "WATCHLIST_RELEASE_KEYSTORE", "WATCHLIST_RELEASE_ALIAS",
    "WATCHLIST_RELEASE_STORE_PASSWORD", "WATCHLIST_RELEASE_KEY_PASSWORD",
    "WATCHLIST_RELEASE_CERT_SHA256",
)


def release_configuration(env, root=ROOT):
    if any(not env.get(name) for name in SIGNER_ENV):
        raise SystemExit("Set all five WATCHLIST_RELEASE_* environment variables.")
    store = Path(env[SIGNER_ENV[0]])
    if not store.is_absolute() or not store.is_file():
        raise SystemExit("Set WATCHLIST_RELEASE_KEYSTORE to an absolute file outside the repository.")
    store = store.resolve()
    git_dir = subprocess.check_output(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=root, text=True).strip()
    if store.is_relative_to(root.resolve()) or store.is_relative_to(Path(git_dir).resolve().parent):
        raise SystemExit("Keep the release keystore outside the repository.")
    if not re.fullmatch(r"[a-zA-Z0-9._-]{1,128}", env[SIGNER_ENV[1]]):
        raise SystemExit("Use a simple alphanumeric release key alias.")
    if not re.fullmatch(r"[a-fA-F0-9]{64}", env[SIGNER_ENV[4]]):
        raise SystemExit("Set the independently recorded release certificate SHA-256.")
    return store


def sign_release(unsigned, destination, sdk, store, env, *, acceptance=False, instrumentation=False):
    tools = sdk / "build-tools" / "35.0.0"
    apksigner = tools / ("apksigner.bat" if WINDOWS else "apksigner")
    with tempfile.TemporaryDirectory(prefix="verified-", dir=destination.parent) as temp:
        signed = Path(temp) / destination.name
        command = [
            str(apksigner), "sign", "--ks", str(store), "--ks-key-alias", env[SIGNER_ENV[1]],
            "--ks-pass", "env:" + SIGNER_ENV[2], "--key-pass", "env:" + SIGNER_ENV[3],
            "--out", str(signed), str(unsigned),
        ]
        if WINDOWS:
            # Invoke the SDK shell script through Python's subprocess shim rather than
            # interpolating an untrusted keystore path into a PowerShell command.
            if any(c in str(store)+str(signed)+str(unsigned)+str(apksigner) for c in '%!&|<>^"'):
                raise SystemExit("Signing paths cannot contain shell metacharacters on Windows.")
            command = ["cmd.exe", "/d", "/c", subprocess.list2cmdline(command)]
        subprocess.run(command, env=env, check=True, timeout=60, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if acceptance:
            verify = [str(apksigner), "verify", "--print-certs", str(signed)]
            if WINDOWS:
                verify = ["cmd.exe", "/d", "/c", subprocess.list2cmdline(verify)]
            verification = subprocess.check_output(
                verify, env=env, text=True, timeout=60)
            signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([a-fA-F0-9]{64})$", verification, re.M)
            if [value.lower() for value in signers] != [env[SIGNER_ENV[4]].lower()]:
                raise SystemExit("The acceptance APK does not match the recorded certificate.")
            if not instrumentation:
                inspect(signed, tools)
        else:
            inspect(signed, tools, env[SIGNER_ENV[4]])
        signed.replace(destination)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path, nargs="?", help="Staging fixture. Omit for a local offline test shell.")
    parser.add_argument("--torrserver", type=Path, help="Verified output of build_torrserver_android.sh --embedded")
    parser.add_argument("--release", action="store_true", help="Sign staging with the approved release certificate")
    parser.add_argument("--acceptance", action="store_true", help="Build a local debug app and test APK signed by the installed certificate")
    parser.add_argument("--offline", action="store_true", help="Use the existing Gradle cache")
    options = parser.parse_args()
    base = options.base.resolve(strict=True) if options.base else None
    if options.release and base is None:
        parser.error("--release requires a staging fixture")
    if options.release and options.torrserver:
        parser.error("Use a local debug build for the embedded TorrServer candidate.")
    if options.acceptance and (options.release or base is not None or not options.torrserver):
        parser.error("--acceptance requires --torrserver and the local fixture shell.")
    if base is not None and (base.name != "staging-base.js" or base.stat().st_size > 1_000_000):
        raise SystemExit("Provide the bounded staging-base.js synthetic fixture from the staging repository.")
    env = os.environ.copy()
    store = release_configuration(env) if options.release or options.acceptance else None
    if store and subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT, text=True).strip():
        raise SystemExit("Commit tracked source changes before signing an APK.")
    build_env = {name: value for name, value in env.items() if name not in SIGNER_ENV}
    if base is None:
        build_env["WATCHLIST_STAGING_PUBLISHABLE_KEY"] = "sb_publishable_local_fixture"
    jdk = compatible_java(env)
    sdk = platform_sdk(env)
    env.update(JAVA_HOME=str(jdk), ANDROID_HOME=str(sdk), ANDROID_SDK_ROOT=str(sdk))
    env["PATH"] = str(jdk / "bin") + os.pathsep + env["PATH"]
    env["WATCHLIST_STAGING_SOURCE_REF"] = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True,
    ).strip()
    build_env.update(JAVA_HOME=str(jdk), ANDROID_HOME=str(sdk), ANDROID_SDK_ROOT=str(sdk), PATH=env["PATH"],
                     WATCHLIST_STAGING_SOURCE_REF=env["WATCHLIST_STAGING_SOURCE_REF"])
    variant = "Release" if options.release else "Debug"
    with tempfile.TemporaryDirectory(prefix="watchlist-native-") as directory:
        bundle = Path(directory)
        subprocess.run(["node", ROOT / "tools" / "build_staging.cjs", bundle, "--native"], cwd=ROOT, env=build_env, check=True)
        if base is not None:
            shutil.copyfile(base, bundle / "staging-base.js")
        expected_assets = stamp_bundle(bundle, ROOT / "index.html", env["WATCHLIST_STAGING_SOURCE_REF"])
        args = ["--no-daemon", "--console=plain", f"-PwatchlistBundle={bundle}", f":app:assemble{variant}"]
        if options.torrserver:
            args.insert(-1, f"-PwatchlistTorrServer={options.torrserver.resolve(strict=True)}")
        if options.offline:
            args.insert(0, "--offline")
        if options.acceptance:
            args.append(":app:assembleDebugAndroidTest")
        runner = ["cmd.exe", "/d", "/c", subprocess.list2cmdline(["gradlew.bat", *args])] if WINDOWS else ["bash", "./gradlew", *args]
        subprocess.run(runner, cwd=ANDROID, env=build_env, check=True)
    output = ANDROID / "app" / "build" / "outputs" / "apk" / variant.lower()
    apk = output / ("app-release-unsigned.apk" if options.release else "app-debug.apk")
    verify_bundle(apk, expected_assets)
    with ZipFile(apk) as data:
        shell = data.read("assets/native-bundle/index.html")
        source_marker = b'content="' + env["WATCHLIST_STAGING_SOURCE_REF"].encode("ascii") + b'"'
        if source_marker not in shell or b"beta150-staging-dynamic-discovery-1" not in shell or b"owiqnzkavzjqbckstegc" in shell:
            raise SystemExit("APK staging marker or source provenance check failed.")
    if options.release:
        signed = output / "watchlist-staging-release.apk"
        # apksigner and its verifier need the same pinned Java as Gradle.
        for name in ("JAVA_HOME", "PATH"):
            os.environ[name] = env[name]
        sign_release(apk, signed, sdk, store, env)
        apk = signed
    elif options.acceptance:
        os.environ.update(JAVA_HOME=str(jdk), PATH=env["PATH"])
        destination = output.parent / "acceptance"
        destination.mkdir(exist_ok=True)
        test = output.parent / "androidTest" / "debug" / "app-debug-androidTest.apk"
        # Stage both before replacing results. A failed test signing leaves the old pair intact.
        with tempfile.TemporaryDirectory(prefix="pair-", dir=destination) as folder:
            signed = Path(folder) / "watchlist-acceptance.apk"
            signed_test = Path(folder) / "watchlist-acceptance-test.apk"
            sign_release(apk, signed, sdk, store, env, acceptance=True)
            sign_release(test, signed_test, sdk, store, env, acceptance=True, instrumentation=True)
            verify_bundle(signed, expected_assets)
            apk = destination / signed.name
            signed.replace(apk)
            signed_test.replace(destination / signed_test.name)
        print(destination / "watchlist-acceptance-test.apk")
    with apk.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    print(f"{apk} [{digest}]")


if __name__ == "__main__":
    main()
