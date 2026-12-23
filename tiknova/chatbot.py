"""Chat commands: a viewer types ``!something`` and the bot answers.

The answer appears on stream (chat overlay, optionally spoken).
"""
import json
import re
import threading
import time

from flask import request

from . import economy, i18n, moderation, songs, tts
from .core import ChatCommand, ChatMessage, KeyValue, app, as_int, body, cfg_get, cfg_update, db, emit, fail, iso, ok, reset_config_cache
from .state import session

DEFAULTS = {
    "reply_on_overlay": True,
    "speak_replies": False,
    "seeded": False,
}
_GONE = {"post_to_tiktok", "session_id", "tt_target_idc"}      # earlier versions kept a TikTok login here; nothing uses it, so it does not stay on the disk
BOT_NAME = "TikNova"
_NAME = re.compile(r"^[a-z0-9_]{1,30}$")
_SEED = (
    ("coins", "{user}, you have {coins} {currency}."),
    ("song", "Now playing: {song}"),
    ("commands", "Commands: {commands}"),
)

_lock = threading.Lock()
_last_used: dict[int, float] = {}
_refused: dict[object, float] = {}     # when a command, and when a viewer, was last told that the coins are missing
REFUSAL_SECONDS = 30


def config() -> dict:
    return cfg_get("chatbot", DEFAULTS)


def public_config() -> dict:
    current = config()
    return {
        "reply_on_overlay": bool(current["reply_on_overlay"]),
        "speak_replies": bool(current["speak_replies"]),
    }


def heard() -> bool:
    """Whether what the bot says reaches a viewer at all, or everything is switched off."""
    current = config()
    return bool(current["reply_on_overlay"] or current["speak_replies"])


def seed_defaults() -> None:
    """Give a new installation three useful commands. Runs once."""
    stored = cfg_get("chatbot")
    if stored.keys() & _GONE:
        # A login is overwritten, not only let go of. That is a property of one connection to the database, so the setting is
        # stored right here: cfg_set commits first and may go on with another connection.
        db.session.commit()
        db.session.execute(db.text("PRAGMA secure_delete = ON"))
        db.session.get(KeyValue, "chatbot").value = json.dumps({key: value for key, value in stored.items() if key not in _GONE})
        db.session.commit()
        reset_config_cache()
        db.session.execute(db.text("PRAGMA wal_checkpoint(TRUNCATE)"))       # in the database and in the file with its latest changes
        db.session.commit()
    if config()["seeded"]:
        return
    if ChatCommand.query.count() == 0:
        for name, template in _SEED:
            db.session.add(ChatCommand(command=name, response_template=i18n.said(template), cooldown_seconds=5, enabled=True, coin_cost=0, speak=False))
        db.session.commit()
    cfg_update("chatbot", {"seeded": True}, DEFAULTS)


def _uptime() -> str:
    minutes = int((time.time() - session.began) // 60)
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


def say(text: str, command: str = "", speak: bool = False):
    """Deliver a bot message everywhere it is configured to go. Returns whether it reached the viewers, for tts._when_done."""
    current = config()
    row = ChatMessage(username=BOT_NAME, nickname=BOT_NAME, avatar_url="/static/icon-96.png", message=text, is_command=False)
    db.session.add(row)
    db.session.commit()
    emit("chatbot_message", {
        "id": row.id, "text": text, "command": command, "created_at": iso(row.created_at),
        "show_on_overlay": bool(current["reply_on_overlay"]),
    })
    spoken = tts.speak_checked(text) if speak or current["speak_replies"] else None
    return True if current["reply_on_overlay"] else spoken if spoken is not None else False


_AMOUNT = re.compile(r"[0-9]{1,12}|[0-9]{1,3}(?:[.,][0-9]{3}){1,3}")      # 50, 1000, 1,000 and 1.000


def _amount(word: str) -> int:
    word = word.rstrip(".,!;:")
    return int(re.sub(r"[.,]", "", word)) if _AMOUNT.fullmatch(word) else 0


def _read_send(text: str, currency: str) -> tuple[int, list[str]]:
    """How many coins, and the words that may name the receiver. ``50 @Luna Star``, ``@luna 1,000``, ``50 coins to @luna`` and ``50 luna``."""
    before, at, after = text.partition("@")
    before = re.sub(r"\b([0-9]{1,3}) (?=[0-9]{3}\b)", r"\1", before)       # 1 000 is one thousand too
    words = (after if at else text).split()
    amount = next((_amount(word) for word in before.split() if _amount(word)), 0) if at else 0
    if not amount:                                     # behind the name, or there is no @: a number is not part of the name then
        place = next((index for index in reversed(range(len(words))) if _amount(words[index])), None)
        if place is None:
            return 0, words
        amount = _amount(words[place])
        words = words[:place] if at and place else words[:place] + words[place + 1:]
    if not at:
        filler = {"coins", "coin", "to", *currency.lower().split()}
        words = [word for word in words if word.lower() not in filler] or words
    return amount, [word for word in (word.rstrip(",;:") for word in words) if word]


def _send(event: dict, text: str) -> bool:
    """``!send 50 @luna``: give some of your coins to another viewer."""
    sender = event.get("username") or ""
    name = event.get("nickname") or sender
    currency = economy.config_dict()["currency_name"]
    amount, words = _read_send(text, currency)
    if not amount or not words:
        say(i18n.said("{name}, write it like this: {example}", name=name, example="!send 50 @username"), "send")
        return True
    receiver, error = economy.find_viewer(words)
    error = error or economy.send(sender, receiver, amount)
    db.session.commit()
    say(f"{name}: {error}" if error else i18n.said("{name} sent {amount} {currency} to {receiver}.", name=name, amount=amount, currency=currency, receiver="@" + receiver), "send")
    return True


NAMES_SAID = 5


def _announce_levels(people: list[tuple[str, str, int]]) -> None:
    """One line for everybody who reached a level at this moment: those who watch from the start all do so in the same minute."""
    if not economy.config_dict().get("announce_levels"):
        return
    levels: dict[int, list[str]] = {}
    for _username, nickname, level in people:
        levels.setdefault(level, []).append(nickname)
    lines = []
    for level, names in levels.items():
        said = names[:NAMES_SAID] + ([i18n.said("{count} more", count=len(names) - NAMES_SAID)] if len(names) > NAMES_SAID else [])
        everybody = i18n.said("{names} and {last}", names=", ".join(said[:-1]), last=said[-1]) if len(said) > 1 else said[0]
        lines.append(i18n.said("{names} reached level {level}!", names=everybody, level=level))
    say(" ".join(lines)[:400], "level")


economy.on_level_up(_announce_levels)


def _say_the_price(command: ChatCommand, event: dict, now: float) -> None:
    """Tell a viewer that the coins are missing, but not so often that somebody can fill the chat with it."""
    username = event.get("username") or ""
    with _lock:
        if now - _refused.get(username, 0) < REFUSAL_SECONDS or now - _refused.get(command.id, 0) < (command.cooldown_seconds or 0):
            return
        if len(_refused) > 5000:
            _refused.clear()
        _refused[username] = _refused[command.id] = now
    currency = economy.config_dict()["currency_name"]
    say(i18n.said("{name} needs {cost} {currency} for {command}.", name=event.get("nickname") or username, cost=command.coin_cost, currency=currency, command="!" + command.command), command.command)


def handle_chat(event: dict) -> bool:
    """Answer if the message is a known command. Returns True if it was."""
    message = (event.get("message") or "").strip()
    if not message.startswith("!") or len(message) < 2:
        return False
    parts = message[1:].split(None, 1)
    name = parts[0].lower()
    if name == "send":
        with moderation.about(event):
            return _send(event, parts[1] if len(parts) > 1 else "")
    command = ChatCommand.query.filter_by(command=name, enabled=True).first()
    if not command:
        return False
    now = time.time()
    with _lock:
        if command.cooldown_seconds and now - _last_used.get(command.id, 0) < command.cooldown_seconds:
            return True
    if command.coin_cost and not economy.spend(event.get("username") or "", command.coin_cost):
        _say_the_price(command, event, now)
        return True
    with _lock:
        _last_used[command.id] = now                  # only an answer starts the pause, so nobody without coins can block a command
    with moderation.about(event):                    # the answer may repeat what the viewer wrote
        reached = say(render(command.response_template, event, parts[1] if len(parts) > 1 else ""), name, bool(command.speak))
    username, price = event.get("username") or "", command.coin_cost or 0

    def back(answer) -> None:
        if answer is False or isinstance(answer, str):          # nobody saw it and nobody heard it
            economy.earn(username, price, f"!{name} given back", counts_for_level=False)
            db.session.commit()
    if price:
        tts._when_done(reached, back)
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
        for key in ("reply_on_overlay", "speak_replies"):
            if key in data:
                changes[key] = bool(data[key])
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
