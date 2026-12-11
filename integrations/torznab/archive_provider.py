"""Read-only archive discovery using exact Wikidata links and approved collections."""
import json
import re
import time
import urllib.parse
import urllib.request

WIKIDATA = 'https://www.wikidata.org/w/api.php'
ARCHIVE = 'https://archive.org/metadata/'
IDENTIFIER = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,99}')
HASH = re.compile(r'[a-fA-F0-9]{40}')
MAX_JSON = 1024 * 1024
LICENSE = re.compile(r'https?://creativecommons\.org/licenses/(by|by-sa)/([1-4]\.0)(?:/[a-z]{2})?/?')


def license_label(url):
    if url in ('http://creativecommons.org/licenses/publicdomain/',
               'https://creativecommons.org/publicdomain/mark/1.0/'):
        return 'Public Domain'
    if url == 'https://creativecommons.org/publicdomain/zero/1.0/':
        return 'CC0 1.0'
    match = LICENSE.fullmatch(url) if isinstance(url, str) else None
    return f'CC {match[1].upper()} {match[2]}' if match else None


def claims(entity, prop):
    for statement in entity.get('claims', {}).get(prop, []):
        if statement.get('rank') == 'deprecated':
            continue
        snak = statement.get('mainsnak', {})
        value = snak.get('datavalue', {}).get('value')
        if isinstance(value, str):
            yield value


class ArchiveProvider:
    def __init__(self, collections, opener):
        if (not isinstance(collections, list) or not 1 <= len(collections) <= 8 or
                any(not isinstance(value, str) or not IDENTIFIER.fullmatch(value) for value in collections)):
            raise ValueError('Expected 1–8 approved Archive collections')
        self.collections = set(collections)
        self.opener = opener

    def json(self, url, params=None, *, deadline):
        if params:
            url += '?' + urllib.parse.urlencode(dict(params, format='json'))
        request = urllib.request.Request(url, headers={
            'User-Agent': 'Watchlist/150 (open film catalogue lookup)',
            'Accept': 'application/json',
        })
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError('Catalogue lookup timed out')
        raw = bytearray()
        with self.opener.open(request, timeout=min(remaining, 3.5)) as response:
            while True:
                chunk = response.read1(64 * 1024)
                if time.monotonic() > deadline:
                    raise TimeoutError('Catalogue lookup timed out')
                if not chunk:
                    break
                raw.extend(chunk)
                if len(raw) > MAX_JSON:
                    raise ValueError('Oversized catalogue response')
        return json.loads(raw)

    def capabilities(self):
        return {'movie-search': {'available': True, 'params': ['tmdbid']}}

    def lookup(self, target, hints=None):
        result = {'version': 1, 'entries': []}
        if target['mediaType'] != 'movie':
            return result
        tmdb = str(target['tmdbId'])
        deadline = time.monotonic() + 6.5
        search = self.json(WIKIDATA, {'action': 'query', 'list': 'search', 'srnamespace': 0,
                                    'srlimit': 4, 'srsearch': 'haswbstatement:P4947=' + tmdb}, deadline=deadline)
        ids = [row['title'] for row in search['query']['search'][:4]
               if re.fullmatch(r'Q[1-9][0-9]{0,15}', row.get('title', ''))]
        if not ids:
            return result
        entities = self.json(WIKIDATA, {'action': 'wbgetentities', 'ids': '|'.join(ids), 'props': 'claims'}, deadline=deadline)
        exact = [entity for key, entity in entities['entities'].items()
                 if key in ids and entity.get('id') == key and tmdb in claims(entity, 'P4947')]
        if len(exact) != 1:
            return result
        items = {value for value in claims(exact[0], 'P724') if IDENTIFIER.fullmatch(value)}
        if len(items) != 1:
            return result
        item = items.pop()
        data = self.json(ARCHIVE + item, deadline=deadline)
        metadata = data.get('metadata') or {}
        collection = metadata.get('collection', [])
        collection = [collection] if isinstance(collection, str) else collection
        rights = license_label(metadata.get('licenseurl'))
        if (metadata.get('identifier') != item or metadata.get('mediatype') != 'movies' or not rights or
                not isinstance(collection, list) or not any(isinstance(c, str) and c in self.collections for c in collection)):
            return result
        title = metadata.get('title')
        if not isinstance(title, str) or not title.strip():
            return result
        files = data.get('files', [])
        hashes = {f['btih'].lower() for f in files if f.get('source') == 'metadata' and
                  f.get('format') == 'Archive BitTorrent' and f.get('name') == item + '_archive.torrent' and
                  isinstance(f.get('btih'), str) and HASH.fullmatch(f['btih'])}
        playable = re.compile(re.escape(item) + r'(?:\.ia|_512kb)?\.(?:mkv|mp4|m4v|webm)', re.I)
        if len(hashes) != 1 or not any(f.get('private') not in (True, 'true') and
                f.get('source') in ('original', 'derivative') and
                playable.fullmatch(str(f.get('name', ''))) for f in files):
            return result
        result['entries'].append({'target': target, 'hash': hashes.pop(), 'title': title[:160],
                                  'rights': rights, 'metadataPending': True, 'publicTracker': 'internet-archive'})
        return result
