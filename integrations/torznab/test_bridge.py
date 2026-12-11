import unittest, io
from bridge import identity, parse_feed, match, Bridge, MAX
H='a'*40
T=identity('/torznab/v1/movie/42.json')
E=dict(target=T,hash=H,fileId=1,fileName='Open.mp4',rights='CC BY',quality=1080)
XML=f'<rss xmlns:t="http://torznab.com/schemas/2015/feed"><channel><item><t:attr name="infohash" value="{H}"/><t:attr name="seeders" value="3"/></item></channel></rss>'.encode()
class Tests(unittest.TestCase):
 def test_movie(self): self.assertEqual(T,dict(kind='movie',mediaType='movie',tmdbId=42))
 def test_episode(self): self.assertEqual(identity('/torznab/v1/tv/42/2/3.json')['episodeNumber'],3)
 def test_bad_path(self):
  for x in ['/torznab/v1/movie/0.json','/torznab/v1/movie/42.json?x=1','/torznab/v1/tv/42/2.json']:
   with self.assertRaises(ValueError): identity(x)
 def test_feed(self): self.assertEqual(parse_feed(XML),{H:3})
 def test_invalid_xml(self):
  for x in [b'<!DOCTYPE x><rss/>',b'x'*(MAX+1),b'<error code="100"/>']:
   with self.assertRaises(ValueError): parse_feed(x)
 def test_exact(self): self.assertEqual(match(T,[E,E],parse_feed(XML))['entries'][0]['seeds'],3); self.assertEqual(len(match(T,[E,E],{H:3})['entries']),1)
 def test_unapproved(self): self.assertEqual(match(T,[E],{'b'*40:5})['entries'],[])
 def test_rights(self): self.assertEqual(match(T,[dict(E,rights='')],{H:3})['entries'],[])
 def test_path(self): self.assertEqual(match(T,[dict(E,fileName='../x.mp4')],{H:3})['entries'],[])
 def test_no_query_for_unknown(self): self.assertEqual(Bridge('http://localhost/api','key',[]).lookup(T)['entries'],[])
 def test_lookup(self):
  class Opener:
   def open(self,req,timeout):
    assert 'tmdbid=42' in req.full_url and 't=movie' in req.full_url
    return io.BytesIO(XML)
  self.assertEqual(len(Bridge('http://localhost/api','key',[E],Opener()).lookup(T)['entries']),1)

# Test discovery, including rejection of unverified and mismatched releases.
from bridge import discover,parse_releases,make_handler
import threading, urllib.request, urllib.error, json
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
from urllib.parse import urlsplit, parse_qs

def open_xml(**over):
 attrs=dict(infohash=H,seeders='7',tmdbid='42',mediatype='movie',license='CC BY 4.0'); attrs.update(over)
 return ('<rss xmlns:t="http://torznab.com/schemas/2015/feed"><channel><item><title>Licensed fixture</title>'+''.join(f'<t:attr name="{k}" value="{v}"/>' for k,v in attrs.items())+'</item></channel></rss>').encode()
class DiscoveryTests(unittest.TestCase):
 def test_dynamic(self):
  row=discover(T,parse_releases(open_xml()))[0]; self.assertTrue(row['metadataPending']); self.assertNotIn('fileId',row); self.assertEqual(row['seeds'],7)
 def test_release_metadata_is_allowlisted_and_not_file_length(self):
  raw=open_xml(codec="x265",hdr="HDR10+",resolution="1080p").replace(b"</title>",b"</title><enclosure length='50000000'/>")
  row=discover(T,parse_releases(raw))[0]
  self.assertEqual((row['releaseBytes'],row['codec'],row['hdr']),(50000000,'HEVC','HDR10+'))
  self.assertNotIn('length',row)
  row=discover(T,parse_releases(open_xml(size='9007199254740992',codec='http://untrusted.invalid',hdr='unknown')))[0]
  self.assertTrue({'releaseBytes','codec','hdr'}.isdisjoint(row))
 def test_hash_from_magnet_preserves_only_identity(self):
  import base64
  magnet='magnet:?xt=urn%3Abtih%3A'+base64.b32encode(bytes.fromhex(H)).decode()
  parsed=parse_releases(open_xml(infohash='',magneturl=magnet))
  self.assertEqual(discover(T,parsed)[0]['hash'],H)
  self.assertNotIn('magneturl',discover(T,parsed)[0])
  self.assertEqual(parse_releases(open_xml(infohash='b'*40,magneturl=magnet)),[])
 def test_title_fallback_still_requires_exact_id_and_year(self):
  bridge=Bridge('https://catalog.example/api','fixture',[],open_discovery=True,name_search=True)
  calls=[]
  def request(params):
   calls.append(params)
   if 'tmdbid' in params: return b'<rss/>'
   if params['q']=='Original title': return open_xml(year='2022')
   return open_xml(year='2020',resolution='720p',audio='English')
  bridge.request=request
  row=bridge.lookup(T,{'year':'2020','originalTitle':'Original title','title':'Localized title'})['entries'][0]
  self.assertEqual([q.get('q') for q in calls],[None,'Original title','Localized title'])
  self.assertEqual((row['quality'],row['audio']),(720,'English'))
 def test_reject(self):
  for attrs in [dict(tmdbid='43'),dict(license=''),dict(license='unknown'),dict(mediatype='tv'),dict(season='1')]:
   self.assertEqual(discover(T,parse_releases(open_xml(**attrs))),[])
 def test_episode(self):
  t=identity('/torznab/v1/tv/42/2/3.json'); self.assertEqual(len(discover(t,parse_releases(open_xml(mediatype='tv',season='2',episode='3')))),1); self.assertEqual(discover(t,parse_releases(open_xml(mediatype='tv',season='2',episode='4'))),[])
 def test_utf16_rejected(self):
  with self.assertRaises((ValueError,UnicodeError)): parse_feed('<!DOCTYPE x><rss/>'.encode('utf-16'))
 def test_http_pipeline(self):
  requests=[]
  class Upstream(BaseHTTPRequestHandler):
   def log_message(self,*a): pass
   def do_GET(self):
    p=parse_qs(urlsplit(self.path).query); requests.append(p)
    if p.get('t')==['caps']: body=b'<caps><searching><movie-search available="yes" supportedParams="q,tmdbid"/></searching></caps>'
    else: body=open_xml()
    self.send_response(200); self.end_headers(); self.wfile.write(body)
  upstream=ThreadingHTTPServer(('127.0.0.1',0),Upstream); threading.Thread(target=upstream.serve_forever,daemon=True).start()
  self.addCleanup(upstream.server_close); self.addCleanup(upstream.shutdown)
  b=Bridge('http://127.0.0.1:%s/api'%upstream.server_port,'fixture-key',[],open_discovery=True)
  self.assertIn('tmdbid',b.capabilities()['movie-search']['params'])
  gateway=ThreadingHTTPServer(('127.0.0.1',0),make_handler(b,'https://watchlist.example')); threading.Thread(target=gateway.serve_forever,daemon=True).start()
  self.addCleanup(gateway.server_close); self.addCleanup(gateway.shutdown)
  url='http://127.0.0.1:%s/torznab/v1/movie/42.json'%gateway.server_port
  with urllib.request.urlopen(urllib.request.Request(url,headers={'Origin':'https://watchlist.example'}),timeout=3) as r:
   data=r.read(); self.assertEqual(r.headers['Access-Control-Allow-Origin'],'https://watchlist.example'); self.assertTrue(json.loads(data)['entries'][0]['metadataPending']); self.assertNotIn(b'fixture-key',data)
  self.assertEqual(requests[-1]['tmdbid'],['42'])
  with self.assertRaises(urllib.error.HTTPError) as err: urllib.request.urlopen(urllib.request.Request(url,headers={'Origin':'https://other.example'}),timeout=3)
  self.assertEqual(err.exception.code,403)


from bridge import MultiBridge, configured_bridge
from unittest.mock import patch
import tempfile, os

class MultiTests(unittest.TestCase):
 def provider(self, rows=None, failure=False):
  class Stub:
   def lookup(self,target):
    if failure: raise RuntimeError('secret upstream error')
    return {'version':1,'entries':rows or []}
   def capabilities(self):
    if failure: raise RuntimeError('secret upstream error')
    return {'movie-search':{'available':True,'params':['tmdbid']}}
  return Stub()
 def test_partial(self):
  result=MultiBridge([('a',self.provider([dict(E,seeds=2)])),('b',self.provider(failure=True))]).lookup(T)
  self.assertEqual(len(result['entries']),1); self.assertEqual(result['diagnostics'][1]['status'],'unavailable'); self.assertNotIn('secret',json.dumps(result))
 def test_all_failed(self):
  with self.assertRaises(RuntimeError): MultiBridge([('a',self.provider(failure=True))]).lookup(T)
 def test_dedup(self):
  result=MultiBridge([('a',self.provider([dict(E,seeds=2)])),('b',self.provider([dict(E,seeds=9)]))]).lookup(T)
  self.assertEqual(len(result['entries']),1); self.assertEqual(result['entries'][0]['seeds'],9); self.assertEqual(result['entries'][0]['providers'],['a','b'])
 def test_all_configured_providers_start_in_one_wave(self):
  barrier=threading.Barrier(6)
  class Provider:
   def lookup(self,target):
    barrier.wait(timeout=2)
    return {'version':1,'entries':[]}
  result=MultiBridge([(f'index{i}',Provider()) for i in range(6)]).lookup(T)
  self.assertEqual([row['status'] for row in result['diagnostics']],['ok']*6)
 def test_exact_preferred(self):
  pending=dict(target=T,hash=H,metadataPending=True,rights='CC BY 4.0')
  result=MultiBridge([('a',self.provider([pending])),('b',self.provider([E]))]).lookup(T)
  self.assertEqual(len(result['entries']),1); self.assertEqual(result['entries'][0]['fileId'],1)
 def test_empty_success(self): self.assertEqual(MultiBridge([('a',self.provider())]).lookup(T)['entries'],[])
 def test_ids(self):
  for names in [[],['a','a'],['bad id'],list('abcdefg')]:
   with self.assertRaises(ValueError): MultiBridge([(n,self.provider()) for n in names])
 def test_caps(self):
  result=MultiBridge([('a',self.provider()),('b',self.provider(failure=True))]).capabilities(); self.assertEqual(result['providers'][1]['status'],'unavailable')
 def test_busy(self):
  bridge=MultiBridge([('a',self.provider())]); bridge.slots.acquire(); bridge.slots.acquire()
  with self.assertRaises(RuntimeError): bridge.lookup(T)
 def test_config(self):
  with tempfile.TemporaryDirectory() as d:
   path=os.path.join(d,'config.json')
   with open(path,'w') as f: json.dump({'providers':[{'id':'one','url':'http://localhost/api','keyEnv':'TEST_TORZNAB_KEY'}]},f)
   with patch.dict(os.environ,{'WATCHLIST_TORZNAB_CONFIG':path,'TEST_TORZNAB_KEY':'private'}):
    b=configured_bridge(); self.assertEqual(b.providers[0][0],'one'); self.assertFalse(b.providers[0][1].open_discovery)

class HealthTests(unittest.TestCase):
 def test_partial_capabilities(self):
  from bridge import health_report
  good=MultiTests().provider(); bad=MultiTests().provider(failure=True)
  r=health_report(MultiBridge([('one',good),('two',bad)]))
  self.assertEqual(r['entries'],[]); self.assertEqual(r['diagnostics'][0],{'id':'one','status':'ready','movie':True,'episode':False}); self.assertEqual(r['diagnostics'][1]['status'],'unavailable')
 def test_http_health(self):
  b=MultiBridge([('one',MultiTests().provider())]); server=ThreadingHTTPServer(('127.0.0.1',0),make_handler(b,'https://watchlist.example')); threading.Thread(target=server.serve_forever,daemon=True).start()
  self.addCleanup(server.server_close); self.addCleanup(server.shutdown)
  with urllib.request.urlopen('http://127.0.0.1:%s/torznab/v1/health.json'%server.server_port,timeout=3) as r:
   data=json.load(r); self.assertEqual(data['diagnostics'][0]['status'],'ready'); self.assertEqual(r.headers['Cache-Control'],'no-store')
class HostedTests(unittest.TestCase):
 def test_only_exact_registry_path_serves_config_and_checks_origin(self):
  raw=json.dumps({'alg':'ES256','keyId':'staging-01','payload':'ab','signature':'a'*86}).encode()
  with tempfile.TemporaryDirectory() as d:
   from bridge import release_envelope
   path=os.path.join(d,'registry.json')
   with open(path,'wb') as f: f.write(raw)
   envelope=release_envelope(path)
  b=MultiBridge([('one',MultiTests().provider())])
  with ThreadingHTTPServer(('127.0.0.1',0),make_handler(b,'https://watchlist.example',envelope)) as server:
   threading.Thread(target=server.serve_forever,daemon=True).start()
   base=f'http://127.0.0.1:{server.server_port}'
   try:
    with urllib.request.urlopen(base+'/registry.json',timeout=3) as response:
     self.assertEqual(response.read(),raw)
     self.assertEqual(response.headers['Access-Control-Allow-Origin'],'https://watchlist.example')
     self.assertIn('private',response.headers['Cache-Control'])
    with urllib.request.urlopen(base+'/readyz',timeout=3) as response:
     self.assertEqual(json.load(response),{'ready':True})
    for path,origin,expected in [('/registry.json','https://foreign.example',403),
                                 ('/registry-v1.json','https://watchlist.example',404),
                                 ('/registry.json?unexpected=1','https://watchlist.example',404),
                                 ('/providers.json','https://watchlist.example',404)]:
     request=urllib.request.Request(base+path,headers={'Origin':origin})
     with self.assertRaises(urllib.error.HTTPError) as err:
      urllib.request.urlopen(request,timeout=3)
     self.assertEqual(err.exception.code,expected)
   finally:
    server.shutdown()
if __name__=='__main__': unittest.main()
