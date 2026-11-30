import http.client
import json
import os
from pathlib import Path
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from urllib.parse import urlsplit

from companion.cli import refresh_catalogue
from companion.library import ScanCancelled, folder_path, scan, valid_target, write_config
from companion.server import Catalogue, CompanionServer, local_address, strict_origin, tls_context

ORIGIN = "https://watchlist.example.test"


def make_test_certificate(directory):
    openssl = shutil.which("openssl")
    if not openssl and os.name == "nt":
        for relative in ("Git/mingw64/bin/openssl.exe", "Git/usr/bin/openssl.exe"):
            path = Path(os.environ.get("ProgramFiles", "C:/Program Files")) / relative
            if path.is_file():
                openssl = str(path)
                break
    if not openssl:
        raise RuntimeError("Install OpenSSL or Git for Windows to run the HTTPS test fixture.")
    cert, key = Path(directory) / "cert.pem", Path(directory) / "key.pem"
    subprocess.run([openssl, "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes", "-days", "1",
                    "-keyout", str(key), "-out", str(cert), "-subj", "/CN=watchlist-companion-fixture",
                    "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost"],
                   check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return cert, key


class CompanionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pki = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.pki.cleanup)
        cls.cert, cls.key = make_test_certificate(cls.pki.name)
        cls.trusted = ssl.create_default_context(cafile=cls.cert)

    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.directory = Path(workspace.name).resolve()
        self.root = self.directory / "Видео"
        self.root.mkdir()
        self.film = self.root / "Film.Title.mp4"
        self.show = self.root / "Show.Name.S01E02.webm"
        self.video = bytes(range(64))
        self.film.write_bytes(self.video)
        self.show.write_bytes(self.video)
        self.other = self.directory / "outside.mp4"
        self.other.write_bytes(b"outside-secret")

    def start(self):
        items = scan([self.root])
        mapping = {item.key: "episode|tmdb:tv:8|1|2" if item.season else "movie|tmdb:movie:7"
                   for item in items.values()}
        catalogue = Catalogue(items, mapping, 120)
        server = CompanionServer(("127.0.0.1", 0), "127.0.0.1", [ORIGIN], catalogue, tls_context(self.cert, self.key))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join, 2)
        self.addCleanup(server.shutdown)
        return server

    def request(self, url, method="GET", headers=None, context=None):
        parsed = urlsplit(url)
        connection = http.client.HTTPSConnection(parsed.hostname, parsed.port, timeout=3,
                                                  context=context or self.trusted)
        try:
            connection.request(method, parsed.path + ("?" + parsed.query if parsed.query else ""), headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def sources(self, server):
        status, headers, body = self.request(server.catalogue_url, headers={"Origin": ORIGIN})
        self.assertEqual(status, 200)
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertNotIn(b"Film.Title", body)
        self.assertNotIn(b"outside", body)
        self.assertNotIn(os.fsencode(self.root), body)
        data = json.loads(body)
        self.assertEqual(data["version"], 1)
        self.assertEqual({row["targetKey"] for row in data["sources"]}, {"movie|tmdb:movie:7", "episode|tmdb:tv:8|1|2"})
        return {row["targetKey"]: row["url"] for row in data["sources"]}

    def test_scan_and_config_mapping_exclude_unselected_and_hardlinked_files(self):
        (self.root / "film.txt").write_text("not video")
        os.link(self.other, self.root / "Linked.mp4")
        nested = self.root / "Дополнительно"
        nested.mkdir()
        (nested / "1x03.m4v").write_bytes(self.video)
        items = {item.relative.name: item for item in scan([self.root, nested]).values()}
        self.assertEqual(set(items), {"Film.Title.mp4", "Show.Name.S01E02.webm", "1x03.m4v"})
        self.assertEqual(items["Film.Title.mp4"].title, "Film Title")
        show = items["Show.Name.S01E02.webm"]
        self.assertEqual((show.title, show.season, show.episode), ("Show Name", 1, 2))
        self.assertEqual(items["1x03.m4v"].episode, 3)
        self.assertFalse(valid_target("episode|tmdb:tv:8|0|1"))
        self.assertFalse(valid_target(r"movie|library:M::C:\Users\example\private.mp4::2024"))
        self.assertTrue(valid_target("movie|library:M::Тестовый фильм::2024"))
        with self.assertRaises(ValueError):
            folder_path(Path(self.root.anchor))

    def test_incremental_scan_reuses_valid_matches_and_cancels_without_mutating_previous(self):
        original = scan([self.root])
        current = scan([self.root], previous=original)
        self.assertTrue(all(original[key] is value for key, value in current.items()))
        self.film.write_bytes(self.video + b"changed")
        self.show.unlink()
        new = self.root / "Example.S02E03.webm"
        new.write_bytes(self.video)
        current = scan([self.root], previous=original)
        self.assertEqual({item.relative.name for item in current.values()}, {self.film.name, new.name})
        old_film = next(item for item in original.values() if not item.season)
        self.assertNotEqual(current[old_film.key].fingerprint, old_film.fingerprint)
        with self.assertRaises(ScanCancelled):
            scan([self.root], previous=current, cancelled=lambda: True)
        self.assertEqual(len(current), 2)

    def test_refreshed_catalogue_preserves_unchanged_routes_and_rejects_retired_urls(self):
        server = self.start()
        first = self.sources(server)
        old_catalogue = server.catalogue
        self.film.write_bytes(self.video + b"changed")
        current = scan([self.root])
        mapping = {item.key: "episode|tmdb:tv:8|1|2" if item.season else "movie|tmdb:movie:7"
                   for item in current.values()}
        server.catalogue = old_catalogue.refreshed(current, mapping)
        latest = self.sources(server)
        self.assertEqual(urlsplit(first["episode|tmdb:tv:8|1|2"]).path,
                         urlsplit(latest["episode|tmdb:tv:8|1|2"]).path)
        self.assertEqual(self.request(first["movie|tmdb:movie:7"])[0], 404)
        self.assertEqual(self.request(latest["movie|tmdb:movie:7"], headers={"Range": "bytes=2-4"})[0], 206)
        self.assertEqual(self.request(first["episode|tmdb:tv:8|1|2"])[0], 200)
        server.catalogue = server.catalogue.refreshed({}, {})
        self.assertEqual(json.loads(self.request(server.catalogue_url)[2])["sources"], [])
        self.assertEqual(self.request(latest["movie|tmdb:movie:7"])[0], 404)

    def test_refresh_worker_uses_latest_local_configuration_without_rotating_catalogue_access(self):
        server = self.start()
        prior_url = server.catalogue_url
        items = scan([self.root])
        config = self.directory / "config.json"
        write_config(config, {"roots": [str(self.root)], "mappings": {}})

        class OnePass:
            pending = True

            def wait(self, _seconds):
                if not self.pending:
                    return True
                self.pending = False
                return False

            def is_set(self):
                return False

        refresh_catalogue(server, config, items, OnePass(), 10)
        self.assertEqual(server.catalogue_url, prior_url)
        self.assertEqual(json.loads(self.request(prior_url)[2])["sources"], [])

    def test_https_catalogue_media_seek_head_and_failure_responses(self):
        server = self.start()
        sources = self.sources(server)
        media = sources["movie|tmdb:movie:7"]
        ranges = [("bytes=4-11", self.video[4:12], "bytes 4-11/64"),
                  ("bytes=50-", self.video[50:], "bytes 50-63/64"),
                  ("bytes=-6", self.video[-6:], "bytes 58-63/64")]
        for header, content, content_range in ranges:
            with self.subTest(header=header):
                status, headers, body = self.request(media, headers={"Range": header})
                self.assertEqual((status, headers["Content-Range"], body), (206, content_range, content))
        status, headers, body = self.request(media, "HEAD", {"Range": "bytes=2-5"})
        self.assertEqual((status, headers["Content-Length"], headers["Accept-Ranges"], body), (206, "4", "bytes", b""))
        for value in ("bytes=999-", "bytes=0-2,7-9", "bytes=5-2", "bytes=-0"):
            status, headers, body = self.request(media, headers={"Range": value})
            self.assertEqual((status, headers["Content-Range"], body), (416, "bytes */64", b""))
        status, headers, body = self.request(media)
        self.assertEqual((status, headers["Content-Type"], body), (200, "video/mp4", self.video))
        with self.assertRaises(ssl.SSLCertVerificationError):
            self.request(server.catalogue_url, context=ssl.create_default_context())

    def test_cors_access_tampering_traversal_and_expiry(self):
        server = self.start()
        movie = self.sources(server)["movie|tmdb:movie:7"]
        self.assertEqual(self.request(server.base + "/catalogue.json")[0], 403)
        self.assertEqual(self.request(server.catalogue_url, headers={"Origin": "https://other.example.test"})[0], 403)
        self.assertEqual(self.request(server.catalogue_url, headers={"Host": "other.example.test"})[0], 400)
        for target in ("/media/../outside.mp4", "/media/%2e%2e/outside.mp4", "/%2e%2e/outside.mp4", "/.env", "/"):
            self.assertEqual(self.request(server.base + target)[0], 404)
        for url in (movie.split("?")[0], movie + "&access=extra", movie[:-1] + ("0" if movie[-1] != "0" else "1")):
            self.assertEqual(self.request(url)[0], 403)
        path = urlsplit(movie).path
        expiry = int(time.time()) - 1
        expired = f"{server.base}{path}?expires={expiry}&signature={server.catalogue.signature(path, expiry)}"
        self.assertEqual(self.request(expired)[0], 403)
        status, headers, _ = self.request(movie, "OPTIONS", {"Origin": ORIGIN, "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "range", "Access-Control-Request-Private-Network": "true"})
        self.assertEqual(status, 204)
        self.assertEqual(headers["Access-Control-Allow-Private-Network"], "true")
        self.assertNotIn("Access-Control-Allow-Credentials", headers)

    def test_replaced_or_removed_path_is_denied_and_diagnostics_are_safe(self):
        server = self.start()
        sources = self.sources(server)
        movie = sources["movie|tmdb:movie:7"]
        doctor = [sys.executable, "-B", "-m", "companion", "doctor", "--origin", ORIGIN, "--ca", str(self.cert), "--url-stdin"]
        result = subprocess.run(doctor, input=server.catalogue_url, capture_output=True, encoding="utf-8",
                                env={**os.environ, "PYTHONIOENCODING": "utf-8"}, timeout=8)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("206", result.stdout)
        self.assertNotIn(server.catalogue.token, result.stdout + result.stderr)
        self.film.rename(self.root / "previous.mp4")
        os.link(self.other, self.film)
        self.assertEqual(self.request(movie)[0], 404)
        self.show.unlink()
        self.assertEqual(self.request(sources["episode|tmdb:tv:8|1|2"])[0], 404)
        for host in ("0.0.0.0", "8.8.8.8", "::"):
            with self.assertRaises(ValueError):
                local_address(host)
        with self.assertRaises(ValueError):
            strict_origin("https://watchlist.example.test/path")

    def test_reparse_directory_cannot_be_indexed_or_substituted(self):
        season = self.root / "Season 1"
        season.mkdir()
        (season / "Episode.mp4").write_bytes(self.video)
        external = self.directory / "Unselected"
        external.mkdir()
        (external / "Episode.mp4").write_bytes(b"private")
        binding = self.root / "Shortcut"

        def link(directory):
            if os.name == "nt":
                subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(directory), str(external)],
                               capture_output=True, check=True, timeout=5)
                self.addCleanup(directory.rmdir)
            else:
                directory.symlink_to(external, target_is_directory=True)

        link(binding)
        items = scan([self.root])
        self.assertFalse(any(item.relative.parts[0] == binding.name for item in items.values()))
        with self.assertRaises(ValueError):
            folder_path(binding)
        server = self.start()
        target_route = next(path for path, (item, _) in server.catalogue.media.items() if item.relative.parent == Path(season.name))
        catalogue = json.loads(self.request(server.catalogue_url)[2])
        url = next(row["url"] for row in catalogue["sources"] if urlsplit(row["url"]).path == target_route)
        self.assertEqual(self.request(url)[2], self.video)
        season.rename(self.root / "Old Season")
        link(season)
        self.assertEqual(self.request(url)[0], 404)

    def test_cli_config_and_manual_correction(self):
        config = self.directory / "config.json"
        base = [sys.executable, "-B", "-m", "companion", "--config", str(config)]
        env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
        def cli(*args):
            result = subprocess.run(base + list(args), capture_output=True, encoding="utf-8", env=env, timeout=8)
            self.assertEqual(result.returncode, 0, result.stderr)
            return result.stdout
        cli("add-folder", str(self.root))
        listing = cli("scan")
        self.assertIn("Show Name S01E02", listing)
        file_id = next(line.split()[0] for line in listing.splitlines() if "Show.Name" in line)
        target = "episode|tmdb:tv:8|1|3"
        cli("map", file_id, target)
        self.assertIn(target, cli("scan"))
        cli("unmap", file_id)
        self.assertNotIn(target, cli("scan"))
        cli("remove-folder", "1")
        self.assertIn("Файлов: 0", cli("scan"))


def build_browser_fixture(directory):
    directory = Path(directory).resolve()
    cert, key = make_test_certificate(directory)
    root = directory / "media"
    root.mkdir()
    output = root / "Synthetic.Show.S01E02.webm"
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
                    "testsrc2=size=240x136:rate=12", "-t", "12", "-c:v", "libvpx-vp9", "-g", "12",
                    "-pix_fmt", "yuv420p", str(output)], check=True, timeout=25)
    file_id = next(iter(scan([root])))
    config = directory / "config.json"
    write_config(config, {"roots": [str(root)], "mappings": {file_id: "episode|tmdb:tv:8|1|1"}})
    print(json.dumps({"cert": str(cert), "key": str(key), "config": str(config)}))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--browser-fixture":
        build_browser_fixture(sys.argv[2])
    else:
        unittest.main()
