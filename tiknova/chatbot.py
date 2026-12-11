"""Chat commands: a viewer types ``!something`` and the bot answers.

The answer always appears on stream (chat overlay, optionally spoken). It is
also posted into the TikTok chat when a TikTok session is configured.
"""
import re
import threading
import time

from flask import request

from . import economy, songs, tts
from .core import ChatCommand, ChatMessage, app, as_int, body, cfg_get, cfg_update, db, emit, fail, iso, logger, ok
from .state import run_async, session

DEFAULTS = {
    "reply_on_overlay": True,
    "speak_replies": False,
    "post_to_tiktok": False,
    "session_id": "",
    "tt_target_idc": "",
    "seeded": False,
}
BOT_NAME = "TikNova"
_NAME = re.compile(r"^[a-z0-9_]{1,30}$")
_SEED = (
    ("coins", "{user}, you have {coins} {currency}."),
    ("song", "Now playing: {song}"),
    ("commands", "Commands: {commands}"),
)

_lock = threading.Lock()
_last_used: dict[int, float] = {}
_sender = None  # set by the TikTok module: fn(text) -> None, raises on failure
_last_post = {"ok": None, "message": "", "at": 0.0}


def set_sender(fn) -> None:
    global _sender
    _sender = fn


def config() -> dict:
    return cfg_get("chatbot", DEFAULTS)


def public_config() -> dict:
    """Settings for the dashboard. The TikTok session itself never leaves the server."""
    current = config()
    return {
        "reply_on_overlay": bool(current["reply_on_overlay"]),
        "speak_replies": bool(current["speak_replies"]),
        "post_to_tiktok": bool(current["post_to_tiktok"]),
        "has_session": bool(current["session_id"]),
        "last_post": dict(_last_post),
    }


def seed_defaults() -> None:
    """Give a new installation three useful commands. Runs once."""
    if config()["seeded"]:
        return
    if ChatCommand.query.count() == 0:
        for name, template in _SEED:
            db.session.add(ChatCommand(command=name, response_template=template, cooldown_seconds=5, enabled=True, coin_cost=0, speak=False))
        db.session.commit()
    cfg_update("chatbot", {"seeded": True}, DEFAULTS)


def _uptime() -> str:
    minutes = int((time.time() - session.started_at) // 60)
    return f"{minutes // 60}h {minutes % 60}m" if minutes >= 60 else f"{minutes}m"


def render(template: str, event: dict, args: str = "") -> str:
    username = event.get("username") or ""
    stats = session.snapshot()
    values = {
        "user": event.get("nickname") or username or "Someone",
        "username": username,
        "coins": economy.balance(username),
        "level": economy.level_for((economy.viewer(username).total_earned or 0) if username else 0),
        "rank": economy.rank_of(username),
        "currency": economy.config_dict()["currency_name"],
        "song": songs.current_title(),
        "viewers": stats["viewers"],
        "likes": stats["likes"],
        "uptime": _uptime(),
        "args": args,
        "commands": " ".join("!" + c.command for c in ChatCommand.query.filter_by(enabled=True).order_by(ChatCommand.command).all()),
    }
    text = template or ""
    for key, value in values.items():
        text = text.replace("{" + key + "}", str(value))
    return text.strip()[:400]


def _post_to_tiktok(text: str) -> None:
    if _sender is None:
        return
    try:
        _sender(text)
        _last_post.update(ok=True, message="Posted to TikTok chat.", at=time.time())
    except Exception as error:  # noqa: BLE001
        _last_post.update(ok=False, message=str(error) or error.__class__.__name__, at=time.time())
        logger.warning("Posting to TikTok chat failed: %s", _last_post["message"])
    emit("chatbot_post_status", dict(_last_post), to="dashboard")


def say(text: str, command: str = "", speak: bool = False) -> None:
    """Deliver a bot message everywhere it is configured to go."""
    current = config()
    row = ChatMessage(username=BOT_NAME, nickname=BOT_NAME, avatar_url="/static/icon.png", message=text, is_command=False)
    db.session.add(row)
    db.session.commit()
    emit("chatbot_message", {
        "id": row.id, "text": text, "command": command, "created_at": iso(row.created_at),
        "show_on_overlay": bool(current["reply_on_overlay"]),
    })
    if speak or current["speak_replies"]:
        tts.speak(text)
    if current["post_to_tiktok"] and current["session_id"]:
        run_async(_post_to_tiktok, text)


def _send(event: dict, text: str) -> bool:
    """``!send 50 @luna``: give some of your coins to another viewer."""
    words = text.replace(",", " ").split()
    amount = next((int(w) for w in words if w.isdigit()), 0)
    receiver = next((w for w in words if not w.isdigit()), "")
    sender = event.get("username") or ""
    name = event.get("nickname") or sender
    currency = economy.config_dict()["currency_name"]
    if not amount or not receiver:
        say(f"{name}, write it like this: !send 50 @username", "send")
        return True
    error = economy.send(sender, receiver, amount)
    db.session.commit()
    say(f"{name}, {error}." if error else f"{name} sent {amount} {currency} to @{receiver.lstrip('@')}.", "send")
    return True


def _announce_level(username: str, nickname: str, level: int) -> None:
    if economy.config_dict().get("announce_levels"):
        say(f"{nickname} reached level {level}!", "level")


economy.on_level_up(_announce_level)


def handle_chat(event: dict) -> bool:
    """Answer if the message is a known command. Returns True if it was."""
    message = (event.get("message") or "").strip()
    if not message.startswith("!") or len(message) < 2:
        return False
    parts = message[1:].split(None, 1)
    name = parts[0].lower()
    if name == "send":
        return _send(event, parts[1] if len(parts) > 1 else "")
    command = ChatCommand.query.filter_by(command=name, enabled=True).first()
    if not command:
        return False
    now = time.time()
    with _lock:
        if command.cooldown_seconds and now - _last_used.get(command.id, 0) < command.cooldown_seconds:
            return True
        _last_used[command.id] = now
    username = event.get("username") or ""
    cost = command.coin_cost or 0
    if cost and not economy.spend(username, cost):
        currency = economy.config_dict()["currency_name"]
        say(f"{event.get('nickname') or username} needs {cost} {currency} for !{name}.", name)
        return True
    say(render(command.response_template, event, parts[1] if len(parts) > 1 else ""), name, bool(command.speak))
    return True


# ── Routes ───────────────────────────────────────────────────────────────────


def _serialize(command: ChatCommand) -> dict:
    return {
        "id": command.id, "command": command.command, "response_template": command.response_template or "",
        "cooldown_seconds": command.cooldown_seconds or 0, "coin_cost": command.coin_cost or 0,
        "speak": bool(command.speak), "enabled": bool(command.enabled),
    }


def _apply(command: ChatCommand, data: dict) -> str | None:
    if "command" in data:
        name = str(data["command"]).strip().lstrip("!").lower()
        if not _NAME.match(name):
            return "A command is one word of letters, numbers or underscores, like !discord."
        reserved = {songs.config()["command"].lstrip("!").lower(), (cfg_get("tts", tts.DEFAULTS)["prefix"] or "").lstrip("!").lower(),
                    "send", "get", "keeper", "revoke", "skip"}
        if name in reserved:
            return f"!{name} is already used by TikNova itself."
        clash = ChatCommand.query.filter_by(command=name).first()
        if clash and clash.id != command.id:
            return f"!{name} already exists."
        command.command = name
    if "response_template" in data:
        template = str(data["response_template"]).strip()[:400]
        if not template:
            return "Enter what the bot should answer."
        command.response_template = template
    if "cooldown_seconds" in data:
        command.cooldown_seconds = as_int(data["cooldown_seconds"], 0, 0, 86400)
    if "coin_cost" in data:
        command.coin_cost = as_int(data["coin_cost"], 0, 0, 1_000_000_000)
    if "speak" in data:
        command.speak = bool(data["speak"])
    if "enabled" in data:
        command.enabled = bool(data["enabled"])
    return None


@app.route("/api/commands", methods=["GET", "POST"])
def api_commands():
    if request.method == "POST":
        data = body()
        if not data.get("command") or not data.get("response_template"):
            return fail("A command needs a name and an answer.")
        command = ChatCommand(cooldown_seconds=0, coin_cost=0, enabled=True, speak=False)
        error = _apply(command, data)
        if error:
            return fail(error)
        db.session.add(command)
        db.session.commit()
        return ok(command=_serialize(command))
    rows = ChatCommand.query.order_by(ChatCommand.command.asc()).all()
    return ok(commands=[_serialize(c) for c in rows])


@app.route("/api/commands/<int:command_id>", methods=["PUT", "DELETE"])
def api_command(command_id):
    command = db.session.get(ChatCommand, command_id)
    if not command:
        return fail("Command not found.", 404)
    if request.method == "DELETE":
        db.session.delete(command)
        db.session.commit()
        return ok()
    error = _apply(command, body())
    if error:
        db.session.rollback()
        return fail(error)
    db.session.commit()
    return ok(command=_serialize(command))


@app.route("/api/chatbot/config", methods=["GET", "POST"])
def api_chatbot_config():
    if request.method == "POST":
        data = body()
        changes = {}
        for key in ("reply_on_overlay", "speak_replies", "post_to_tiktok"):
            if key in data:
                changes[key] = bool(data[key])
        if "session_id" in data:  # an empty value removes the stored session
            changes["session_id"] = str(data["session_id"]).strip()[:200]
        if "tt_target_idc" in data:
            changes["tt_target_idc"] = str(data["tt_target_idc"]).strip()[:60]
        cfg_update("chatbot", changes, DEFAULTS)
        emit("chatbot_config_changed", {})
    return ok(config=public_config())


@app.route("/api/chatbot/say", methods=["POST"])
def api_chatbot_say():
    """Let the streamer send a bot message by hand (and test the delivery)."""
    text = str(body().get("text") or "").strip()[:400]
    if not text:
        return fail("Type a message first.")
    say(text)
    return ok()
