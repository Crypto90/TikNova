"""Export and import of a whole setup (rules, commands, goals, wheel, timer …).

A backup is one JSON file. It never contains secrets: no TikTok session, no
Discord webhook, no OBS password, no stream token.
"""
import json
import time

from flask import Response, request

from . import actions, goals, songs
from .core import (VERSION, ActionRule, ChatCommand, EconomyConfig, GoalConfig, app, body, cfg_get, cfg_set, db, emit, fail, ok,
                   reset_config_cache)

# Stored feature settings that are part of a backup, with the keys to leave out.
_SETTINGS = {
    "tts": (), "tts_users": (), "songs": (), "wheel": (), "game": (), "economy": (), "socials": (), "hotkeys": (),
    "game_battle": ("running", "left", "right", "winner"), "game_coinmatch": ("running", "ends_at", "bids", "winner"), "game_wingoal": (),
    "translation": (), "game_likeathon": (), "game_poll": ("running", "ends_at", "votes", "winner"), "game_pointsdrop": ("running", "ends_at", "left", "winners"),
    "game_penalty": ("running", "scores", "keeper", "goals", "saves"), "minecraft": ("password",), "streamerbot": (),
    "timer": ("running", "ends_at", "remaining"), "chatbot": ("session_id", "tt_target_idc", "seeded"), "discord": ("webhook_url",),
}
FORMAT = "tiknova-backup"


def build() -> dict:
    data = {"format": FORMAT, "version": VERSION, "created": time.strftime("%Y-%m-%d %H:%M:%S"), "settings": {}}
    for key, secret in _SETTINGS.items():
        stored = cfg_get(key)
        if stored:
            data["settings"][key] = {k: v for k, v in stored.items() if k not in secret}
    data["rules"] = [{k: v for k, v in actions.serialize(r).items() if k not in ("id", "last")} for r in ActionRule.query.all()]
    data["commands"] = [{"command": c.command, "response_template": c.response_template, "cooldown_seconds": c.cooldown_seconds or 0,
                         "coin_cost": c.coin_cost or 0, "speak": bool(c.speak), "enabled": bool(c.enabled)} for c in ChatCommand.query.all()]
    data["goals"] = [{k: v for k, v in goals.serialize(g).items() if k != "id"} for g in GoalConfig.query.all()]
    economy = EconomyConfig.query.first()
    if economy:
        data["economy"] = {"currency_name": economy.currency_name, "coins_per_minute": economy.coins_per_minute,
                           "coins_per_gift_diamond": economy.coins_per_gift_diamond}
    return data


def restore(data: dict, replace: bool) -> dict:
    """Apply a backup. With ``replace`` the existing rules, commands and goals
    are removed first; otherwise the backup's entries are added."""
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise ValueError("This is not a TikNova backup file.")
    counts = {"rules": 0, "commands": 0, "goals": 0, "settings": 0}
    if replace:
        ActionRule.query.delete()
        ChatCommand.query.delete()
        GoalConfig.query.delete()
    for key, secret in _SETTINGS.items():
        incoming = (data.get("settings") or {}).get(key)
        if isinstance(incoming, dict):
            current = cfg_get(key)
            current.update({k: v for k, v in incoming.items() if k not in secret})
            cfg_set(key, current)
            counts["settings"] += 1
    for item in data.get("rules") or []:
        if not isinstance(item, dict) or item.get("trigger_type") not in actions.TRIGGERS or item.get("action_type") not in actions.ACTIONS:
            continue
        db.session.add(ActionRule(
            name=str(item.get("name") or "Imported rule")[:80], enabled=bool(item.get("enabled", True)),
            trigger_type=item["trigger_type"], action_type=item["action_type"],
            trigger_config_json=json.dumps(actions.normalize_trigger(item["trigger_type"], item.get("trigger") or {})),
            action_config_json=json.dumps(actions.normalize_action(item["action_type"], item.get("action") or {})),
            cooldown_seconds=int(item.get("cooldown_seconds") or 0), user_cooldown_seconds=int(item.get("user_cooldown_seconds") or 0)))
        counts["rules"] += 1
    known = {c.command for c in ChatCommand.query.all()}
    for item in data.get("commands") or []:
        name = str((item or {}).get("command") or "").strip().lstrip("!").lower()
        if not name or name in known or not (item or {}).get("response_template"):
            continue
        known.add(name)
        db.session.add(ChatCommand(command=name[:30], response_template=str(item["response_template"])[:400],
                                   cooldown_seconds=int(item.get("cooldown_seconds") or 0), coin_cost=int(item.get("coin_cost") or 0),
                                   speak=bool(item.get("speak")), enabled=bool(item.get("enabled", True))))
        counts["commands"] += 1
    for item in data.get("goals") or []:
        if not isinstance(item, dict) or item.get("goal_type") not in goals.TYPES:
            continue
        target = max(1, int(item.get("target_value") or 100))
        db.session.add(GoalConfig(name=str(item.get("name") or "Goal")[:80], goal_type=item["goal_type"], target_value=target, base_target=target,
                                  current_value=0, active=bool(item.get("active", True)),
                                  overlay_style_json=item.get("style") if item.get("style") in goals.STYLES else goals.STYLES[0],
                                  on_complete=item.get("on_complete") if item.get("on_complete") in goals.ON_COMPLETE else "stay"))
        counts["goals"] += 1
    economy = data.get("economy")
    if isinstance(economy, dict):
        row = EconomyConfig.query.first() or EconomyConfig()
        db.session.add(row)
        row.currency_name = str(economy.get("currency_name") or "Coins")[:30]
        row.coins_per_minute = max(0, int(economy.get("coins_per_minute") or 0))
        row.coins_per_gift_diamond = max(0, int(economy.get("coins_per_gift_diamond") or 0))
    db.session.commit()
    reset_config_cache()
    goals.broadcast()
    emit("wheel_updated", cfg_get("wheel"))
    emit("music_settings", songs.config(), to="dashboard")
    return counts


# ── Profiles ─────────────────────────────────────────────────────────────────
# A profile is a named copy of the whole setup, kept inside the app. Loading
# one replaces the current rules, commands, goals and options with its own.


def profiles() -> dict:
    return cfg_get("profiles")


@app.route("/api/profiles", methods=["GET", "POST"])
def api_profiles():
    if request.method == "POST":
        name = " ".join(str(body().get("name") or "").split())[:40]
        if not name:
            return fail("Give the profile a name.")
        stored = profiles()
        if name not in stored and len(stored) >= 30:
            return fail("There can be up to 30 profiles. Delete one first.")
        stored[name] = build()
        cfg_set("profiles", stored)
    return ok(profiles=[{"name": name, "created": data.get("created", ""), "rules": len(data.get("rules") or []),
                         "commands": len(data.get("commands") or []), "goals": len(data.get("goals") or [])}
                        for name, data in sorted(profiles().items(), key=lambda item: item[0].lower())])


@app.route("/api/profiles/load", methods=["POST"])
def api_profile_load():
    name = str(body().get("name") or "")
    stored = profiles().get(name)
    if not stored:
        return fail("Profile not found.", 404)
    return ok(imported=restore(stored, replace=True))


@app.route("/api/profiles/delete", methods=["POST"])
def api_profile_delete():
    stored = profiles()
    if stored.pop(str(body().get("name") or ""), None) is None:
        return fail("Profile not found.", 404)
    cfg_set("profiles", stored)
    return ok()


@app.route("/api/backup/export")
def api_backup_export():
    payload = json.dumps(build(), indent=2, ensure_ascii=False)
    name = "tiknova-backup-" + time.strftime("%Y%m%d-%H%M") + ".json"
    return Response(payload, mimetype="application/json", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.route("/api/backup/import", methods=["POST"])
def api_backup_import():
    file = request.files.get("file")
    try:
        data = json.loads(file.read().decode("utf-8")) if file else body().get("data")
        counts = restore(data, replace=(request.form.get("mode") or body().get("mode")) == "replace")
    except (ValueError, UnicodeDecodeError) as error:
        db.session.rollback()
        return fail(str(error) if "TikNova" in str(error) else "The file could not be read as a backup.")
    return ok(imported=counts)
