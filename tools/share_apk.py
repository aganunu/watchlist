"""Serve exactly one digest-verified APK on a selected LAN address for a short time."""
import argparse
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
from pathlib import Path
import re
import socket
import threading
from time import monotonic

ROUTE = "/watchlist.apk"
MAX_SIZE = 128 * 1024 * 1024
LAN_RANGES = tuple(map(ipaddress.ip_network, ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16")))


def allowed_bind(value):
    address = ipaddress.IPv4Address(value)
    return address == ipaddress.IPv4Address("127.0.0.1") or any(address in network for network in LAN_RANGES)


def apk_bytes(path, expected):
    if not re.fullmatch(r"[a-f0-9]{64}", expected, re.IGNORECASE):
        raise ValueError("Supply the SHA-256 from the trusted APK update verification.")
    if Path(path).suffix.lower() != ".apk":
        raise ValueError("Select a verified .apk file.")
    with open(path, "rb") as file:
        contents = file.read(MAX_SIZE + 1)
    if not contents or len(contents) > MAX_SIZE or sha256(contents).hexdigest() != expected.lower():
        raise ValueError("APK size or SHA-256 does not match the verified package.")
    return contents


def handler_for(contents):
    class ApkHandler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(15)

        def respond(self, include_body):
            if self.path != ROUTE:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.android.package-archive")
            self.send_header("Content-Length", str(len(contents)))
            self.send_header("Content-Disposition", 'attachment; filename="watchlist.apk"')
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if include_body:
                try:
                    self.wfile.write(contents)
                except (BrokenPipeError, ConnectionResetError, TimeoutError):
                    pass

        def do_GET(self):
            self.respond(True)

        def do_HEAD(self):
            self.respond(False)

        def log_message(self, *_):
            pass

    return ApkHandler


class TransferServer(ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True
    block_on_close = False

    def __init__(self, address, handler):
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(address,handler)

    def server_bind(self):
        if hasattr(socket,"SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()

    def process_request(self, request, address):
        if self.slots.acquire(blocking=False):
            try:
                super().process_request(request,address)
            except Exception:
                self.slots.release()
                raise
        else:
            self.shutdown_request(request)

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request,address)
        finally:
            self.slots.release()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("sha256")
    parser.add_argument("--bind", required=True, help="IPv4 address of the PC on the same LAN as the TV")
    parser.add_argument("--port", type=int, default=8888)
    parser.add_argument("--seconds", type=int, choices=range(1,3601), metavar="1..3600", default=900)
    args = parser.parse_args()
    if not allowed_bind(args.bind) or not 1 <= args.port <= 65535:
        parser.error("Use a private LAN IPv4 address and a valid port.")
    contents = apk_bytes(args.apk,args.sha256)
    try:
        with TransferServer((args.bind,args.port),handler_for(contents)) as server:
            server.timeout = .5
            print(f"http://{args.bind}:{args.port}{ROUTE}",flush=True)
            stop = monotonic() + args.seconds
            while monotonic() < stop:
                server.handle_request()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        parser.exit(1,f"Can't bind the chosen address and port: {error}\n")


if __name__ == "__main__":
    main()
