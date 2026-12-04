"""Serve the fixed open-film snapshot over private, certificate-validated HTTPS."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
from pathlib import Path
import ssl
from urllib.parse import urlsplit

CATALOGUE = Path(__file__).with_name("catalogue.json")
PRIVATE_NETWORKS = tuple(ipaddress.ip_network(block) for block in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "100.64.0.0/10"))


def origin(value):
    parts = urlsplit(value)
    if parts.scheme != "https" or not parts.hostname or parts.path or parts.username is not None or parts.query or parts.fragment:
        raise argparse.ArgumentTypeError("Use the exact HTTPS application origin without a path.")
    return value


def private_ipv4(value):
    try:
        addr = ipaddress.IPv4Address(value)
    except ipaddress.AddressValueError:
        raise argparse.ArgumentTypeError("Use a private IPv4 address.") from None
    if not any(addr in network for network in PRIVATE_NETWORKS):
        raise argparse.ArgumentTypeError("Use loopback, RFC1918 or a private tailnet address.")
    return addr.compressed


def connection(endpoint):
    parts = urlsplit(endpoint)
    if (parts.scheme != "https" or not parts.hostname or parts.path != "/catalogue.json"
            or parts.username is not None or parts.query or parts.fragment):
        raise ValueError("Use an HTTPS catalogue URL ending in /catalogue.json without credentials.")
    return {"type": "watchlist-provider-pack", "version": 1,
            "providers": [{"version": 1, "id": "open-film-catalogue", "name": "Открытые фильмы · W3C и Xiph",
                           "adapter": "snapshot", "endpoint": endpoint}]}


def handler(application_origin, payload):
    class FixedCatalogue(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def send_catalogue(self, write):
            if self.path != "/catalogue.json":
                self.send_error(404)
                return
            origins = self.headers.get_all("Origin", [])
            if origins and origins != [application_origin]:
                self.send_error(403)
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Origin", application_origin)
            self.end_headers()
            if write:
                self.wfile.write(payload)

        def do_GET(self):
            self.send_catalogue(True)

        def do_HEAD(self):
            self.send_catalogue(False)

        def do_OPTIONS(self):
            if self.path != "/catalogue.json":
                self.send_error(404)
                return
            headers = set(self.headers.get("Access-Control-Request-Headers", "").lower().replace(" ", "").split(","))
            if (self.headers.get_all("Origin", []) != [application_origin]
                    or self.headers.get("Access-Control-Request-Method") not in {"GET", "HEAD"}
                    or not headers <= {"", "accept"}):
                self.send_error(403)
                return
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", application_origin)
            self.send_header("Access-Control-Allow-Methods", "GET, HEAD")
            self.send_header("Access-Control-Allow-Headers", "Accept")
            if self.headers.get("Access-Control-Request-Private-Network") == "true":
                self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers, Access-Control-Request-Private-Network")
            self.end_headers()

    return FixedCatalogue


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    pack = modes.add_parser("connection")
    pack.add_argument("endpoint")
    server = modes.add_parser("serve")
    server.add_argument("--bind", type=private_ipv4, default="127.0.0.1")
    server.add_argument("--port", type=int, default=8769)
    server.add_argument("--cert", type=Path, required=True)
    server.add_argument("--key", type=Path, required=True)
    server.add_argument("--origin", type=origin, required=True)
    options = parser.parse_args()
    if options.mode == "connection":
        try:
            print(json.dumps(connection(options.endpoint), ensure_ascii=False, indent=2))
        except ValueError as error:
            parser.error(str(error))
        return
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(options.cert, options.key)
    with ThreadingHTTPServer((options.bind, options.port), handler(options.origin, CATALOGUE.read_bytes())) as http:
        http.socket = tls.wrap_socket(http.socket, server_side=True)
        print(f"Private HTTPS catalogue listening on {options.bind}:{http.server_port}", flush=True)
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
