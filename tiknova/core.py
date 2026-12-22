"""The shared heart of the app: Flask app, database, socket server, settings.

Every other module imports from here and nothing here imports a feature
module, so there are no import cycles.
"""
import copy
import json
import logging
import sys
import threading
from datetime import datetime, timezone
from logging.handlers import RotatingFileHandler
from urllib.parse import urlsplit

import engineio.async_drivers.threading  # noqa: F401 - named so PyInstaller packs the socket driver
from flask import Flask, abort, jsonify, request
from flask_socketio import SocketIO, join_room
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import event as sa_event
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from . import paths

VERSION = "2.2.6"

# ── Logging ──────────────────────────────────────────────────────────────────

logger = logging.getLogger("tiknova")
if not logger.handlers:
    logger.setLevel(logging.INFO)
    _fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")
    _file = RotatingFileHandler(paths.LOG_FILE, maxBytes=1024 * 1024, backupCount=3, encoding="utf-8")
    _file.setFormatter(_fmt)
    logger.addHandler(_file)
    if sys.stdout is not None:  # a windowed exe has no console
        _console = logging.StreamHandler(sys.stdout)
        _console.setFormatter(_fmt)
        logger.addHandler(_console)
    logger.propagate = False

# ── App, database, sockets ───────────────────────────────────────────────────

paths.migrate_legacy_database()
paths.seed_bundled_files()

app = Flask(
    "tiknova",
    template_folder=paths.resource("templates"),
    static_folder=paths.resource("static"),
)
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///" + paths.DB_FILE.replace("\\", "/")
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
app.config["SQLALCHEMY_ENGINE_OPTIONS"] = {"connect_args": {"timeout": 15}}
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024 * 1024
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


def _hostname(value: str) -> str:
    try:
        return (urlsplit("//" + value).hostname or "").lower()
    except ValueError:
        return ""


@app.before_request
def _local_requests_only():
    """The server holds stream keys and tokens. Refuse anything that does not
    come from this machine's own pages (DNS rebinding, cross-site forms)."""
    if _hostname(request.host) not in _LOCAL_HOSTS:
        abort(403)
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("Origin")
        if origin and (urlsplit(origin).hostname or "").lower() not in _LOCAL_HOSTS:
            abort(403)
        if request.headers.get("Sec-Fetch-Site") == "cross-site":
            abort(403)


@app.after_request
def _no_caching_for_api(response):
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


def ok(**data):
    return jsonify({"success": True, **data})


def fail(message: str, status: int = 400, **data):
    return jsonify({"success": False, "error": message, **data}), status


def body() -> dict:
    """The JSON body of the current request, always a dict."""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def as_int(value, default: int = 0, minimum: int | None = None, maximum: int | None = None) -> int:
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        number = default
    if minimum is not None:
        number = max(minimum, number)
    if maximum is not None:
        number = min(maximum, number)
    return number


# ── Connected pages ──────────────────────────────────────────────────────────
# Every page says what it is when it connects (?role=dashboard, alerts, chat …)
# so sound can be sent to the right place and the dashboard can show which
# overlays are live in OBS.

_roles_lock = threading.Lock()
_roles: dict[str, str] = {}


@socketio.on("connect")
def _socket_connect():
    role = (request.args.get("role") or "overlay")[:32]
    with _roles_lock:
        _roles[request.sid] = role
    join_room(role)
    if role != "dashboard":
        socketio.emit("clients_changed", role_counts(), to="dashboard")


@socketio.on("disconnect")
def _socket_disconnect():
    with _roles_lock:
        role = _roles.pop(request.sid, None)
    if role and role != "dashboard":
        socketio.emit("clients_changed", role_counts(), to="dashboard")


def role_counts() -> dict[str, int]:
    with _roles_lock:
        counts: dict[str, int] = {}
        for role in _roles.values():
            counts[role] = counts.get(role, 0) + 1
        return counts


def has_role(role: str) -> bool:
    with _roles_lock:
        return role in _roles.values()


def emit(event: str, payload=None, to: str | None = None) -> None:
    socketio.emit(event, payload if payload is not None else {}, to=to)


def emit_audio(event: str, payload: dict) -> None:
    """Send something audible. It plays in the alerts overlay when that is open
    in OBS (so the stream hears it), otherwise in the dashboard."""
    target = "alerts" if has_role("alerts") else "dashboard"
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


class PlaybackState(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    state = db.Column(db.String(50), default="playing")


class ChatMessage(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(255), nullable=True)
    nickname = db.Column(db.String(255), nullable=True)
    avatar_url = db.Column(db.String(512), nullable=True)
    message = db.Column(db.Text, nullable=True)
    translated = db.Column(db.Text, nullable=True)       # the message in the streamer's language, if it was in another
    language = db.Column(db.String(12), nullable=True)   # the language the viewer wrote in
    is_command = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=now)


class LiveEvent(db.Model):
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
    username = db.Column(db.String(255), nullable=True, index=True)
    nickname = db.Column(db.String(255), nullable=True)
    avatar_url = db.Column(db.String(512), nullable=True)
    coins = db.Column(db.Integer, default=0)
    watch_time = db.Column(db.Integer, default=0)  # minutes
    total_gifts_coins = db.Column(db.Integer, default=0)  # diamonds gifted, all time
    total_earned = db.Column(db.Integer, default=0)       # coins ever earned; levels are counted from this
    total_likes = db.Column(db.Integer, default=0)
    total_messages = db.Column(db.Integer, default=0)
    last_seen = db.Column(db.DateTime, nullable=True)


class Transaction(db.Model):
    """One change of a viewer's coins: earned, spent, sent or set by hand."""
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(255), index=True)
    delta = db.Column(db.Integer, default=0)
    reason = db.Column(db.String(80), nullable=True)
    created_at = db.Column(db.DateTime, default=now)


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


def ensure_schema() -> None:
    """Create missing tables and add columns that newer versions introduced, so
    a database from any earlier version keeps working."""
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


def cfg_get(key: str, defaults: dict | None = None) -> dict:
    """Read a feature's settings merged over its defaults. Needs an app context."""
    stored = _config_cache.get(key)            # entries are replaced, never changed in place, so reading needs no lock
    if stored is None:
        with _config_lock:
            if key not in _config_cache:
                row = db.session.get(KeyValue, key)
                stored = {}
                if row:
                    try:
                        loaded = json.loads(row.value)
                        stored = loaded if isinstance(loaded, dict) else {}
                    except ValueError:
                        stored = {}
                _config_cache[key] = stored
            stored = _config_cache[key]
    # Copies, so a caller changing what it got never alters the defaults or the cache.
    merged = copy.deepcopy(defaults) if defaults else {}
    merged.update(copy.deepcopy(stored))
    return merged


def cfg_set(key: str, value: dict) -> dict:
    """Replace a feature's stored settings. Needs an app context."""
    encoded = json.dumps(value)
    with _config_lock:
        row = db.session.get(KeyValue, key)
        if row:
            row.value = encoded
        else:
            db.session.add(KeyValue(key=key, value=encoded))
        db.session.commit()
        _config_cache[key] = copy.deepcopy(value)
        return copy.deepcopy(value)


def cfg_update(key: str, changes: dict, defaults: dict | None = None) -> dict:
    """Merge ``changes`` into a feature's settings and return the full result."""
    with _config_lock:
        current = cfg_get(key)
        current.update(changes)
        cfg_set(key, current)
        return cfg_get(key, defaults)


def reset_config_cache() -> None:
    with _config_lock:
        _config_cache.clear()
