import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build_snapshot_candidate import prior_staging_assets, PREVIOUS_MARKER, PREFIX

class SnapshotBuildTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.apk = Path(self.tmp.name) / 'fixture.apk'
        self.key = b'sb_publishable_fixture_only'
        self.shell = PREVIOUS_MARKER + b"\nconst SUPABASE_URL='https://wrzzovcutvugibduwwjm.supabase.co',SUPABASE_KEY='" + self.key + b"';"

    def write(self, shell=None, fixture=b'const DATA={movies:[],series:[]};'):
        with ZipFile(self.apk, 'w') as archive:
            archive.writestr(PREFIX + 'index.html', self.shell if shell is None else shell)
            if fixture is not None:
                archive.writestr(PREFIX + 'staging-base.js', fixture)

    def test_extract_only_known_staging_assets(self):
        self.write()
        key, fixture = prior_staging_assets(self.apk)
        self.assertEqual(key, self.key.decode())
        self.assertEqual(fixture, b'const DATA={movies:[],series:[]};')

    def test_reject_production_and_wrong_release(self):
        self.write(self.shell + b'owiqnzkavzjqbckstegc')
        with self.assertRaises(ValueError):
            prior_staging_assets(self.apk)
        self.write(self.shell.replace(PREVIOUS_MARKER, b'other release'))
        with self.assertRaises(ValueError):
            prior_staging_assets(self.apk)

    def test_reject_missing_or_oversized_fixture(self):
        self.write(fixture=None)
        with self.assertRaises(ValueError):
            prior_staging_assets(self.apk)
        self.write(fixture=b'x' * 1_000_001)
        with self.assertRaises(ValueError):
            prior_staging_assets(self.apk)

    def test_reject_wrong_staging_configuration(self):
        self.write(self.shell.replace(self.key, b'not-a-publishable-key'))
        with self.assertRaises(ValueError):
            prior_staging_assets(self.apk)

if __name__ == '__main__':
    unittest.main()
