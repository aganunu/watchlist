"""Read-only deployment acceptance for an operator's authorized media catalogue."""
import argparse
import json
import sys
import urllib.parse
import urllib.request
from bridge import MAX, NoRedirect, identity


def probe(base, origin, paths, opener=None):
    url = urllib.parse.urlsplit(base)
    if (url.scheme != 'https' and not (url.scheme == 'http' and url.hostname in ('127.0.0.1', 'localhost'))) or not url.hostname or url.username or url.password or url.query or url.fragment or url.path != '/torznab/v1/catalog.json':
        raise ValueError('Expected HTTPS catalogue URL (HTTP allowed only on loopback)')
    u = urllib.parse.urlsplit(origin)
    if u.scheme != 'https' or not u.hostname or u.path or u.query or u.fragment or u.username or u.password:
        raise ValueError('Expected exact HTTPS application origin')
    targets = [(p, identity(p)) for p in paths]
    opener = opener or urllib.request.build_opener(NoRedirect())
    prefix = base.rsplit('/', 1)[0]
    def fetch(path):
        with opener.open(urllib.request.Request(prefix + path, headers={'Origin': origin, 'Accept': 'application/json'}), timeout=15) as response:
            if response.headers.get('Access-Control-Allow-Origin') != origin or response.headers.get_content_type() != 'application/json':
                raise ValueError('Incorrect CORS or content type')
            raw = response.read(MAX+1)
            if len(raw) > MAX: raise ValueError('Oversized response')
            data = json.loads(raw)
            if data.get('version') != 1 or not isinstance(data.get('entries'), list): raise ValueError('Invalid response')
            return data
    report = {'health': 'failed', 'targets': [], 'playbackVerified': False}
    try:
        health = fetch('/health.json')
        providers = health.get('diagnostics', [])
        report['health'] = 'ready' if any(isinstance(p, dict) and p.get('status') == 'ready' for p in providers) else 'not-ready'
        report['readyProviders'] = sum(isinstance(p, dict) and p.get('status') == 'ready' for p in providers)
    except Exception:
        pass
    for path, target in targets:
        row = {'target': target, 'status': 'failed', 'matches': 0, 'pending': 0}
        try:
            data = fetch(path.removeprefix('/torznab/v1'))
            entries = data['entries']
            if any(not isinstance(e, dict) or e.get('target') != target for e in entries): raise ValueError('Mismatched identity')
            row.update(status='found' if entries else 'empty', matches=len(entries), pending=sum(e.get('metadataPending') is True for e in entries))
        except Exception:
            pass
        report['targets'].append(row)
    report['discoveryVerified'] = report['health'] == 'ready' and bool(targets) and all(t['status'] == 'found' for t in report['targets'])
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--catalogue', required=True)
    parser.add_argument('--origin', required=True)
    parser.add_argument('--target', action='append', required=True, help='movie/123 or tv/123/1/2 (authorized title)')
    args = parser.parse_args()
    try:
        report = probe(args.catalogue, args.origin, ['/torznab/v1/'+p+'.json' for p in args.target])
    except ValueError:
        print('Invalid acceptance configuration', file=sys.stderr); return 2
    print(json.dumps(report, indent=2))
    return 0 if report['discoveryVerified'] else 1

if __name__ == '__main__': sys.exit(main())
