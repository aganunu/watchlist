"""Local-only staging snapshot builder. Reuse trusted Beta 107.2 APK's public staging fixture.

Does not modify the original checkout, install an APK, upload anything, or export signing keys.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

from build_native import compatible_java, platform_sdk
from verify_update import inspect, validate_update, EXPECTED_PACKAGE

ROOT = Path(__file__).resolve().parents[1]
BASE_REF = '2689c0729329c2039e1415bec4c70dde0f88779c'
VERSION = 107007
PREVIOUS_MARKER = b'name="watchlist-build" content="beta107-staging-tv-experience-2"'
CANDIDATE_MARKER = b'name="watchlist-build" content="beta107-staging-tv-experience-7"'
PREFIX = 'assets/native-bundle/'


def prior_staging_assets(apk):
    """Only extract two bounded, known staging assets from the prior trusted APK."""
    with ZipFile(apk) as archive:
        def bounded(name, limit):
            entries = [item for item in archive.infolist() if item.filename == PREFIX + name]
            if len(entries) != 1 or not 0 < entries[0].file_size <= limit:
                raise ValueError('Missing, duplicate or oversized prior APK asset: ' + name)
            return archive.read(entries[0])
        shell = bounded('index.html', 4_000_000)
        fixture = bounded('staging-base.js', 1_000_000)
    if PREVIOUS_MARKER not in shell or b'owiqnzkavzjqbckstegc' in shell:
        raise ValueError('Expected the trusted Beta 107.2 staging APK, not production or a different release.')
    keys = re.findall(rb"const SUPABASE_URL='https://wrzzovcutvugibduwwjm\.supabase\.co',SUPABASE_KEY='(sb_publishable_[A-Za-z0-9_-]+)';", shell)
    if len(keys) != 1:
        raise ValueError('Could not read the previous public staging configuration.')
    return keys[0].decode('ascii'), fixture


def run(command, cwd, env=None):
    subprocess.run([str(x) for x in command], cwd=cwd, env=env, check=True)


def build(previous, output):
    previous = Path(previous).resolve(strict=True)
    output = Path(output).resolve()
    if previous.suffix.lower() != '.apk' or previous.stat().st_size > 128 * 1024 * 1024:
        raise ValueError('Select the existing trusted Beta 107.2 APK.')
    if output.exists() or output == ROOT or output.is_relative_to(ROOT):
        raise ValueError('Choose a new output directory outside this snapshot.')
    env = os.environ.copy()
    # Use the same supported Java and SDK as the existing native builder.
    java = compatible_java(env)
    sdk = platform_sdk(env)
    env.update(JAVA_HOME=str(java), ANDROID_HOME=str(sdk), ANDROID_SDK_ROOT=str(sdk))
    env['PATH'] = str(java / 'bin') + os.pathsep + env['PATH']
    os.environ.update({k: env[k] for k in ('JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'PATH')})
    sdk_tools = sdk / 'build-tools' / '35.0.0'
    prior = inspect(previous, sdk_tools)
    if prior[0] != 107002:
        raise ValueError('Previous APK must have versionCode 107002. Do not downgrade a newer installation.')
    key, fixture = prior_staging_assets(previous)
    env['WATCHLIST_STAGING_PUBLISHABLE_KEY'] = key
    for k in list(env):
        if k.startswith('WATCHLIST_RELEASE_'):
            env.pop(k)
    # Do not let inherited git environment variables target the user's real worktree.
    for k in list(env):
        if k.startswith('GIT_'):
            env.pop(k)
    if not shutil.which('git') or not shutil.which('node'):
        raise ValueError('Git and Node.js must be installed locally.')
    with tempfile.TemporaryDirectory(prefix='watchlist-local-build-') as name:
        tmp = Path(name)
        work = tmp / 'source'
        shutil.copytree(ROOT, work, ignore=shutil.ignore_patterns('.git', 'node_modules', '.gradle', 'build', 'local.properties', '__pycache__', '*.apk', '*.jks', '*.keystore', '*.log', '.env', '.env.*'))
        base = tmp / 'staging-base.js'
        base.write_bytes(fixture)
        # The input is a Git archive, not a checkout. Generate a real local-only
        # provenance commit in the temporary tree, never in the Codex repository.
        run(['git', 'init', '-q', '--template='], work, env)
        run(['git', 'config', 'core.autocrlf', 'false'], work, env)
        run(['git', 'add', '-A'], work, env)
        run(['git', '-c', 'user.name=Watchlist Snapshot Build', '-c', 'user.email=snapshot@localhost',
             '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=' + str(tmp / 'no-hooks'),
             'commit', '-qm', 'Isolated Beta 107.7 candidate based on ' + BASE_REF], work, env)
        source_ref = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=work, env=env, text=True).strip()
        import sys
        run([sys.executable, work / 'android' / 'build_native.py', base], work, env)
        apk = work / 'android' / 'app' / 'build' / 'outputs' / 'apk' / 'debug' / 'app-debug.apk'
        candidate = inspect(apk, sdk_tools)
        validate_update(prior, candidate)
        if candidate[0] != VERSION:
            raise ValueError('Unexpected APK versionCode.')
        with ZipFile(apk) as archive:
            shell = archive.read(PREFIX + 'index.html')
            if CANDIDATE_MARKER not in shell or source_ref.encode('ascii') not in shell:
                raise ValueError('Wrong embedded candidate or provenance.')
        with apk.open('rb') as f:
            digest = hashlib.file_digest(f, 'sha256').hexdigest()
        # Only expose an APK after the same-signer and strictly newer version checks.
        destination = output / 'Watchlist-Beta107.7-STAGING.apk'
        report = {'applicationId': EXPECTED_PACKAGE, 'versionCode': candidate[0], 'versionName': candidate[1],
                  'sha256': digest, 'signerSha256': candidate[2], 'baseRef': BASE_REF, 'sourceRef': source_ref,
                  'status': 'verified local test APK; physical device acceptance pending'}
        output.parent.mkdir(parents=True, exist_ok=True)
        publishing = Path(tempfile.mkdtemp(prefix='.watchlist-verified-', dir=output.parent))
        try:
            copy = publishing / destination.name
            shutil.copyfile(apk, copy)
            with copy.open('rb') as f:
                if hashlib.file_digest(f, 'sha256').hexdigest() != digest:
                    raise ValueError('Copied APK hash differs from verified package.')
            (publishing / 'verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
            if output.exists():
                raise ValueError('Output directory appeared during build; no files overwritten.')
            publishing.rename(output)
        finally:
            if publishing.exists():
                shutil.rmtree(publishing)
    return destination, report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--previous', type=Path, default=Path.home() / 'Watchlist-107.2-candidate-output' / 'Watchlist-Beta107.2-STAGING.apk')
    parser.add_argument('--output', type=Path, default=Path.home() / 'Watchlist-107.7-candidate-output')
    args = parser.parse_args()
    try:
        path, report = build(args.previous, args.output)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        raise SystemExit('Build stopped safely: ' + str(error))
    print('Verified APK:', path)
    print('SHA256:', report['sha256'])
    print('No application was installed or uploaded.')


if __name__ == '__main__':
    main()
