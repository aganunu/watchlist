"""Read-only Torznab adapter for explicitly authorized, verified video files."""
import base64, json, os, re, urllib.request, urllib.parse, xml.etree.ElementTree as ET, sys, threading
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from archive_provider import ArchiveProvider
MAX=262144
HASH=re.compile(r'[a-fA-F0-9]{40}')
PATH=re.compile(r'/torznab/v1/(movie/[1-9][0-9]{0,8}|tv/[1-9][0-9]{0,8}/[1-9][0-9]{0,3}/[1-9][0-9]{0,3})\.json')
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def identity(path):
    m=PATH.fullmatch(path)
    if not m: raise ValueError('Invalid target')
    kind,*parts=m[1].split('/'); nums=list(map(int,parts))
    target={'kind':'movie' if kind=='movie' else 'episode','mediaType':kind,'tmdbId':nums[0]}
    if kind=='tv': target.update(seasonNumber=nums[1],episodeNumber=nums[2])
    return target

def xml_root(raw):
    if len(raw)>MAX: raise ValueError('Oversized feed')
    text=raw.decode('utf-8-sig')
    if '\x00' in text or re.search(r'<!\s*(DOCTYPE|ENTITY)',text,re.I): raise ValueError('Unsafe feed')
    root=ET.fromstring(text)
    if any(n.tag.split('}')[-1]=='error' for n in root.iter()): raise ValueError('Provider returned an error')
    return root

def magnet_hash(value):
    if not value.startswith('magnet:?') or len(value)>8192: return None
    try:
        url=urllib.parse.urlsplit(value)
        if url.fragment or url.path or url.netloc: return None
        exact=urllib.parse.parse_qs(url.query,max_num_fields=40).get('xt',[])
    except ValueError:
        return None
    if len(exact)!=1 or not exact[0].lower().startswith('urn:btih:'): return None
    digest=exact[0][9:]
    if HASH.fullmatch(digest): return digest.lower()
    if re.fullmatch(r'[a-z2-7]{32}',digest,re.I): return base64.b32decode(digest,casefold=True).hex()
    return None

def parse_releases(raw):
    root=xml_root(raw); out=[]
    for item in list(root.iter('item'))[:500]:
        attrs={n.get('name','').lower():n.get('value','') for n in item if n.tag.split('}')[-1]=='attr'}
        declared=attrs.get('infohash','')
        if declared and not HASH.fullmatch(declared): continue
        enclosure=item.find('enclosure')
        links=[attrs.get('magneturl',''),attrs.get('magnet',''),item.findtext('link') or '',enclosure.get('url','') if enclosure is not None else '']
        hashes={digest for value in links if (digest:=magnet_hash(value))}
        if declared: hashes.add(declared.lower())
        if len(hashes)!=1: continue
        h=hashes.pop()
        s=attrs.get('seeders',''); seeds=int(s) if re.fullmatch(r'[0-9]{1,9}',s) else None
        if 'size' not in attrs:
            attrs['size']=item.findtext('size') or (enclosure.get('length','') if enclosure is not None else '')
        out.append((h.lower(),seeds,attrs,(item.findtext('title') or '')[:160]))
    return out

def parse_feed(raw):
    out={}
    for h,seeds,_,_ in parse_releases(raw):
        out[h]=max(out.get(h,-1),seeds if seeds is not None else -1)
    return out

# This extension is opt-in. The configured catalogue must publish authorized releases,
# exact per-release identity and a recognized open-license declaration. Do not infer
# rights from a title or from the fact that a torrent is indexed.
LICENSE=re.compile(r'(?:CC0 1\.0|CC BY(?:-SA)? [1-4]\.0|Public Domain)',re.I)
def release_metadata(attrs):
    # Size here describes the release, never an individual verified file.
    row={}
    size=str(attrs.get('size',''))
    if re.fullmatch(r'[0-9]{1,16}',size) and 0<int(size)<2**53:
        row['releaseBytes']=int(size)
    codec={'avc':'H.264','h264':'H.264','x264':'H.264','hevc':'HEVC','h265':'HEVC','x265':'HEVC',
           'av1':'AV1','vp9':'VP9','mpeg2':'MPEG-2'}.get(str(attrs.get('codec','')).strip().lower().replace('.','').replace('-',''))
    if codec: row['codec']=codec
    hdr={'sdr':'SDR','hdr':'HDR','hdr10':'HDR10','hdr10+':'HDR10+','hlg':'HLG',
         'dolby vision':'Dolby Vision'}.get(str(attrs.get('hdr','')).strip().lower())
    if hdr: row['hdr']=hdr
    return row

def discover(target,releases,year=''):
    out=[]; seen=set()
    for h,seeds,attrs,title in releases:
        if h in seen or attrs.get('tmdbid')!=str(target['tmdbId']): continue
        if target['mediaType']=='tv' and (attrs.get('season')!=str(target['seasonNumber']) or attrs.get('episode',attrs.get('ep'))!=str(target['episodeNumber'])): continue
        if target['mediaType']=='movie' and any(k in attrs for k in ('season','episode','ep')): continue
        if attrs.get('mediatype','').lower()!=target['mediaType']: continue
        if target['mediaType']=='movie' and year and attrs.get('year') and year!=attrs['year']: continue
        license=attrs.get('license','').strip()
        if not LICENSE.fullmatch(license): continue
        seen.add(h)
        row={'target':target,'hash':h,'title':title or 'Open release','rights':license,'metadataPending':True}
        if seeds is not None: row['seeds']=seeds
        resolution=re.fullmatch(r'(360|480|720|1080|1440|2160)p?',attrs.get('resolution',attrs.get('quality','')),re.I)
        if resolution: row['quality']=int(resolution[1])
        audio=attrs.get('audio','').strip()
        if audio and len(audio)<=80 and not re.search(r'[\x00-\x1f\x7f]',audio): row['audio']=audio
        row.update(release_metadata(attrs))
        # Never guess a file identity from a release title.
        out.append(row)
    return out[:100]

def match(target, entries, found):
    rows=[]; seen=set()
    for e in entries:
        if not isinstance(e,dict) or e.get('target')!=target: continue
        h=str(e.get('hash','')).lower(); name=e.get('fileName'); fid=e.get('fileId'); rights=e.get('rights')
        if h not in found or not HASH.fullmatch(h) or type(fid) is not int or not 1<=fid<=2**31-1 or not isinstance(name,str) or len(name)>240 or re.search(r'[\\/\x00-\x1f]',name) or not re.search(r'\.(mp4|m4v|webm|mkv)$',name,re.I) or not isinstance(rights,str) or not rights.strip(): continue
        k=(h,fid,name)
        if k in seen: continue
        seen.add(k); row={'target':target,'hash':h,'fileId':fid,'fileName':name,'rights':rights[:200],'title':str(e.get('title',name))[:160]}
        if found[h]>=0: row['seeds']=found[h]
        if type(e.get('length')) is int and 0<e['length']<2**53: row['length']=e['length']
        if e.get('quality') in (360,480,720,1080,1440,2160): row['quality']=e['quality']
        if isinstance(e.get('audio'),str): row['audio']=e['audio'][:80]
        rows.append(row)
    return {'version':1,'entries':rows[:200]}

class Bridge:
    def __init__(self,url,key,entries,opener=None,open_discovery=False,timeout=7,name_search=False):
        u=urllib.parse.urlsplit(url)
        if u.scheme not in ('http','https') or not u.hostname or u.username or u.password or u.query or u.fragment: raise ValueError('Invalid configured endpoint')
        if not key or len(key)>256 or not isinstance(entries,list) or len(entries)>500: raise ValueError('Invalid configuration')
        self.timeout=timeout; self.url=url; self.key=key; self.entries=entries; self.open_discovery=open_discovery; self.name_search=name_search; self.opener=opener or urllib.request.build_opener(NoRedirect())
    def request(self,params):
        query=urllib.parse.urlencode(dict(params,apikey=self.key))
        with self.opener.open(urllib.request.Request(self.url+'?'+query,headers={'Accept':'application/xml','Accept-Encoding':'identity'}),timeout=self.timeout) as r: return r.read(MAX+1)
    def capabilities(self):
        root=xml_root(self.request({'t':'caps'}))
        result={}
        for name in ('movie-search','tv-search'):
            node=root.find('.//'+name)
            result[name]={'available':node is not None and node.get('available')=='yes','params':sorted(set((node.get('supportedParams','') if node is not None else '').lower().replace(' ','').split(',')) & {'q','tmdbid','imdbid','season','ep','tvdbid'})}
        return result
    def lookup(self,target,hints=None):
        approved=[e for e in self.entries if isinstance(e,dict) and e.get('target')==target]
        if not approved and not self.open_discovery: return {'version':1,'entries':[]}
        params={'t':'movie' if target['mediaType']=='movie' else 'tvsearch','limit':100}
        if target['mediaType']=='tv': params.update(season=target['seasonNumber'],ep=target['episodeNumber'])
        hints=hints or {}
        year=hints.get('year','') if target['mediaType']=='movie' else ''
        names=list(dict.fromkeys(hints[key] for key in ('originalTitle','title') if hints.get(key))) if self.name_search else []
        queries=[dict(params,tmdbid=target['tmdbId']),*(dict(params,q=name) for name in names)]
        successful=False; failed=False
        for query in queries:
            try: releases=parse_releases(self.request(query))
            except (OSError,ValueError,ET.ParseError):
                failed=True; continue
            successful=True
            observed={}
            for h,seeds,_,_ in releases:
                observed[h]=max(observed.get(h,-1),seeds if seeds is not None else -1)
            result=match(target,approved,observed)
            if self.open_discovery:
                exact={e['hash'] for e in result['entries']}
                result['entries'] += [e for e in discover(target,releases,year) if e['hash'] not in exact]
            if result['entries']: return result
        if not successful: raise RuntimeError('Provider unavailable')
        result={'version':1,'entries':[]}
        if failed: result['partial']=True
        return result

class MultiBridge:
    """Bounded parallel fan-out; no credentials or upstream errors in responses."""
    def __init__(self, providers):
        if not 1 <= len(providers) <= 6: raise ValueError('Expected 1–6 providers')
        ids=[name for name,_ in providers]
        if len(set(ids))!=len(ids) or any(not re.fullmatch(r'[a-zA-Z0-9_-]{1,32}',name) for name in ids): raise ValueError('Invalid provider identifier')
        self.providers=tuple(providers)
        self.slots=threading.BoundedSemaphore(2)
    def _run(self, operation):
        if not self.slots.acquire(blocking=False): raise RuntimeError('Gateway busy')
        try:
            def run(pair):
                name, bridge=pair
                try: return name, operation(bridge), 'ok'
                except Exception: return name, None, 'unavailable'
            # Keep configured providers in one wave. Each name-enabled provider
            # can consume up to three socket timeout windows on an exact lookup.
            with ThreadPoolExecutor(max_workers=len(self.providers)) as pool:
                return list(pool.map(run,self.providers))
        finally: self.slots.release()
    def capabilities(self):
        return {'providers':[{'id':name,'status':status,**({'capabilities':value} if value is not None else {})} for name,value,status in self._run(lambda b:b.capabilities())]}
    def lookup(self,target,hints=None):
        results=self._run(lambda b:b.lookup(target,hints) if hints else b.lookup(target))
        if all(status!='ok' for _,_,status in results): raise RuntimeError('All providers unavailable')
        rows={}; diagnostics=[]
        for name,value,status in results:
            entries=value['entries'] if value is not None else []
            diagnostics.append({'id':name,'status':'partial' if value and value.get('partial') else status,'count':len(entries)})
            for entry in entries:
                row=dict(entry); row['providers']=[name]
                key=(row['hash'],row.get('fileId'),row.get('fileName'))
                old=rows.get(key)
                if old is None: rows[key]=row
                else:
                    old['providers'].append(name)
                    if row.get('seeds',-1)>old.get('seeds',-1): old['seeds']=row['seeds']
        exact={r['hash'] for r in rows.values() if not r.get('metadataPending')}
        merged=[r for r in rows.values() if not (r.get('metadataPending') and r['hash'] in exact)]
        merged.sort(key=lambda r:(bool(r.get('metadataPending')),-r.get('seeds',-1)))
        result={'version':1,'entries':[],'diagnostics':diagnostics}
        for row in merged[:200]:
            result['entries'].append(row)
            if len(json.dumps(result,ensure_ascii=False).encode())>MAX:
                result['entries'].pop(); break
        return result

def load_manifest(path):
    if not path: return []
    with open(path,encoding='utf-8') as f: return json.loads(f.read(MAX+1))['entries']

def configured_bridge():
    config=os.environ.get('WATCHLIST_TORZNAB_CONFIG')
    if config:
        with open(config,encoding='utf-8') as f: rows=json.loads(f.read(MAX+1))['providers']
        if not isinstance(rows,list) or not 1<=len(rows)<=6: raise ValueError('Expected 1–6 providers')
        providers=[]
        for row in rows:
            adapter=row.get('adapter','torznab')
            if adapter=='archive':
                providers.append((row['id'],ArchiveProvider(row['collections'],urllib.request.build_opener(NoRedirect()))))
                continue
            if adapter!='torznab': raise ValueError('Unknown provider adapter')
            names=row.get('nameSearch') is True
            providers.append((row['id'],Bridge(row['url'],os.environ[row['keyEnv']],load_manifest(row.get('manifest')),open_discovery=row.get('openDiscovery') is True,timeout=2 if names else 3,name_search=names)))
        return MultiBridge(providers)
    names=os.environ.get('WATCHLIST_TORZNAB_NAME_SEARCH')=='1'
    return Bridge(os.environ['WATCHLIST_TORZNAB_URL'],os.environ['WATCHLIST_TORZNAB_KEY'],load_manifest(os.environ.get('WATCHLIST_TORZNAB_MANIFEST')),open_discovery=os.environ.get('WATCHLIST_TORZNAB_OPEN_DISCOVERY')=='1',timeout=2 if names else 7,name_search=names)

def health_report(bridge):
    try:
        caps=bridge.capabilities()
        providers=caps.get('providers') if isinstance(bridge,MultiBridge) else [{'id':'torznab','status':'ok','capabilities':caps}]
    except Exception:
        providers=[{'id':'torznab','status':'unavailable'}]
    rows=[]
    for p in providers:
        caps=p.get('capabilities',{})
        def supports(mode,required):
            c=caps.get(mode,{})
            return c.get('available') is True and set(required)<=set(c.get('params',[]))
        movie=supports('movie-search',['tmdbid']); tv=supports('tv-search',['tmdbid','season','ep'])
        rows.append({'id':p['id'],'status':'unavailable' if p['status']!='ok' else 'ready' if movie or tv else 'unsupported','movie':movie,'episode':tv})
    return {'version':1,'entries':[],'diagnostics':rows}

def make_handler(bridge,origin,registry=None):
    u=urllib.parse.urlsplit(origin)
    if u.scheme!='https' or not u.hostname or u.path or u.query or u.fragment or u.username or u.password: raise ValueError('Exact HTTPS origin required')
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def json_response(self,data,cache='no-store'):
            self.send_response(200)
            self.send_header('Content-Type','application/json')
            self.send_header('Cache-Control',cache)
            self.send_header('Access-Control-Allow-Origin',origin)
            self.send_header('Vary','Origin')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        def do_GET(self):
            if self.headers.get('Origin') not in (None,origin): self.send_error(403); return
            if registry is not None and self.path=='/readyz':
                self.json_response(b'{"ready":true}'); return
            if registry is not None and self.path=='/registry.json':
                self.json_response(registry,'private, max-age=60'); return
            health=self.path=='/torznab/v1/health.json'
            if not health:
                try:
                    request=urllib.parse.urlsplit(self.path)
                    target=identity(request.path)
                    if request.scheme or request.netloc or request.fragment or len(request.query)>2600: raise ValueError('Invalid hints')
                    parsed=urllib.parse.parse_qs(request.query,max_num_fields=4,strict_parsing=True)
                    hints={}
                    for key,values in parsed.items():
                        if key not in ('title','originalTitle','episodeTitle','year') or len(values)!=1: raise ValueError('Invalid hints')
                        value=values[0].strip()
                        if not value or len(value)>120 or re.search(r'[\x00-\x1f\x7f]',value): raise ValueError('Invalid hints')
                        if key=='year' and not re.fullmatch(r'(?:18|19|20|21)[0-9]{2}',value): raise ValueError('Invalid year')
                        hints[key]=value
                except ValueError: self.send_error(404); return
            try:
                result=health_report(bridge) if health else bridge.lookup(target,hints) if hints else bridge.lookup(target)
                if not health and result.get('partial') and 'diagnostics' not in result:
                    result['diagnostics']=[{'id':'torznab','status':'partial','count':len(result['entries'])}]
                data=json.dumps(result,ensure_ascii=False).encode()
                if len(data)>MAX: raise ValueError('Oversized output')
            except Exception: self.send_error(502,'Provider unavailable'); return
            self.json_response(data)
    return Handler

def release_envelope(path):
    with open(path,'rb') as file:
        data=file.read(512*1024+1)
    if len(data)>512*1024: raise ValueError('Oversized signed registry')
    obj=json.loads(data)
    if (not isinstance(obj,dict) or obj.get('alg')!='ES256' or
        set(obj)!={'alg','keyId','payload','signature'} or
        not isinstance(obj.get('keyId'),str) or not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,31}',obj['keyId']) or
        not isinstance(obj.get('payload'),str) or not re.fullmatch(r'[A-Za-z0-9_-]+',obj['payload']) or
        not isinstance(obj.get('signature'),str) or not re.fullmatch(r'[A-Za-z0-9_-]{86}',obj['signature'])):
        raise ValueError('Expected a signed release envelope')
    return data

def serve():
    bridge=configured_bridge()
    if sys.argv[1:]==['--check']:
        try: print(json.dumps(bridge.capabilities(),indent=2))
        except Exception: sys.exit('Provider capabilities unavailable (check endpoint and credentials)')
        return
    if sys.argv[1:]==['--managed']:
        # A managed HTTPS edge must own admission control for this private container port.
        registry=release_envelope(os.environ['WATCHLIST_TORZNAB_SIGNED_REGISTRY'])
        address=('0.0.0.0',8080)
    elif not sys.argv[1:]:
        registry=None
        address=('127.0.0.1',8767)
    else:
        sys.exit('Use --check, --managed, or no arguments')
    ThreadingHTTPServer(address,make_handler(bridge,os.environ['WATCHLIST_APP_ORIGIN'],registry)).serve_forever()
if __name__=='__main__': serve()
