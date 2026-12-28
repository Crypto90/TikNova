"""VacuumAdventure as a game of its own: what the computer does for it. ``vacuumadventure.py`` starts it.

The game needs no TikNova. Its rules run in its page (static/js/played.js), and so does everything else that is seen and heard
(static/js/alone/, static/js/games/). What is left for this side is what a page cannot do: keep the player's progress in a file, see to
it that only one window plays, speak with controllers (``pads``), open the levels that were bought (``levels``) and move the window.
Station Shine comes along as a second game.

Three things in here reach for the internet. ``audience`` listens to the player's own TikTok LIVE, if they want their viewers to play along. ``levels`` does so only for the levels that are sold: when the player looks at them or redeems
a code, and once a day when something was bought; it asks the shop, and the game's website for the names of new levels. ``updater`` asks every six hours whether there is a newer version, unless the player has
switched that off. A code, a membership and the packs are the same as in TikNova; this program
takes a place of its own on a code, and keeps what it was given in its own folder.
"""
import json
import os
import re
import threading
import time
import webbrowser

from flask import jsonify, redirect, render_template, request

from . import audience, i18n, levels, levels_info, pads, pictures, picturewindow, updater  # noqa: F401 - pads, i18n, levels, updater and pictures bring addresses of their own that the page asks
from .core import VERSION, app, as_int, body, cfg_get, cfg_set, cfg_update, emit, ensure_schema, fail, logger, ok, onlookers
from .ports import choose_port, listen  # noqa: F401 - vacuumadventure.py knows them from here
from .program import FAMILY, THIS, own_words

levels.order = levels_info.DECKS

WORLDS = {"home": {"id": "home", "name": "VacuumAdventure", "group": "3D games"}, "shine": {"id": "shine", "name": "Station Shine", "group": "3D games"}}
KEPT = ("home", "home_game", "shine", "shine_game", "last_look", "gift_presets", "twitch")      # what the rules write down (host.store in static/js/played.js), under the names TikNova has for them, the player's own presets, and the page's connection to Twitch
TWITCH = "https://www.twitch.tv/activate?device-code="      # where somebody allows the game to read their Twitch chat
LONGEST = 2_000_000                       # letters one of them may have: the picture of a dirty floor is the largest part
SEAT_SECONDS = 6.0                        # a page that has not said for this long that it is there has been closed

_lock = threading.RLock()
_seat = {"page": "", "at": 0.0}
clock = time.monotonic                    # tests put their own clock here
frame = None                              # the window of the program, if it has one: something with fullscreen() and close(), and with the window itself and its toolkit. vacuumadventure.py puts it here
over = threading.Event()                  # the player wants to stop, and there is no window that could be closed
LEAVE_SECONDS = 10.0                      # after this long the program ends even if a window does not close
started_at = time.time()


def init() -> None:
    with app.app_context():
        ensure_schema()


def _pass_on(event: str, payload, to: str | None) -> None:
    """TikTok's gift list was read (gifts.learn). TikNova tells its dashboard alone; here it is the page of the game that waits for it."""
    if event == "gift_catalog" and to:
        emit(event, payload)


onlookers.append(_pass_on)


def _no(status: int):
    """An answer for the page alone. No player reads it, so there are no words in it that would have to be translated."""
    return jsonify(success=False), status


# ── The pages ────────────────────────────────────────────────────────────────


@app.route("/")
def page_start():
    """The game that was played last."""
    last = cfg_get("start", {"world": "home"})["world"]
    return redirect("/play/" + (last if last in WORLDS else "home") + ("?" + request.query_string.decode() if request.query_string else ""))


@app.route("/play/<world>")
def page_play(world):
    """The game, or with ``?view=tall`` or ``?view=wide`` another picture of it for a stream: that page plays nothing, so it has no start
    screen and no rules. ``calm`` tells it that nobody plays along, and that nothing on it has to speak of viewers."""
    if world not in WORLDS:
        return redirect("/")
    another = request.args.get("view") in pictures.KINDS
    if not another and cfg_get("start").get("world") != world:
        cfg_update("start", {"world": world})
    return i18n.localize_html(render_template(f"overlays/{world}.html", overlay=WORLDS[world], version=VERSION, program=THIS.name, alone=not another, calm=another))


@app.after_request
def _in_no_frame(response):
    """No website may show the game inside its own page, where a click meant for something else would press its buttons."""
    if request.path.startswith("/play/"):
        response.headers["Content-Security-Policy"] = "frame-ancestors 'self'"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
    return response


@app.route("/alone-words.js")
def words():
    """The texts that only this program has, in the language of the player. They are kept apart, so that TikNova does not carry them."""
    return app.response_class("Object.assign(window.TN_I18N, " + json.dumps(own_words(i18n.language()), ensure_ascii=False) + ");\n", mimetype="application/javascript", headers={"Cache-Control": "no-store"})


# ── One window plays, and what it keeps ──────────────────────────────────────


def _sits(page: str) -> bool:
    """Whether this page plays. It is the one that plays if nobody else does."""
    now = clock()
    if not page or (_seat["page"] and _seat["page"] != page and now - _seat["at"] <= SEAT_SECONDS):
        return False
    _seat.update(page=page, at=now)
    return True


def _page(data: dict, name: str = "page") -> str:
    return str(data.get(name) or "")[:40]


def _open_levels() -> dict:
    """Which places there are and which are open, what the page does not know of the newer ones, and what the shop has. "about" holds the cards
    that stand in the shop's list, which are those of the first newer levels and never become more; for that of any other level the page asks
    when it is played (static/js/alone/host.js), or a thousand of them would come along each time."""
    every, language, listed = levels.every(), i18n.audience(), levels._listed()[1]
    return {"shop": levels.public(), "known": every, "open": levels.playable(), "faces": {level: levels.face(level, language) for level in every}, "about": {level: levels.about(level) for level in levels.newer() if level in listed}}


@app.route("/api/alone/seat", methods=["POST"])
def api_seat():
    """A page wants to play, and gets everything that was kept. "before": the page that was in the same window until now; its place is free."""
    data = body()
    with _lock:
        if _page(data, "before") and _page(data, "before") == _seat["page"]:
            _seat.update(page="", at=0.0)
        granted = _sits(_page(data))
    if not granted:
        return ok(granted=False)
    return ok(granted=True, kept={name: cfg_get(name) for name in KEPT if cfg_get(name)}, levels=_open_levels(), window=bool(frame), version=VERSION, tiktok=audience.public(), gifts=audience.held(), known=audience.last())


@app.route("/api/alone/here", methods=["POST"])
def api_here():
    """The page that plays says every two seconds that it is there, and up to which gift it knows them all ("known")."""
    data = body()
    with _lock:
        granted = _sits(_page(data))
        return ok(granted=granted, gifts=audience.held(as_int(data.get("known"), 0, 0)) if granted else [])


@app.route("/api/alone/levels", methods=["POST"])
def api_open_levels():
    """Something about the levels is different now ("home_levels_updated"): the page asks how it stands."""
    return ok(levels=_open_levels())


@app.route("/api/alone/keep", methods=["POST"])
def api_keep():
    data = body()
    with _lock:
        if not _sits(_page(data)):
            return _no(409)
        return ok() if _keep(data.get("kept")) else _no(400)


@app.route("/api/alone/leave", methods=["POST"])
def api_leave():
    """The page is closed. What it had not sent yet comes along."""
    data = body()
    with _lock:
        if _seat["page"] and _seat["page"] == _page(data):
            _keep(data.get("kept") or {})
            if "known" in data:
                audience.held(as_int(data["known"], 0, 0))
            _seat.update(page="", at=0.0)
    return ok()


def _keep(kept) -> bool:
    if not isinstance(kept, dict) or any(name not in KEPT or not isinstance(value, dict) for name, value in kept.items()) or len(json.dumps(kept)) > LONGEST:
        return False
    for name, value in kept.items():
        cfg_set(name, value)
    return True


def somebody_plays(seconds: float) -> bool:
    """Wait for a page to take the seat. After an update the page in the browser is still there and loads itself again."""
    until = clock() + seconds
    while clock() < until:
        if _seat["page"]:
            return True
        time.sleep(0.25)
    return False


# ── The window ───────────────────────────────────────────────────────────────


@app.route("/api/play/fullscreen", methods=["POST"])
def api_fullscreen():
    """The same address as in TikNova (static/js/play.js): a page in a browser fills the screen by itself, the window of the program is asked here."""
    if frame is None:
        return _no(400)
    try:
        frame.fullscreen()
    except Exception as error:  # noqa: BLE001 - whatever the system says, the game goes on
        logger.warning("The window could not change to fullscreen: %s", error)
        return fail("The window could not change to fullscreen.")
    return ok()


def leave() -> None:
    """End the game as if the player had closed its window: vacuumadventure.py goes on from there."""
    if frame is not None:
        frame.close()
    over.set()


@app.route("/api/alone/quit", methods=["POST"])
def api_quit():
    def close():
        time.sleep(0.4)                   # the page has said goodbye, and this answer has gone out
        leave()
    threading.Thread(target=close, name="vacuumadventure-quit", daemon=True).start()
    return ok()


@app.route("/api/alone/visit", methods=["POST"])
def api_visit():
    """Show something in the player's browser: a sister app, what is sold on Ko-fi, a newer version, or where Twitch asks for the code of the
    game (static/js/alone/twitch.js). Only these: a page cannot ask for any address it likes."""
    sold, code = levels.public(), str(body().get("code") or "")
    address = {"member": sold["membership"], "update": updater.public()["page"], **{offer["id"]: offer["url"] for offer in sold["offers"]}, **FAMILY,
               "twitch": TWITCH + code if re.fullmatch(r"[A-Za-z0-9]{4,20}", code) else ""}.get(str(body().get("what") or ""))
    if not address:
        return _no(404)
    webbrowser.open(address)
    return ok()


# ── The other pictures of the game, for a stream (pictures.py) ───────────────


class _Windows:
    """Who opens their windows here. Both games play in the one window of the program, and their pictures share theirs: a streaming program
    that has found "VacuumAdventure TikTok" keeps it when the player goes over to Station Shine."""
    PLAYABLE = {key: world["name"] for key, world in WORLDS.items()}

    @staticmethod
    def shows_windows() -> bool:
        return frame is not None

    @staticmethod
    def expect_picture(_game: str, kind: str, size: tuple, whole: bool) -> dict:
        return picturewindow.announce(frame and frame.toolkit, frame and frame.window, kind, f"{THIS.name} {picturewindow.NAMES[kind]}", cfg_get("picture_places").get(kind), size, whole, lambda place: picture_moved(kind, place))

    @staticmethod
    def resize_pictures(kind: str, size: tuple, whole: bool) -> None:
        if frame is not None:
            picturewindow.change(frame.toolkit, frame.window, kind, size, whole)


def picture_moved(kind: str, place: dict) -> None:
    """Kept at once, so that it comes back there however the program ends."""
    try:
        with app.app_context():
            if min(place["width"], place["height"]) >= 180 and cfg_get("picture_places").get(kind) != place:
                cfg_update("picture_places", {kind: place})
    except Exception as error:  # noqa: BLE001 - it is shown, wherever it is
        logger.warning("Could not keep the place of another picture: %s", error)


pictures.windows = _Windows


# ── A newer version (updater.py) ─────────────────────────────────────────────


class _Update:
    """What the updater asks of this program."""

    @staticmethod
    def announce(_version: str) -> None:
        """The start screen shows it by itself ("update_status")."""

    @staticmethod
    def save() -> None:
        """What the player has done is written down as it happens, and the last word of the page comes when its window closes."""

    @staticmethod
    def leave() -> None:
        leave()
        time.sleep(LEAVE_SECONDS)         # by now the program has ended by itself, and this thread with it
        pads.stop()                       # its process uses the files of this copy
        os._exit(0)


updater.host = _Update


@app.route("/api/app")
def api_app():
    """The same address as in TikNova. The rehearsal of an update (scripts/rehearse_update.py) sees by it that another copy answers now, and
    whether the game is played in a window of its own: ``Frame`` is one of the toolkit, ``ProgramFrame`` the one of the program on Windows."""
    return ok(version=VERSION, started_at=started_at, window=type(frame).__name__ if frame is not None else "", plays=bool(_seat["page"]))


# ── Start ────────────────────────────────────────────────────────────────────


def serve(listener) -> None:
    """Answer requests on the socket from ``listen``. Runs until the program ends."""
    import logging

    from werkzeug.serving import make_server
    port = listener.getsockname()[1]
    logger.info("%s is serving on http://127.0.0.1:%s", THIS.name, port)
    logging.getLogger("werkzeug").setLevel(logging.WARNING)
    make_server("127.0.0.1", port, app, threaded=True, fd=listener.fileno()).serve_forever()
