"""Actions & Events: "when this happens on TikTok, do that".

A rule has one trigger (what happened, with filters) and one action (what to
do). Filters, the audience and both cooldowns are checked here, in one place.
"""
import json
import os
import random
import threading
import time
from collections import Counter
from urllib.parse import quote

import requests
from flask import request

from . import chatbot, economy, games, gifts, giveaway, goals, i18n, integrations, keys, moderation, obs, paths, timer, titan, tts, wheel
from .core import (ActionRule, GoalConfig, app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, emit_audio, fail, get_settings, logger,
                   notify, ok)
from .state import run_async, session

TRIGGERS = ("gift", "follow", "like", "share", "join", "subscribe", "chat", "emote", "first_activity", "interval")
ACTIONS = ("sound", "overlay", "tts", "chat", "keystroke", "obs_scene", "obs_source", "discord", "webhook", "minecraft", "streamerbot",
           "wheel_spin", "timer_add", "goal", "coins", "group", "titan", "giveaway", "control")
GOAL_MODES = ("add", "subtract", "set")
WEBHOOK_METHODS = ("POST", "GET")
# Looks of an alert. "auto" picks a theme from the gift's name; the rest are the themes of the alerts overlay.
ALERT_STYLES = ("auto", "classic", "rose", "hearts", "tiktok", "gg", "sweets", "perfume", "party", "cash", "paws", "cosmic",
                "roar", "speed", "feathers", "launch", "royal", "ocean", "fire", "music", "sport", "feast", "magic", "bling",
                "spooky", "winter", "nature", "showcase")
AUDIENCES = ("everyone", "followers", "subscribers", "fan_club", "moderators", "top_gifters")
CHAT_MATCHES = ("command", "contains", "exact")
OBS_MODES = ("toggle", "show", "hide", "show_for")
# What "control a game, the timer or the songs" can do. A name is what it is about and what happens to it.
CONTROLS = ("wins_more", "wins_less", "poll_start", "poll_stop", "coinmatch_start", "coinmatch_stop", "pointsdrop_start", "battle_start", "battle_stop",
            "penalty_start", "penalty_stop", "timer_toggle", "timer_start", "timer_pause", "timer_reset", "song_skip")
# The actions that can happen once for every gift of a combo. The others would only cover each other (alerts) or repeat themselves.
PER_GIFT = ("sound", "keystroke", "minecraft", "wheel_spin", "timer_add", "goal", "coins", "control", "group")
PER_GIFT_MOST = 200
# Who does an action (state.run_async). Everything else happens at once, in the one "instant" lane, and so in its order.
LANES = {"keystroke": "keys", "obs_scene": "obs", "obs_source": "obs", "discord": "discord", "webhook": "webhook", "minecraft": "minecraft",
         "streamerbot": "streamerbot"}
NEEDS_ADDRESS = "This rule needs its web address again: open it and type it in."      # a setup file leaves the address of a webhook out

_lock = threading.Lock()
_last_fired: dict[int, float] = {}
_user_last: dict[tuple[int, str], float] = {}
_results: dict[int, dict] = {}
_numbering = threading.Lock()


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
        "fan_level": as_int(raw.get("fan_level"), 1, 1, 1000),  # for "fan_club": from which level
        "min_level": as_int(raw.get("min_level"), 0, 0, 999),   # viewer level needed, 0 = any
        "cost": as_int(raw.get("cost"), 0, 0, 1_000_000_000),   # coins the viewer pays for the rule to run
    }
    if trigger_type == "gift":
        config["gift_name"] = str(raw.get("gift_name") or legacy).strip()[:60]
        config["min_coins"] = as_int(raw.get("min_coins"), 0, 0, 10_000_000)
        config["per_gift"] = raw.get("per_gift") is True        # once for every gift of a combo, not once for the combo
        config["per_gift_most"] = as_int(raw.get("per_gift_most"), 20, 1, PER_GIFT_MOST)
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
    if action_type == "control":
        return {"do": raw.get("do") if raw.get("do") in CONTROLS else "wins_more"}
    if action_type == "minecraft":
        return {"command": str(raw.get("command") or legacy)[:1500]}
    if action_type == "streamerbot":
        return {"action": str(raw.get("action") or legacy).strip()[:200]}
    if action_type == "group":
        ids = raw.get("rule_ids") if isinstance(raw.get("rule_ids"), list) else []
        return {"rule_ids": [as_int(i, 0, 0) for i in ids if as_int(i, 0, 0)][:30], "mode": "random" if raw.get("mode") == "random" else "all"}
    return {}


class NotToday(RuntimeError):
    """The rule did nothing this time, on purpose. A viewer who paid gets the coins back, and the streamer need not hear of it."""


class MissingFile(RuntimeError):
    """A sound or a picture that is gone. It is gone the next time as well, so the streamer is told once and not at every like.
    ``shown``: the text of the alert was on the stream all the same, so a viewer who paid for it got something."""

    def __init__(self, problem: str, shown: bool = False):
        super().__init__(problem)
        self.shown = shown


def gone(action: dict) -> list[tuple[str, str]]:
    """The files of an action that are not there, each with what to tell the streamer: they were deleted, or never came along with a setup file."""
    return [(action[key], problem) for key, folder, problem in (("sound_file", paths.SOUNDS_DIR, "That sound file no longer exists."),
                                                                ("media_file", paths.MEDIA_DIR, "That picture or clip no longer exists."))
            if action.get(key) and not (paths.safe_join(folder, action[key]) and os.path.isfile(os.path.join(folder, action[key])))]


def missing(action: dict) -> str | None:
    """Why an action cannot play its sound or show its picture."""
    return next((problem for _name, problem in gone(action)), None)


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
        if missing(action):
            return missing(action)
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


def _audience_ok(who: str, roles: dict, username: str = "", top_n: int = 3, fan_level: int = 1) -> bool:
    if who == "top_gifters":
        return username in {row["username"] for row in session.top("gifters", top_n)}
    if who == "everyone" or roles.get("moderator"):
        return True
    if who == "moderators":
        return False
    if who == "subscribers":
        return bool(roles.get("subscriber"))
    if who == "fan_club":
        return as_int(roles.get("fan_level")) >= fan_level
    return bool(roles.get("follower") or roles.get("subscriber"))


def matches(rule: dict, event: dict) -> bool:
    """Does this event satisfy the rule's trigger and filters? (No cooldowns.)"""
    if rule["trigger_type"] != event.get("type"):
        return False
    trigger = rule["trigger"]
    if trigger["user"] and trigger["user"].lower() != (event.get("username") or "").lower():
        return False
    if not _audience_ok(trigger["who"], event.get("roles") or {}, event.get("username") or "", trigger["top_n"], trigger["fan_level"]):
        return False
    if trigger["min_level"] > 1:
        from .core import Viewer
        row = Viewer.query.filter_by(username=event.get("username") or "").first()
        if economy.level_for((row.total_earned or 0) if row else 0) < trigger["min_level"]:
            return False
    kind = rule["trigger_type"]
    if kind == "gift":
        if trigger["gift_name"] and gifts.key(trigger["gift_name"]) != gifts.key(event.get("gift")):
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
        return not (rule["user_cooldown_seconds"] and now - _user_last.get((rule["id"], username), 0) < rule["user_cooldown_seconds"])


def _start_cooldown(rule: dict, username: str) -> None:
    now = time.time()
    with _lock:
        _last_fired[rule["id"]] = now
        _user_last[(rule["id"], username)] = now
        if len(_user_last) > 20000:  # forget the oldest half
            for old_key in sorted(_user_last, key=_user_last.get)[:10000]:
                del _user_last[old_key]


def forget() -> None:
    """Other rules have taken the place of the old ones, under the same numbers: when those ran and how it went says nothing any more."""
    with _lock:
        for memory in (_last_fired, _user_last, _results, _interval_last):
            memory.clear()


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


def _control(what: str, times: int) -> str:
    """Run a small game, the timer or the songs by a rule, so by a hotkey, a chat command or a gift as well."""
    about, do = what.split("_")
    if about == "wins":
        return f"Wins: {games.wingoal_action('add', {'amount': times if do == 'more' else -times})['wins']}"
    if about == "song":
        from . import music                           # only needed here
        if music.playing() is None:
            raise RuntimeError("No song is playing.")
        music.control("skip")
        return "Song skipped"
    if about == "timer":
        if do == "toggle":
            do = "pause" if timer.state()["running"] else "start"
        {"start": timer.start, "pause": timer.pause, "reset": timer.reset}[do]()
        return {"start": "Timer started", "pause": "Timer paused", "reset": "Timer reset"}[do]
    if not games.start_or_stop(about, do):            # starting a game that runs would throw away its bids and votes
        raise RuntimeError("That game is already running." if do == "start" else "That game is not running.")
    return "Game started" if do == "start" else "Game ended"


def execute(action_type: str, action: dict, event: dict, times: int = 1) -> str:
    """Carry out one action, ``times`` times over for the actions in PER_GIFT. Returns a short description; raises on failure."""
    often = f" (× {times})" if times > 1 else ""
    problem = missing(action)
    if action_type == "sound":
        if problem:
            raise MissingFile(problem)
        emit_audio("play_sound", {"url": "/user/sounds/" + quote(action["sound_file"]), "volume": action["volume"] / 100, "times": times})
        return f"Played {action['sound_file']}{often}"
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
            "template": action["text"],                       # the page fills it again while a small card or a joined show counts up
            "usual": usual_text(action["text"]),
            "message": event.get("message") or "",
            "message_id": event.get("id") or 0,               # a chat message can be taken off the stream
            "volume": action["volume"] / 100,                 # of a clip
            "media_url": "/user/media/" + quote(action["media_file"]) if action["media_file"] and not missing({"media_file": action["media_file"]}) else "",
            "duration_ms": action["duration"] * 1000,
            "username": event.get("username") or "",
            "nickname": event.get("nickname") or event.get("username") or "",
            "avatar_url": event.get("avatar_url") or "",
        })
        if action["sound_file"] and not missing({"sound_file": action["sound_file"]}):
            emit_audio("play_sound", {"url": "/user/sounds/" + quote(action["sound_file"]), "volume": action["volume"] / 100})
        if problem:                       # the text was shown all the same, but the streamer has to know
            raise MissingFile(problem, shown=bool(action["text"] or (action["media_file"] and not missing({"media_file": action["media_file"]}))))
        return "Alert shown"
    if action_type == "tts":
        with moderation.about(event):                 # so it goes when the chat message or the viewer has to go from the stream
            speech = tts.speak_checked(fill(action["text"], tts.fit_to_say(event)), action["voice"] or None)
        if speech is None:
            if event.get("bought"):
                raise NotToday("Not spoken: a filtered word is in it.")
            return "Not spoken: a filtered word is in it."
        said = (speech.result() if hasattr(speech, "result") else speech) if event.get("bought") else True
        if isinstance(said, str):
            raise NotToday("The speech was stopped before it was read.")
        if not said:
            raise RuntimeError("The speech could not be made.")
        return "Speech queued"
    if action_type == "keystroke":
        for _ in range(times):
            keys.press(action["keys"], action["hold_ms"])
        return f"Pressed {action['keys']}{often}"
    if action_type == "obs_scene":
        obs.set_scene(action["scene"])
        return f"Scene: {action['scene']}"
    if action_type == "obs_source":
        visible = obs.source_visibility(action["source"], action["mode"], action["seconds"])
        return f"{action['source']} {'shown' if visible else 'hidden'}"
    if action_type == "discord":
        if event.get("bought"):                       # this lane may wait, and whoever paid gets the coins back if Discord refuses
            integrations.send_discord(fill(action["message"], event))
            return "Discord message sent"
        integrations.discord_later(fill(action["message"], event))
        return "Discord message on its way"
    if action_type == "webhook":
        if not action["url"]:
            raise RuntimeError(NEEDS_ADDRESS)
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
        share, rest = divmod(event.get("paid") or 0, times)      # the price was paid once: every spin carries its part, for the case that it is never spun
        for turn in range(times):
            wheel.spin(event.get("nickname") or event.get("username"), event.get("username"), share + (turn < rest))
        return f"Wheel spin queued{often}"
    if action_type == "titan":
        return titan.trick(action["do"], event)
    if action_type == "giveaway":
        return giveaway.by_rule(action["do"])
    if action_type == "control":
        return _control(action["do"], times)
    if action_type == "timer_add":
        timer.add(action["seconds"] * times)
        return f"Timer {action['seconds'] * times:+d}s"
    if action_type == "chat":
        with moderation.about(event):
            chatbot.say(fill(action["text"], event))
        return "Bot message sent"
    if action_type == "goal":
        goal = goals.change(action["goal_id"], action["mode"], action["amount"] * (1 if action["mode"] == "set" else times))
        if goal is None:
            raise RuntimeError("That goal no longer exists.")
        return f"{goal['name']}: {goal['current_value']}"
    if action_type == "coins":
        username = event.get("username") or ""
        if not username:
            raise RuntimeError("There is no viewer to give coins to.")
        amount = action["amount"] * times
        if amount > 0:
            economy.earn(username, amount, "rule", event.get("nickname"), counts_for_level=False)
        else:
            economy.take(username, -amount, "rule")
        db.session.commit()
        return f"{amount:+d} coins for {event.get('nickname') or username}"
    if action_type == "minecraft":
        answer = ""
        for _ in range(times):
            answer = integrations.minecraft_command(fill(action["command"], integrations.for_console(event)))
        return answer + often
    if action_type == "streamerbot":
        integrations.streamerbot_action(action["action"], event)
        return f"Streamer.bot: {action['action']}"
    raise ValueError(f"Unknown action {action_type}")


# A rule at work is a chain of steps. Each step belongs to a lane of workers (state.run_async), and the next one starts when
# the one before is done, wherever that runs. So the steps of one rule keep their order, and a key that is held for five
# seconds or a web page that does not answer holds up nothing but itself. The functions below are generators: they yield
# the lane they want to go on in, and return the result.


def _lane(rule: dict, event: dict) -> str:
    if rule["action_type"] == "tts" and event.get("bought"):
        return "paid_speech"                          # waits until there is something to hear, because otherwise the coins go back
    if rule["action_type"] == "control" and rule["action"]["do"] == "song_skip":
        return "songs"                                # may have to talk to the Spotify app
    return LANES.get(rule["action_type"], "instant")


def _repeats(rule: dict, event: dict) -> int:
    """How often a rule runs for this event: once, or once for every gift of a combo if the streamer chose that."""
    trigger = rule["trigger"]
    if rule["trigger_type"] != "gift" or event.get("type") != "gift" or not trigger.get("per_gift"):
        return 1
    return max(1, min(event.get("count", 1), trigger["per_gift_most"]))


def _steps(rule: dict, event: dict, times: int, announce_errors: bool = True):
    """What one rule does. Its result goes into the rule list; a failure is shown to the streamer."""
    times = times if rule["action_type"] in PER_GIFT else 1
    yield _lane(rule, event)
    again = False                                     # a missing file was reported the last time already
    try:
        if rule["action_type"] == "group":
            result = yield from _group_steps(rule, event, times, announce_errors)
        else:
            result = {"ok": True, "message": execute(rule["action_type"], rule["action"], event, times)}
    except Exception as error:  # noqa: BLE001 - report every failure to the streamer
        db.session.rollback()
        result = {"ok": False, "message": str(error) or error.__class__.__name__}
        if isinstance(error, NotToday):
            result["told"] = True
        if isinstance(error, MissingFile):
            result["shown"] = error.shown
            again = _results.get(rule["id"], {}).get("message") == result["message"]
    told = result.pop("told", False)
    if not result["ok"] and not again:
        logger.warning('Rule "%s" failed: %s', rule["name"], result["message"])
        if announce_errors and not told:
            notify(f'Rule "{rule["name"]}": {result["message"]}', "error")
    result["at"] = time.time()
    _results[rule["id"]] = result
    emit("action_fired", {"id": rule["id"], **result}, to="dashboard")
    return result


def _group_steps(rule: dict, event: dict, times: int, announce_errors: bool):
    """The rules of a group, one after another. Only if none of them worked, the group failed."""
    if event.get("_depth", 0) >= 3:
        raise RuntimeError("Rule groups are nested too deeply.")
    members = [serialize(row) for row in (db.session.get(ActionRule, rule_id) for rule_id in rule["action"]["rule_ids"]) if row]
    if not members:
        raise RuntimeError("The rules of this group no longer exist.")
    plan = [(member, times) for member in members]
    if rule["action"]["mode"] == "random":            # every gift of a combo draws anew
        drawn = Counter(random.randrange(len(members)) for _ in range(times))
        plan = [(members[index], count) for index, count in drawn.items()]
    worked, problem, paid = 0, "", event.get("paid") or 0
    for member, count in plan:
        share = paid if member["action_type"] in ("wheel_spin", "group") else 0      # the price was paid once, so one spin carries it
        paid -= share
        result = yield from _steps(member, dict(event, _depth=event.get("_depth", 0) + 1, paid=share), count, announce_errors)
        worked += result["ok"] or result.get("shown", False)
        problem = problem or ("" if result["ok"] else result["message"])
    if not worked:                                    # each of them has told the streamer already
        return {"ok": False, "message": problem, "told": True}
    return {"ok": True, "message": f"Ran {worked} rule" + ("" if worked == 1 else "s") if worked == len(plan) else f"Ran {worked} of {len(plan)} rules"}


def _paid_steps(rule: dict, event: dict, price: int):
    """A rule a viewer may have paid for: if it could not do anything, the coins go back."""
    result = yield from _steps(rule, event, _repeats(rule, event))
    if price and not (result["ok"] or result.get("shown")):
        yield "instant"
        economy.earn(event["username"], price, 'back: rule "' + rule["name"][:40] + '"', event.get("nickname"), counts_for_level=False)
        db.session.commit()
    return result


class _Job:
    """A chain of steps on its way through the lanes."""

    def __init__(self, steps):
        self._steps, self.lane = steps, next(steps)

    def __call__(self) -> None:
        here = self.lane
        while self.lane == here:
            self.lane = next(self._steps, None)
        if self.lane:
            run_async(self)


def _start(rule: dict, event: dict, price: int = 0) -> None:
    """Run a rule in the background. What it says belongs to this moment: "Stop all speech" also stops what is still on its way."""
    run_async(_Job(_paid_steps(rule, {**moderation.moment(), **event}, price)))


def _run(rule: dict, event: dict) -> dict:
    """Run a rule here and now and return its result, for a button that shows it."""
    steps = _steps(rule, event, _repeats(rule, event), announce_errors=False)
    while True:
        try:
            next(steps)
        except StopIteration as done:
            return done.value


def run(event: dict) -> list[int]:
    """Fire every enabled rule this event triggers. Needs an app context."""
    fired = []
    rows = ActionRule.query.filter_by(enabled=True, trigger_type=event.get("type")).all()
    for rule in [serialize(row) for row in rows]:
        username = event.get("username") or ""
        price = rule["trigger"]["cost"]
        if not matches(rule, event) or not _cooldown_ok(rule, username):
            continue
        if price:  # the viewer pays for this rule, once for a whole combo
            if not economy.spend(username, price, 'rule "' + rule["name"][:40] + '"'):
                continue
            db.session.commit()
        _start_cooldown(rule, username)
        fired.append(rule["id"])
        _start(rule, dict(event, paid=price, bought=bool(price)), price)      # paid: what the wheel gives back; bought: for every rule of a group
    return fired


def run_rule(rule_id: int, event: dict) -> bool:
    """Run one rule's action directly, whatever its trigger (used by the wheel). Needs an app context."""
    row = db.session.get(ActionRule, rule_id)
    if not row:
        return False
    _start(serialize(row), dict(event))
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
            _start(rule, {"type": "interval", "username": "", "nickname": "TikNova", "avatar_url": "", "roles": {}})
    for stale in set(_interval_last) - active:
        _interval_last.pop(stale, None)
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


def _forget_links(rule_id: int) -> None:
    """Take a deleted rule out of everything that would still run it. Needs an app context."""
    from . import hotkeys                             # it imports this module
    with _lock:
        for memory in (_last_fired, _results, _interval_last):
            memory.pop(rule_id, None)
        for key in [key for key in _user_last if key[0] == rule_id]:
            del _user_last[key]
    for row in ActionRule.query.filter_by(action_type="group").all():
        action = normalize_action("group", _load(row.action_config_json))
        if rule_id in action["rule_ids"]:
            action["rule_ids"] = [other for other in action["rule_ids"] if other != rule_id]
            row.action_config_json = json.dumps(action)
    GoalConfig.query.filter_by(on_reach_rule=rule_id).update({"on_reach_rule": None})
    db.session.commit()
    hotkeys.drop_rule(rule_id)
    wheel.drop_rule(rule_id)
    timer.drop_rule(rule_id)
    if cfg_get("giveaway").get("rule_id") == rule_id:
        cfg_update("giveaway", {"rule_id": 0})


def _linked() -> list[int]:
    """The numbers of the rules that something runs, whether they exist or not: older versions left them there when a rule was deleted."""
    from . import hotkeys                             # it imports this module
    numbers = [item.get("rule_id") for item in hotkeys.entries() + (cfg_get("wheel").get("segments") or [])]
    numbers += [cfg_get("timer").get("on_end_rule"), cfg_get("giveaway").get("rule_id")] + [number for (number,) in db.session.query(GoalConfig.on_reach_rule)]
    for (action,) in db.session.query(ActionRule.action_config_json).filter_by(action_type="group"):
        numbers += normalize_action("group", _load(action))["rule_ids"]
    return [as_int(number, 0, 0) for number in numbers]


def newest() -> int:
    """The highest number a rule has or had."""
    return max(db.session.query(db.func.max(ActionRule.id)).scalar() or 0, as_int(cfg_get("rules").get("newest"), 0, 0), *_linked())


def _new_id() -> int:
    """The number of a new rule. A number is never given out twice, because a Stream Deck button keeps the number of its rule."""
    with _numbering:
        number = newest() + 1
        cfg_set("rules", {"newest": number})
    return number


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
        rule.id = _new_id()
        db.session.add(rule)
        db.session.commit()
        return ok(rule=serialize(rule))
    rules = ActionRule.query.order_by(ActionRule.created_at.desc(), ActionRule.id.desc()).all()
    return ok(rules=[serialize(r) for r in rules])


# "Create a starter pack": the rules every stream begins with.
STARTER = (
    {"name": "New follower alert", "trigger_type": "follow", "action_type": "overlay", "action": {"text": "{user} just followed!", "duration": 5}, "user_cooldown_seconds": 3600},
    {"name": "Gift alert", "trigger_type": "gift", "action_type": "overlay", "action": {"text": "{user} sent {count}x {gift}!", "duration": 5}},
    {"name": "Thank big gifters out loud", "trigger_type": "gift", "trigger": {"min_coins": 100}, "action_type": "tts", "action": {"text": "Thank you {user} for the {gift}!"}},
    {"name": "Share alert", "trigger_type": "share", "action_type": "overlay", "action": {"text": "{user} shared the stream!", "duration": 4}, "user_cooldown_seconds": 600},
    {"name": "100 likes alert", "trigger_type": "like", "trigger": {"min_likes": 100}, "action_type": "overlay", "action": {"text": "{user} sent 100 likes!", "duration": 4}},
)


# The usual text of a gift rule in the languages of version 2.2.6, as it stands in the rules people made with it. A small gift card
# does not repeat what stands on it already (templates/overlays/alerts.html), so it has to know these sentences.
_USUAL_BEFORE = frozenset((
    "{user} odesláno {count}x {gift}!", "{user} hat {count}x {gift} gesendet!", "Το {user} εστάλη {count}x {gift}!", "¡{user} envió {count}x {gift}!",
    "{user} envoyé {count}x {gift} !", "{user} ने {count}x {gift} भेजा!", "{user} elküldve: {count}x {gift}!", "{user} dikirim {count}x {gift}!",
    "{user} inviato {count}x {gift}!", "{user} が {count}x {gift} を送信しました!", "{user}가 {count}x {gift}을(를) 보냈습니다!", "{user} menghantar {count}x {gift}!",
    "{user} heeft {count}x {gift} verzonden!", "{user} wysłało {count}x {gift}!", "{user} enviou {count}x {gift}!", "{user} trimis {count}x {gift}!",
    "{user} отправил {count}x {gift}!", "{user} skickade {count}x {gift}!", "{user} ส่งแล้ว {count}x {gift}!", "Nagpadala si {user} ng {count}x {gift}!",
    "{user}, {count}x {gift} gönderdi!", "{user} надіслано {count}x {gift}!", "{user} đã gửi {count}x {gift}!", "{user} 已发送 {count}x {gift}！",
    "{user} 已發送 {count}x {gift}！",
))


def usual_text(text: str) -> bool:
    usual = STARTER[1]["action"]["text"]
    return text in (usual, i18n.t(usual), i18n.said(usual)) or text in _USUAL_BEFORE


@app.route("/api/actions/starter", methods=["POST"])
def api_actions_starter():
    """The names of the rules are for the streamer, their texts for the viewers."""
    for wanted in STARTER:
        rule = ActionRule(enabled=True, cooldown_seconds=0, user_cooldown_seconds=0)
        error = _read_rule({"trigger": {}, **wanted, "name": i18n.t(wanted["name"]), "action": {**wanted["action"], "text": i18n.said(wanted["action"]["text"])}}, rule)
        if error:
            return fail(error)
        rule.id = _new_id()
        db.session.add(rule)
        db.session.commit()
    return ok()


@app.route("/api/actions/<int:rule_id>", methods=["PUT", "DELETE"])
def api_action(rule_id):
    rule = db.session.get(ActionRule, rule_id)
    if not rule:
        return fail("Rule not found.", 404)
    if request.method == "DELETE":
        db.session.delete(rule)
        db.session.commit()
        _forget_links(rule_id)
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
    result = _run(serialize(rule), by_hand("dock"))
    return ok(message=result["message"]) if result["ok"] else fail(result["message"])


@app.route("/api/actions/<int:rule_id>/test", methods=["POST"])
def api_action_test(rule_id):
    rule = db.session.get(ActionRule, rule_id)
    if not rule:
        return fail("Rule not found.", 404)
    economy.note_test(SAMPLE_EVENT["username"])
    result = _run(serialize(rule), {**SAMPLE_EVENT, "type": rule.trigger_type})
    if not result["ok"]:
        return fail(result["message"])
    return ok(message=result["message"])
