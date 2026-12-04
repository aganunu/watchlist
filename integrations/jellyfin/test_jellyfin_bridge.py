import unittest, time, json, threading, urllib.request, urllib.error
from jellyfin_bridge import Bridge,target_from_query,handler,ThreadingHTTPServer
A='a'*32; B='b'*32; C='c'*32
class Test(unittest.TestCase):
 def setUp(self):
  self.b=Bridge('http://127.0.0.1:8096','token',A,'https://media.example','https://aganunu.github.io',b'x'*32)
 def source(self,**kw):return dict(Id=B,Container='mp4',SupportsDirectPlay=True,Protocol='File',MediaStreams=[{'Type':'Video','Height':1080}],**kw)
 def movie(self,**kw):return dict(Id=A,Type='Movie',ProviderIds={'Tmdb':'123'},MediaSources=[self.source()],**kw)
 def test_target(self):self.assertEqual(target_from_query('media=tv&tmdbId=123&season=1&episode=2'),{'media':'tv','tmdbId':123,'season':1,'episode':2})
 def test_bad_target(self):
  for q in ['media=movie&tmdbId=0','media=movie&tmdbId=1&season=2','media=movie&tmdbId=1&tmdbId=2','media=tv&tmdbId=1&season=1','media=movie&tmdbId=-1']:
   with self.assertRaises(ValueError):target_from_query(q)
 def test_exact_movie(self):
  self.b.items=lambda *a:[self.movie(),dict(self.movie(),ProviderIds={'Tmdb':'124'}),dict(self.movie(),Type='Series')]
  rows=self.b.lookup({'media':'movie','tmdbId':123});self.assertEqual(len(rows),1);self.assertEqual(rows[0]['quality'],'1080p');self.assertNotIn('token',rows[0]['url']);self.assertTrue(self.b.verify(*rows[0]['url'].split('/')[-5:]))
 def test_list_reports_only_valid_public_stream_metadata(self):
  source=dict(self.source(),Size=1024,Bitrate=5000000,Path='/private/path',MediaStreams=[
   {'Type':'Video','Width':1920,'Height':1080,'Codec':'hevc','VideoRangeType':'HDR10'},
   {'Type':'Audio','Language':'rus','Codec':'ac3','Channels':6,'IsDefault':True},
   {'Type':'Subtitle','Language':'en-US','Path':'/private/subtitles'},
   {'Type':'Subtitle','Language':'https://invalid'}])
  self.b.items=lambda *a:[dict(self.movie(),MediaSources=[source])]
  [row]=self.b.lookup({'media':'movie','tmdbId':123})
  self.assertEqual(row['audio'],'rus')
  self.assertEqual(row['technical'],{'width':1920,'height':1080,'videoCodec':'HEVC','hdr':'HDR10',
   'audioCodec':'AC-3','audioChannels':6,'subtitleLanguages':['en-US'],'sizeBytes':1024,'bitrateBps':5000000})
  self.assertNotIn('/private',json.dumps(row))
 def test_episode(self):
  show=dict(Id=A,Type='Series',ProviderIds={'Tmdb':'123'});ep=dict(Id=C,Type='Episode',SeriesId=A,ParentIndexNumber=1,IndexNumber=2,MediaSources=[self.source()]);self.b.items=lambda path,p:[show] if path=='/Items' else [ep,dict(ep,IndexNumber=3),dict(ep,SeriesId=B),dict(ep,IndexNumberEnd=3)]
  self.assertEqual(len(self.b.lookup({'media':'tv','tmdbId':123,'season':1,'episode':2})),1)
 def test_no_remote_or_unsupported(self):
  self.b.items=lambda *a:[dict(self.movie(),MediaSources=[dict(self.source(),Container='mkv'),dict(self.source(),IsRemote=True),dict(self.source(),SupportsDirectPlay=False)])];self.assertEqual(self.b.lookup({'media':'movie','tmdbId':123}),[])
 def test_signing(self):
  exp=str(int(time.time())+60);sig=self.b.sign(A,B,'mp4',exp);self.assertTrue(self.b.verify(A,B,'mp4',exp,sig));self.assertFalse(self.b.verify(C,B,'mp4',exp,sig));self.assertFalse(self.b.verify(A,B,'mp4',str(int(time.time())-1),sig))
 def test_http(self):
  self.b.items=lambda *a:[self.movie()];srv=ThreadingHTTPServer(('127.0.0.1',0),handler(self.b));thread=threading.Thread(target=srv.serve_forever,daemon=True);thread.start();url=f'http://127.0.0.1:{srv.server_port}'
  try:
   with urllib.request.urlopen(urllib.request.Request(url+'/sources?media=movie&tmdbId=123',headers={'Origin':self.b.origin})) as r:
    self.assertEqual(r.headers['Access-Control-Allow-Origin'],self.b.origin);self.assertEqual(len(json.load(r)['sources']),1)
   for path,origin,status in [('/sources?media=movie&tmdbId=123','https://other.example',403),('/video/a/b/mp4/1/'+'0'*64,self.b.origin,404)]:
    with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(urllib.request.Request(url+path,headers={'Origin':origin}))
    self.assertEqual(e.exception.code,status)
  finally:srv.shutdown();srv.server_close();thread.join()
 def test_video_range(self):
  import io
  seen=[]
  class Reply(io.BytesIO):
   status=206;headers={'Content-Type':'video/mp4','Content-Length':'4','Content-Range':'bytes 2-5/10','Accept-Ranges':'bytes'}
  def request(path,params,range_value,method):
   seen.append((path,params,range_value,method));return Reply(b'2345')
  self.b.request=request
  exp=str(int(time.time())+60);sig=self.b.sign(A,B,'mp4',exp);path=f'/video/{A}/{B}/mp4/{exp}/{sig}'
  srv=ThreadingHTTPServer(('127.0.0.1',0),handler(self.b));thread=threading.Thread(target=srv.serve_forever,daemon=True);thread.start();url=f'http://127.0.0.1:{srv.server_port}'
  try:
   with urllib.request.urlopen(urllib.request.Request(url+path,headers={'Range':'bytes=2-5','Origin':self.b.origin})) as r:
    self.assertEqual(r.status,206);self.assertEqual(r.read(),b'2345');self.assertEqual(r.headers['Content-Range'],'bytes 2-5/10')
   self.assertEqual(seen[0],('/Videos/'+A+'/stream.mp4',{'Static':'true','MediaSourceId':B,'UserId':A},'bytes=2-5','GET'))
   with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(urllib.request.Request(url+path,headers={'Range':'bytes=0-1,3-4'}))
   self.assertEqual(e.exception.code,416);self.assertEqual(len(seen),1)
   def upstream_eof(*_):
    raise urllib.error.HTTPError('http://127.0.0.1/',416,'Unsatisfied',{'Content-Range':'bytes */10'},io.BytesIO(b'unused'))
   self.b.request=upstream_eof
   with self.assertRaises(urllib.error.HTTPError) as eof:
    urllib.request.urlopen(urllib.request.Request(url+path,headers={'Range':'bytes=10-','Origin':self.b.origin}))
   with eof.exception as response:
    self.assertEqual(response.code,416);self.assertEqual(response.headers['Content-Range'],'bytes */10')
    self.assertEqual(response.read(),b'')
  finally:srv.shutdown();srv.server_close();thread.join()
 def test_jellyfin_standard_authorization_and_range_stay_upstream(self):
  from unittest.mock import Mock
  self.b.opener=Mock()
  self.b.request('/Videos/'+A+'/stream.mp4',{'Static':'true'},'bytes=0-15')
  request=self.b.opener.open.call_args.args[0]
  self.assertTrue(request.get_header('Authorization').startswith('MediaBrowser '))
  self.assertIn('Token="token"',request.get_header('Authorization'))
  self.assertFalse(request.has_header('X-emby-token'))
  self.assertEqual(request.get_header('Range'),'bytes=0-15')
  self.assertNotIn('token',request.full_url)
 def test_invalid_token_cannot_inject_authorization_parameters(self):
  for token in ('token"','a\r\nX-Foo: injected','a'*257):
   with self.assertRaises(ValueError):
    Bridge('http://127.0.0.1:8096',token,A,'https://media.example','https://aganunu.github.io')
if __name__=='__main__':unittest.main()
