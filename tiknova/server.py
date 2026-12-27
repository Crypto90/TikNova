"""Brings the app up: loads every feature, prepares the database, starts the
background workers and serves the pages."""
import functools
import logging
import socket
import threading

from . import (account, actions, arcade, backup, chatbot, clash, cockpit, comet, companion, dictation, drift, economy, engine, eventfeed, gamedetect, games, gifts, giftsets, giveaway, goals, hotkeys, i18n,  # noqa: F401
               guard, guess, home, hosted, integrations, island, lamp, levels, logbook, matches, media, misc, moderation, music, obs, pads, pages, pictures, play, pond, preview, quiz, remote, room, rounds, shine, skyline, songboard, songs, spotify, sprint, standstill, stardrop, stream, streams, tiktok, timer, titan, translate, treasure, tts, updater, vault, versus, wheel, widgets, worldclock)
from .core import app, cfg_get, cfg_update, ensure_schema, logger
from .ports import _is_free, choose_port, listen  # noqa: F401 - app.py and the tests know them from here
from .state import lastx_save

_started = False
pictures.windows, pictures.GAMES = play, {"home": home.game, "shine": shine.game}      # the games play in windows of TikNova, or in programs of their own


def init() -> None:
    """Create or upgrade the database. Safe to call more than once."""
    with app.app_context():
        ensure_schema()
        chatbot.seed_defaults()
        gifts.tidy()


def start_background() -> None:
    global _started
    if _started:
        return
    _started = True
    with app.app_context():
        arcade.prepare()
    timer.start_background()
    wheel.start_background()
    engine.start_background()
    games.start_background()
    giveaway.start_background()
    titan.start_background()
    clash.start_background()
    comet.start_background()
    treasure.start_background()
    skyline.start_background()
    sprint.start_background()
    quiz.start_background()
    guess.start_background()
    vault.start_background()
    versus.start_background()
    island.start_background()
    drift.start_background()
    guard.start_background()
    stardrop.start_background()
    pond.start_background()
    lamp.start_background()
    shine.game.start_background()
    home.game.start_background()
    levels.start_background()
    gamedetect.start_background()
    hotkeys.start_background()
    spotify.start_background()
    music.start_background()
    translate.start_background()
    account.start_background()
    updater.start_background()
    logbook.start_background()
    companion.start_background()
    preview.start_background()
    cockpit.start_background()


def save_everything(seconds: float = 3.0) -> None:
    """Before TikNova ends: write down what the games keep in memory between two saves, so nobody who entered, voted or
    played in the last seconds is forgotten. A save that hangs must not keep the app open, hence the limit."""
    def write() -> None:
        for step in [goals.settle, engine.save_likes, lastx_save, room.save, streams.note, games.save_votes, giveaway.save_changes, companion.save, standstill.write_down, *(functools.partial(_save_game, game) for game in engine.ARCADE)]:
            try:
                with app.app_context():
                    step()
            except Exception:  # noqa: BLE001 - one that fails must not cost the others theirs
                logger.exception("Something could not be saved before TikNova closed")

    worker = threading.Thread(target=write, name="tiknova-saving", daemon=True)
    worker.start()
    worker.join(seconds)


def _save_game(game) -> None:
    """A full-page game writes itself down: a module of its own, a quiz (rounds.Rounds) or a 3D game (hosted.Played)."""
    if isinstance(getattr(game, "game", None), rounds.Rounds):
        game = game.game
    marks, lock, save = (next(getattr(game, name) for name in names if hasattr(game, name)) for names in (("_marks", "marks"), ("_lock", "lock"), ("_save", "save")))
    with lock:
        if marks["dirty"]:
            save()


def serve(listener: socket.socket) -> None:
    """Answer requests on the socket from ``listen``. Runs until the app ends."""
    from werkzeug.serving import make_server

    port = listener.getsockname()[1]
    companion.serves_at(port)
    logger.info("TikNova is serving on http://127.0.0.1:%s", port)
    logging.getLogger("werkzeug").setLevel(logging.WARNING)      # a line per request would show keys that are part of an address
    threading.Thread(target=obs.refresh_at_start, args=(port,), name="tiknova-obs-start", daemon=True).start()
    make_server("127.0.0.1", port, app, threaded=True, fd=listener.fileno()).serve_forever()
