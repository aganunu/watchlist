"""Regression tests for the open-film catalogue and bounded egress."""
import argparse
import http.client
from http.server import ThreadingHTTPServer
import json
import threading
import unittest

from serve import CATALOGUE, connection, handler, origin, private_ipv4


class CatalogueTest(unittest.TestCase):
    def test_connection_has_no_secrets_or_executable_fields(self):
        endpoint = "https://films.example.org/catalogue.json"
        pack = connection(endpoint)
        self.assertEqual(pack["providers"][0]["endpoint"], endpoint)
        self.assertEqual(pack["providers"][0]["adapter"], "snapshot")
        for bad in (endpoint + "?token=hidden", "https://u:pw@films.example.org/catalogue.json",
                    "https://films.example.org/other.json", "http://films.example.org/catalogue.json"):
            with self.assertRaises(ValueError):
                connection(bad)

    def test_network_and_origin_are_explicit(self):
        self.assertEqual(private_ipv4("192.168.10.2"), "192.168.10.2")
        self.assertEqual(private_ipv4("127.0.0.1"), "127.0.0.1")
        for value in ("0.0.0.0", "1.1.1.1", "::", "example.org"):
            with self.assertRaises(argparse.ArgumentTypeError):
                private_ipv4(value)
        with self.assertRaises(argparse.ArgumentTypeError):
            origin("https://aganunu.github.io/watchlist-staging/")

    def test_only_the_fixed_catalogue_is_served(self):
        app = "https://aganunu.github.io"
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler(app, CATALOGUE.read_bytes()))
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

        def request(method, path, headers=None):
            client = http.client.HTTPConnection(*server.server_address)
            try:
                client.request(method, path, headers=headers or {})
                response = client.getresponse()
                return response.status, dict(response.getheaders()), response.read()
            finally:
                client.close()

        status, headers, body = request("GET", "/catalogue.json", {"Origin": app})
        self.assertEqual(status, 200)
        self.assertEqual(headers["Access-Control-Allow-Origin"], app)
        self.assertEqual({row["target"]["tmdbId"] for row in json.loads(body)["items"]}, {10378, 45745, 133701, 358332, 593048, 891761})
        for path in ("/", "/../catalogue.json", "/.git/config", "/catalogue.json?secret=x"):
            self.assertEqual(request("GET", path)[0], 404)
        self.assertEqual(request("GET", "/catalogue.json", {"Origin": "https://wrong.example.org"})[0], 403)
        preflight = {"Origin": app, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "accept"}
        self.assertEqual(request("OPTIONS", "/catalogue.json", preflight)[0], 204)
        preflight["Access-Control-Request-Headers"] = "authorization"
        self.assertEqual(request("OPTIONS", "/catalogue.json", preflight)[0], 403)
