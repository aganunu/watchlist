from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from tools.torrserver_process import TorrServerProcess


_FIXTURE = """
from http.server import BaseHTTPRequestHandler, HTTPServer
import os, sys
args = dict(zip(sys.argv[1::2], sys.argv[2::2]))
assert args['--ip'] == '127.0.0.1' and args['--torrentaddr'].startswith('127.0.0.1:')
assert args['--port'] != '8090' and os.environ['GOMEMLIMIT'] == '180MiB'
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        assert self.path == '/echo'
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'MatriX.Fixture')
HTTPServer((args['--ip'], int(args['--port'])), Handler).serve_forever()
"""


class TorrServerProcessTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.script = self.root / 'fixture.py'
        self.script.write_text(_FIXTURE, encoding='utf-8')

    def test_on_demand_reuse_recovery_idle_and_owned_shutdown(self):
        with TorrServerProcess([sys.executable, self.script], self.root) as service:
            self.assertIsNone(service.process)
            first = service.ensure_ready()
            child = service.process
            self.assertRegex(first, r'^http://127\.0\.0\.1:[0-9]+$')
            self.assertEqual(service.ensure_ready(), first)
            self.assertIs(service.process, child)
            child.kill()
            child.wait(timeout=3)
            service.ensure_ready()
            self.assertIsNot(service.process, child)
            replacement = service.process
            self.assertFalse(service.stop_if_idle())
            with patch('tools.torrserver_process.time.monotonic', return_value=service.last_use + 61):
                self.assertTrue(service.stop_if_idle())
            self.assertIsNotNone(replacement.poll())
            self.assertIsNone(service.process)
            restarted = service.ensure_ready()
            self.assertIsNotNone(restarted)
            last = service.process
        self.assertIsNotNone(last.poll())

    def test_wrong_service_is_never_exposed_as_ready(self):
        self.script.write_text(_FIXTURE.replace('MatriX.Fixture', 'OtherService'), encoding='utf-8')
        with TorrServerProcess([sys.executable, self.script], self.root, startup_seconds=.9) as service:
            with self.assertRaisesRegex(RuntimeError, 'did not identify'):
                service.ensure_ready()
            self.assertIsNone(service.process)
            with self.assertRaisesRegex(RuntimeError, 'unavailable'):
                service.endpoint()
