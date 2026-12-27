"""The shared heart of the app: Flask app, database, socket server, settings.

Every other module imports from here and nothing here imports a feature
module, so there are no import cycles.
"""
import contextlib
import copy
import json
import logging
import re
import sys
import threading
import time
from datetime import datetime, timezone
from logging.handlers import RotatingFileHandler
from urllib.parse import urlsplit

import engineio.async_drivers.threading  # noqa: F401 - named so PyInstaller packs the socket driver
from flask import Flask, abort, jsonify, request
from flask_socketio import SocketIO, join_room, leave_room
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import event as sa_event
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DatabaseError
from sqlalchemy.schema import CreateIndex
from werkzeug.exceptions import HTTPException

from . import paths

VERSION = "2.5.0"
VERSION = paths.THIS.version or VERSION      # the game of its own counts by itself (program.py)

# ── Logging ──────────────────────────────────────────────────────────────────

_CONTROL = re.compile(r"[\x00-\x08\x0e-\x1f\x7f-\x9f]")      # signs that steer a terminal, not text


class _Entry(logging.Formatter):
    """An entry begins at the edge, and whatever follows it is set in. So words from outside (a name, a song, an address, what a
    service answers) cannot make an entry of their own, whichever part of the app writes them down."""
    def format(self, record):
        return "\n    ".join(_CONTROL.sub("", super().format(record)).splitlines())


logger = logging.getLogger("tiknova")
if not logger.handlers:
    logger.setLevel(logging.INFO)
    _fmt = _Entry("%(asctime)s [%(levelname)s] %(message)s")
    _file = RotatingFileHandler(paths.LOG_FILE, maxBytes=1024 * 1024, backupCount=3, encoding="utf-8")
    _file.setFormatter(_fmt)
    logger.addHandler(_file)
    if sys.stdout is not None:  # a windowed exe has no console
        _console = logging.StreamHandler(sys.stdout)
        _console.setFormatter(_fmt)
        logger.addHandler(_console)
    logger.propagate = False


class _LibraryLog(logging.Handler):
    """Brings what the libraries report into the app's log. The TikTok library reports every message it cannot read, and after a
    change on TikTok's side that can be all of them, so the same report is written once in ten minutes, with how many there were.
    The dashboard would go on saying "Connected", so the streamer hears about it once."""
    PAUSE = 600
    MATTERS = {"WebcastGiftMessage", "WebcastChatMessage", "WebcastLikeMessage", "WebcastSocialMessage", "WebcastMemberMessage"}      # what alerts, chat and coins are made of

    def __init__(self, level=logging.ERROR):
        super().__init__(level)
        self._seen: dict = {}                        # what was reported -> [when it was written, how many came since]
        self.unreadable = 0

    def emit(self, record):
        subject = str(record.args[0]) if isinstance(record.args, tuple) and record.args else ""      # the kind of message it could not read
        if subject in self.MATTERS and record.name == "TikTokLive":
            self.unreadable += 1
            if self.unreadable == 5:
                notify("TikTok sends messages this version of TikNova cannot read, so gifts or chat may be missing. Look for an update under Settings.", "error")
        problem = record.exc_info[1] if record.exc_info else None
        reason = type(problem).__name__ + ("" if subject else str(problem)) if problem else ""      # about a message it often says which byte, and that is another one every time
        entry = self._seen.setdefault((record.name, str(record.msg).split("\n")[0], subject, reason), [-self.PAUSE, 0])
        if time.monotonic() - entry[0] < self.PAUSE:
            entry[1] += 1
            return
        more = f" (and {entry[1]} more like this since the last report)" if entry[1] else ""
        entry[:] = [time.monotonic(), 0]
        if len(self._seen) > 200:
            self._seen.clear()
        logger.log(record.levelno, "%s: %s%s", record.name, record.getMessage(), more, exc_info=record.exc_info)


for _name in ("TikTokLive", "asyncio") + (("pywebview",) if sys.platform in ("win32", "darwin") else ()):      # a Linux without a window toolkit is no error
    if not any(isinstance(_handler, _LibraryLog) for _handler in logging.getLogger(_name).handlers):
        logging.getLogger(_name).addHandler(_LibraryLog())

# ── App, database, sockets ───────────────────────────────────────────────────

paths.migrate_legacy_database()

app = Flask(
    "tiknova",
    template_folder=paths.resource("templates"),
    static_folder=paths.resource("static"),
)
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///" + paths.DB_FILE.replace("\\", "/")
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
app.config["SQLALCHEMY_ENGINE_OPTIONS"] = {"connect_args": {"timeout": 15}}
UPLOAD_MOST_MB = 64                      # the pages with an upload say so
app.config["MAX_CONTENT_LENGTH"] = UPLOAD_MOST_MB * 1024 * 1024
app.config["JSON_SORT_KEYS"] = False

db = SQLAlchemy(app)

# Same-origin only (the default): a web page on another site must not be able
# to listen to the streamer's chat and events.
socketio = SocketIO(app, async_mode="threading")


@sa_event.listens_for(Engine, "connect")
def _sqlite_pragmas(dbapi_connection, _record):
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
    finally:
        cursor.close()


def now() -> datetime:
    """Current time as naive UTC, the form stored in the database."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def iso(value: datetime | None) -> str | None:
    """Serialise a stored timestamp so browsers read it as UTC."""
    return value.isoformat(timespec="seconds") + "Z" if value else None


# ── Local-only access ────────────────────────────────────────────────────────

_LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}

# TikTok LIVE Studio takes no link to localhost or 127.0.0.1, so the overlays also answer to a name of ours that DNS leads to this
# computer. In a network that is not theirs somebody else could answer for that name, so a page under it gets what an overlay shows
# and nothing more: no dashboard, no keys, no settings. What is not named here is refused. A game of the arcade adds itself
# (arcade.register); tests/test_overlay_address.py finds an address an overlay needs that is missing.
OVERLAY_HOST = "tiknova.gamernova.net"
OVERLAY_READS = {"/api/" + name for name in ("game/current", "gifts", "giveaway", "giveaway/pool", "goals", "i18n", "interactions", "lastx", "leaderboard",
                                             "overlays/coinjar", "songs/board", "spotify/cover", "stats", "timer", "wheel", "widget_sync", "widgets/socials")}
_OVERLAY_FILES = re.compile(r"/(?:overlay|static|user/sounds|user/media|tts|avatars|levels/home)/.+|/widget|/i18n\.js|/api/games/[a-z]+|/api/(?:home|shine)/places")
# What the pages of the three games that are played in them send, and the music overlay ("play" and "then": the list of levels in the game's window). Not "try", "new" or "reset": those are buttons of
# the dashboard. Of its settings a game's page may change only the switches it shows itself.
_OVERLAY_SENDS = re.compile(r"/api/(?:home|shine)/(?:seat|leave|report|won|begin|play|then|pulse|config)|/api/lamp/(?:steer|goto|flare|crack|config)|/api/mark_played")
_OVERLAY_SETS = {"autopilot", "ambience", "music_volume", "hud", "skin", "paint", "light"}


# A phone or tablet of the streamer comes in through a second door (tiknova/companion.py), and only through its gate: that one decides
# what it may ask for, and marks what it lets through with this name in the request's environment. A header can never set it.
SECOND_DOOR = "tiknova.second_door"


def _hostname(value: str) -> str:
    try:
        return (urlsplit("//" + value).hostname or "").lower()
    except ValueError:
        return ""


def under_the_name() -> bool:
    """Whether this request came under the name for TikTok LIVE Studio, so from an overlay and never from the dashboard."""
    return _hostname(request.host) == OVERLAY_HOST


@app.before_request
def _local_requests_only():
    """The server holds stream keys and tokens. Refuse anything that does not
    come from this machine's own pages (DNS rebinding, cross-site forms)."""
    host, ours = _hostname(request.host), _LOCAL_HOSTS
    if host == OVERLAY_HOST:
        ours = {OVERLAY_HOST}                           # a page under this name reaches nothing under the others, and they send nothing here
        if request.method in ("GET", "HEAD"):
            allowed = request.path in OVERLAY_READS or _OVERLAY_FILES.fullmatch(request.path)
        else:
            allowed = request.method == "POST" and _OVERLAY_SENDS.fullmatch(request.path)
            if allowed and request.path.endswith("/config"):
                sent = request.get_json(silent=True)
                allowed = isinstance(sent, dict) and set(sent) <= _OVERLAY_SETS
        if not allowed:
            abort(403)
    elif host not in _LOCAL_HOSTS:
        abort(403)
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("Origin")
        if origin and _hostname(urlsplit(origin).netloc) not in ours:
            abort(403)
        if request.headers.get("Sec-Fetch-Site") == "cross-site":
            abort(403)


@app.after_request
def _headers(response):
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    if request.path == "/" or request.path.startswith(("/dock/", "/streambar/")):
        # No other website may show the pages with the buttons inside its own, where a click meant for something else would press
        # them. Overlays are left out: a streamer may have put one into a page of their own.
        response.headers["Content-Security-Policy"] = "frame-ancestors 'self'"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
    return response


def ok(**data):
    return jsonify({"success": True, **data})


def fail(message: str, http_status: int = 400, **data):
    return jsonify({"success": False, "error": message, **data}), http_status


@app.errorhandler(HTTPException)
def _errors_as_json(error):
    """The dashboard reads every answer under /api/ as JSON. An error page there looked to it as if the app had stopped."""
    if not request.path.startswith("/api/"):
        return error
    if error.code == 413:
        return fail(f"This file is too big. The limit is {UPLOAD_MOST_MB} MB.", 413)
    if (error.code or 500) >= 500:                # what went wrong is in the log already
        return fail("Something went wrong. Details are in the app log.", error.code or 500)
    return fail("That did not work.", error.code)


def body() -> dict:
    """The JSON body of the current request, always a dict."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return {}
    text = json.dumps(data, ensure_ascii=False)
    whole = whole_signs(text)
    return data if whole == text else json.loads(whole)


def whole_signs(text: str) -> str:
    """The text without half signs, as are left of an emoji that was cut in two: they can be stored, but never be sent or saved to a file again."""
    return text.encode("utf-8", "replace").decode("utf-8")


logged: dict[str, float] = {}                 # when a line that may come over and over was last let into the log


def seldom(what: str) -> bool:
    """True once a minute: whatever causes a line in the log over and over does not get to push everything else out of there."""
    now = time.monotonic()
    if now - logged.get(what, -60.0) < 60:
        return False
    logged[what] = now
    return True


LARGEST = 2 ** 63 - 1                       # the database holds no larger number


def as_int(value, default: int = 0, minimum: int | None = None, maximum: int | None = None) -> int:
    try:
        number = int(float(value))
    except (TypeError, ValueError, OverflowError):      # OverflowError: a file can hold a number without end
        number = default
    if minimum is not None:
        number = max(minimum, number)
    if maximum is not None:
        number = min(maximum, number)
    return number if number is None else max(-LARGEST, min(LARGEST, number))      # None: what whoever asks wants to get for something that is no number


# ── Connected pages ──────────────────────────────────────────────────────────
# Every page says what it is when it connects (?role=dashboard, alerts, chat …)
# so sound can be sent to the right place and the dashboard can show which
# overlays are live in OBS.

_roles_lock = threading.Lock()
_roles: dict[str, str] = {}
_stage: dict[str, int] = {}       # how well an alerts page can be heard, as it says itself (alerts.html): 6 on stream in OBS … 0 not at all
_speaker: dict[str, str] = {}     # role -> the one page of it that is heard


_EVERYTHING = "gets everything"       # the room of the pages that have not said what they listen for


@socketio.on("connect")
def _socket_connect():
    host, role = _hostname(request.host), (request.args.get("role") or "overlay")[:32]
    if host not in _LOCAL_HOSTS and (host != OVERLAY_HOST or role in ("dashboard", "dock", "bar")):      # the same rule as for the pages (_local_requests_only)
        return False
    if SECOND_DOOR in request.environ:                  # the Companion hears its own selection, in a namespace of its own
        return False
    with _roles_lock:
        _roles[request.sid] = role
        if role.startswith("alerts") and request.args.get("v"):       # a page of an earlier version does not say it, and all of those play, as they did
            _stage[request.sid] = 3
    join_room(role)
    join_room(_EVERYTHING)
    socketio.emit("app_version", {"version": VERSION}, to=request.sid)       # a page from before an update loads itself again (overlay.js)
    _choose_speaker(role)
    if role != "dashboard":
        socketio.emit("clients_changed", role_counts(), to="dashboard")
    return None


@socketio.on("listen")
def _socket_listen(events):
    """A page names the events it listens for (static/js/overlay.js) and is sent no others from now on. It may name more later."""
    if not isinstance(events, list):
        return
    for event in events[:200]:
        join_room("hears " + str(event))
    leave_room(_EVERYTHING)


@socketio.on("disconnect")
def _socket_disconnect():
    with _roles_lock:
        role = _roles.pop(request.sid, None)
        _stage.pop(request.sid, None)
    if role:
        _choose_speaker(role)
    if role and role != "dashboard":
        socketio.emit("clients_changed", role_counts(), to="dashboard")


@socketio.on("stage")
def _socket_stage(level):
    """An alerts page came into view, went out of it, or found out that it cannot play."""
    with _roles_lock:
        role = _roles.get(request.sid)
        if request.sid not in _stage:
            return
        _stage[request.sid] = as_int(level, 3, 0, 6)
    _choose_speaker(role)


@socketio.on("pass_on")
def _socket_pass_on(clips):
    """The alerts page that was heard until now hands over what still waited in it."""
    with _roles_lock:
        if request.sid not in _stage:
            return
    for clip in clips[:40] if isinstance(clips, list) else []:
        if isinstance(clip, list) and len(clip) == 2 and clip[0] in ("play_sound", "play_tts") and isinstance(clip[1], dict) \
                and re.match(r"/(?:tts|user/sounds)/", str(clip[1].get("url") or "")):        # a clip of this app, from no other address
            emit_audio(clip[0], clip[1])


def _choose_speaker(role: str) -> None:
    """The same alerts overlay in two scenes would play everything twice. One of them is heard: one in OBS before one in a
    browser window, one that is on stream before one that is hidden (OBS can keep a hidden source silent), and it stays the
    same one as long as it can. A page whose browser refuses to play is none at all."""
    if not role.startswith("alerts"):
        return
    with _roles_lock:                                # told in here too, so two changes at the same moment cannot overtake each other
        pages = [sid for sid in _stage if _roles.get(sid) == role]
        before = _speaker.pop(role, None)
        best = max((sid for sid in pages if _stage[sid]), key=_stage.get, default=None)
        if best and before in pages and _stage[before] == _stage[best]:
            best = before
        if best:
            _speaker[role] = best
        for sid in pages:
            socketio.emit("speaker", {"on": sid == best}, to=sid)


def role_counts() -> dict[str, int]:
    with _roles_lock:
        counts: dict[str, int] = {}
        for role in _roles.values():
            counts[role] = counts.get(role, 0) + 1
        return counts


def has_role(role: str) -> bool:
    with _roles_lock:
        return role in _roles.values()


def page_here(name: str, role: str) -> None:
    """Count a page that asks over HTTP instead of holding a socket (the song player). An empty role: it is gone."""
    with _roles_lock:
        before = _roles.pop(name, "")
        if role:
            _roles[name] = role
    if before != role:
        socketio.emit("clients_changed", role_counts(), to="dashboard")


onlookers: list = []                 # who else is told about every event: function(event, payload, to). The Companion passes its selection on


def emit(event: str, payload=None, to: str | None = None) -> None:
    """Send an event to the pages of one role (``to``), or to every page that listens for it."""
    socketio.emit(event, payload if payload is not None else {}, to=to or [_EVERYTHING, "hears " + event])
    for tell in onlookers:
        tell(event, payload, to)


def emit_audio(event: str, payload: dict) -> None:
    """Send something audible. It plays in one alerts overlay when that is open
    in OBS (so the stream hears it, once), otherwise in the dashboard."""
    with _roles_lock:
        from_before = any(role == "alerts" and sid not in _stage for sid, role in _roles.items())      # pages of an earlier version
        target = _speaker.get("alerts") or ("alerts" if from_before else "dashboard")
    socketio.emit(event, payload, to=target)


def notify(message: str, level: str = "info") -> None:
    """Show a toast in the dashboard."""
    socketio.emit("toast", {"message": message, "level": level}, to="dashboard")


# ── Models ───────────────────────────────────────────────────────────────────


class Settings(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    tiktok_username = db.Column(db.String(255), nullable=True)
    theme = db.Column(db.String(50), default="modern")
    obs_ws_host = db.Column(db.String(255), default="localhost")
    obs_ws_port = db.Column(db.Integer, default=4455)
    obs_ws_password = db.Column(db.String(255), nullable=True)
    game_overlay_style = db.Column(db.String(50), default="cover_text")
    game_overlay_prefix = db.Column(db.String(50), default="Currently Playing:")
    game_overlay_autohide = db.Column(db.Boolean, default=True)
    window_width = db.Column(db.Integer, default=1280)
    window_height = db.Column(db.Integer, default=800)
    window_x = db.Column(db.Integer, nullable=True)
    window_y = db.Column(db.Integer, nullable=True)


class Song(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(255), nullable=False)
    video_id = db.Column(db.String(255), nullable=False)
    thumbnail_url = db.Column(db.String(255), nullable=True)
    requester = db.Column(db.String(255), nullable=False)      # empty: nobody asked for it, the streamer played it in Spotify
    is_played = db.Column(db.Boolean, default=False)
    is_playing = db.Column(db.Boolean, default=False)
    platform = db.Column(db.String(50), default="youtube")
    duration = db.Column(db.Integer, nullable=True)
    channel = db.Column(db.String(255), nullable=True)
    is_deleted = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=now)      # requested
    played_at = db.Column(db.DateTime, nullable=True)     # started playing; empty for songs from before this column was there
    paid = db.Column(db.Integer, default=0)               # coins the viewer gave for it and would get back
    cancelled = db.Column(db.Boolean, default=False)      # taken back, removed or not playable: nobody heard it, so no chart counts it
    place = db.Column(db.Integer, nullable=True)          # where it waits in the queue, if the streamer moved it; else its number says so


class PlaybackState(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    state = db.Column(db.String(50), default="playing")


class ChatMessage(db.Model):
    __table_args__ = (db.Index("ix_chat_message_viewer", "username", "id"),                    # the last message of a viewer
                      db.Index("ix_chat_message_commands", "id", sqlite_where=db.text("is_command = 1")))      # the Chat tab's "Commands only"
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(255), nullable=True)
    nickname = db.Column(db.String(255), nullable=True)
    avatar_url = db.Column(db.String(512), nullable=True)      # only the chatbot's; a viewer's is in Viewer. Rows written up to 2.2.6 have it here too
    message = db.Column(db.Text, nullable=True)
    translated = db.Column(db.Text, nullable=True)       # the message in the streamer's language, if it was in another
    language = db.Column(db.String(12), nullable=True)   # the language the viewer wrote in
    is_command = db.Column(db.Boolean, default=False)
    badges = db.Column(db.Text, nullable=True)           # what TikTok showed beside the name then, see badges.py
    created_at = db.Column(db.DateTime, default=now)


class LiveEvent(db.Model):
    __table_args__ = (db.Index("ix_live_event_type", "event_type", "id"),)      # the latest gifts or followers, for the Live page
    id = db.Column(db.Integer, primary_key=True)
    event_type = db.Column(db.String(50), nullable=True)
    username = db.Column(db.String(255), nullable=True)
    avatar_url = db.Column(db.String(512), nullable=True)
    data_json = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime, default=now)


class ActionRule(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(255), nullable=True)
    enabled = db.Column(db.Boolean, default=True)
    trigger_type = db.Column(db.String(50), nullable=True)
    trigger_config_json = db.Column(db.Text, nullable=True)
    action_type = db.Column(db.String(50), nullable=True)
    action_config_json = db.Column(db.Text, nullable=True)
    cooldown_seconds = db.Column(db.Integer, default=0)
    user_cooldown_seconds = db.Column(db.Integer, default=0)
    created_at = db.Column(db.DateTime, default=now)


class GoalConfig(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(255), nullable=True)
    goal_type = db.Column(db.String(50), nullable=True)
    target_value = db.Column(db.Integer, default=100)
    current_value = db.Column(db.Integer, default=0)
    overlay_style_json = db.Column(db.Text, nullable=True)  # holds the style name
    active = db.Column(db.Boolean, default=True)
    on_complete = db.Column(db.String(20), default="stay")  # stay | repeat | raise
    base_target = db.Column(db.Integer, nullable=True)
    on_reach_rule = db.Column(db.Integer, nullable=True)     # a rule to run when the target is reached
    hide_done = db.Column(db.Boolean, default=False)         # hide the bar once it is reached
    each_stream = db.Column(db.Boolean, default=False)       # start from zero in every stream
    created_at = db.Column(db.DateTime, default=now)


class ChatCommand(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    command = db.Column(db.String(50), nullable=True)
    response_template = db.Column(db.Text, nullable=True)
    cooldown_seconds = db.Column(db.Integer, default=0)
    enabled = db.Column(db.Boolean, default=True)
    coin_cost = db.Column(db.Integer, default=0)
    speak = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=now)


class Viewer(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(255), nullable=True, index=True, unique=True)
    nickname = db.Column(db.String(255), nullable=True)
    avatar_url = db.Column(db.String(512), nullable=True)
    coins = db.Column(db.Integer, default=0)
    watch_time = db.Column(db.Integer, default=0)  # minutes
    total_gifts_coins = db.Column(db.Integer, default=0)  # diamonds gifted, all time
    total_earned = db.Column(db.Integer, default=0)       # coins ever earned; levels are counted from this
    total_likes = db.Column(db.Integer, default=0)
    total_messages = db.Column(db.Integer, default=0)
    last_seen = db.Column(db.DateTime, nullable=True)
    made_up = db.Column(db.Boolean, default=False)        # only ever seen in test events


class Transaction(db.Model):
    """One change of a viewer's coins: earned, spent, sent or set by hand."""
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(255), index=True)
    delta = db.Column(db.Integer, default=0)
    reason = db.Column(db.String(80), nullable=True)
    created_at = db.Column(db.DateTime, default=now)


class StreamLog(db.Model):
    """One stream: when it was, its numbers and who did the most in it (tiknova/streams.py)."""
    id = db.Column(db.Integer, primary_key=True)
    began = db.Column(db.Integer, unique=True, nullable=False)      # seconds since 1970, as session.began
    ended = db.Column(db.Integer, default=0)
    peak_viewers = db.Column(db.Integer, default=0)
    data_json = db.Column(db.Text, nullable=True)


class EconomyConfig(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    currency_name = db.Column(db.String(50), default="Coins")
    coins_per_minute = db.Column(db.Integer, default=1)
    coins_per_gift_diamond = db.Column(db.Integer, default=1)


class StreamConfig(db.Model):
    """Key/value settings of the stream key generator."""
    id = db.Column(db.Integer, primary_key=True)
    key = db.Column(db.String(255), unique=True, nullable=False)
    value = db.Column(db.Text, nullable=True)


class KeyValue(db.Model):
    """Feature settings stored as JSON, one row per feature."""
    key = db.Column(db.String(64), primary_key=True)
    value = db.Column(db.Text, nullable=False)


# ── Schema upkeep ────────────────────────────────────────────────────────────


def _sql_default(column) -> str | None:
    default = column.default.arg if column.default is not None else None
    if default is None or callable(default):
        return None
    if isinstance(default, bool):
        return "1" if default else "0"
    if isinstance(default, (int, float)):
        return str(default)
    return "'" + str(default).replace("'", "''") + "'"


def _one_row_per_viewer() -> None:
    """Older versions could store the same viewer twice. Their rows become one with the sum of both, and from then on the
    database itself refuses a second one."""
    if any(index["name"] == "ix_viewer_username" and index["unique"] for index in inspect(db.engine).get_indexes("viewer")):
        return
    twice = [username for (username,) in db.session.query(Viewer.username).filter(Viewer.username.isnot(None)).group_by(Viewer.username)
             .having(db.func.count() > 1)]
    for username in twice:
        first, *others = Viewer.query.filter_by(username=username).order_by(Viewer.id).all()
        for column in ("coins", "watch_time", "total_gifts_coins", "total_earned", "total_likes", "total_messages"):
            setattr(first, column, sum(getattr(row, column) or 0 for row in (first, *others)))
        for row in others:
            if row.last_seen and (not first.last_seen or row.last_seen > first.last_seen):
                first.last_seen, first.nickname, first.avatar_url = row.last_seen, row.nickname or first.nickname, row.avatar_url or first.avatar_url
            db.session.delete(row)
    db.session.flush()
    db.session.execute(text('DROP INDEX IF EXISTS "ix_viewer_username"'))
    db.session.execute(text('CREATE UNIQUE INDEX "ix_viewer_username" ON "viewer" (username)'))
    db.session.commit()
    if twice:
        logger.info("Database: viewers that were stored twice and are one again: %s", len(twice))


def ensure_schema() -> None:
    """Create missing tables and add columns and indexes that newer versions introduced,
    so a database from any earlier version keeps working and stays quick."""
    db.create_all()
    inspector = inspect(db.engine)
    for table in db.metadata.sorted_tables:
        existing = {c["name"] for c in inspector.get_columns(table.name)}
        for column in table.columns:
            if column.name in existing:
                continue
            ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {column.type.compile(db.engine.dialect)}'
            default = _sql_default(column)
            if default is not None:
                ddl += f" DEFAULT {default}"
            db.session.execute(text(ddl))
            logger.info("Database: added column %s.%s", table.name, column.name)
    db.session.commit()
    _one_row_per_viewer()
    for index in sorted((index for table in db.metadata.sorted_tables for index in table.indexes), key=lambda one: one.name):
        try:
            db.session.execute(CreateIndex(index, if_not_exists=True))
            db.session.commit()
        except DatabaseError as error:             # it only makes things quicker, and making it reads the whole table: a damaged row in there is no reason not to start
            db.session.rollback()
            logger.warning("Database: the index %s could not be made: %s", index.name, error.orig)
    if not Settings.query.first():
        db.session.add(Settings())
    if not PlaybackState.query.first():
        db.session.add(PlaybackState())
    if not EconomyConfig.query.first():
        db.session.add(EconomyConfig())
    db.session.commit()


def get_settings() -> Settings:
    settings = Settings.query.first()
    if not settings:
        settings = Settings()
        db.session.add(settings)
        db.session.commit()
    return settings


# ── Feature settings (JSON) ──────────────────────────────────────────────────

_config_lock = threading.RLock()
_config_cache: dict[str, dict] = {}


def _copy(value):
    """A copy of a setting: lists and dicts in each other, as JSON knows them. Several times quicker than copy.deepcopy,
    which counts because every like and chat message reads two dozen settings."""
    if isinstance(value, dict):
        return {key: _copy(item) for key, item in value.items()}
    return [_copy(item) for item in value] if isinstance(value, list) else value


def cfg_get(key: str, defaults: dict | None = None) -> dict:
    """Read a feature's settings merged over its defaults. Needs an app context."""
    stored = _config_cache.get(key)            # entries are replaced, never changed in place, so reading needs no lock
    if stored is None:
        # Nor does the first look, which asks the database: whoever holds the lock may be waiting for the database, and this
        # thread may be the one that is writing to it. If somebody stores a new value meanwhile, that one stays.
        row = db.session.get(KeyValue, key)
        try:
            loaded = json.loads(row.value) if row else {}
        except ValueError:
            loaded = {}
        stored = _config_cache.setdefault(key, loaded if isinstance(loaded, dict) else {})
    # Copies, so a caller changing what it got never alters the defaults or the cache.
    merged = _copy(defaults) if defaults else {}
    merged.update(_copy(stored))
    return merged


def _store_first() -> None:
    """Whoever comes with something half stored (coins for a winner, say) stores it before waiting for the settings. Otherwise
    one thread holds the database and waits for the settings, another the other way round, and both stand for 15 seconds."""
    if db.session().in_transaction():
        db.session.commit()


def cfg_set(key: str, value: dict) -> dict:
    """Replace a feature's stored settings. Needs an app context, and stores whatever else the caller has changed."""
    encoded = json.dumps(value)
    _store_first()
    with _config_lock:
        row = db.session.get(KeyValue, key)
        if row:
            row.value = encoded
        else:
            db.session.add(KeyValue(key=key, value=encoded))
        db.session.commit()
        _config_cache[key] = _copy(value)
        return _copy(value)


def cfg_update(key: str, changes: dict, defaults: dict | None = None) -> dict:
    """Merge ``changes`` into a feature's settings and return the full result. Stores like ``cfg_set``."""
    _store_first()
    with _config_lock:
        current = cfg_get(key)
        current.update(changes)
        cfg_set(key, current)
        return cfg_get(key, defaults)


@contextlib.contextmanager
def cfg_together():
    """Change the settings of several features, and anything else in the database, in one step:

        with cfg_together() as put:
            ActionRule.query.delete()
            put("wheel", {...})

    At the end everything is stored; after an error nothing is. Needs an app context, and nothing inside may commit."""
    changed: dict[str, dict] = {}
    _store_first()

    def put(key: str, value: dict) -> None:
        encoded = json.dumps(value)
        row = db.session.get(KeyValue, key)
        if row:
            row.value = encoded
        else:
            db.session.add(KeyValue(key=key, value=encoded))
        changed[key] = copy.deepcopy(value)

    with _config_lock:
        try:
            yield put
            db.session.commit()
        except BaseException:
            db.session.rollback()
            raise
        _config_cache.update(changed)


def reset_config_cache() -> None:
    with _config_lock:
        _config_cache.clear()
