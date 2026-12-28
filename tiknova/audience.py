"""Viewers who play along with VacuumAdventure as a game of its own: what the program does for them.

The player switches it on, or nothing of this happens. TikTok can only be read from here, by the same listener as in TikNova
(``tiktok``, ``room``, ``gifts``): what it hears is handed to the page, whose rules (static/js/played.js) say what a gift does. Twitch
needs no program: the page listens to it by itself (static/js/alone/twitch.js).

Somebody has paid for a gift, so none is lost while the page is being built anew: gifts are numbered and kept until the page has said that
it knows them. Messages and likes of such a moment are gone.
"""
import os
import threading
import time
from collections import OrderedDict, deque

from flask import send_from_directory

from . import gifts, paths, room, state, tiktok
from .core import app, as_int, body, cfg_get, cfg_update, db, emit, fail, logger, ok

DEFAULTS = {"on": False, "name": ""}
TOLD = ("type", "username", "nickname", "avatar_remote", "avatar_url", "message", "gift", "gift_image", "count", "diamonds_total")      # what the rules want to know of an event
HELD_MOST, HELD_SECONDS = 40, 1800        # so many gifts wait for a page, and not longer than this
WRITERS_MOST = 5000                       # so many writers are known by the number TikTok has for them

# TikTok's listener speaks of TikNova and its pages. Where that would be wrong here, the game has words of its own.
WORDS = {
    "This TikTok username was not found. Check the spelling under Settings.": "This TikTok username was not found. Check the spelling.",
    "TikTok cannot be reached. Check your internet connection; TikNova keeps trying.": "TikTok cannot be reached. Check your internet connection; the game keeps trying.",
    "TikTok sent an answer TikNova cannot read. This mostly passes by itself; TikNova keeps trying.": "TikTok sent an answer the game cannot read. This mostly passes by itself; the game keeps trying.",
    "TikNova could not connect to TikTok and keeps trying. The details are under App Logs.": "The game could not connect to TikTok and keeps trying.",
    tiktok.DROPPED: "The connection to TikTok dropped. The game connects again.",
    "TikTok sent an answer TikNova cannot read. The next try follows by itself in {0} min.": "TikTok sent an answer the game cannot read. The next try follows by itself in {0} min.",
    "TikNova could not connect to TikTok. The details are under App Logs. The next try follows by itself in {0} min.": "The game could not connect to TikTok. The next try follows by itself in {0} min.",
}

_lock = threading.RLock()
_status = {"state": "idle", "error": "", "heard": False}
_held: "deque[tuple[float, dict]]" = deque(maxlen=HELD_MOST)
_number = 0                               # of the last gift
_followed: set[str] = set()               # who has followed in this stream: the button can be pressed again and again
_writers: "OrderedDict[int, str]" = OrderedDict()


def public() -> dict:
    """How it stands with TikTok, for the page. ``there``: viewers can play along at this moment."""
    with app.app_context():
        wanted, settings = cfg_get("audience_tiktok", DEFAULTS), cfg_get("tiktok", tiktok.DEFAULTS)
    with _lock:
        return {"on": bool(wanted["on"] and wanted["name"]), "name": wanted["name"], "state": _status["state"], "error": _status["error"], "there": _status["heard"],
                "guest_gifts": bool(settings["guest_gifts"])}


class _Game:
    """What the listener asks of this program (tiktok.host)."""

    @staticmethod
    def connected(_live: bool, heard: bool) -> bool:
        with _lock:
            _status["heard"] = heard
        return False                      # nothing has to be written down when a stream is over

    @staticmethod
    def told(status: dict) -> None:
        with _lock:
            _status.update(state=status["state"], error=status["error"])
        emit("audience_status", public())

    @staticmethod
    def entered(event: dict) -> None:
        with app.app_context():
            other, _first = room.enter(event["room"])
        if other:
            _followed.clear()

    @staticmethod
    def over() -> None:
        """Never asked for: see ``connected``."""

    @staticmethod
    def take(event: dict) -> None:
        with app.app_context():
            _take(event)

    @staticmethod
    def match() -> None:
        """There is no match bar in this game."""

    @staticmethod
    def words(sentence: str) -> str:
        return WORDS.get(sentence, sentence)

    @staticmethod
    def write_anew() -> None:
        """The file of the database, without what was taken out of it. There is little in it, so it is done at once."""
        db.session.remove()
        try:
            with db.engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
                connection.execute(db.text("VACUUM"))
                connection.execute(db.text("PRAGMA wal_checkpoint(TRUNCATE)"))
        except Exception as error:  # noqa: BLE001 - the disk is full, say: that is no reason not to start
            logger.warning("The database could not be written anew: %s", error)


tiktok.host = _Game


def _take(event: dict) -> None:
    """Something has happened in the stream. What changes nothing in the game stays here."""
    global _number
    kind, name = event["type"], event.get("username") or "viewer"
    if kind == "chat_deleted":            # a moderator has taken back everything somebody wrote: their name and picture leave the stream as well
        gone = [_writers[number] for number in event.get("people") or [] if number in _writers]
        if gone:
            emit("stream_forget", {"names": gone})
        return
    if kind not in ("chat", "gift", "like", "follow", "share", "subscribe"):
        return
    if kind == "follow":
        if name in _followed:
            return
        _followed.add(name)
    if kind == "chat" and event.get("tiktok_user"):
        _writers[event["tiktok_user"]] = name
        _writers.move_to_end(event["tiktok_user"])
        if len(_writers) > WRITERS_MOST:
            _writers.popitem(last=False)
    event.update(username=name, avatar_url=state.avatar_for(name, event.get("avatar_remote"), keep=True))
    if kind in ("gift", "like"):
        event["count"] = max(1, as_int(event.get("count"), 1))
    if kind == "chat":
        event["message"] = str(event.get("message") or "").strip()[:500]
    if kind == "gift":
        worth = max(0, as_int(event.get("diamonds"), 0))
        event.update(gift=str(event.get("gift") or "Gift")[:60], diamonds_total=worth * event["count"])
        gifts.remember(event["gift"], event.get("gift_image") or "", worth)
        if event.get("to_guest") and not cfg_get("tiktok", tiktok.DEFAULTS)["guest_gifts"]:
            return
    told = {key: event[key] for key in TOLD if event.get(key) is not None}
    if kind == "gift":
        with _lock:
            _number += 1
            told["number"] = _number
            _held.append((time.monotonic(), told))
    emit("stream_event", told)


def held(known: int | None = None) -> list[dict]:
    """The gifts a page does not know of yet. ``known``: it has seen everything up to this number. Without it nothing is known of the page."""
    with _lock:
        while _held and (time.monotonic() - _held[0][0] > HELD_SECONDS or known is not None and _held[0][1]["number"] <= known):
            _held.popleft()
        return [told for _at, told in _held]


def last() -> int:
    """The number up to which a page that begins now has nothing to ask for."""
    with _lock:
        return _held[0][1]["number"] - 1 if _held else _number


@app.route("/avatars/<path:filename>")
def viewer_picture(filename):
    return send_from_directory(paths.AVATARS_DIR, filename, max_age=86400)


@app.route("/api/audience/tiktok", methods=["GET", "POST"])
def api_tiktok():
    """{name}, {on}, {guest_gifts}, any of them; {again: true} connects anew. Nothing at all: how it stands."""
    data = body()
    before = cfg_get("audience_tiktok", DEFAULTS)
    if "guest_gifts" in data:
        cfg_update("tiktok", {"guest_gifts": bool(data["guest_gifts"])}, tiktok.DEFAULTS)
    after = dict(before)
    if "name" in data:
        after["name"] = tiktok.clean_username(data["name"])
        if any(sign.isspace() for sign in after["name"]):
            return fail("A TikTok username has no spaces.")
    if "on" in data:
        after["on"] = bool(data["on"])
    if after["on"] and not after["name"]:
        return fail("Enter your TikTok username first.")
    if after != before:
        cfg_update("audience_tiktok", after, DEFAULTS)
    if after["on"] and (after != before or data.get("again")):
        tiktok.connect(after["name"])
    elif before["on"] and not after["on"]:
        tiktok.disconnect()
    return ok(tiktok=public())


@app.route("/api/audience/forget", methods=["POST"])
def api_forget():
    """Nothing of any viewer stays on this computer. The page forgets them in the game."""
    with _lock:
        _held.clear()
        _followed.clear()
        _writers.clear()
    state.forget_avatars()
    return ok()


def _keep_up() -> None:
    """Which stream it is and what was counted already is written down now and then: the game may end at any moment."""
    state.tidy_avatars(set())
    while True:
        time.sleep(1)
        try:
            with app.app_context():
                room.save(due=True)
        except Exception:  # noqa: BLE001
            logger.exception("What is known about the stream could not be saved")
            time.sleep(30)


def start_background() -> None:
    os.makedirs(paths.AVATARS_DIR, exist_ok=True)      # paths.py makes it for TikNova only
    with app.app_context():
        wanted = cfg_get("audience_tiktok", DEFAULTS)
    tiktok.start_background(wanted["name"] if wanted["on"] else "")
    threading.Thread(target=_keep_up, name="vacuumadventure-audience", daemon=True).start()


def shut_down() -> None:
    tiktok.shut_down()
