"""Index explicitly selected local folders and bind files to Watchlist target keys."""

import hashlib
import json
import os
import re
import stat
import tempfile
from dataclasses import dataclass
from pathlib import Path

VIDEO_TYPES = {
    ".mp4": ("mp4", "video/mp4"),
    ".m4v": ("mp4", "video/mp4"),
    ".webm": ("webm", "video/webm"),
}
EPISODE = re.compile(r"(?<![a-z0-9])(?:s([0-9]{1,3})[ ._-]*e([0-9]{1,4})|([0-9]{1,3})x([0-9]{1,4}))(?![0-9])", re.I)
TARGET = re.compile(r"movie\|(?:tmdb:movie:[1-9][0-9]*|library:M::[^|]{1,285}::[0-9]*)|episode\|(?:tmdb:tv:[1-9][0-9]*|library:S::[^|]{1,285}::[0-9]*)\|[1-9][0-9]*\|[1-9][0-9]*")


def is_link(info):
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)
    )


def file_identity(info):
    return info.st_dev, info.st_ino


def folder_path(value):
    visible = Path(value).expanduser().absolute()
    if os.name == "nt" and str(visible).startswith("\\\\"):
        raise ValueError("Выберите папку на локальном диске, без UNC.")
    try:
        canonical = visible.resolve(strict=True)
        info = visible.lstat()
    except OSError:
        raise ValueError("Выбранная папка недоступна.") from None
    if canonical != visible or is_link(info) or not stat.S_ISDIR(info.st_mode):
        raise ValueError("Выберите обычную папку без символических ссылок или junction.")
    if canonical == Path(canonical.anchor):
        raise ValueError("Выберите конкретную папку с видео, а не весь диск.")
    return canonical


def title_hint(relative):
    name = relative.stem
    match = EPISODE.search(name)
    if not match:
        return " ".join(re.sub(r"[._]+", " ", name).split()), None, None
    season, episode = (int(value) for value in (match.group(1, 2) if match.group(1) else match.group(3, 4)))
    title = name[:match.start()].strip(" ._-") or relative.parent.name or name
    return " ".join(re.sub(r"[._]+", " ", title).split()), season, episode


def valid_target(value):
    return (isinstance(value, str) and len(value) <= 350 and not any(ord(char) < 32 for char in value) and
            not re.search(r"::(?:[a-zA-Z]:[\\/]|[\\/])", value) and bool(TARGET.fullmatch(value)))


@dataclass(frozen=True)
class MediaFile:
    key: str
    root: Path
    relative: Path
    root_identity: tuple
    identity: tuple
    title: str
    season: int | None
    episode: int | None
    fingerprint: tuple = ()

    @property
    def format(self):
        return VIDEO_TYPES[self.relative.suffix.lower()][0]

    @property
    def mime(self):
        return VIDEO_TYPES[self.relative.suffix.lower()][1]


class ScanCancelled(Exception):
    """The caller must retain the previous complete snapshot."""


def scan(roots, *, previous=None, cancelled=lambda: False):
    indexed, visited = {}, set()
    cached = {(item.root, item.relative): item for item in (previous or {}).values()}

    def check_cancel():
        if cancelled():
            raise ScanCancelled
    for value in roots:
        check_cancel()
        root = folder_path(value)
        root_id = file_identity(root.lstat())
        for directory, folders, files in os.walk(root, followlinks=False):
            check_cancel()
            directory = Path(directory)
            allowed = []
            for name in sorted(folders):
                check_cancel()
                try:
                    info = (directory / name).lstat()
                    if not is_link(info) and info.st_dev == root_id[0]:
                        allowed.append(name)
                except OSError:
                    pass
            folders[:] = allowed
            for name in sorted(files):
                check_cancel()
                full_path = directory / name
                if full_path in visited or full_path.suffix.lower() not in VIDEO_TYPES:
                    continue
                try:
                    info = full_path.lstat()
                except OSError:
                    continue
                if is_link(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_dev != root_id[0]:
                    continue
                relative = full_path.relative_to(root)
                identity = file_identity(info)
                stamp = (info.st_size, info.st_mtime_ns, info.st_ctime_ns)
                prior = cached.get((root, relative))
                if prior and prior.root_identity == root_id and prior.identity == identity and prior.fingerprint == stamp:
                    indexed[prior.key] = prior
                else:
                    key = hashlib.sha256(os.fsencode(full_path)).hexdigest()[:24]
                    indexed[key] = MediaFile(key, root, relative, root_id, identity, *title_hint(relative), stamp)
                visited.add(full_path)
    check_cancel()
    return indexed


def windows_open(path):
    # Open the final component without following a reparse point and verify the
    # actual open handle, even if an ancestor changed between checks.
    import ctypes
    import msvcrt
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    create = kernel.CreateFileW
    create.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                       wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    create.restype = wintypes.HANDLE
    close = kernel.CloseHandle
    close.argtypes = [wintypes.HANDLE]
    generic_read, share_read, open_existing, open_reparse_point = 0x80000000, 1, 3, 0x00200000
    handle = create(str(path), generic_read, share_read, None, open_existing, open_reparse_point, None)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        final_name = kernel.GetFinalPathNameByHandleW
        final_name.argtypes = [wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD]
        final_name.restype = wintypes.DWORD
        buffer = ctypes.create_unicode_buffer(32768)
        length = final_name(handle, buffer, len(buffer), 0)
        if not 0 < length < len(buffer) or Path(buffer.value.removeprefix("\\\\?\\")) != path:
            raise OSError("File target changed.")
        fd = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
        handle = None
        return fd
    finally:
        if handle is not None:
            close(handle)


def posix_open(path, root, root_identity):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY
    directory = os.open(path.anchor, flags)
    try:
        current = Path(path.anchor)
        for part in path.parts[1:-1]:
            child = os.open(part, flags, dir_fd=directory)
            os.close(directory)
            directory = child
            current /= part
            if current == root and file_identity(os.fstat(directory)) != root_identity:
                raise OSError("Selected directory changed.")
        return os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    finally:
        os.close(directory)


def open_media(item):
    root_info = item.root.lstat()
    if is_link(root_info) or file_identity(root_info) != item.root_identity:
        raise OSError("Selected directory changed.")
    path = item.root / item.relative
    if os.name == "nt":
        current = item.root
        for part in item.relative.parts:
            current /= part
            if is_link(current.lstat()):
                raise OSError("Reparse points are not served.")
    fd = windows_open(path) if os.name == "nt" else posix_open(path, item.root, item.root_identity)
    try:
        info = os.fstat(fd)
        if is_link(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or file_identity(info) != item.identity:
            raise OSError("Indexed file changed.")
        return os.fdopen(fd, "rb"), info.st_size
    except BaseException:
        os.close(fd)
        raise


def read_config(path):
    if not path.exists():
        return {"roots": [], "mappings": {}}
    data = json.loads(path.read_text(encoding="utf-8"))
    if (not isinstance(data, dict) or not isinstance(data.get("roots"), list) or
            not all(isinstance(root, str) for root in data["roots"]) or not isinstance(data.get("mappings"), dict) or
            not all(isinstance(key, str) and valid_target(value) for key, value in data["mappings"].items())):
        raise ValueError("Конфигурация повреждена.")
    return data


def write_config(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf-8", delete=False) as temporary:
        name = temporary.name
        try:
            json.dump(data, temporary, indent=2, ensure_ascii=False)
            temporary.close()
            os.replace(name, path)
        finally:
            Path(name).unlink(missing_ok=True)
