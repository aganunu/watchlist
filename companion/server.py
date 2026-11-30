"""HTTPS catalogue and byte-range media server. No configuration API."""

import hashlib
import hmac
import ipaddress
import json
import re
import secrets
import ssl
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from .library import open_media

PRIVATE_NETWORKS = tuple(ipaddress.ip_network(block) for block in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
MEDIA_ROUTE = re.compile(r"/media/[a-f0-9]{32}\.(?:mp4|m4v|webm)")
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
HEX_SIGNATURE = re.compile(r"[0-9a-f]{64}")
RANGE = re.compile(r"bytes=([0-9]{0,20})-([0-9]{0,20})", re.I)
MAX_CATALOGUE_BYTES = 256 * 1024


def local_address(value):
    try:
        address = ipaddress.IPv4Address(value)
    except ValueError:
        raise ValueError("Адрес прослушивания должен быть IPv4.") from None
    if not address.is_loopback and not any(address in network for network in PRIVATE_NETWORKS):
        raise ValueError("Разрешён loopback или явный частный IPv4. 0.0.0.0 и публичные адреса запрещены.")
    return str(address)


def validate_host(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}", value):
        raise ValueError("Укажите DNS-имя или IPv4 из SAN сертификата.")
    return value.lower()


def strict_origin(value):
    if not isinstance(value, str) or any(character.isspace() for character in value):
        raise ValueError("Укажите точный origin без пути или параметров.")
    parsed = urlsplit(value)
    hostname = parsed.hostname
    if (not hostname or parsed.username or parsed.password or parsed.path not in ("", "/") or
            parsed.query or parsed.fragment or parsed.scheme not in ("https", "http")):
        raise ValueError("Укажите точный origin без пути или параметров.")
    if parsed.scheme == "http" and hostname != "localhost" and hostname != "127.0.0.1":
        raise ValueError("HTTP origin допустим только для локального Watchlist.")
    validate_host(hostname)
    port = parsed.port
    suffix = f":{port}" if port is not None and port != (443 if parsed.scheme == "https" else 80) else ""
    return f"{parsed.scheme}://{hostname}{suffix}"


def tls_context(cert, key):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(cert, key)
    return context


def byte_range(value, size):
    match = RANGE.fullmatch(value)
    if not match or not size or not any(match.groups()):
        raise ValueError("Invalid byte range.")
    first, last = match.groups()
    if not first:
        suffix = int(last)
        if not suffix:
            raise ValueError("Invalid suffix.")
        return max(0, size - suffix), size - 1
    start = int(first)
    end = min(int(last), size - 1) if last else size - 1
    if start > end:
        raise ValueError("Range outside the file.")
    return start, end


class Catalogue:
    def __init__(self, items, mappings, media_ttl):
        self.token = secrets.token_urlsafe(32)
        self.key = secrets.token_bytes(32)
        self.media_ttl = media_ttl
        self.media = {f"/media/{secrets.token_hex(16)}{item.relative.suffix.lower()}": (item, mappings[key])
                      for key, item in items.items() if key in mappings}
        if not self.media or len(self.media) > 500:
            raise ValueError("Для запуска сопоставьте от 1 до 500 файлов с ключами Watchlist.")

    def refreshed(self, items, mappings):
        """Build a complete replacement while retaining unchanged media routes."""
        updated = object.__new__(type(self))
        updated.token, updated.key, updated.media_ttl = self.token, self.key, self.media_ttl
        previous = {item.key: (route, item, target) for route, (item, target) in self.media.items()}
        updated.media = {}
        for key, item in items.items():
            target = mappings.get(key)
            if target is None:
                continue
            prior = previous.get(key)
            route = (prior[0] if prior and prior[1] == item and prior[2] == target
                     else f"/media/{secrets.token_hex(16)}{item.relative.suffix.lower()}")
            updated.media[route] = item, target
        if len(updated.media) > 500:
            raise ValueError("Для каталога сопоставьте не более 500 файлов.")
        return updated

    def signature(self, route, expiry):
        return hmac.new(self.key, f"{route}\n{expiry}".encode("ascii"), hashlib.sha256).hexdigest()

    def accepts(self, route, query):
        if route == "/catalogue.json":
            access = query.get("access", [""])
            return set(query) == {"access"} and len(access) == 1 and TOKEN.fullmatch(access[0]) and hmac.compare_digest(access[0], self.token)
        expires, signature = query.get("expires", [""]), query.get("signature", [""])
        return (set(query) == {"expires", "signature"} and len(expires) == len(signature) == 1 and
                re.fullmatch(r"[0-9]{1,12}", expires[0]) and HEX_SIGNATURE.fullmatch(signature[0]) and
                int(expires[0]) > time.time() and hmac.compare_digest(signature[0], self.signature(route, expires[0])))

    def render(self, base):
        expiry = int(time.time()) + self.media_ttl
        stamp = datetime.fromtimestamp(expiry, timezone.utc).isoformat()
        rows = [{"targetKey": target, "url": f"{base}{route}?expires={expiry}&signature={self.signature(route, expiry)}",
                 "format": item.format, "expiresAt": stamp}
                for route, (item, target) in self.media.items()]
        data = json.dumps({"version": 1, "sources": rows}, separators=(",", ":")).encode("utf-8")
        if len(data) > MAX_CATALOGUE_BYTES:
            raise ValueError("Каталог больше лимита Watchlist в 256 КБ. Уменьшите количество сопоставлений.")
        return data


class CompanionServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 16

    def __init__(self, bind, host, origins, catalogue, tls):
        self.origins = frozenset(origins)
        self.catalogue = catalogue
        self.tls = tls
        self.slots = threading.BoundedSemaphore(12)
        super().__init__(bind, CompanionHandler, bind_and_activate=False)
        try:
            self.server_bind()
            port = self.server_address[1]
            self.host_header = host if port == 443 else f"{host}:{port}"
            self.base = f"https://{self.host_header}"
            self.catalogue.render(self.base)
            self.server_activate()
        except BaseException:
            self.server_close()
            raise

    @property
    def catalogue_url(self):
        return f"{self.base}/catalogue.json?access={self.catalogue.token}"

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def verify_request(self, request, client_address):
        try:
            local_address(client_address[0])
        except ValueError:
            return False
        return True

    def process_request_thread(self, request, client_address):
        try:
            request.settimeout(12)
            try:
                connection = self.tls.wrap_socket(request, server_side=True)
            except OSError:
                self.shutdown_request(request)
                return
            super().process_request_thread(connection, client_address)
        finally:
            self.slots.release()

    def handle_error(self, request, client_address):
        # Never print a traceback, request target, token, or local path.
        pass


class CompanionHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Catalogue and media query parameters contain access capabilities.
        pass

    def respond(self, code, size=0, content_type=None, headers=None):
        self.send_response_only(code)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Vary", "Origin, Access-Control-Request-Private-Network")
        self.send_header("Connection", "close")
        origin = self.headers.get("Origin")
        if origin in self.server.origins:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Expose-Headers", "Accept-Ranges, Content-Range")
        if content_type:
            self.send_header("Content-Type", content_type)
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.close_connection = True

    def dispatch(self):
        host = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        if len(host) != 1 or host[0].lower() != self.server.host_header or len(origins) > 1:
            return self.respond(400)
        if origins and origins[0] not in self.server.origins:
            return self.respond(403)
        catalogue = self.server.catalogue
        path, _, query = self.path.partition("?")
        if path != "/catalogue.json" and (not MEDIA_ROUTE.fullmatch(path) or path not in catalogue.media):
            return self.respond(404)
        try:
            parameters = parse_qs(query, keep_blank_values=True, max_num_fields=2)
        except ValueError:
            return self.respond(403)
        if not catalogue.accepts(path, parameters):
            return self.respond(403)
        if self.command == "OPTIONS":
            if not origins or self.headers.get("Access-Control-Request-Method") not in ("GET", "HEAD"):
                return self.respond(403)
            requested = self.headers.get("Access-Control-Request-Headers", "")
            if set(requested.lower().replace(" ", "").split(",")) - {"", "range", "accept"}:
                return self.respond(403)
            headers = {"Access-Control-Allow-Methods": "GET, HEAD", "Access-Control-Allow-Headers": "Range, Accept"}
            if self.headers.get("Access-Control-Request-Private-Network") == "true":
                headers["Access-Control-Allow-Private-Network"] = "true"
            return self.respond(204, headers=headers)
        if path == "/catalogue.json":
            body = catalogue.render(self.server.base)
            self.respond(200, len(body), "application/json; charset=utf-8")
            if self.command == "GET":
                self.wfile.write(body)
            return
        item, _ = catalogue.media[path]
        try:
            stream, size = open_media(item)
        except OSError:
            return self.respond(404)
        with stream:
            headers = {"Accept-Ranges": "bytes"}
            values = [] if self.headers.get("If-Range") else self.headers.get_all("Range", [])
            if values:
                try:
                    if len(values) != 1:
                        raise ValueError("Multiple Range headers.")
                    start, end = byte_range(values[0], size)
                except ValueError:
                    headers["Content-Range"] = f"bytes */{size}"
                    return self.respond(416, headers=headers)
                headers["Content-Range"] = f"bytes {start}-{end}/{size}"
                count = end - start + 1
                self.respond(206, count, item.mime, headers)
                stream.seek(start)
            else:
                count = size
                self.respond(200, size, item.mime, headers)
            if self.command == "GET":
                while count:
                    chunk = stream.read(min(count, 64 * 1024))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    count -= len(chunk)

    do_GET = do_HEAD = do_OPTIONS = dispatch
