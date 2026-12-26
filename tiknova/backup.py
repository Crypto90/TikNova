"""A whole setup (rules, commands, goals, wheel, timer, games …) as one record: kept inside the app as a profile, or
written to a file as a backup or a preset for somebody else.

In a record every rule and every goal carries its number, so whatever points to one (rule groups, the wheel, hotkeys,
the timer, goals, the giveaway, links on a Stream Deck) still does after loading. Every feature is in it, also one the
streamer never changed ({}), so loading brings the whole setup back. Records from before that have no ``layout``; they
are loaded the way they always were: rules are counted from one, and what is not in the record stays as it is.

It never contains secrets: no login, no Discord webhook, no OBS password, no stream token. A file holds
less than a profile: the addresses of webhooks, Minecraft and Streamer.bot stay out of it, and what somebody
else's rules would do outside TikNova is shown to the streamer before it comes in.
"""
import json
import math
import time
from datetime import timedelta

from flask import Response, request

from . import actions, arcade, chatbot, economy, gamedetect, games, gifts, giveaway, goals, hotkeys, integrations, pages, songs, timer, translate, tts, wheel, widgets, worldclock
from .core import (VERSION, ActionRule, ChatCommand, EconomyConfig, GoalConfig, Settings, app, as_int, body, cfg_get, cfg_set, cfg_together, cfg_update, db,
                   emit, fail, logger, now, ok)
from .state import session

FORMAT, LAYOUT = "tiknova-backup", 2
PROFILES_MOST = 30
_HIGHEST = 1_000_000_000            # the highest number a rule or a goal may bring along
# What a rule does outside TikNova, and the setting that says what exactly. In a file from somebody else the streamer sees these first.
REACHES = {"keystroke": "keys", "webhook": "url", "minecraft": "command", "streamerbot": "action", "obs_scene": "scene", "obs_source": "source", "discord": "message"}
_ANY = "*"                          # in an example: whatever the key is
_CLOCK = ("live", "still")          # where a clock stands that waits while TikTok is away (standstill.py)
_NOW = {                            # how a game stands is not part of a setup
    "battle": ("running", "left", "right", "winner"), "coinmatch": ("running", "ends_at", "bids", "winner", *_CLOCK), "wingoal": ("wins",),
    "pointsdrop": ("running", "ends_at", "left", "winners", *_CLOCK), "penalty": ("running", "scores", "keeper", "goals", "saves"),
    "poll": ("running", "ends_at", "votes", "winner", *_CLOCK),
}
_NOT_IN_FILES = ("minecraft", "streamerbot")      # addresses on this computer or in this home: they are no use elsewhere, and the saved password goes to them
_ONLY_IN_FILES = ("ignored", "quiz_left_out", "guess_left_out", "gift_presets")      # who is ignored, which questions were taken out and which gift presets the streamer has made does not depend on the setup of the evening, so switching profiles leaves it alone
_ONLY_TRUSTED = {"discord": ("live_alert", "live_message"), "game": ("manual_name", "manual_image")}


class SetupError(ValueError):
    """Why a record cannot be loaded, in words for the streamer."""


def _features() -> dict[str, tuple[dict, tuple]]:
    """Every feature that belongs to a setup: an example of what is stored for it (it says which settings there are and what
    kind of value each one is) and the settings that stay out, because they are secret or say how things stand right now."""
    segment = {"label": "", "color": "", "weight": 1.0, "rule_id": 0, "coins": 0}
    preset = {"name": "", "taps": 0, **dict.fromkeys(gifts.STEPS, "")}
    return {
        "tts": ({**tts.DEFAULTS, "rate": -50, "pitch": -50, "filter_words": [""]}, ()),
        "tts_users": ({_ANY: {"voice": "", "blocked": False}}, ()),
        "ignored": ({_ANY: ""}, ()),
        "overlay_options": ({}, ()),                             # pages.py knows them, see _tidy
        "translation": ({**translate.DEFAULTS, "voices": {_ANY: ""}}, ()),
        "songs": ({**songs.DEFAULTS, "blocked_words": [""], "blocked_viewers": [""], "blocked_songs": [{"video_id": "", "title": ""}]}, ()),
        "wheel": ({**wheel.DEFAULTS, "segments": [segment]}, ()),
        "timer": ({**timer.DEFAULTS, "gift_times": [{"gift": "", "seconds": -86400}]}, ("running", "ends_at", "remaining", "missed_end")),
        "hotkeys": ({"list": [{"keys": "", "rule_id": 0}]}, ()),
        "socials": ({**widgets.SOCIAL_DEFAULTS, "items": [{"platform": "", "handle": ""}]}, ()),
        "game": ({**gamedetect.DEFAULTS, "not_games": [""]}, ()),
        "economy": (economy.EXTRA_DEFAULTS, ()),
        "giveaway": (giveaway.DEFAULTS, ()),
        "giveaway_presets": ({"saved": {_ANY: giveaway.DEFAULTS}}, ()),
        "gift_presets": ({"own": [{**preset, "id": ""}], "before": {_ANY: preset}}, ()),
        "quiz_own": ({"text": ""}, ()),
        "quiz_left_out": ({"marks": [""]}, ()),
        "guess_left_out": ({"marks": [""]}, ()),
        "worldclock": ({**worldclock.DEFAULTS, "places": [{"zone": "", "country": "", "main": False}]}, ()),
        "chatbot": (chatbot.DEFAULTS, ("seeded",)),
        "discord": (integrations.DISCORD_DEFAULTS, ("webhook_url",)),
        "minecraft": (integrations.MINECRAFT_DEFAULTS, ("password",)),
        "streamerbot": (integrations.STREAMERBOT_DEFAULTS, ()),
        **{"game_" + game: ({**defaults, **({"options": [""]} if "options" in defaults else {})}, _NOW.get(game, ())) for game, defaults in games.DEFAULTS.items()},
        **{key: ({**defaults, "music_scale": 0}, ()) for key, (_name, defaults, *_rest) in arcade._GAMES.items()},      # the mark of arcade.config: without it a loaded volume would be turned down once more
    }


# ── Writing a record ─────────────────────────────────────────────────────────

def build(shared: bool = False) -> dict:
    """The setup as it is now. ``shared``: for a file, which may end up with anybody."""
    data = {"format": FORMAT, "layout": LAYOUT, "version": VERSION, "created": time.strftime("%Y-%m-%d %H:%M:%S"), "stream": session.began, "settings": {}}
    for key, (_example, out) in _features().items():
        if key not in (_NOT_IN_FILES if shared else _ONLY_IN_FILES):
            data["settings"][key] = {k: v for k, v in cfg_get(key).items() if k not in out}
    data["rules"] = [{k: v for k, v in actions.serialize(r).items() if k != "last"} for r in ActionRule.query.order_by(ActionRule.id).all()]
    if shared:
        for rule in data["rules"]:
            if rule["action_type"] == "webhook":
                rule["action"]["url"] = ""                      # whoever knows such an address can use it
    data["commands"] = [{"command": c.command, "response_template": c.response_template, "cooldown_seconds": c.cooldown_seconds or 0,
                         "coin_cost": c.coin_cost or 0, "speak": bool(c.speak), "enabled": bool(c.enabled)} for c in ChatCommand.query.order_by(ChatCommand.id).all()]
    data["goals"] = [{**goals.serialize(g), "base_target": g.base_target or g.target_value or 1} for g in GoalConfig.query.order_by(GoalConfig.id).all()]
    coins = EconomyConfig.query.first()
    if coins:
        data["economy"] = {"currency_name": coins.currency_name, "coins_per_minute": coins.coins_per_minute, "coins_per_gift_diamond": coins.coins_per_gift_diamond}
    look = Settings.query.first()
    if look:
        data["now_playing"] = {"style": look.game_overlay_style, "prefix": look.game_overlay_prefix, "autohide": look.game_overlay_autohide is not False}
    return data


# ── Reading a record ─────────────────────────────────────────────────────────
# Everything is read and tidied before anything is changed. A file may have been written by hand, by an older version or by
# somebody with bad intentions, so nothing is taken over unseen: one number in place of a word once switched off every "!" command.

def _fit(value, example):
    """``value`` if it is of the kind the example shows, without the parts that are not; otherwise None. A number below
    zero in an example is the lowest one allowed, all others start at zero."""
    if isinstance(example, bool):
        return value if isinstance(value, bool) else None
    if isinstance(example, float):              # a chance of the wheel may be 0.5
        try:
            return max(0.0, min(float(value), 2e9)) if math.isfinite(float(value)) else None
        except (TypeError, ValueError, OverflowError):
            return None
    if isinstance(example, int):
        number = as_int(value, None)
        return None if number is None else max(min(0, int(example)), min(number, 2_000_000_000))
    if isinstance(example, str):
        return value if isinstance(value, str) else None
    if isinstance(example, list) and isinstance(value, list):
        kind = example[0]
        if not isinstance(kind, dict):
            return [item for item in value if item and _fit(item, kind) is not None]
        entries = [{**{key: type(like)() for key, like in kind.items()}, **_fit(item, kind)} for item in value if isinstance(item, dict)]
        return [entry for entry in entries if entry[next(iter(kind))]]          # without its first part (a label, a gift, keys) an entry says nothing
    if isinstance(example, dict) and isinstance(value, dict):
        fitted = {key: _fit(part, example.get(key, example.get(_ANY))) for key, part in value.items()}
        return {key: part for key, part in fitted.items() if part is not None}
    return None


def _is_hotkey(text: str) -> bool:
    try:
        return bool(hotkeys.to_pynput(text))
    except ValueError:
        return False


def _tidy(key: str, stored, example: dict) -> dict:
    """The settings of one feature from a record, as the feature itself would have stored them."""
    if key == "overlay_options":
        value = {name: pages._options(pages._BY_ID[name], options) for name, options in stored.items() if name in pages._BY_ID}
        return {name: options for name, options in value.items() if options}
    value = _fit(stored, example) or {}
    if key == "songs":
        value.update({name: value[name][:50] for name in ("look_next", "look_answers") if name in value})
    if key == "wheel" and "segments" in value:
        value["segments"] = wheel._clean_segments(value["segments"])
        if len(value["segments"]) < 2:
            del value["segments"]
    elif key == "hotkeys":
        value["list"] = [item for item in value.get("list", []) if _is_hotkey(item["keys"])][:40]
    elif key == "socials" and "items" in value:
        value["items"] = [item for item in value["items"] if item["platform"] in widgets.PLATFORMS]
    elif key in ("songs", "game_pointsdrop") and not (value.get("command", "!sr").startswith("!") and value.get("command", "!sr").strip("! ")):
        del value["command"]
    elif key == "worldclock" and "places" in value:
        value["places"] = worldclock.clean_places(value["places"])
    elif key == "giveaway":
        value = giveaway._changes(value, giveaway.DEFAULTS)
    elif key == "giveaway_presets":
        value = {"saved": {name[:60]: giveaway._changes(preset, giveaway.DEFAULTS) for name, preset in value.get("saved", {}).items()}}
    elif key == "gift_presets":
        value = gifts.clean_presets(value)
    return value


def _entries(raw, understand) -> tuple[list[dict], int, bool]:
    """One list of the record: its entries, how many could not be understood, and whether they came with their numbers."""
    items = [(item, understand(item) if isinstance(item, dict) else None) for item in (raw if isinstance(raw, list) else [])]
    kept = [(item, entry) for item, entry in items if entry]
    numbered, taken = any(as_int(item.get("id"), 0) > 0 for item, _entry in kept), set()
    for position, (item, entry) in enumerate(kept, 1):
        number = as_int(item.get("id"), 0) if numbered else position
        entry["number"] = number if 0 < number <= _HIGHEST and number not in taken else 0
        taken.add(entry["number"])
    for entry in (entry for _item, entry in kept if not entry["number"]):
        entry["number"] = max(taken) + 1
        taken.add(entry["number"])
    return [entry for _item, entry in kept], len(items) - len(kept), numbered


def _dict(value) -> dict:
    return value if isinstance(value, dict) else {}


def _rule(item: dict) -> dict | None:
    trigger, action = item.get("trigger_type"), item.get("action_type")
    if trigger not in actions.TRIGGERS or action not in actions.ACTIONS:
        return None
    return {"name": str(item.get("name") or "Imported rule")[:80], "enabled": bool(item.get("enabled", True)), "trigger_type": trigger, "action_type": action,
            "trigger": actions.normalize_trigger(trigger, _dict(item.get("trigger"))), "action": actions.normalize_action(action, _dict(item.get("action"))),
            "cooldown_seconds": as_int(item.get("cooldown_seconds"), 0, 0, 86400), "user_cooldown_seconds": as_int(item.get("user_cooldown_seconds"), 0, 0, 86400)}


def _command(item: dict) -> dict | None:
    name = str(item.get("command") or "").strip().lstrip("!").lower()[:30]
    if not name or not item.get("response_template"):
        return None
    return {"command": name, "response_template": str(item["response_template"])[:400], "cooldown_seconds": as_int(item.get("cooldown_seconds"), 0, 0, 86400),
            "coin_cost": as_int(item.get("coin_cost"), 0, 0, 1_000_000_000), "speak": bool(item.get("speak")), "enabled": bool(item.get("enabled", True))}


def _goal(item: dict) -> dict | None:
    if item.get("goal_type") not in goals.TYPES:
        return None
    target = as_int(item.get("target_value"), 100, 1, 2_000_000_000)
    return {"name": str(item.get("name") or "Goal")[:80], "goal_type": item["goal_type"], "target_value": target,
            "base_target": as_int(item.get("base_target"), target, 1, target), "current_value": as_int(item.get("current_value"), 0, 0, 2_000_000_000),
            "active": bool(item.get("active", True)), "overlay_style_json": item.get("style") if item.get("style") in goals.STYLES else goals.STYLES[0],
            "on_complete": item.get("on_complete") if item.get("on_complete") in goals.ON_COMPLETE else "stay",
            "on_reach_rule": as_int(item.get("rule_id"), 0, 0), "hide_done": bool(item.get("hide_done")),
            "each_stream": bool(item.get("each_stream"))}


def read(data) -> dict:
    """Everything in a record, checked and tidied. Touches nothing."""
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise SetupError("This is not a TikNova backup file.")
    setup = {"complete": as_int(data.get("layout"), 1) >= 2, "settings": {}, "coins": None, "look": None, "this_stream": data.get("stream") == session.began}
    setup["rules"], odd_rules, setup["numbered"] = _entries(data.get("rules"), _rule)
    setup["commands"], odd_commands, _ = _entries(data.get("commands"), _command)
    setup["goals"], odd_goals, _ = _entries(data.get("goals"), _goal)
    setup["skipped"] = odd_rules + odd_commands + odd_goals
    for key, (example, out) in _features().items():
        stored = _dict(data.get("settings")).get(key)
        if isinstance(stored, dict):
            setup["settings"][key] = _tidy(key, {k: v for k, v in stored.items() if k not in out}, example)
    coins, look = data.get("economy"), data.get("now_playing")
    if isinstance(coins, dict):
        setup["coins"] = {"currency_name": str(coins.get("currency_name") or "Coins")[:30], "coins_per_minute": as_int(coins.get("coins_per_minute"), 0, 0, 100000),
                          "coins_per_gift_diamond": as_int(coins.get("coins_per_gift_diamond"), 0, 0, 100000)}
    if isinstance(look, dict):
        setup["look"] = {"game_overlay_style": look.get("style") if look.get("style") in integrations.GAME_STYLES else "cover_text",
                         "game_overlay_prefix": str(look.get("prefix") or "")[:50], "game_overlay_autohide": look.get("autohide") is not False}
    return setup


def reaches(setup: dict) -> list[dict]:
    """What this setup would do outside TikNova: which keys it presses, which addresses it calls, what it writes in the streamer's name.
    In full: what is cut off is what somebody would want to hide."""
    found = [{"kind": rule["action_type"], "name": rule["name"], "what": str(rule["action"][REACHES[rule["action_type"]]])}
             for rule in setup["rules"] if rule["action_type"] in REACHES]
    stored = setup["settings"]
    if stored.get("discord", {}).get("live_alert"):
        found.append({"kind": "live_alert", "name": "", "what": stored["discord"].get("live_message", integrations.DISCORD_DEFAULTS["live_message"])})
    if stored.get("ignored"):
        found.append({"kind": "ignored", "name": "", "what": ", ".join("@" + name for name in sorted(stored["ignored"]))})
    return found


# ── Loading a record ─────────────────────────────────────────────────────────

def _relink(key: str, value: dict, rules: dict[int, int]) -> dict:
    """Let the settings of a feature point to the rules as they are numbered here. A link to a rule that did not come along
    is taken out: its number would sooner or later belong to another rule."""
    if key == "wheel":
        for segment in value.get("segments", []):
            segment["rule_id"] = rules.get(segment["rule_id"])
    elif key == "hotkeys":
        value["list"] = [dict(item, rule_id=rules[item["rule_id"]]) for item in value["list"] if item["rule_id"] in rules]
    elif key == "timer" and "on_end_rule" in value:
        value["on_end_rule"] = rules.get(value["on_end_rule"], 0)
    elif key in ("giveaway", "giveaway_presets"):
        for chosen in value.get("saved", {}).values() if key == "giveaway_presets" else [value]:
            if "rule_id" in chosen:
                chosen["rule_id"] = rules.get(chosen["rule_id"], 0)
    return value


def _put_entries(setup: dict, wanted: list[dict], replace: bool, newest: int) -> tuple[dict[int, int], list[ActionRule], int]:
    """Write rules, commands and goals. ``newest`` is the highest number a rule had here so far. Returns the number each rule has here by the one it had in the record, the rules, and how many commands were new."""
    # A goal that is there before and after keeps its progress: switching to a profile and back must not set a running bar to what it was weeks ago.
    before: dict[tuple, list] = {}
    for g in GoalConfig.query.order_by(GoalConfig.id).all():
        before.setdefault((g.name, g.goal_type, g.on_complete or "stay", g.base_target or g.target_value), []).append((g.current_value or 0, g.target_value))
    if replace:
        for table in (ActionRule, ChatCommand, GoalConfig):
            table.query.delete()
    start = now()                                               # rules and goals are listed by when they were made, so they are made one after the other
    rows = [ActionRule(id=rule["number"] if replace else newest + 1 + place, created_at=start + timedelta(milliseconds=place), trigger_config_json=json.dumps(rule["trigger"]),
                       **{key: rule[key] for key in ("name", "enabled", "trigger_type", "action_type", "cooldown_seconds", "user_cooldown_seconds")})
            for place, rule in enumerate(wanted)]
    bars = [GoalConfig(id=goal["number"] if replace else None, created_at=start + timedelta(milliseconds=place),
                       **{key: value for key, value in goal.items() if key not in ("number", "on_reach_rule")}) for place, goal in enumerate(setup["goals"])]
    db.session.add_all(rows + bars)
    db.session.flush()                                          # now everything has its number here
    rules = {rule["number"]: row.id for rule, row in zip(wanted, rows)}
    goal_numbers = {goal["number"]: bar.id for goal, bar in zip(setup["goals"], bars)}
    for rule, row in zip(wanted, rows):
        action = rule["action"]
        if rule["action_type"] == "group":
            action["rule_ids"] = [rules[number] for number in action["rule_ids"] if number in rules]
        elif rule["action_type"] == "goal":
            action["goal_id"] = goal_numbers.get(action["goal_id"], 0)
        row.action_config_json = json.dumps(action)
    for goal, bar in zip(setup["goals"], bars):
        bar.on_reach_rule = rules.get(goal["on_reach_rule"]) if setup["numbered"] else None      # an older record does not say which rule it meant
        if not replace:
            bar.current_value, bar.target_value = 0, bar.base_target
        elif before.get((bar.name, bar.goal_type, bar.on_complete, bar.base_target)):
            bar.current_value, bar.target_value = before[(bar.name, bar.goal_type, bar.on_complete, bar.base_target)].pop(0)
        elif bar.each_stream and not setup["this_stream"]:          # it counts the stream that runs now, not the one it was saved in
            bar.current_value, bar.target_value = 0, bar.base_target
    known, new = {c.command for c in ChatCommand.query.all()}, 0
    for command in setup["commands"]:
        if command["command"] not in known:                     # a command of the streamer stays as it is
            known.add(command["command"])
            db.session.add(ChatCommand(**{key: value for key, value in command.items() if key != "number"}))
            new += 1
    return rules, rows, new


def _keep_names(key: str, current: dict, incoming: dict) -> int:
    """Whom the streamer has blocked stays blocked, and an own voice stays with its viewer: names are added by a record, never taken
    away. Otherwise a viewer blocked last night could speak again after switching to a profile from last week. The same goes for
    the gift presets the streamer has made. Returns how many of these there was no room for."""
    no_room = 0
    if key in ("tts_users", "ignored"):
        incoming.update(current)
    elif key == "songs":
        for name, most in (("blocked_viewers", 300), ("blocked_songs", 500)):
            kept = current.get(name) or []
            if kept:
                incoming[name] = [*kept, *(one for one in incoming.get(name) or [] if one not in kept)][:most]
    elif key == "gift_presets":
        incoming["own"], no_room = gifts.joined(current.get("own") or [], incoming["own"])
        incoming["before"] = {**incoming["before"], **current.get("before", {})}
    elif key.endswith("_left_out"):
        incoming["marks"] = list(dict.fromkeys([*current.get("marks", []), *incoming.get("marks", [])]))
    elif key == "giveaway" and current.get("blocked"):
        more = giveaway._names(incoming.get("blocked")) - giveaway._names(current["blocked"])
        incoming["blocked"] = ", ".join([current["blocked"], *sorted(more)])[:4000]
    return no_room


def _put_settings(setup: dict, put, rules: dict[int, int], file: bool, trusted: bool) -> tuple[int, int]:
    """Write the settings of the features. Returns how many features were in the record, and how many gift presets there was no room for."""
    count = no_room = 0
    for key, (_example, out) in _features().items():
        if key not in setup["settings"] or (file and key in _NOT_IN_FILES) or (key == "ignored" and not trusted):
            continue
        stays = set(out) | set(() if trusted else _ONLY_TRUSTED.get(key, ())) | ({"enabled"} if file and key in arcade._GAMES else set())      # a file does not start a game
        current, incoming = cfg_get(key), {k: v for k, v in setup["settings"][key].items() if k not in stays}
        no_room += _keep_names(key, current, incoming)
        if setup["complete"]:
            current = {k: v for k, v in current.items() if k in stays}      # what the record does not name stood at its default
        put(key, {**current, **_relink(key, incoming, rules)})
        count += 1
    if setup["coins"]:
        row = EconomyConfig.query.first() or EconomyConfig()
        db.session.add(row)
        for key, value in setup["coins"].items():
            setattr(row, key, value)
    look = Settings.query.first()
    if setup["look"] and look:
        for key, value in setup["look"].items():
            setattr(look, key, value)
    return count, no_room


def restore(data: dict, replace: bool = True, settings: bool = True, file: bool = False, trusted: bool = True) -> dict:
    """Load a record: everything in it or, after an error, nothing. ``replace`` puts it in the place of the current setup,
    otherwise its rules, commands and goals are added, and with ``settings`` the options of the features are taken over as
    well. The setup as it was is kept, so the streamer can go back. Returns what was loaded, and which rules need a look."""
    setup = read(data)
    settings = settings or replace                              # options of the old setup would point to rules that are gone
    wanted = [rule for rule in setup["rules"] if trusted or rule["action_type"] not in REACHES]
    left_out = len(setup["rules"]) - len(wanted)
    with timer._lock, games._lock, giveaway._lock, gifts._keeping, actions._numbering:         # these write settings and state in one: not in the middle of this
        with cfg_together() as put:
            put("setup_before", build())
            newest = actions.newest()
            rules, rows, commands = _put_entries(setup, wanted, replace, newest)
            put("rules", {"newest": max([newest, *rules.values()])})           # a number is given out once, see actions._new_id
            count, no_room = _put_settings(setup, put, rules, file, trusted) if settings else (0, 0)
            look = [{"name": rule["name"], "problem": problem, "file": name} for rule in map(actions.serialize, rows) for name, problem in _problems(rule)]
        if settings:
            games.read_again()                                  # a Chat Poll that runs lives in memory
    if replace:
        actions.forget()
    try:
        _tell(settings)
    except Exception:  # noqa: BLE001 - the setup is loaded; a page that missed it shows it after a reload
        logger.exception("Not every page could be told about the new setup")
    return {"rules": len(rows), "commands": commands, "goals": len(setup["goals"]), "settings": count,
            "left_out": left_out, "skipped": setup["skipped"], "no_room": no_room, "look": look[:100]}


def _problems(rule: dict) -> list[tuple[str, str]]:
    """Why a loaded rule cannot do its work yet: files that are not on this computer (with their names), an address that stayed out of the file, a group without rules."""
    if rule["action_type"] == "webhook" and not rule["action"]["url"]:
        return [("", actions.NEEDS_ADDRESS)]
    problem = actions.validate(rule["trigger_type"], rule["trigger"], rule["action_type"], rule["action"])
    return actions.gone(rule["action"]) or ([("", problem)] if problem else [])


def _tell(settings: bool) -> None:
    """Every open page shows the new setup, and the hotkeys listen for the new keys."""
    emit("setup_loaded", {})
    goals.broadcast()
    if not settings:
        return
    running = [(key, defaults) for key, (_name, defaults, *_rest) in arcade._GAMES.items() if cfg_get(key, defaults)["enabled"]]
    for key, defaults in running[1:]:                           # one full-page game at a time
        cfg_update(key, {"enabled": False}, defaults)
    emit("wheel_updated", wheel.config())
    emit("worldclock_updated", worldclock.config(), to="dashboard")
    emit("timer_updated", {**timer.state(), "added": 0})
    for game in games.DEFAULTS:
        emit("game_updated", {"game": game, "state": games.public(game), "event": "config"})
    for _name, _defaults, announce, *_rest in arcade._GAMES.values():
        announce()
    with giveaway._lock:
        giveaway._announce("config")
    emit("socials_updated", widgets.socials())
    emit("game_config_updated", integrations.game_config())
    emit("translation_config", translate._public_config())
    emit("tts_config", tts.config(), to="dashboard")
    emit("chatbot_config_changed", {})
    with songs.telling:
        emit("music_settings", songs.public(), to="dashboard")
    emit("gift_presets", gifts.presets(), to="dashboard")
    gamedetect.refresh()
    economy.mark_board_dirty()
    hotkeys.restart()


def _load(data, **how):
    """Load a record for a request, and say so if it did not work."""
    try:
        return ok(imported=restore(data, **how))
    except SetupError as error:
        return fail(str(error))
    except Exception:  # noqa: BLE001 - whatever is wrong with it, the setup is as it was
        logger.exception("A setup could not be loaded")
        return fail("This setup could not be loaded. Nothing was changed.", 500)


def file_renamed(key: str, old: str, new: str) -> int:
    """A sound or a picture has a new name: the rules that use it, here and in the profiles, go along. Returns how many of the current ones did."""
    def moved(rule_type: str, action: dict) -> bool:
        name = action.get(key) or (action.get("value") if rule_type == "sound" and key == "sound_file" else None)      # version 1 kept a sound under "value"
        if name == old:
            action[key] = new
        return name == old

    count = 0
    for row in ActionRule.query.all():
        action = actions._load(row.action_config_json)
        if moved(row.action_type, action):
            row.action_config_json = json.dumps(action)
            count += 1
    with cfg_together() as put:
        kept, last = profiles(), cfg_get("setup_before")
        if any([moved(rule.get("action_type"), _dict(rule.get("action"))) for setup in [*kept.values(), last] for rule in setup.get("rules") or []]):
            put("profiles", kept)
            put("setup_before", last)
    return count


# ── Profiles ─────────────────────────────────────────────────────────────────
# A profile is a named copy of the whole setup, kept inside the app. Loading one replaces the current setup with it.


def profiles() -> dict:
    return cfg_get("profiles")


def _about(data: dict) -> dict:
    """What the list shows of a record. ``old``: it does not know the numbers of its rules, so its links may be wrong until it is saved again."""
    return {"created": data.get("created", ""), "old": as_int(data.get("layout"), 1) < 2, **{key: len(data.get(key) or []) for key in ("rules", "commands", "goals")}}


def _listed():
    last = cfg_get("setup_before")
    return ok(profiles=[{"name": name, **_about(data)} for name, data in sorted(profiles().items(), key=lambda item: item[0].lower())],
              before=_about(last) if last else None)


@app.route("/api/profiles", methods=["GET", "POST"])
def api_profiles():
    if request.method == "POST":
        name = " ".join(str(body().get("name") or "").split())[:40]
        if not name:
            return fail("Give the profile a name.")
        stored = profiles()
        if name in stored and not body().get("replace"):
            return fail("There is a profile with this name already.", 409, exists=name)
        if name not in stored and len(stored) >= PROFILES_MOST:
            return fail("There can be up to 30 profiles. Delete one first.")
        stored[name] = build()
        stored[name]["settings"].pop("ignored", None)        # who is ignored does not depend on the setup of the evening
        cfg_set("profiles", stored)
    return _listed()


@app.route("/api/profiles/load", methods=["POST"])
def api_profile_load():
    name = str(body().get("name") or "")
    stored = profiles().get(name)
    if not stored:
        return fail("Profile not found.", 404)
    return _load(stored)


@app.route("/api/profiles/back", methods=["POST"])
def api_profile_back():
    """Return to the setup from before the last profile or file was loaded. Doing it twice goes forward again."""
    last = cfg_get("setup_before")
    if not last:
        return fail("There is no earlier setup to go back to.", 404)
    return _load(last)


@app.route("/api/profiles/delete", methods=["POST"])
def api_profile_delete():
    stored = profiles()
    if stored.pop(str(body().get("name") or ""), None) is None:
        return fail("Profile not found.", 404)
    cfg_set("profiles", stored)
    return ok()


# ── Files ────────────────────────────────────────────────────────────────────

@app.route("/api/backup/export")
def api_backup_export():
    payload = json.dumps(build(shared=True), indent=2, ensure_ascii=False).encode("utf-8", "replace")      # an older version may have stored half a sign
    name = "tiknova-backup-" + time.strftime("%Y%m%d-%H%M") + ".json"
    return Response(payload, mimetype="application/json", headers={"Content-Disposition": f'attachment; filename="{name}"'})


def _sent():
    """The record a request brings, as a file or as JSON."""
    file = request.files.get("file")
    try:
        return json.loads(file.read().decode("utf-8-sig")) if file else body().get("data")
    except (ValueError, RecursionError) as error:
        raise SetupError("The file could not be read as a backup.") from error


def _asked(key: str) -> bool:
    return str(request.form.get(key) or body().get(key) or "").lower() in ("1", "true", "replace")


@app.route("/api/backup/check", methods=["POST"])
def api_backup_check():
    """What is in a setup file, before anything of it is loaded."""
    try:
        data = _sent()
        setup = read(data)
    except SetupError as error:
        return fail(str(error))
    return ok(file={"created": str(data.get("created") or "")[:40], **{key: len(setup[key]) for key in ("rules", "commands", "goals")}, "skipped": setup["skipped"], "reaches": reaches(setup)})


@app.route("/api/backup/import", methods=["POST"])
def api_backup_import():
    """Load a setup file. ``mode``: "replace" or "add". ``settings``: with "add", take over the options as well. ``trust``: also what reaches out of TikNova."""
    try:
        data = _sent()
    except SetupError as error:
        return fail(str(error))
    return _load(data, replace=_asked("mode"), settings=_asked("settings"), file=True, trusted=_asked("trust"))
