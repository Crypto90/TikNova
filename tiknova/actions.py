"""Actions & Events: "when this happens on TikTok, do that".

A rule has one trigger (what happened, with filters) and one action (what to
do). Filters, the audience and both cooldowns are checked here, in one place.
"""
import json
import os
import threading
import time

import requests
from flask import request

import random

from . import chatbot, economy, giveaway, goals, integrations, keys, obs, paths, timer, titan, tts, wheel
from .core import ActionRule, app, as_int, body, db, emit, emit_audio, fail, get_settings, logger, notify, ok
from .state import run_async, session

TRIGGERS = ("gift", "follow", "like", "share", "join", "subscribe", "chat", "emote", "first_activity", "interval")
ACTIONS = ("sound", "overlay", "tts", "chat", "keystroke", "obs_scene", "obs_source", "discord", "webhook", "minecraft", "streamerbot",
           "wheel_spin", "timer_add", "goal", "coins", "group", "titan", "giveaway")
GOAL_MODES = ("add", "subtract", "set")
WEBHOOK_METHODS = ("POST", "GET")
# Looks of an alert. "auto" picks a theme from the gift's name; the rest are the themes of the alerts overlay.
ALERT_STYLES = ("auto", "classic", "rose", "hearts", "tiktok", "gg", "sweets", "perfume", "party", "cash", "paws", "cosmic",
                "roar", "speed", "feathers", "launch", "royal", "ocean", "fire", "music", "sport", "feast", "magic", "bling",
                "spooky", "winter", "nature", "showcase")
AUDIENCES = ("everyone", "followers", "subscribers", "moderators", "top_gifters")
CHAT_MATCHES = ("command", "contains", "exact")
OBS_MODES = ("toggle", "show", "hide", "show_for")

_lock = threading.Lock()
_last_fired: dict[int, float] = {}
_user_last: dict[tuple[int, str], float] = {}
_results: dict[int, dict] = {}


def _load(text: str | None) -> dict:
    try:
        value = json.loads(text) if text else {}
        return value if isinstance(value, dict) else {}
    except ValueError:
        return {}


def normalize_trigger(trigger_type: str, raw: dict) -> dict:
    """Bring a stored or submitted trigger config into its canonical shape.
    Rules saved by older versions only had a single ``value``."""
    legacy = str(raw.get("value") or "").strip()
    config = {
        "who": raw.get("who") if raw.get("who") in AUDIENCES else "everyone",
        "user": str(raw.get("user") or "").strip().lstrip("@")[:60],
        "top_n": as_int(raw.get("top_n"), 3, 1, 100),          # for "top gifters": how many places count
        "min_level": as_int(raw.get("min_level"), 0, 0, 999),   # viewer level needed, 0 = any
        "cost": as_int(raw.get("cost"), 0, 0, 1_000_000_000),   # coins the viewer pays for the rule to run
    }
    if trigger_type == "gift":
        config["gift_name"] = str(raw.get("gift_name") or legacy).strip()[:60]
        config["min_coins"] = as_int(raw.get("min_coins"), 0, 0, 10_000_000)
    elif trigger_type == "chat":
        config["keyword"] = str(raw.get("keyword") or legacy).strip()[:100]
        config["match"] = raw.get("match") if raw.get("match") in CHAT_MATCHES else ("command" if config["keyword"].startswith("!") else "contains")
    elif trigger_type == "like":
        config["min_likes"] = as_int(raw.get("min_likes"), 1, 1, 1_000_000)
    elif trigger_type == "interval":
        config["minutes"] = as_int(raw.get("minutes"), 10, 1, 1440)
        config["only_live"] = raw.get("only_live") is not False
    return config


def normalize_action(action_type: str, raw: dict) -> dict:
    legacy = raw.get("value")
    legacy = "" if legacy is None else str(legacy)
    if action_type == "sound":
        return {"sound_file": str(raw.get("sound_file") or legacy)[:200], "volume": as_int(raw.get("volume"), 100, 0, 100)}
    if action_type == "overlay":
        return {
            "text": str(raw.get("text") if raw.get("text") is not None else legacy)[:200],
            "media_file": str(raw.get("media_file") or "")[:200],
            "sound_file": str(raw.get("sound_file") or "")[:200],
            "duration": as_int(raw.get("duration"), 5, 1, 60),
            "volume": as_int(raw.get("volume"), 100, 0, 100),
            "style": raw.get("style") if raw.get("style") in ALERT_STYLES else "auto",
            "screen": as_int(raw.get("screen"), 1, 1, 8),
        }
    if action_type == "tts":
        return {"text": str(raw.get("text") or legacy)[:300], "voice": str(raw.get("voice") or "")[:80]}
    if action_type == "keystroke":
        return {"keys": str(raw.get("keys") or legacy)[:200], "hold_ms": as_int(raw.get("hold_ms"), 60, 10, 5000)}
    if action_type == "obs_scene":
        return {"scene": str(raw.get("scene") or legacy)[:200]}
    if action_type == "obs_source":
        return {"source": str(raw.get("source") or legacy)[:200],
                "mode": raw.get("mode") if raw.get("mode") in OBS_MODES else "toggle",
                "seconds": as_int(raw.get("seconds"), 5, 1, 3600)}
    if action_type == "discord":
        return {"message": str(raw.get("message") or legacy)[:1900]}
    if action_type == "webhook":
        return {"url": str(raw.get("url") or legacy).strip()[:500],
                "method": raw.get("method") if raw.get("method") in WEBHOOK_METHODS else "POST"}
    if action_type == "timer_add":
        return {"seconds": as_int(raw.get("seconds") if raw.get("seconds") is not None else legacy, 60, -86400, 86400)}
    if action_type == "chat":
        return {"text": str(raw.get("text") or legacy)[:400]}
    if action_type == "goal":
        return {"goal_id": as_int(raw.get("goal_id"), 0, 0), "mode": raw.get("mode") if raw.get("mode") in GOAL_MODES else "add",
                "amount": as_int(raw.get("amount"), 1, 0, 2_000_000_000)}
    if action_type == "coins":
        return {"amount": as_int(raw.get("amount"), 10, -1_000_000_000, 1_000_000_000)}
    if action_type == "titan":
        return {"do": raw.get("do") if raw.get("do") in titan.TRICKS else "rally"}
    if action_type == "giveaway":
        return {"do": raw.get("do") if raw.get("do") in giveaway.BY_RULE else "open"}
    if action_type == "minecraft":
        return {"command": str(raw.get("command") or legacy)[:1500]}
    if action_type == "streamerbot":
        return {"action": str(raw.get("action") or legacy).strip()[:200]}
    if action_type == "group":
        ids = raw.get("rule_ids") if isinstance(raw.get("rule_ids"), list) else []
        return {"rule_ids": [as_int(i, 0, 0) for i in ids if as_int(i, 0, 0)][:30], "mode": "random" if raw.get("mode") == "random" else "all"}
    return {}


def validate(trigger_type: str, trigger: dict, action_type: str, action: dict) -> str | None:
    if trigger_type not in TRIGGERS:
        return "Choose what should trigger the rule."
    if action_type not in ACTIONS:
        return "Choose what the rule should do."
    if trigger_type == "chat" and not trigger["keyword"]:
        return "Enter the chat word or command that triggers the rule."
    if action_type == "sound":
        if not action["sound_file"]:
            return "Choose a sound. Upload one under Sound Alerts first."
        if not paths.safe_join(paths.SOUNDS_DIR, action["sound_file"]) or not os.path.isfile(os.path.join(paths.SOUNDS_DIR, action["sound_file"])):
            return "That sound file no longer exists."
    if action_type == "overlay" and not (action["text"] or action["media_file"]):
        return "An alert needs a text or a picture."
    if action_type == "tts" and not action["text"]:
        return "Enter the text to speak."
    if action_type == "keystroke":
        try:
            keys.parse(action["keys"])
        except keys.KeyError_ as error:
            return str(error)
    if action_type == "obs_scene" and not action["scene"]:
        return "Choose an OBS scene."
    if action_type == "obs_source" and not action["source"]:
        return "Choose an OBS source."
    if action_type == "discord" and not action["message"]:
        return "Enter the Discord message."
    if action_type == "webhook" and not action["url"].startswith(("http://", "https://")):
        return "A webhook address starts with http:// or https://"
    if action_type == "timer_add" and not action["seconds"]:
        return "Enter how many seconds to add."
    if action_type == "chat" and not action["text"]:
        return "Enter what the bot should say."
    if action_type == "goal" and not action["goal_id"]:
        return "Choose the goal to change."
    if action_type == "coins" and not action["amount"]:
        return "Enter how many coins to give (or, with a minus, to take)."
    if action_type == "minecraft" and not action["command"].strip():
        return "Enter the Minecraft command."
    if action_type == "streamerbot" and not action["action"]:
        return "Enter the name of the Streamer.bot action."
    if action_type == "group" and not action["rule_ids"]:
        return "Choose at least one rule for the group."
    return None


def serialize(rule: ActionRule) -> dict:
    return {
        "id": rule.id,
        "name": rule.name or "Unnamed rule",
        "enabled": bool(rule.enabled),
        "trigger_type": rule.trigger_type,
        "trigger": normalize_trigger(rule.trigger_type, _load(rule.trigger_config_json)),
        "action_type": rule.action_type,
        "action": normalize_action(rule.action_type, _load(rule.action_config_json)),
        "cooldown_seconds": rule.cooldown_seconds or 0,
        "user_cooldown_seconds": rule.user_cooldown_seconds or 0,
        "last": _results.get(rule.id),
    }


# ── Matching ─────────────────────────────────────────────────────────────────


def _audience_ok(who: str, roles: dict, username: str = "", top_n: int = 3) -> bool:
    if who == "top_gifters":
        return username in {row["username"] for row in session.top("gifters", top_n)}
    if who == "everyone" or roles.get("moderator"):
        return True
    if who == "moderators":
        return False
    if who == "subscribers":
        return bool(roles.get("subscriber"))
    return bool(roles.get("follower") or roles.get("subscriber"))


def matches(rule: dict, event: dict) -> bool:
    """Does this event satisfy the rule's trigger and filters? (No cooldowns.)"""
    if rule["trigger_type"] != event.get("type"):
        return False
    trigger = rule["trigger"]
    if trigger["user"] and trigger["user"].lower() != (event.get("username") or "").lower():
        return False
    if not _audience_ok(trigger["who"], event.get("roles") or {}, event.get("username") or "", trigger["top_n"]):
        return False
    if trigger["min_level"] > 1:
        from .core import Viewer
        row = Viewer.query.filter_by(username=event.get("username") or "").first()
        if economy.level_for((row.total_earned or 0) if row else 0) < trigger["min_level"]:
            return False
    kind = rule["trigger_type"]
    if kind == "gift":
        if trigger["gift_name"] and trigger["gift_name"].lower() != (event.get("gift") or "").lower():
            return False
        if event.get("diamonds_total", 0) < trigger["min_coins"]:
            return False
    elif kind == "chat":
        message = (event.get("message") or "").strip().lower()
        keyword = trigger["keyword"].lower()
        if trigger["match"] == "exact":
            return message == keyword
        if trigger["match"] == "command":
            return bool(message) and message.split()[0] == keyword
        return keyword in message
    elif kind == "like":
        step = trigger["min_likes"]
        if step > 1:
            before = event.get("user_likes_before", 0)
            after = event.get("user_likes_after", event.get("count", 1))
            return after // step > before // step
    return True


def _cooldown_ok(rule: dict, username: str) -> bool:
    now = time.time()
    with _lock:
        if rule["cooldown_seconds"] and now - _last_fired.get(rule["id"], 0) < rule["cooldown_seconds"]:
            return False
        key = (rule["id"], username)
        if rule["user_cooldown_seconds"] and now - _user_last.get(key, 0) < rule["user_cooldown_seconds"]:
            return False
        _last_fired[rule["id"]] = now
        _user_last[key] = now
        if len(_user_last) > 20000:  # forget the oldest half
            for old_key in sorted(_user_last, key=_user_last.get)[:10000]:
                del _user_last[old_key]
        return True


# ── Doing ────────────────────────────────────────────────────────────────────


def fill(template: str, event: dict) -> str:
    """Replace the placeholders a streamer may use in texts."""
    values = {
        "user": event.get("nickname") or event.get("username") or "Someone",
        "username": event.get("username") or "",
        "gift": event.get("gift") or "",
        "count": event.get("count", 1),
        "coins": event.get("diamonds_total", 0),
        "likes": event.get("count", 0),
        "message": event.get("message") or "",
    }
    result = template or ""
    for key, value in values.items():
        result = result.replace("{" + key + "}", str(value))
    return result


def execute(action_type: str, action: dict, event: dict) -> str:
    """Carry out one action. Returns a short description; raises on failure."""
    if action_type == "sound":
        emit_audio("play_sound", {"url": "/user/sounds/" + action["sound_file"], "volume": action["volume"] / 100})
        return f"Played {action['sound_file']}"
    if action_type == "overlay":
        emit("show_alert", {
            "event_type": event.get("type") or "",
            "event_number": event.get("number") or 0,
            "style": action["style"],
            "screen": action["screen"],
            "gift": event.get("gift") or "",
            "gift_image": event.get("gift_image") or "",
            "coins": event.get("diamonds_total", 0),
            "count": event.get("count", 1),
            "text": fill(action["text"], event),
            "media_url": "/user/media/" + action["media_file"] if action["media_file"] else "",
            "duration_ms": action["duration"] * 1000,
            "username": event.get("username") or "",
            "nickname": event.get("nickname") or event.get("username") or "",
            "avatar_url": event.get("avatar_url") or "",
        })
        if action["sound_file"]:
            emit_audio("play_sound", {"url": "/user/sounds/" + action["sound_file"], "volume": action["volume"] / 100})
        return "Alert shown"
    if action_type == "tts":
        tts.speak(fill(action["text"], event), action["voice"] or None)
        return "Speech queued"
    if action_type == "keystroke":
        keys.press(action["keys"], action["hold_ms"])
        return f"Pressed {action['keys']}"
    if action_type == "obs_scene":
        obs.set_scene(action["scene"])
        return f"Scene: {action['scene']}"
    if action_type == "obs_source":
        visible = obs.source_visibility(action["source"], action["mode"], action["seconds"])
        return f"{action['source']} {'shown' if visible else 'hidden'}"
    if action_type == "discord":
        integrations.send_discord(fill(action["message"], event))
        return "Discord message sent"
    if action_type == "webhook":
        payload = {key: event.get(key) for key in ("type", "username", "nickname", "gift", "count", "diamonds_total", "message")}
        try:
            if action["method"] == "GET":
                response = requests.get(action["url"], params={k: v for k, v in payload.items() if v not in (None, "")}, timeout=8)
            else:
                response = requests.post(action["url"], json=payload, timeout=8)
        except requests.RequestException as error:
            raise RuntimeError(f"The webhook could not be reached ({error.__class__.__name__}).") from error
        if response.status_code >= 400:
            raise RuntimeError(f"The webhook answered with status {response.status_code}.")
        return f"Webhook called ({response.status_code})"
    if action_type == "wheel_spin":
        wheel.spin(event.get("nickname") or event.get("username"), event.get("username"))
        return "Wheel spin queued"
    if action_type == "titan":
        return titan.trick(action["do"], event)
    if action_type == "giveaway":
        return giveaway.by_rule(action["do"])
    if action_type == "timer_add":
        timer.add(action["seconds"])
        return f"Timer {action['seconds']:+d}s"
    if action_type == "chat":
        chatbot.say(fill(action["text"], event))
        return "Bot message sent"
    if action_type == "goal":
        goal = goals.change(action["goal_id"], action["mode"], action["amount"])
        if goal is None:
            raise RuntimeError("That goal no longer exists.")
        return f"{goal['name']}: {goal['current_value']}"
    if action_type == "coins":
        username = event.get("username") or ""
        if not username:
            raise RuntimeError("There is no viewer to give coins to.")
        if action["amount"] > 0:
            economy.earn(username, action["amount"], "rule", event.get("nickname"), counts_for_level=False)
        else:
            economy.spend(username, min(-action["amount"], economy.balance(username)), "rule")
        db.session.commit()
        return f"{action['amount']:+d} coins for {event.get('nickname') or username}"
    if action_type == "minecraft":
        return integrations.minecraft_command(fill(action["command"], event))
    if action_type == "streamerbot":
        integrations.streamerbot_action(action["action"], event)
        return f"Streamer.bot: {action['action']}"
    if action_type == "group":
        if event.get("_depth", 0) >= 3:
            raise RuntimeError("Rule groups are nested too deeply.")
        ids = [random.choice(action["rule_ids"])] if action["mode"] == "random" else action["rule_ids"]
        ran = 0
        for rule_id in ids:
            row = db.session.get(ActionRule, rule_id)
            if row:
                _run(serialize(row), dict(event, _depth=event.get("_depth", 0) + 1))
                ran += 1
        return f"Ran {ran} rule" + ("" if ran == 1 else "s")
    raise ValueError(f"Unknown action {action_type}")


def _run(rule: dict, event: dict, announce_errors: bool = True) -> dict:
    try:
        message = execute(rule["action_type"], rule["action"], event)
        result = {"ok": True, "message": message}
    except Exception as error:  # noqa: BLE001 - report every failure to the streamer
        result = {"ok": False, "message": str(error) or error.__class__.__name__}
        logger.warning('Rule "%s" failed: %s', rule["name"], result["message"])
        if announce_errors:
            notify(f'Rule "{rule["name"]}": {result["message"]}', "error")
    result["at"] = time.time()
    _results[rule["id"]] = result
    emit("action_fired", {"id": rule["id"], **result}, to="dashboard")
    return result


def run(event: dict) -> list[int]:
    """Fire every enabled rule this event triggers. Needs an app context."""
    fired = []
    rows = ActionRule.query.filter_by(enabled=True, trigger_type=event.get("type")).all()
    for row in rows:
        rule = serialize(row)
        username = event.get("username") or ""
        cost = rule["trigger"]["cost"]
        if not matches(rule, event) or (cost and economy.balance(username) < cost) or not _cooldown_ok(rule, username):
            continue
        if cost:  # the viewer pays for this rule
            economy.spend(username, cost, 'rule "' + rule["name"][:40] + '"')
            db.session.commit()
        fired.append(rule["id"])
        run_async(_run, rule, dict(event))
    return fired


def run_rule(rule_id: int, event: dict) -> bool:
    """Run one rule's action directly, whatever its trigger (used by the wheel). Needs an app context."""
    row = db.session.get(ActionRule, rule_id)
    if not row:
        return False
    run_async(_run, serialize(row), dict(event))
    return True


# ── Rules that repeat on a clock ─────────────────────────────────────────────

_interval_last: dict[int, float] = {}
_live = threading.Event()


def set_live(value: bool) -> None:
    if value:
        _live.set()
    else:
        _live.clear()


def tick_intervals() -> list[int]:
    """Fire the interval rules that are due. Called every few seconds. Needs an app context."""
    fired = []
    now = time.time()
    rows = ActionRule.query.filter_by(enabled=True, trigger_type="interval").all()
    active = set()
    for row in rows:
        rule = serialize(row)
        active.add(rule["id"])
        last = _interval_last.setdefault(rule["id"], now)  # the first run comes one interval after start
        if rule["trigger"]["only_live"] and not _live.is_set():
            _interval_last[rule["id"]] = now
            continue
        if now - last >= rule["trigger"]["minutes"] * 60:
            _interval_last[rule["id"]] = now
            fired.append(rule["id"])
            run_async(_run, rule, {"type": "interval", "username": "", "nickname": "TikNova", "avatar_url": "", "roles": {}})
    for stale in set(_interval_last) - active:
        del _interval_last[stale]
    return fired


SAMPLE_EVENT = {
    "username": "test_viewer", "nickname": "Test Viewer", "avatar_url": "", "roles": {},
    "gift": "Rose", "count": 5, "diamonds": 1, "diamonds_total": 5, "message": "Hello from TikNova!",
}


def by_hand(kind: str) -> dict:
    """The event of a rule the streamer starts with a button or a key: in their own name, without a viewer, a gift or a message."""
    return {"type": kind, "username": "", "nickname": get_settings().tiktok_username or "You", "avatar_url": "", "roles": {},
            "gift": "", "count": 1, "diamonds": 0, "diamonds_total": 0, "message": ""}


# ── Routes ───────────────────────────────────────────────────────────────────


def _read_rule(data: dict, rule: ActionRule) -> str | None:
    trigger_type = data.get("trigger_type", rule.trigger_type)
    action_type = data.get("action_type", rule.action_type)
    trigger_raw = data.get("trigger") if isinstance(data.get("trigger"), dict) else _load(rule.trigger_config_json)
    action_raw = data.get("action") if isinstance(data.get("action"), dict) else _load(rule.action_config_json)
    if trigger_type not in TRIGGERS or action_type not in ACTIONS:
        return "Choose a trigger and an action."
    trigger = normalize_trigger(trigger_type, trigger_raw)
    action = normalize_action(action_type, action_raw)
    error = validate(trigger_type, trigger, action_type, action)
    if error:
        return error
    rule.trigger_type, rule.action_type = trigger_type, action_type
    rule.trigger_config_json, rule.action_config_json = json.dumps(trigger), json.dumps(action)
    if "name" in data:
        rule.name = str(data["name"]).strip()[:80] or "Unnamed rule"
    if "enabled" in data:
        rule.enabled = bool(data["enabled"])
    if "cooldown_seconds" in data:
        rule.cooldown_seconds = as_int(data["cooldown_seconds"], 0, 0, 86400)
    if "user_cooldown_seconds" in data:
        rule.user_cooldown_seconds = as_int(data["user_cooldown_seconds"], 0, 0, 86400)
    return None


@app.route("/api/actions", methods=["GET", "POST"])
def api_actions():
    if request.method == "POST":
        rule = ActionRule(name="Unnamed rule", enabled=True, cooldown_seconds=0, user_cooldown_seconds=0)
        error = _read_rule(body(), rule)
        if error:
            return fail(error)
        db.session.add(rule)
        db.session.commit()
        return ok(rule=serialize(rule))
    rules = ActionRule.query.order_by(ActionRule.created_at.desc()).all()
    return ok(rules=[serialize(r) for r in rules])


@app.route("/api/actions/<int:rule_id>", methods=["PUT", "DELETE"])
def api_action(rule_id):
    rule = db.session.get(ActionRule, rule_id)
    if not rule:
        return fail("Rule not found.", 404)
    if request.method == "DELETE":
        db.session.delete(rule)
        db.session.commit()
        return ok()
    data = body()
    if set(data) <= {"enabled"}:  # the on/off switch must work even for a rule that needs fixing
        rule.enabled = bool(data.get("enabled"))
    else:
        error = _read_rule(data, rule)
        if error:
            db.session.rollback()
            return fail(error)
    db.session.commit()
    return ok(rule=serialize(rule))


@app.route("/api/actions/<int:rule_id>/run", methods=["POST"])
def api_action_run(rule_id):
    """Run a rule for real, from a button of the dock."""
    rule = db.session.get(ActionRule, rule_id)
    if not rule:
        return fail("Rule not found.", 404)
    result = _run(serialize(rule), by_hand("dock"), announce_errors=False)
    return ok(message=result["message"]) if result["ok"] else fail(result["message"])


@app.route("/api/actions/<int:rule_id>/test", methods=["POST"])
def api_action_test(rule_id):
    rule = db.session.get(ActionRule, rule_id)
    if not rule:
        return fail("Rule not found.", 404)
    result = _run(serialize(rule), {**SAMPLE_EVENT, "type": rule.trigger_type}, announce_errors=False)
    if not result["ok"]:
        return fail(result["message"])
    return ok(message=result["message"])
