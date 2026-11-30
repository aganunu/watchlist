"""Foreground launcher, folder picker, mapping and redacted connection diagnostics."""

import argparse
import getpass
import http.client
import json
import os
import ssl
import sys
import threading
from pathlib import Path
from urllib.parse import urlsplit

from .library import ScanCancelled, folder_path, read_config, scan, valid_target, write_config
from .server import Catalogue, CompanionServer, MAX_CATALOGUE_BYTES, local_address, strict_origin, tls_context, validate_host


def default_config():
    if os.name == "nt":
        return Path(os.environ.get("LOCALAPPDATA", Path.home())) / "WatchlistCompanion" / "config.json"
    return Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "watchlist-companion" / "config.json"


def pick_folder():
    try:
        import tkinter
        from tkinter import filedialog
    except ImportError:
        raise ValueError("Диалог выбора недоступен. Укажите папку аргументом.") from None
    try:
        window = tkinter.Tk()
    except tkinter.TclError:
        raise ValueError("Диалог выбора недоступен. Укажите папку аргументом.") from None
    try:
        window.withdraw()
        return filedialog.askdirectory(title="Выберите папку с видео", mustexist=True)
    finally:
        window.destroy()


def diagnostic_request(addr, context, origin, media=False):
    parsed = urlsplit(addr)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.fragment:
        raise ValueError("Нужен корректный HTTPS-адрес без учётных данных или фрагмента.")
    path = parsed.path or "/"
    if parsed.query:
        path += "?" + parsed.query
    connection = http.client.HTTPSConnection(parsed.hostname, parsed.port or 443, context=context, timeout=5)
    try:
        headers = {"Origin": origin}
        if media:
            headers["Range"] = "bytes=0-15"
        connection.request("GET", path, headers=headers)
        response = connection.getresponse()
        expected = 206 if media else 200
        if response.status != expected:
            raise ValueError(f"Сервер вернул HTTP {response.status}. Проверьте доступ, адрес и origin.")
        if response.getheader("Access-Control-Allow-Origin") != origin:
            raise ValueError("HTTPS доступен, но сервер не разрешает этот origin (CORS).")
        data = response.read(32 if media else MAX_CATALOGUE_BYTES + 1)
        if media:
            if not data or not (response.getheader("Content-Range") or "").startswith("bytes 0-"):
                raise ValueError("Сервер не вернул ожидаемый диапазон байтов.")
            return None
        if len(data) > MAX_CATALOGUE_BYTES or not (response.getheader("Content-Type") or "").startswith("application/json"):
            raise ValueError("Ответ не является каталогом Watchlist размером до 256 КБ.")
        return json.loads(data)
    finally:
        connection.close()


def diagnose(args):
    url = sys.stdin.readline().strip() if args.url_stdin else getpass.getpass("Вставьте HTTPS-адрес каталога (ввод скрыт): ").strip()
    origin = strict_origin(args.origin)
    try:
        context = ssl.create_default_context(cafile=args.ca)
        data = diagnostic_request(url, context, origin)
        if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("sources"), list):
            raise ValueError("Ответ не соответствует формату Home Engine v1.")
        rows = data["sources"]
        print(f"HTTPS и CORS работают. Записей в каталоге: {len(rows)}.")
        if rows:
            source = rows[0].get("url") if isinstance(rows[0], dict) else None
            if not isinstance(source, str) or urlsplit(source).netloc != urlsplit(url).netloc:
                raise ValueError("Диагностика Range проверяет только видео на том же сервере.")
            diagnostic_request(source, context, origin, media=True)
            print("Видео на том же сервере отвечает на Range (HTTP 206).")
    except ssl.SSLCertVerificationError:
        raise ValueError("Проверка TLS не прошла. Проверьте доверие к CA, имя/IP в SAN и срок сертификата.") from None
    except ssl.SSLError:
        raise ValueError("Сбой TLS. Проверьте сертификат и режим HTTPS.") from None
    except (OSError, http.client.HTTPException):
        raise ValueError("Сервер недоступен или не ответил. Проверьте сеть, адрес, порт и запуск сервиса.") from None
    except (json.JSONDecodeError, UnicodeError):
        raise ValueError("Не удалось разобрать JSON-каталог.") from None


def refresh_catalogue(server, config_path, previous, stop, interval):
    while not stop.wait(interval):
        try:
            config = read_config(config_path)
            indexed = scan(config["roots"], previous=previous, cancelled=stop.is_set)
            replacement = server.catalogue.refreshed(indexed, config["mappings"])
            replacement.render(server.base)
            if stop.is_set():
                return
            added = len(indexed.keys() - previous.keys())
            removed = len(previous.keys() - indexed.keys())
            changed = sum(indexed[key] is not previous[key] for key in indexed.keys() & previous.keys())
            server.catalogue = replacement
            previous = indexed
            if added or removed or changed:
                print(f"Каталог обновлён: новых {added}, изменённых {changed}, удалённых {removed}.", flush=True)
        except ScanCancelled:
            return
        except (OSError, ValueError, UnicodeError):
            print("Не удалось обновить каталог. Проверьте выбранные папки и конфигурацию.", file=sys.stderr, flush=True)


def serve(args, config):
    address = local_address(args.listen)
    host = validate_host(args.host or address)
    origins = {strict_origin(value) for value in args.origin}
    if not 0 <= args.port <= 65535 or not 1 <= args.media_ttl_minutes <= 1440:
        raise ValueError("Проверьте порт и срок действия видео (1–1440 минут).")
    if args.rescan_seconds and not 10 <= args.rescan_seconds <= 3600:
        raise ValueError("Интервал обновления должен быть от 10 до 3600 секунд.")
    items = scan(config["roots"])
    catalogue = Catalogue(items, config["mappings"], args.media_ttl_minutes * 60)
    try:
        tls = tls_context(args.cert, args.key)
    except (OSError, ssl.SSLError):
        raise ValueError("Не удалось загрузить TLS-сертификат и PEM-ключ. Проверьте файлы и их соответствие.") from None
    try:
        server = CompanionServer((address, args.port), host, origins, catalogue, tls)
    except OSError:
        raise ValueError("Не удалось открыть порт. Проверьте локальный IP и доступность порта.") from None
    try:
        with server:
            print(f"Home Engine запущен. HTTPS {server.base} · источников: {len(catalogue.media)}.")
            print("Скопируйте приватный адрес в Watchlist. Перезапуск меняет доступ.", flush=True)
            print(server.catalogue_url, flush=True)
            print("Ctrl+C останавливает сервис.", flush=True)
            stop = threading.Event()
            worker = None
            if args.rescan_seconds:
                worker = threading.Thread(target=refresh_catalogue, daemon=True,
                    args=(server, args.config, items, stop, args.rescan_seconds))
                worker.start()
            try:
                server.serve_forever()
            finally:
                stop.set()
                if worker is not None:
                    worker.join(timeout=2)
    except KeyboardInterrupt:
        print("\nHome Engine остановлен.")


def parser():
    root = argparse.ArgumentParser(description="Локальный Home Engine для Watchlist")
    root.add_argument("--config", type=Path, default=default_config(), help="Локальная конфигурация")
    commands = root.add_subparsers(dest="command", required=True)
    commands.add_parser("add-folder", help="Добавить разрешённую папку").add_argument("path", nargs="?")
    commands.add_parser("remove-folder", help="Исключить папку по номеру из folders").add_argument("number", type=int)
    commands.add_parser("folders", help="Показать разрешённые папки")
    commands.add_parser("scan", help="Просканировать файлы и показать подсказки и сопоставления")
    mapping = commands.add_parser("map", help="Назначить или исправить ключ Watchlist")
    mapping.add_argument("file_id")
    mapping.add_argument("target_key")
    commands.add_parser("unmap", help="Убрать сопоставление").add_argument("file_id")
    server = commands.add_parser("serve", help="Запустить HTTPS-сервер в текущем окне")
    server.add_argument("--cert", required=True, type=Path)
    server.add_argument("--key", required=True, type=Path)
    server.add_argument("--origin", action="append", required=True)
    server.add_argument("--listen", default="127.0.0.1")
    server.add_argument("--host", help="DNS-имя или IPv4 из SAN сертификата")
    server.add_argument("--port", default=8766, type=int)
    server.add_argument("--media-ttl-minutes", default=120, type=int)
    server.add_argument("--rescan-seconds", default=0, type=int, help="Локальное обновление каталога каждые 10–3600 секунд (0 выключает)")
    doctor = commands.add_parser("doctor", help="Проверить сеть, TLS, CORS, JSON и Range")
    doctor.add_argument("--origin", required=True)
    doctor.add_argument("--ca", type=Path, help="Файл доверенного CA для локальной проверки")
    doctor.add_argument("--url-stdin", action="store_true", help="Прочитать адрес из stdin")
    return root


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        if args.command == "doctor":
            diagnose(args)
            return 0
        config = read_config(args.config)
        roots, mappings = config["roots"], config["mappings"]
        if args.command == "add-folder":
            selected = args.path or pick_folder()
            if not selected:
                print("Выбор отменён.")
                return 0
            path = str(folder_path(selected))
            if path not in roots:
                roots.append(path)
                write_config(args.config, config)
            print("Папка разрешена. Запустите scan.")
        elif args.command == "folders":
            for index, root in enumerate(roots, start=1):
                print(f"{index}. {root}")
        elif args.command == "remove-folder":
            if not 1 <= args.number <= len(roots):
                raise ValueError("Номер папки отсутствует в folders.")
            del roots[args.number - 1]
            write_config(args.config, config)
            print("Папка исключена. Перезапустите сервис, если он запущен.")
        elif args.command == "scan":
            items = scan(roots)
            for item in items.values():
                episode = f" S{item.season:02}E{item.episode:02}" if item.season is not None else ""
                print(f"{item.key}  {item.relative}  →  {item.title}{episode}  [{mappings.get(item.key, 'без ключа')}]")
            print(f"Файлов: {len(items)}. Сопоставлено: {len(items.keys() & mappings.keys())}.")
        elif args.command == "map":
            if args.file_id not in scan(roots):
                raise ValueError("ID файла не найден. Выполните scan.")
            if not valid_target(args.target_key):
                raise ValueError("Скопируйте полный ключ фильма или эпизода из выбора источника Watchlist.")
            mappings[args.file_id] = args.target_key
            write_config(args.config, config)
            print("Сопоставление сохранено. Перезапустите сервис, если он запущен.")
        elif args.command == "unmap":
            if mappings.pop(args.file_id, None) is not None:
                write_config(args.config, config)
            print("Сопоставление снято. Перезапустите сервис, если он запущен.")
        elif args.command == "serve":
            serve(args, config)
        return 0
    except (json.JSONDecodeError, UnicodeError):
        print("Ошибка: повреждена локальная конфигурация.", file=sys.stderr)
    except ValueError as error:
        print(f"Ошибка: {error}", file=sys.stderr)
    except OSError:
        print("Ошибка: не удалось прочитать или сохранить локальные файлы.", file=sys.stderr)
    return 1
