import sys
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from native_bundle import ASSETS, PREFIX, stamp_bundle, verify_bundle

REF='1'*40
HTML='''<head><meta name="watchlist-build" content="beta108-staging-media-integration-1"><meta name="watchlist-source-ref" content="'''+REF+'''"> </head><body>Watchlist Beta 108 · Cinema & Providers<script>const SUPABASE_URL='https://wrzzovcutvugibduwwjm.supabase.co';const X='watchlist_staging_b39_source_memory_v1',Y='watchlist_staging_v3';</script></body>'''
class NativeBundleTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name);self.bundle=self.root/'bundle';self.bundle.mkdir();self.source=self.root/'canonical.html';self.source.write_bytes(b'canonical Beta 45 source')
        for name in ASSETS:(self.bundle/name).write_bytes(HTML.encode('utf-8') if name=='index.html' else name.encode('ascii'))
    def stamp(self):return stamp_bundle(self.bundle,self.source,REF)
    def apk(self,change=None,omit=None,extra=None):
        p=self.root/'fixture.apk'
        with ZipFile(p,'w') as archive:
            for name in ASSETS:
                if name!=omit:archive.writestr(PREFIX+name,b'wrong' if name==change else (self.bundle/name).read_bytes())
            if extra:archive.writestr(PREFIX+extra,b'extra')
        return p
    def test_exact_assets(self):
        expected=self.stamp();verify_bundle(self.apk(),expected)
        self.assertIn('watchlist-native-source-sha256',(self.bundle/'index.html').read_text(encoding='utf-8'))
    def test_wrong_web(self):
        expected=self.stamp()
        with self.assertRaises(ValueError):verify_bundle(self.apk(change='index.html'),expected)
    def test_wrong_fixture(self):
        expected=self.stamp()
        with self.assertRaises(ValueError):verify_bundle(self.apk(change='staging-base.js'),expected)
    def test_missing_asset(self):
        expected=self.stamp()
        with self.assertRaises(ValueError):verify_bundle(self.apk(omit='icon-180.png'),expected)
    def test_extra_asset(self):
        expected=self.stamp()
        with self.assertRaises(ValueError):verify_bundle(self.apk(extra='stale.js'),expected)
    def test_wrong_namespace(self):
        p=self.bundle/'index.html';p.write_text(HTML.replace('watchlist_staging_b39','watchlist_b39'),encoding='utf-8')
        with self.assertRaises(ValueError):self.stamp()
    def test_wrong_backend(self):
        p=self.bundle/'index.html';p.write_text(HTML.replace('wrzzovcutvugibduwwjm','owiqnzkavzjqbckstegc'),encoding='utf-8')
        with self.assertRaises(ValueError):self.stamp()
    def test_registration_rejected(self):
        p=self.bundle/'index.html';p.write_text(HTML+"navigator.serviceWorker.register('./sw.js?v=beta35')",encoding='utf-8')
        with self.assertRaises(ValueError):self.stamp()
    def test_duplicate_stamp_rejected(self):
        self.stamp()
        with self.assertRaises(ValueError):self.stamp()
    def test_wrong_ref(self):
        with self.assertRaises(ValueError):stamp_bundle(self.bundle,self.source,'2'*40)
if __name__=='__main__':unittest.main()
