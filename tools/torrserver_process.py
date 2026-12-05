"""Local acceptance supervisor for an independently obtained TorrServer executable."""

import http.client
import os
from pathlib import Path
import re
import socket
import subprocess
import time


_LOOPBACK = '127.0.0.1'
_VERSION = re.compile(rb'MatriX[.\w-]{1,60}')


class TorrServerProcess:
    """Own only the child this instance starts. The caller owns its scratch directory."""

    def __init__(self, command, workdir, *, startup_seconds=12, idle_seconds=60):
        self.command = [str(arg) for arg in command]
        self.workdir = Path(workdir).resolve(strict=True)
        if not self.command or not self.workdir.is_dir():
            raise ValueError('Provide an executable and an isolated working directory.')
        self.startup_seconds = startup_seconds
        self.idle_seconds = idle_seconds
        self.process = None
        self.port = None
        self.peer_port = None
        self.version = None
        self.last_use = None

    def endpoint(self):
        if self.process is None or self.process.poll() is not None or not self.version:
            raise RuntimeError('The supervised TorrServer is unavailable.')
        return f'http://{_LOOPBACK}:{self.port}'

    def ensure_ready(self):
        if self.process is not None and self.process.poll() is None and self.version:
            self.last_use = time.monotonic()
            return self.endpoint()
        self.stop()
        with socket.socket() as api, socket.socket() as peer:
            api.bind((_LOOPBACK, 0))
            peer.bind((_LOOPBACK, 0))
            self.port, self.peer_port = api.getsockname()[1], peer.getsockname()[1]
        args = [*self.command, '--ip', _LOOPBACK, '--port', str(self.port),
                '--torrentaddr', f'{_LOOPBACK}:{self.peer_port}', '--path', str(self.workdir)]
        env = dict(os.environ, GOMEMLIMIT='180MiB', HTTP_PROXY=f'http://{_LOOPBACK}:9',
                   HTTPS_PROXY=f'http://{_LOOPBACK}:9', NO_PROXY=f'{_LOOPBACK},localhost')
        with (self.workdir / 'engine.log').open('ab') as log:
            self.process = subprocess.Popen(args, cwd=self.workdir, env=env, stdout=log, stderr=log,
                                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        deadline = time.monotonic() + self.startup_seconds
        try:
            while time.monotonic() < deadline and self.process.poll() is None:
                connection = http.client.HTTPConnection(_LOOPBACK, self.port, timeout=.35)
                try:
                    connection.request('GET', '/echo')
                    reply = connection.getresponse()
                    body = reply.read(128).strip()
                    if reply.status == 200 and _VERSION.fullmatch(body) and self.process.poll() is None:
                        self.version = body.decode('ascii')
                        self.last_use = time.monotonic()
                        return self.endpoint()
                except (OSError, http.client.HTTPException):
                    pass
                finally:
                    connection.close()
                time.sleep(.08)
            raise RuntimeError('TorrServer did not identify itself on the private loopback endpoint.')
        except BaseException:
            self.stop()
            raise

    def stop_if_idle(self):
        if self.last_use is None or time.monotonic() - self.last_use < self.idle_seconds:
            return False
        self.stop()
        return True

    def stop(self):
        process, self.process = self.process, None
        self.version = self.port = self.peer_port = self.last_use = None
        if process is not None and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=3)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.stop()
