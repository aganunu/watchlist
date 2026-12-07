"""Verify the exact staging payload embedded into the new APK, not only its build label."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import re

ASSETS = ('index.html', 'staging-base.js', 'qrcode-generator-1.4.4.js', 'icon-180.png', 'icon-512.png')
PREFIX = 'assets/native-bundle/'


def stamp_bundle(folder, canonical, source_ref):
    folder = Path(folder)
    source_digest = sha256(Path(canonical).read_bytes()).hexdigest()
    if not re.fullmatch(r'[a-f0-9]{40}', source_ref):
        raise ValueError('Invalid source ref.')
    path = folder / 'index.html'
    html = path.read_text(encoding='utf-8')
    required = ('name="watchlist-build" content="beta150-staging-dynamic-discovery-1"',
                f'name="watchlist-source-ref" content="{source_ref}"',
                "const SUPABASE_URL='https://wrzzovcutvugibduwwjm.supabase.co'",
                "'watchlist_staging_b39_source_memory_v1'", "'watchlist_staging_v3'", 'Watchlist Beta 150 · Cinema & Providers')
    if not all(x in html for x in required) or 'owiqnzkavzjqbckstegc' in html or "'watchlist_b39_source_memory_v1'" in html:
        raise ValueError('Wrong or insufficiently isolated Beta 100 staging bundle.')
    if "navigator.serviceWorker.register('./sw.js?v=" in html:
        raise ValueError('Native shell must not register the web service worker.')
    if html.count('</head>') != 1 or 'watchlist-native-source-sha256' in html:
        raise ValueError('Unexpected native metadata.')
    html = html.replace('</head>', f'<meta name="watchlist-native-release" content="106">\n<meta name="watchlist-native-source-sha256" content="{source_digest}">\n</head>')
    path.write_bytes(html.encode('utf-8'))
    return {name: sha256((folder / name).read_bytes()).hexdigest() for name in ASSETS}


def verify_bundle(apk, expected):
    if set(expected) != set(ASSETS):
        raise ValueError('Incomplete expected bundle manifest.')
    with ZipFile(apk) as archive:
        names = [name for name in archive.namelist() if name.startswith(PREFIX) and not name.endswith('/')]
        if sorted(names) != sorted(PREFIX + name for name in ASSETS):
            raise ValueError('Unexpected, duplicate or missing embedded assets.')
        for name, digest in expected.items():
            if sha256(archive.read(PREFIX + name)).hexdigest() != digest:
                raise ValueError('APK bundle differs from prepared asset: ' + name)
