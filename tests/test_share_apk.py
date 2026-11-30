import hashlib
from http.client import HTTPConnection
from http.server import HTTPServer
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tools"))
from share_apk import TransferServer, allowed_bind, apk_bytes, handler_for, choose_listener


class ShareApkTests(unittest.TestCase):
    def test_binding_only_private_addresses(self):
        self.assertTrue(allowed_bind("192.168.2.4"))
        self.assertTrue(allowed_bind("127.0.0.1"))
        self.assertFalse(allowed_bind("0.0.0.0"))
        self.assertFalse(allowed_bind("8.8.8.8"))

    def test_digest_and_snapshot(self):
        with TemporaryDirectory() as directory:
            path=Path(directory)/"fixture.apk"
            path.write_bytes(b"synthetic")
            digest=hashlib.sha256(b"synthetic").hexdigest()
            self.assertEqual(apk_bytes(path,digest),b"synthetic")
            path.write_bytes(b"tampered")
            with self.assertRaises(ValueError):
                apk_bytes(path,digest)

    def test_cannot_share_an_occupied_address(self):
        with TransferServer(("127.0.0.1",0),handler_for(b"synthetic")) as server:
            with self.assertRaises(OSError):
                TransferServer(server.server_address,handler_for(b"other"))

    def test_an_occupied_preferred_port_advances_to_the_next(self):
        with patch("share_apk.local_listener",side_effect=lambda port:port==8888), patch("share_apk.TransferServer") as server:
            choose_listener("192.168.0.8",None,b"fixture")
            self.assertEqual(server.call_args.args[0],("192.168.0.8",8889))

    def test_only_exact_route(self):
        with HTTPServer(("127.0.0.1",0),handler_for(b"synthetic")) as server:
            worker=threading.Thread(target=server.serve_forever,daemon=True)
            worker.start()
            try:
                for method,route,status,body in [
                    ("GET","/watchlist.apk",200,b"synthetic"),("HEAD","/watchlist.apk",200,b""),
                    ("GET","/",404,None),("GET","/.git/config",404,None),
                    ("GET","/tools/share_apk.py",404,None),("GET","/watchlist.apk?x=1",404,None),
                ]:
                    client=HTTPConnection("127.0.0.1",server.server_port,timeout=2)
                    try:
                        client.request(method,route)
                        result=client.getresponse()
                        self.assertEqual(result.status,status)
                        received=result.read()
                        if body is not None:
                            self.assertEqual(received,body)
                            self.assertEqual(result.getheader("Cache-Control"),"no-store")
                    finally:
                        client.close()
            finally:
                server.shutdown()
                worker.join()
