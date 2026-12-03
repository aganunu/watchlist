"""Prepare the versioned Android staging artifact and its bounded update manifest."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
from zipfile import ZipFile

from verify_update import EXPECTED_PACKAGE, inspect, validate_update

LIMIT = 95 * 1024 * 1024


def prepare(build_tools, installed, candidate, notes_path, output, *, public_signer=None):
    if public_signer is None:
        previous = inspect(installed, build_tools)
        current = inspect(candidate, build_tools)
    else:
        previous = inspect(installed, build_tools, public_signer)
        current = inspect(candidate, build_tools, public_signer)
    validate_update(previous,current)
    notes = notes_path.read_text(encoding="utf-8").strip()
    if not notes or len(notes)>8000 or candidate.stat().st_size>LIMIT:
        raise ValueError("Use a short changelog and an APK smaller than 95 MiB.")
    with ZipFile(candidate) as package:
        shell = package.read("assets/native-bundle/index.html")
    marker = re.search(rb'<meta name="watchlist-source-ref" content="([a-f0-9]{40})">',shell)
    build = re.search(rb'<meta name="watchlist-build" content="beta[0-9]+-staging-[a-z0-9-]+">',shell)
    if not marker or not build or b"owiqnzkavzjqbckstegc" in shell:
        raise ValueError("A source-stamped staging APK is required.")
    with candidate.open("rb") as content:
        digest=hashlib.file_digest(content,"sha256").hexdigest()
    manifest = {
        "schema":1,"channel":"staging","applicationId":EXPECTED_PACKAGE,
        "versionCode":current[0],"versionName":current[1],"sourceSha":marker[1].decode("ascii"),
        "size":candidate.stat().st_size,"sha256":digest,"notes":notes
    }
    data=json.dumps(manifest,ensure_ascii=False,indent=2).encode("utf-8")+b"\n"
    if len(data)>16384:
        raise ValueError("Changelog exceeds the updater manifest byte limit.")
    output.mkdir(parents=True,exist_ok=False)
    shutil.copyfile(candidate,output/f"watchlist-{current[0]}.apk")
    (output/"android-staging.json").write_bytes(data)
    return manifest


if __name__ == "__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    for name in ("build_tools","installed","candidate","notes","output"):
        cli.add_argument(name,type=Path)
    mode=cli.add_mutually_exclusive_group(required=True)
    mode.add_argument("--public-signer", help="Independently approved release certificate SHA-256")
    mode.add_argument("--isolated-test", action="store_true", help="Allow local debug-signed test artifacts")
    args=cli.parse_args()
    print(json.dumps(prepare(args.build_tools,args.installed,args.candidate,args.notes,args.output,public_signer=args.public_signer),ensure_ascii=False))
