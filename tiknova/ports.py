"""The port a program answers on: TikNova and the game of its own (program.py) each look for one in a range of their own."""
import os
import socket
import sys
import time

from .core import app, cfg_get, cfg_update, logger
from .program import PORTS, THIS

DEFAULT_PORT = THIS.first_port


def _is_free(port: int) -> bool:
    if sys.platform != "win32":                    # AirPlay holds 5000 on every address; with SO_REUSEADDR a bind would pass next to it
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as caller:
            caller.settimeout(0.5)
            if caller.connect_ex(("127.0.0.1", port)) == 0:
                return False
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        if sys.platform != "win32":                # as in listen(): what is left of old connections does not hold the port
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def choose_port(requested: int | None = None) -> int:
    """The port the overlays are served on. It has to stay the same between
    starts, because it is part of every link pasted into OBS. If the usual
    port is taken (macOS uses 5000 for AirPlay), the next free one is chosen
    once and remembered."""
    env = os.environ.get(THIS.key.upper() + "_PORT")
    if requested or env:
        return int(requested or env)
    with app.app_context():
        preferred = int(cfg_get("server", {"port": DEFAULT_PORT})["port"])
        for port in [preferred] + [p for p in range(DEFAULT_PORT, DEFAULT_PORT + PORTS) if p != preferred]:
            if _is_free(port):
                if port != preferred:
                    logger.info("Port %s is in use, using %s from now on", preferred, port)
                    cfg_update("server", {"port": port})
                return port
    raise RuntimeError("No free port found between 5000 and 5040.".replace("5000", str(DEFAULT_PORT)).replace("5040", str(DEFAULT_PORT + PORTS)))      # these words are in the catalogues


def listen(port: int, wait_seconds: float = 0) -> socket.socket:
    """Open the port the app serves on and return the listening socket.

    The app opens it itself instead of leaving that to the web server, so a port
    that cannot be opened is an error with a reason, not a server that silently
    never answers. After an update the previous copy may need a moment to let go
    of the port; ``wait_seconds`` says how long to keep trying."""
    deadline = time.time() + wait_seconds
    while True:
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        if sys.platform != "win32":  # on Windows this option would let two programs share the port
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            listener.bind(("127.0.0.1", port))
            listener.listen(128)
            return listener
        except OSError:
            listener.close()
            if time.time() >= deadline:
                raise
            time.sleep(0.5)
