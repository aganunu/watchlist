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
    try:
        address = ipaddress.IPv4Address(value)
    except ValueError:
        return False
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


def routed_bind(tv):
    if tv:
        if not allowed_bind(tv) or tv.startswith("127."):
            raise ValueError("Specify the private IPv4 address of the TV.")
        # UDP connect selects a route without sending any packets.
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as route:
            route.connect((tv,9))
            local=route.getsockname()[0]
            if allowed_bind(local) and not local.startswith("127."):
                return local
    else:
        addresses={row[4][0] for row in socket.getaddrinfo(socket.gethostname(),None,socket.AF_INET)}
        private=[address for address in sorted(addresses) if allowed_bind(address) and not address.startswith("127.")]
        home=[address for address in private if address.startswith("192.168.")]
        if len(home)==1:
            return home[0]
        if len(private)==1:
            return private[0]
    raise ValueError("Could not select one LAN address. Specify --bind or --tv.")


def local_listener(port):
    for family,address in ((socket.AF_INET,("127.0.0.1",port)),(socket.AF_INET6,("::1",port))):
        try:
            with socket.socket(family,socket.SOCK_STREAM) as probe:
                probe.settimeout(.15)
                if probe.connect_ex(address)==0:
                    return True
        except OSError:
            continue
    return False


def choose_listener(address,port,contents):
    for selected in ([port] if port else [8888,8889,8890,8891]):
        if local_listener(selected):
            continue
        try:
            return TransferServer((address,selected),handler_for(contents))
        except OSError:
            if port:
                raise
    raise OSError("Preferred ports are busy or unavailable. Use --port with a free port.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("sha256")
    parser.add_argument("--bind", help="IPv4 address of the PC on the same LAN as the TV")
    parser.add_argument("--tv", help="Private TV IPv4 used to select the PC interface")
    parser.add_argument("--port", type=int, help="Explicit port. Default tries 8888 through 8891.")
    parser.add_argument("--seconds", type=int, choices=range(1,3601), metavar="1..3600", default=900)
    args = parser.parse_args()
    if args.port is not None and not 1 <= args.port <= 65535:
        parser.error("Use a valid port.")
    try:
        address=args.bind or routed_bind(args.tv)
        if not allowed_bind(address):
            raise ValueError("Use a private LAN IPv4 address.")
        contents=apk_bytes(args.apk,args.sha256)
        with choose_listener(address,args.port,contents) as server:
            server.timeout = .5
            print(f"http://{address}:{server.server_port}{ROUTE}",flush=True)
            stop = monotonic() + args.seconds
            while monotonic() < stop:
                server.handle_request()
    except KeyboardInterrupt:
        pass
    except (OSError,ValueError) as error:
        parser.exit(1,f"Can't bind the chosen address and port: {error}\n")


if __name__ == "__main__":
    main()
