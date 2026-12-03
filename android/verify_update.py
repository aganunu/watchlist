"""Verify an APK against the installed build's trusted signer before sharing it."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess


EXPECTED_PACKAGE = "io.github.aganunu.watchlistnative.staging"


def apk_identity(badging, certificates):
    package = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']*)'", badging, re.MULTILINE)
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([a-fA-F0-9]{64})$", certificates, re.MULTILINE)
    if package is None or package.group(1) != EXPECTED_PACKAGE or len(signers) != 1:
        raise ValueError("Expected a staging APK with exactly one verified signer.")
    return (int(package.group(2)), package.group(3), signers[0].lower())


def validate_update(installed, candidate):
    if installed[2] != candidate[2]:
        raise ValueError("APK signer differs from the installed version.")
    if candidate[0] <= installed[0]:
        raise ValueError("APK versionCode must exceed the installed version.")


def validate_public_signer(identity, certificate_report, approved_digest):
    if not re.fullmatch(r"[a-fA-F0-9]{64}", approved_digest or "") or identity[2] != approved_digest.lower():
        raise ValueError("An independently approved release certificate fingerprint is required.")
    subject = re.findall(r"^Signer #\d+ certificate DN: (.+)$", certificate_report, re.MULTILINE)
    if len(subject) != 1 or re.search(r"(?:^|,)\s*CN\s*=\s*Android Debug(?:,|$)", subject[0], re.IGNORECASE):
        raise ValueError("Android debug signing is allowed only for isolated device tests.")


def inspect(file, tools, public_signer=None):
    def run(tool, suffix, args):
        command = [str(tools / (tool + (suffix if os.name == "nt" else ""))), *args, str(file)]
        if os.name == "nt" and suffix == ".bat":
            command = ["cmd.exe", "/d", "/c", subprocess.list2cmdline(command)]
        return subprocess.check_output(command, text=True, timeout=30)
    badging = run("aapt", ".exe", ["dump", "badging"])
    certificates = run("apksigner", ".bat", ["verify", "--print-certs"])
    identity = apk_identity(badging, certificates)
    if public_signer is not None:
        validate_public_signer(identity, certificates, public_signer)
    return identity


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build_tools", type=Path)
    parser.add_argument("installed_apk", type=Path, help="A trusted local copy of the APK currently installed")
    parser.add_argument("candidate_apk", type=Path)
    args = parser.parse_args()
    installed = inspect(args.installed_apk.resolve(strict=True), args.build_tools.resolve(strict=True))
    candidate = inspect(args.candidate_apk.resolve(strict=True), args.build_tools.resolve(strict=True))
    validate_update(installed, candidate)
    with args.candidate_apk.open("rb") as handle:
        digest = hashlib.file_digest(handle, "sha256").hexdigest()
    print(json.dumps(dict(applicationId=EXPECTED_PACKAGE, versionCode=candidate[0], versionName=candidate[1],
                          signerSha256=candidate[2], sha256=digest), ensure_ascii=False))


if __name__ == "__main__":
    main()
