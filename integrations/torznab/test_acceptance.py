import threading
import unittest
from http.server import ThreadingHTTPServer
from acceptance import probe
from bridge import MultiBridge, make_handler

ORIGIN='https://watchlist.example'
MOVIE='/torznab/v1/movie/42.json'
EPISODE='/torznab/v1/tv/43/1/2.json'

class Provider:
    def capabilities(self):
        return {'movie-search':{'available':True,'params':['tmdbid']},'tv-search':{'available':True,'params':['tmdbid','season','ep']}}
    def lookup(self,target):
        return {'version':1,'entries':[{'target':target,'hash':'a'*40,'metadataPending':True}] if target['tmdbId'] in (42,43) else []}

class AcceptanceTests(unittest.TestCase):
    def setUp(self):
        self.server=ThreadingHTTPServer(('127.0.0.1',0),make_handler(MultiBridge([('fixture',Provider())]),ORIGIN))
        threading.Thread(target=self.server.serve_forever,daemon=True).start()
        self.addCleanup(self.server.server_close); self.addCleanup(self.server.shutdown)
        self.url=f'http://127.0.0.1:{self.server.server_port}/torznab/v1/catalog.json'
    def test_two_targets(self):
        r=probe(self.url,ORIGIN,[MOVIE,EPISODE]); self.assertTrue(r['discoveryVerified']); self.assertFalse(r['playbackVerified']); self.assertEqual([x['pending'] for x in r['targets']],[1,1])
    def test_empty(self):
        r=probe(self.url,ORIGIN,['/torznab/v1/movie/99.json']); self.assertEqual(r['targets'][0]['status'],'empty'); self.assertFalse(r['discoveryVerified'])
    def test_wrong_origin(self):
        r=probe(self.url,'https://other.example',[MOVIE]); self.assertEqual(r['health'],'failed'); self.assertFalse(r['discoveryVerified'])
    def test_remote_plain_http(self):
        with self.assertRaises(ValueError): probe('http://example.org/torznab/v1/catalog.json',ORIGIN,[MOVIE])
    def test_invalid_target(self):
        with self.assertRaises(ValueError): probe(self.url,ORIGIN,['/torznab/v1/tv/43/0/2.json'])
