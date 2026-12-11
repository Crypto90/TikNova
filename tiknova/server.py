"""Brings the app up: loads every feature, prepares the database, starts the
background workers and serves the pages."""
import os
import socket

from . import (actions, backup, chatbot, economy, engine, eventfeed, gamedetect, games, gifts, goals, hotkeys,  # noqa: F401
               integrations, media, misc, pages, remote, songs, stream, tiktok, timer, tts, updater, wheel, widgets)
from .core import app, cfg_get, cfg_update, ensure_schema, logger, socketio

DEFAULT_PORT = 5000
_started = False


def init() -> None:
    """Create or upgrade the database. Safe to call more than once."""
    with app.app_context():
        ensure_schema()
        chatbot.seed_defaults()


def start_background() -> None:
    global _started
    if _started:
        return
    _started = True
    timer.start_background()
    wheel.start_background()
    engine.start_background()
    games.start_background()
    gamedetect.start_background()
    hotkeys.start_background()
    tiktok.start_background()
    updater.start_background()


def _is_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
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
    env = os.environ.get("TIKNOVA_PORT")
    if requested or env:
        return int(requested or env)
    with app.app_context():
        preferred = int(cfg_get("server", {"port": DEFAULT_PORT})["port"])
        for port in [preferred] + [p for p in range(DEFAULT_PORT, DEFAULT_PORT + 40) if p != preferred]:
            if _is_free(port):
                if port != preferred:
                    logger.info("Port %s is in use, using %s from now on", preferred, port)
                    cfg_update("server", {"port": port})
                return port
    raise RuntimeError("No free port found between 5000 and 5040.")


def serve(port: int) -> None:
    logger.info("TikNova is serving on http://127.0.0.1:%s", port)
    socketio.run(app, host="127.0.0.1", port=port, debug=False, use_reloader=False, allow_unsafe_werkzeug=True)
