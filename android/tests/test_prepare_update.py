import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from prepare_update import prepare


class UpdateManifestTests(unittest.TestCase):
    def test_package_marker_and_digest(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            source='a'*40
            notes=root/'notes.txt'
            notes.write_text('Проверенный релиз',encoding='utf-8')
            apk=root/'bundle.apk'
            with ZipFile(apk,'w') as bundle:
                bundle.writestr('assets/native-bundle/index.html',
                    f'<meta name="watchlist-source-ref" content="{source}">'
                    '<meta name="watchlist-build" content="beta31-staging-media-1">')
            output=root/'updates'
            with patch('prepare_update.inspect',side_effect=[(30001,'30','1'*64),(31001,'31','1'*64)]):
                result=prepare(root,root/'old.apk',apk,notes,output)
            self.assertEqual(result['sourceSha'],source)
            self.assertEqual(result['sha256'],hashlib.sha256(apk.read_bytes()).hexdigest())
            self.assertEqual(json.loads((output/'android-staging.json').read_text(encoding='utf8')),result)
            self.assertEqual((output/'watchlist-31001.apk').read_bytes(),apk.read_bytes())
