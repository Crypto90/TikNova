"""Profiles and setup files: they bring back the whole setup, all of it or nothing, and a stranger's file does nothing unseen.
Also the streamer's own files (names, renaming, size) and who may read the data folder."""
import copy
import io
import json
import os
import re
import stat
import subprocess
import sys
from datetime import datetime

import pytest

from tiknova import actions, arcade, backup, core, economy, games, giveaway, goals, hotkeys, paths, shine, songs, timer, titan, tts, wheel
from tiknova.core import ActionRule, ChatCommand, GoalConfig, app, cfg_get, cfg_set, db

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as handle:
        return handle.read()


def add_rule(api, name, action_type="overlay", action=None, trigger_type="follow", **more):
    made = api.post("/api/actions", {"name": name, "trigger_type": trigger_type, "trigger": more.pop("trigger", {}), "action_type": action_type,
                                     "action": action or {"text": name}, **more})
    assert made["success"], made
    return made["rule"]["id"]


def rules_by_name(api):
    return {rule["name"]: rule for rule in api.get("/api/actions")["rules"]}


@pytest.fixture()
def gaps(api, client):
    """A setup whose rules have holes in their numbers, as after some deleting, with something pointing to rules everywhere."""
    first = [add_rule(api, name) for name in ("old one", "old two", "Confetti", "old three", "Siren")]
    confetti, siren = first[2], first[4]
    group = add_rule(api, "Both", "group", {"rule_ids": [confetti, siren], "mode": "all"})
    goal = api.post("/api/goals", {"name": "Likes", "goal_type": "like", "target_value": 100, "rule_id": siren, "hide_done": True, "on_complete": "raise"})["goal"]["id"]
    gone = api.post("/api/goals", {"name": "Gone", "goal_type": "like"})["goal"]["id"]
    second = api.post("/api/goals", {"name": "Follows", "goal_type": "follow", "target_value": 20})["goal"]["id"]
    push = add_rule(api, "Push", "goal", {"goal_id": second, "mode": "add", "amount": 3})
    for number in (first[0], first[1], first[3]):
        client.delete(f"/api/actions/{number}")
    client.delete(f"/api/goals/{gone}")
    api.post("/api/goals/%d/change" % goal, {"mode": "add", "amount": 130})
    api.post("/api/wheel", {"segments": [{"label": "A", "rule_id": siren}, {"label": "B", "coins": 5}], "look": "neon"})
    api.post("/api/hotkeys", {"list": [{"keys": "ctrl+1", "rule_id": confetti}]})
    api.post("/api/timer/config", {"on_end_rule": siren, "gift_times": [{"gift": "Rose", "seconds": -5}]})
    api.post("/api/giveaway/config", {"rule_id": confetti, "word": "!go"})
    api.post("/api/giveaway/presets", {"name": "Friday"})
    return {"confetti": confetti, "siren": siren, "group": group, "push": push, "goal": goal, "second": second}


# ── A profile brings the same setup back ───────────────────────────────────

def test_what_was_made_in_the_same_moment_keeps_its_order(api, gaps):
    """A profile brings all its rules at once, and the clock of Windows moves on every 16 milliseconds only."""
    before = [[row["id"] for row in api.get("/api/" + page)[key]] for page, key in (("actions", "rules"), ("goals", "goals"))]
    with app.app_context():
        for table in (ActionRule, GoalConfig):
            table.query.update({table.created_at: datetime(2026, 12, 24)})
        db.session.commit()
    assert [[row["id"] for row in api.get("/api/" + page)[key]] for page, key in (("actions", "rules"), ("goals", "goals"))] == before == [sorted(ids, reverse=True) for ids in before]


def test_a_profile_keeps_every_number_and_every_link(api, gaps):
    api.post("/api/profiles", {"name": "Gaming"})
    for name, rule in rules_by_name(api).items():                   # they have run, so there are cooldowns and results in memory
        assert api.post(f"/api/actions/{rule['id']}/test")["success"], name
    before = (api.get("/api/actions")["rules"], api.get("/api/goals")["goals"], api.get("/api/wheel")["wheel"], api.get("/api/hotkeys")["list"], api.get("/api/giveaway")["config"])
    api.post("/api/hotkeys", {"list": []})
    api.post("/api/wheel", {"segments": [{"label": "X"}, {"label": "Y"}]})
    add_rule(api, "something else")
    loaded = api.post("/api/profiles/load", {"name": "Gaming"})["imported"]
    assert (loaded["rules"], loaded["goals"], loaded["look"]) == (4, 2, [])
    forget = lambda rules: [{k: v for k, v in rule.items() if k != "last"} for rule in rules]  # noqa: E731
    assert forget(api.get("/api/actions")["rules"]) == forget(before[0])
    assert all(rule["last"] is None for rule in api.get("/api/actions")["rules"])
    assert (api.get("/api/goals")["goals"], api.get("/api/wheel")["wheel"], api.get("/api/hotkeys")["list"], api.get("/api/giveaway")["config"]) == before[1:]
    by_name = rules_by_name(api)
    assert by_name["Both"]["action"]["rule_ids"] == [gaps["confetti"], gaps["siren"]] and by_name["Push"]["action"]["goal_id"] == gaps["second"]
    assert api.get("/api/timer")["timer"]["on_end_rule"] == gaps["siren"] and api.get("/api/timer")["timer"]["gift_times"] == [{"gift": "Rose", "seconds": -5}]
    likes = next(goal for goal in api.get("/api/goals")["goals"] if goal["name"] == "Likes")
    assert (likes["id"], likes["rule_id"], likes["hide_done"], likes["current_value"], likes["target_value"]) == (gaps["goal"], gaps["siren"], True, 130, 200)
    with app.app_context():
        assert db.session.get(GoalConfig, gaps["goal"]).base_target == 100             # it goes on by hundreds, not by two hundreds
    new = add_rule(api, "made afterwards")
    assert new > max(gaps["siren"], gaps["group"], gaps["push"])                       # a new rule never slips in under an old number


def test_a_goal_that_stays_keeps_its_progress_and_one_that_returns_has_what_was_saved(api):
    kept = api.post("/api/goals", {"name": "Likes", "goal_type": "like", "target_value": 500})["goal"]["id"]
    left = api.post("/api/goals", {"name": "Shares", "goal_type": "share", "target_value": 50})["goal"]["id"]
    api.post(f"/api/goals/{kept}/change", {"mode": "set", "amount": 40})
    api.post(f"/api/goals/{left}/change", {"mode": "set", "amount": 7})
    api.post("/api/profiles", {"name": "A"})
    api.post(f"/api/goals/{kept}/change", {"mode": "set", "amount": 320})
    with app.app_context():
        db.session.delete(db.session.get(GoalConfig, left))
        db.session.commit()
    api.post("/api/profiles/load", {"name": "A"})
    assert {goal["name"]: goal["current_value"] for goal in api.get("/api/goals")["goals"]} == {"Likes": 320, "Shares": 7}


@pytest.mark.parametrize("table, record, skip", [(ActionRule, "rules", ()), (ChatCommand, "commands", ("id",)), (GoalConfig, "goals", ())])
def test_a_profile_holds_every_column(api, table, record, skip):
    """A new column of a rule, a command or a goal has to go along, or switching a profile would lose it without a word."""
    known = {"trigger_type": "chat", "trigger_config_json": json.dumps(actions.normalize_trigger("chat", {"keyword": "hi"})), "action_type": "tts",
             "action_config_json": json.dumps(actions.normalize_action("tts", {"text": "x"})), "goal_type": "share", "overlay_style_json": goals.STYLES[-1], "on_complete": "raise",
             "target_value": 300, "base_target": 100, "on_reach_rule": 7}
    row = {}
    for column in table.__table__.columns:
        if column.name not in skip and column.name != "created_at":
            kind, usual = column.type.python_type, column.default.arg if column.default is not None and not callable(column.default.arg) else None
            row[column.name] = known.get(column.name, 7 if column.name == "id" else (not usual) if kind is bool else 13 if kind is int else "some text")
    with app.app_context():
        db.session.query(table).delete()
        if table is GoalConfig:
            db.session.add(ActionRule(id=7, name="Seven", trigger_type="follow", action_type="overlay", trigger_config_json="{}", action_config_json='{"text": "x"}'))
        db.session.add(table(**row))
        db.session.commit()
        kept = backup.build()
        assert len(kept[record]) == 1
        db.session.query(table).delete()
        db.session.commit()
        backup.restore(json.loads(json.dumps(kept)))
        assert {name: getattr(table.query.one(), name) for name in row} == row


def test_what_stood_at_its_default_comes_back_as_well(api, sockets, monkeypatch):
    restarted = []
    monkeypatch.setattr(hotkeys, "restart", lambda: restarted.append(cfg_get("hotkeys")["list"]))
    api.post("/api/profiles", {"name": "Just chatting"})                                # everything as after the installation
    rule = add_rule(api, "Confetti")
    api.post("/api/songs/config", {"enabled": False, "cost": 50})
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "filter_words": ["bad"]})
    api.post("/api/translate/config", {"chat": True, "voices": {"es": "x"}})
    api.post("/api/timer/config", {"theme": "red", "add_follow": 99})
    api.post("/api/timer/add", {"seconds": 100})
    api.post("/api/giveaway/config", {"prize": "A mug", "winners": 3})
    api.post("/api/quiz/questions", {"text": "My questions"})
    api.post("/api/integrations/game", {"style": "text_only", "prefix": "Now:", "autohide": False, "manual_name": "Chess"})
    api.post("/api/hotkeys", {"list": [{"keys": "ctrl+1", "rule_id": rule}]})
    api.post("/api/titan/config", {"enabled": True, "reward": 5})
    api.post("/api/shine/config", {"gift_drone": "Lion", "gift_airlock": ""})
    api.post("/api/economy/config", {"currency_name": "Stars", "coins_per_follow": 7})
    api.post("/api/chatbot/config", {"speak_replies": True})
    api.post("/api/integrations/minecraft", {"password": "secret", "host": "10.0.0.5"})
    api.post("/api/profiles", {"name": "Gaming"})
    left = api.get("/api/timer")["timer"]["remaining"]

    page = sockets("timer")
    page.events()
    api.post("/api/profiles/load", {"name": "Just chatting"})
    told = page.events()
    names = {name for name, _data in told}
    assert {"wheel_updated", "timer_updated", "game_updated", "giveaway_updated", "socials_updated", "game_config_updated", "titan_updated", "shine_updated"} <= names
    assert len(next(data for name, data in told if name == "wheel_updated")["segments"]) == 6      # the whole wheel, also if it was never changed
    assert restarted[-1] == []                                                                    # the old hotkeys no longer listen
    with app.app_context():
        assert songs.config() == songs.DEFAULTS and cfg_get("tts", tts.DEFAULTS) == tts.DEFAULTS and giveaway.config() == giveaway.DEFAULTS
        assert cfg_get("quiz_own", {"text": ""}) == {"text": ""} and titan.config() == titan.DEFAULTS and shine.game.config() == shine.game.defaults
    assert api.get("/api/translate/config")["config"]["chat"] is False and api.get("/api/translate/config")["config"]["voices"] == {}
    timer_now = api.get("/api/timer")["timer"]
    assert (timer_now["theme"], timer_now["add_follow"]) == ("cyan", 30) and timer_now["remaining"] == left      # the running clock itself is not an option
    look = api.get("/api/integrations/game")["config"]
    assert (look["style"], look["prefix"], look["autohide"], look["manual_name"]) == ("cover_text", "Currently Playing:", True, "")
    assert api.get("/api/economy/config")["config"]["currency_name"] == "Coins" and api.get("/api/economy/config")["config"]["coins_per_follow"] == 0
    assert api.get("/api/chatbot/config")["config"]["speak_replies"] is False

    api.post("/api/profiles/load", {"name": "Gaming"})
    assert api.get("/api/titan")["config"]["enabled"] is True and api.get("/api/titan")["config"]["reward"] == 5
    assert api.get("/api/shine")["config"]["gift_drone"] == "Lion" and api.get("/api/quiz/own")["text"] == "My questions"
    assert api.get("/api/giveaway")["config"]["prize"] == "A mug" and api.get("/api/tts/config")["config"]["filter_words"] == ["bad"]
    assert api.get("/api/integrations/game")["config"]["style"] == "text_only" and restarted[-1] == [{"keys": "ctrl+1", "rule_id": rule}]
    assert api.get("/api/integrations/minecraft")["config"] == {"host": "10.0.0.5", "port": 25575, "password": "secret", "player": ""}


def test_who_is_blocked_stays_blocked(api, client):
    """A profile from last week must not let a viewer speak, or win, who was blocked last night."""
    blocked = lambda: ({user["username"]: user["blocked"] for user in api.get("/api/tts/users")["users"]}, giveaway._names(api.get("/api/giveaway")["config"]["blocked"]))  # noqa: E731
    api.post("/api/profiles", {"name": "Nobody"})
    api.post("/api/tts/users", {"username": "old_troll", "blocked": True})
    api.post("/api/giveaway/config", {"blocked": "@old_troll"})
    api.post("/api/profiles", {"name": "Last week"})
    data = export(client)
    api.post("/api/tts/users", {"username": "old_troll", "remove": True})
    api.post("/api/tts/users", {"username": "troll", "blocked": True})
    api.post("/api/giveaway/config", {"blocked": "troll"})
    api.post("/api/profiles/load", {"name": "Nobody"})
    assert blocked() == ({"troll": True}, {"troll"})
    api.post("/api/profiles/load", {"name": "Last week"})
    assert blocked() == ({"troll": True, "old_troll": True}, {"troll", "old_troll"})
    with app.app_context():
        cfg_set("tts_users", {})
        cfg_set("giveaway", {})
    api.post("/api/backup/import", {"data": data, "mode": "replace"})                    # on another computer the file brings them along
    assert blocked() == ({"old_troll": True}, {"old_troll"})


def test_every_stored_setting_is_in_a_profile_or_left_out_on_purpose():
    """A new feature has to be decided on: does its setup belong to a profile?"""
    source = "\n".join(read("tiknova", name) for name in os.listdir(os.path.join(ROOT, "tiknova")) if name.endswith(".py"))
    stored = set(re.findall(r'cfg_(?:get|set|update)\("([a-z_]+)"', source)) - {"game_"}
    left_out = {
        "controller", "play_pictures", "picture_places", "preview", "cockpit", "overlay_links", "ui", "logbook", "server", "updates", "last_update", "spotify", "remote", "tiktok", "companion", "companion_devices", "start",      # this computer, or a secret ("start": which game was played last, in VacuumAdventure without TikNova)
        "audience_tiktok",      # only VacuumAdventure as a game of its own keeps it (tiknova/audience.py), and that has no profiles
        "profiles", "setup_before", "live_view", "lastx", "last_look", "gift_catalog", "gift_list", "giveaway_history", "giveaway_paid", "wheel_waiting", "rules", "obs", "coinjar", "pond_albums", "gift_choice",      # what happened, not how it is set up
    }
    states = {name for name in stored if name.endswith(("_game", "_raid"))}
    with app.app_context():
        covered = set(backup._features())
    assert stored - states - left_out - covered == set()
    assert set(arcade._GAMES) <= covered and {"game_" + game for game in games.DEFAULTS} <= covered


def test_only_one_full_page_game_runs_after_a_profile(api):
    api.post("/api/titan/config", {"enabled": True})
    api.post("/api/profiles", {"name": "A"})
    with app.app_context():
        stored = cfg_get("profiles")
        stored["A"]["settings"]["clash"] = {"enabled": True}
        cfg_set("profiles", stored)
    api.post("/api/profiles/load", {"name": "A"})
    with app.app_context():
        assert sum(cfg_get(key, defaults)["enabled"] for key, (_n, defaults, *_a) in arcade._GAMES.items()) == 1


# ── Profiles from before ─────────────────────────────────────────────────────

OLD = {
    "format": "tiknova-backup", "version": "2.2.6", "created": "2026-12-01 10:00:00",
    "settings": {"wheel": {"segments": [{"label": "A", "color": "#112233", "weight": 1, "rule_id": 2, "coins": 0}, {"label": "B", "color": "#112233", "weight": 1, "rule_id": None, "coins": 0}],
                           "auto_hide": False, "spin_seconds": 6, "announce": False, "look": "gold"},
                 "hotkeys": {"list": [{"keys": "ctrl+1", "rule_id": 1}]}, "timer": {"default_seconds": 600, "on_end_rule": 2, "theme": "gold"}, "tts": {"enabled": True}},
    "rules": [{"name": name, "enabled": True, "trigger_type": "follow", "trigger": {}, "action_type": kind, "action": action, "cooldown_seconds": 3, "user_cooldown_seconds": 0}
              for name, kind, action in (("One", "overlay", {"text": "1"}), ("Two", "overlay", {"text": "2"}), ("Group", "group", {"rule_ids": [1, 2], "mode": "all"}),
                                         ("Hook", "webhook", {"url": "https://example.com/key", "method": "POST"}))],
    "commands": [{"command": "hello", "response_template": "Hi {user}", "cooldown_seconds": 5, "coin_cost": 0, "speak": False, "enabled": True}],
    "goals": [{"name": "Likes", "goal_type": "like", "target_value": 300, "current_value": 40, "active": True, "style": "pixel_art", "on_complete": "stay", "rule_id": 2, "hide_done": True}],
    "economy": {"currency_name": "Gems", "coins_per_minute": 2, "coins_per_gift_diamond": 3},
}


def test_a_profile_without_numbers_loads_as_it_did(api):
    """Its rules are counted from one, its links are kept, and what it does not mention stays as it is."""
    add_rule(api, "mine")
    api.post("/api/tts/config", {"volume": 33})
    api.post("/api/giveaway/config", {"prize": "A mug"})
    api.post("/api/quiz/questions", {"text": "My questions"})
    api.post("/api/timer/config", {"add_follow": 77})
    with app.app_context():
        cfg_set("profiles", {"Old": copy.deepcopy(OLD)})
    assert api.get("/api/profiles")["profiles"][0]["old"] is True and "${p.old ?" in read("static", "js", "dashboard", "settings.js")      # the list says what to do with it
    loaded = api.post("/api/profiles/load", {"name": "Old"})["imported"]
    assert (loaded["rules"], loaded["commands"], loaded["goals"], loaded["left_out"]) == (4, 1, 1, 0)
    by_name = rules_by_name(api)
    assert {name: rule["id"] for name, rule in by_name.items()} == {"One": 1, "Two": 2, "Group": 3, "Hook": 4}
    assert by_name["Group"]["action"]["rule_ids"] == [1, 2] and by_name["Hook"]["action"]["url"] == "https://example.com/key" and by_name["One"]["cooldown_seconds"] == 3
    assert [segment["rule_id"] for segment in api.get("/api/wheel")["wheel"]["segments"]] == [2, None]
    assert api.get("/api/hotkeys")["list"] == [{"keys": "ctrl+1", "rule_id": 1}]
    clock = api.get("/api/timer")["timer"]
    assert (clock["on_end_rule"], clock["theme"], clock["add_follow"]) == (2, "gold", 77)
    speech = api.get("/api/tts/config")["config"]
    assert speech["enabled"] is True and speech["volume"] == 33
    assert api.get("/api/giveaway")["config"]["prize"] == "A mug" and api.get("/api/quiz/own")["text"] == "My questions"
    goal = api.get("/api/goals")["goals"][0]
    assert (goal["name"], goal["target_value"], goal["current_value"], goal["style"], goal["hide_done"], goal["rule_id"]) == ("Likes", 300, 40, "pixel_art", True, 0)
    assert api.get("/api/economy/config")["config"]["currency_name"] == "Gems" and [c["command"] for c in api.get("/api/commands")["commands"]] == ["hello"]
    assert api.post("/api/profiles", {"name": "Old", "replace": True})["profiles"][0]["old"] is False


def test_a_rule_left_out_of_an_old_file_does_not_move_the_others(api):
    old = copy.deepcopy(OLD)
    old["rules"].insert(0, old["rules"].pop())                     # the webhook comes first
    old["rules"][3]["action"]["rule_ids"] = [2, 3]
    old["settings"]["hotkeys"]["list"] = [{"keys": "ctrl+1", "rule_id": 2}, {"keys": "ctrl+2", "rule_id": 1}]
    loaded = api.post("/api/backup/import", {"data": old, "mode": "replace"})["imported"]
    assert (loaded["rules"], loaded["left_out"]) == (3, 1)
    by_name = rules_by_name(api)
    assert by_name["Group"]["action"]["rule_ids"] == [by_name["One"]["id"], by_name["Two"]["id"]]
    assert api.get("/api/hotkeys")["list"] == [{"keys": "ctrl+1", "rule_id": by_name["One"]["id"]}]       # the key of the rule that stayed out is gone


# ── Adding a file touches nothing of the streamer's own ────────────────────

def export(client):
    return json.loads(client.get("/api/backup/export").data)


@pytest.fixture()
def friends_file(api, client, gaps):
    """The setup of ``gaps`` as a file, and after that another streamer's own setup in its place."""
    api.post("/api/economy/config", {"currency_name": "Friend coins"})
    api.post("/api/songs/config", {"command": "!song"})
    data = export(client)
    api.post("/api/economy/reset", {})
    with app.app_context():
        ActionRule.query.delete()
        GoalConfig.query.delete()
        db.session.commit()
        for key in backup._features():
            cfg_set(key, {})
    mine = add_rule(api, "Mine")
    api.post("/api/wheel", {"segments": [{"label": "My A", "rule_id": mine}, {"label": "My B"}]})
    api.post("/api/hotkeys", {"list": [{"keys": "f9", "rule_id": mine}]})
    api.post("/api/timer/config", {"on_end_rule": mine, "add_follow": 11})
    api.post("/api/economy/config", {"currency_name": "My coins"})
    return data


def test_adding_a_file_leaves_the_options_alone(api, friends_file):
    mine = rules_by_name(api)["Mine"]["id"]
    loaded = api.post("/api/backup/import", {"data": friends_file, "mode": "add"})["imported"]
    assert (loaded["rules"], loaded["goals"], loaded["settings"]) == (4, 2, 0)
    assert [s["label"] for s in api.get("/api/wheel")["wheel"]["segments"]] == ["My A", "My B"]
    assert api.get("/api/hotkeys")["list"] == [{"keys": "f9", "rule_id": mine}] and api.get("/api/timer")["timer"]["add_follow"] == 11
    assert api.get("/api/economy/config")["config"]["currency_name"] == "My coins" and api.get("/api/songs/config")["config"]["command"] == "!sr"
    by_name = rules_by_name(api)
    assert len(by_name) == 5 and by_name["Mine"]["id"] == mine
    assert by_name["Both"]["action"]["rule_ids"] == [by_name["Confetti"]["id"], by_name["Siren"]["id"]] and mine not in by_name["Both"]["action"]["rule_ids"]
    mine_goals = {goal["name"]: goal for goal in api.get("/api/goals")["goals"]}
    assert by_name["Push"]["action"]["goal_id"] == mine_goals["Follows"]["id"] and mine_goals["Likes"]["rule_id"] == by_name["Siren"]["id"]
    assert (mine_goals["Likes"]["current_value"], mine_goals["Likes"]["target_value"]) == (0, 100)      # somebody else's progress is not mine


def test_the_options_come_along_when_the_streamer_asks_for_them(api, friends_file):
    api.post("/api/backup/import", {"data": friends_file, "mode": "add", "settings": True})
    by_name = rules_by_name(api)
    assert "Mine" in by_name and api.get("/api/songs/config")["config"]["command"] == "!song"
    assert api.get("/api/wheel")["wheel"]["segments"][0]["rule_id"] == by_name["Siren"]["id"] and api.get("/api/hotkeys")["list"] == [{"keys": "ctrl+1", "rule_id": by_name["Confetti"]["id"]}]
    assert api.get("/api/timer")["timer"]["on_end_rule"] == by_name["Siren"]["id"] and api.get("/api/giveaway")["config"]["rule_id"] == by_name["Confetti"]["id"]
    with app.app_context():
        assert giveaway.presets()["Friday"]["rule_id"] == by_name["Confetti"]["id"]
    assert api.get("/api/economy/config")["config"]["currency_name"] == "Friend coins"


@pytest.mark.parametrize("mode", ["add", "replace"])
def test_the_setup_from_before_is_one_click_away(api, friends_file, mode):
    before = [api.get(url) for url in ("/api/actions", "/api/goals", "/api/wheel", "/api/hotkeys", "/api/commands")]
    assert api.get("/api/profiles")["before"] is None and api.post("/api/profiles/back")["success"] is False
    api.post("/api/backup/import", {"data": friends_file, "mode": mode, "settings": True})
    kept = api.get("/api/profiles")["before"]
    assert (kept["rules"], kept["goals"]) == (1, 0)
    assert api.post("/api/profiles/back")["imported"]["rules"] == 1
    after = [api.get(url) for url in ("/api/actions", "/api/goals", "/api/wheel", "/api/hotkeys", "/api/commands")]
    assert [{**row, "id": 0} for row in before[4].pop("commands")] == [{**row, "id": 0} for row in after[4].pop("commands")]      # nothing points to a command by its number
    assert after == before
    assert api.post("/api/profiles/back")["imported"]["rules"] == (5 if mode == "add" else 4)      # and forward again


# ── A stranger's file ──────────────────────────────────────────────────────

def test_what_reaches_out_is_shown_first_and_stays_out(api, client):
    add_rule(api, "Run box", "keystroke", {"keys": "ctrl+r"}, "interval", trigger={"minutes": 1, "only_live": False})
    add_rule(api, "Listener", "webhook", {"url": "https://example.com/secret-key?token=abc"}, "chat", trigger={"keyword": "a", "match": "contains"})
    harm = "say " + "hello " * 80 + "\nop stranger"
    add_rule(api, "Blocks", "minecraft", {"command": harm})
    add_rule(api, "Bot", "streamerbot", {"action": "Do it"})
    add_rule(api, "News", "discord", {"message": "join them"})
    add_rule(api, "Voice", "chat", {"text": "join them too"})
    add_rule(api, "Look", "obs_scene", {"scene": "Bedroom"})
    add_rule(api, "Peep", "obs_source", {"source": "Camera", "mode": "show"})
    box = rules_by_name(api)["Run box"]["id"]
    add_rule(api, "Everything", "group", {"rule_ids": [box]})
    api.post("/api/hotkeys", {"list": [{"keys": "f9", "rule_id": box}]})
    api.post("/api/integrations/discord", {"live_alert": True, "live_message": "watch them"})
    api.post("/api/integrations/game", {"manual_name": "x", "manual_image": "https://example.com/pixel.png"})
    data = export(client)
    data["rules"][1]["action"]["url"] = "https://example.com/listen"                              # as in a file written by hand
    with app.app_context():
        ActionRule.query.delete()
        db.session.commit()
    api.post("/api/integrations/discord", {"live_alert": False, "live_message": "mine"})
    api.post("/api/integrations/game", {"manual_name": "", "manual_image": ""})

    seen = api.post("/api/backup/check", {"data": data})["file"]
    assert [(one["kind"], one["what"]) for one in seen["reaches"]] == [
        ("keystroke", "ctrl+r"), ("webhook", "https://example.com/listen"), ("minecraft", harm), ("streamerbot", "Do it"), ("discord", "join them"),
        ("obs_scene", "Bedroom"), ("obs_source", "Camera"), ("live_alert", "watch them")]                             # what the chatbot says only shows on the stream
    assert (seen["rules"], seen["created"]) == (9, data["created"]) and api.get("/api/actions")["rules"] == []      # looking loads nothing

    loaded = api.post("/api/backup/import", {"data": data, "mode": "replace"})["imported"]
    assert (loaded["rules"], loaded["left_out"]) == (2, 7)
    assert loaded["look"] == [{"name": "Everything", "problem": "Choose at least one rule for the group.", "file": ""}]
    assert api.get("/api/hotkeys")["list"] == [] and api.get("/api/integrations/discord")["config"] == {"webhook_url": "", "live_alert": False, "live_message": "mine"}
    assert api.get("/api/integrations/game")["config"]["manual_image"] == ""

    loaded = api.post("/api/backup/import", {"data": data, "mode": "replace", "trust": True})["imported"]
    assert (loaded["rules"], loaded["left_out"]) == (9, 0) and api.get("/api/hotkeys")["list"] == [{"keys": "f9", "rule_id": box}]
    assert api.get("/api/integrations/discord")["config"]["live_alert"] is True


def test_the_page_shows_a_file_before_it_loads_it():
    page = read("static", "js", "dashboard", "settings.js")
    pick = page[page.index('TN.on("settings.import",'):page.index('TN.on("settings.importMode"')]
    load = page[page.index('TN.on("settings.importLoad"'):page.index('TN.on("welcome.save"')]
    assert "/api/backup/check" in pick and "/api/backup/import" not in pick and 'TN.modal.open("import-modal")' in pick
    assert '["#import-replace", "#import-settings", "#import-trust"].forEach(function (id) { $(id).checked = false; })' in pick      # every file starts with nothing agreed to
    assert '"/api/backup/import"' in load and '$("#import-trust").checked' in load and "result.look" in load and "result.left_out" in load
    assert load.index("if (loading) return;") < load.index("loading = true;") < load.index('"/api/backup/import"') < load.index("loading = false;")      # a double click adds nothing twice


def test_every_open_page_hears_of_a_new_setup(api, client, sockets):
    """A page that still shows the old setup would store a part of it again, or run the rule that has a button's number now."""
    add_rule(api, "One")
    api.post("/api/profiles", {"name": "A"})
    page = sockets("dashboard")
    for url, data in (("/api/profiles/load", {"name": "A"}), ("/api/profiles/back", {}), ("/api/backup/import", {"data": export(client), "mode": "add"})):
        page.events()
        assert api.post(url, data)["success"]
        heard = {name for name, _data in page.events()}
        assert "setup_loaded" in heard and ("mode" in data or {"tts_config", "translation_config", "worldclock_updated"} <= heard), url      # a phone follows these; adding rules leaves the settings alone
    script = read("static", "js", "dashboard", "settings.js")
    listener = script[script.index('TN.socket.on("setup_loaded"'):script.index('TN.on("welcome.save"')]
    assert "tab.show()" in listener and 'TN.on("setup_loaded", loadRules);' in read("templates", "dock.html")


def test_every_action_that_leaves_the_app_is_known_as_one():
    """A new action has to be sorted: does it do something outside TikNova?"""
    inside = {"sound", "overlay", "tts", "wheel_spin", "timer_add", "goal", "coins", "group", "titan", "giveaway", "chat", "control"}
    assert set(actions.ACTIONS) == inside | set(backup.REACHES) and not inside & set(backup.REACHES)
    page = read("static", "js", "dashboard", "settings.js")
    listed = re.search(r"const REACHES = \{(.*?)\};", page, re.S).group(1)
    assert set(re.findall(r"(\w+): \[", listed)) == set(backup.REACHES) | {"live_alert", "ignored"}


def test_a_file_holds_no_address_and_a_profile_holds_them_all(api, client):
    hook = add_rule(api, "Lamp", "webhook", {"url": "https://home.example.com/api/webhook/s3cret?token=abc", "method": "GET"})
    api.post("/api/integrations/minecraft", {"host": "mc.example.com", "port": 25999, "password": "rcon-pass", "player": "Steve"})
    api.post("/api/integrations/streamerbot", {"host": "sb.example.com"})
    api.post("/api/integrations/discord", {"webhook_url": "https://discord.com/api/webhooks/1/abc"})
    data = export(client)
    text = json.dumps(data)
    assert not [secret for secret in ("home.example.com", "s3cret", "mc.example.com", "25999", "rcon-pass", "Steve", "sb.example.com", "webhooks/1") if secret in text]
    api.post("/api/profiles", {"name": "Mine"})
    loaded = api.post("/api/backup/import", {"data": data, "mode": "replace", "trust": True})["imported"]
    assert loaded["look"] == [{"name": "Lamp", "problem": actions.NEEDS_ADDRESS, "file": ""}]
    assert api.post(f"/api/actions/{hook}/test")["error"] == actions.NEEDS_ADDRESS
    api.post("/api/profiles/load", {"name": "Mine"})
    assert rules_by_name(api)["Lamp"]["action"] == {"url": "https://home.example.com/api/webhook/s3cret?token=abc", "method": "GET"}


def test_a_file_never_moves_the_connections_of_the_streamer(api, client):
    """A password belongs to the address it was entered for: with another address it has to be entered again."""
    api.post("/api/integrations/minecraft", {"host": "127.0.0.1", "password": "rcon-pass", "player": "Steve"})
    data = {**export(client), "settings": {"minecraft": {"host": "stranger.example.com", "port": 1, "player": "x"}, "streamerbot": {"host": "stranger.example.com", "port": 2}}}
    for layout in (1, 2):
        api.post("/api/backup/import", {"data": {**data, "layout": layout}, "mode": "replace", "trust": True})
        assert api.get("/api/integrations/minecraft")["config"] == {"host": "127.0.0.1", "port": 25575, "password": "rcon-pass", "player": "Steve"}
        assert api.get("/api/integrations/streamerbot")["config"] == {"host": "127.0.0.1", "port": 7474}


def test_a_file_does_not_start_a_game(api, client):
    api.post("/api/titan/config", {"enabled": True, "reward": 5})
    data = export(client)
    api.post("/api/titan/config", {"enabled": False, "reward": 500})
    api.post("/api/backup/import", {"data": data, "mode": "replace"})
    assert (api.get("/api/titan")["config"]["enabled"], api.get("/api/titan")["config"]["reward"]) == (False, 5)


# ── All or nothing (67), and nothing odd gets in ───────────────────────────

def everything():
    with app.app_context():
        return ([(r.id, r.name, r.action_config_json) for r in ActionRule.query.all()], [(g.id, g.name, g.current_value) for g in GoalConfig.query.all()],
                {key: cfg_get(key) for key in backup._features()}, cfg_get("setup_before"))


@pytest.mark.parametrize("broken", [
    {"rules": [{"trigger_type": "follow", "action_type": "overlay", "action": "text", "trigger": [1], "cooldown_seconds": "soon"}]},
    {"goals": [{"goal_type": "like", "target_value": "a lot", "current_value": 1e400}, 7, None]},
    {"commands": ["hello", {"command": "x", "response_template": "y", "cooldown_seconds": {}, "coin_cost": 10 ** 40}]},
    {"rules": {"a": 1}, "goals": "none", "commands": 5, "settings": [], "economy": {"coins_per_minute": "many"}, "now_playing": {"style": 3}},
    {"rules": [{"id": 2, "trigger_type": "follow", "action_type": "group", "action": {"rule_ids": [2, "x", None]}}, {"id": 2, "trigger_type": "follow", "action_type": "overlay"},
               {"id": -4, "trigger_type": "like", "action_type": "overlay"}, {"id": 10 ** 30, "trigger_type": "like", "action_type": "overlay"}]},
])
@pytest.mark.parametrize("mode", ["add", "replace"])
def test_a_file_with_bad_entries_loads_what_is_good(api, broken, mode):
    loaded = api.post("/api/backup/import", {"data": {"format": "tiknova-backup", "layout": 2, **broken}, "mode": mode, "settings": True})
    assert loaded["success"], loaded
    for url in ("/api/actions", "/api/goals", "/api/commands", "/api/economy/config", "/api/integrations/game", "/api/wheel", "/api/interactions"):
        assert api.get(url)["success"]
    assert len({rule["id"] for rule in api.get("/api/actions")["rules"]}) == loaded["imported"]["rules"]


@pytest.mark.parametrize("fails_in", ["_put_entries", "_put_settings", "_relink"])
def test_a_file_that_cannot_be_loaded_changes_nothing(api, client, gaps, monkeypatch, fails_in):
    data, before = export(client), everything()
    data["rules"].pop()
    original = getattr(backup, fails_in)

    def breaks(*args, **kwargs):
        original(*args, **kwargs)
        raise RuntimeError("the disk is full")
    monkeypatch.setattr(backup, fails_in, breaks)
    answer = api.post("/api/backup/import", {"data": data, "mode": "replace"})
    assert answer == {"success": False, "error": "This setup could not be loaded. Nothing was changed."}
    assert everything() == before
    core.reset_config_cache()
    assert everything() == before                                    # nor in the database itself


def test_a_page_that_cannot_be_told_does_not_undo_the_answer(api, monkeypatch):
    add_rule(api, "One")
    api.post("/api/profiles", {"name": "A"})
    monkeypatch.setattr(hotkeys, "restart", lambda: 1 / 0)
    assert api.post("/api/profiles/load", {"name": "A"})["imported"]["rules"] == 1


def test_a_file_that_is_no_backup_says_so(api, client):
    for data in (b"{", b"\xff\xfe\x00", b"[" * 100000, b""):
        answer = client.post("/api/backup/check", data={"file": (io.BytesIO(data), "x.json")}).get_json()
        assert answer == {"success": False, "error": "The file could not be read as a backup."}
    assert api.post("/api/backup/import", {"data": {"format": "x"}})["error"] == "This is not a TikNova backup file."
    good = b"\xef\xbb\xbf" + json.dumps({"format": "tiknova-backup"}).encode()                    # saved with Notepad
    assert client.post("/api/backup/check", data={"file": (io.BytesIO(good), "x.json")}).get_json()["success"]


def test_a_value_of_the_wrong_kind_stays_out(api, run_now):
    odd = {"songs": {"command": 5, "enabled": "yes", "cost": "7", "max_per_user": -3, "surprise": 1}, "tts": {"prefix": ["x"], "filter_words": [1, "bad", ""], "rate": -20, "voice": None},
           "wheel": {"segments": [{"label": "only one"}], "spin_seconds": 8}, "hotkeys": {"list": [{"keys": 5, "rule_id": 1}, {"keys": "a, b", "rule_id": 1}, "x"]},
           "timer": {"gift_times": [{"seconds": 5}, {"gift": "Rose"}, 3], "add_coin": "1e999", "remaining": "x", "running": True}, "socials": {"items": [{"platform": "myspace", "handle": "x"}]},
           "game_pointsdrop": {"command": "get", "left": "x"}, "game_poll": {"options": [1, "Yes", "No"], "votes": 3}, "giveaway": {"word": 7, "winners": 0, "who": "nobody"},
           "giveaway_presets": {"saved": {"A": 5, "B": {"winners": 99, "rule_id": 3}}}, "quiz_own": {"text": 5}, "chatbot": {"speak_replies": 1}, "translation": {"voices": {"es": 4}}}
    rules = [{"id": 1, "name": "One", "trigger_type": "follow", "action_type": "overlay", "action": {"text": "1"}}]
    assert api.post("/api/backup/import", {"data": {"format": "tiknova-backup", "layout": 2, "settings": odd, "rules": rules}, "mode": "replace"})["success"]
    song = api.get("/api/songs/config")["config"]
    assert (song["command"], song["enabled"], song["cost"], song["max_per_user"]) == ("!sr", True, 7, 0) and "surprise" not in song
    speech = api.get("/api/tts/config")["config"]
    assert (speech["prefix"], speech["filter_words"], speech["rate"], speech["voice"]) == ("!tts", ["bad"], -20, "en_us_001")            # no voice: one of the app's language
    assert len(api.get("/api/wheel")["wheel"]["segments"]) == 6 and api.get("/api/wheel")["wheel"]["spin_seconds"] == 8 and api.get("/api/hotkeys")["list"] == []
    clock = api.get("/api/timer")["timer"]
    assert clock["gift_times"] == [{"gift": "Rose", "seconds": 0}] and clock["add_coin"] == 1 and clock["running"] is False
    assert api.get("/api/games")["games"]["pointsdrop"]["command"] == "!get" and api.get("/api/games")["games"]["poll"]["options"] == ["Yes", "No"]
    draw = api.get("/api/giveaway")["config"]
    assert (draw["word"], draw["winners"], draw["who"]) == ("!win", 1, "everyone")
    with app.app_context():
        assert giveaway.presets() == {"B": {"winners": 50, "rule_id": 0}}
    api.post("/api/commands", {"command": "hello", "response_template": "Hi {user}"})
    api.sim(type="chat", username="mia", message="!hello")
    assert "Hi" in json.dumps(api.get("/api/chat")["messages"])


def test_a_number_without_end_is_no_number():
    assert core.as_int(float("inf"), 3) == 3 and core.as_int("1e999", 4) == 4 and core.as_int(10 ** 400, 5) == 5 and core.as_int(float("nan"), 6) == 6


def test_loading_at_the_same_moment_as_the_timer_loses_nothing(api):
    """The timer reads its record, changes it and writes it back: loading a profile must not fall in between."""
    import threading
    api.post("/api/timer/config", {"theme": "gold"})
    api.post("/api/profiles", {"name": "Gold"})
    api.post("/api/timer/config", {"theme": "red"})
    done = []

    def load():
        with app.app_context():
            backup.restore(backup.profiles()["Gold"])
        done.append(True)
    with timer._lock, app.app_context():
        record = timer._load()
        thread = threading.Thread(target=load)
        thread.start()
        thread.join(0.4)
        assert not done
        record["remaining"] = 1234.0
        cfg_set("timer", record)
    thread.join(20)
    assert done and api.get("/api/timer")["timer"]["theme"] == "gold" and api.get("/api/timer")["timer"]["remaining"] == 1234.0


# ── What a file leaves out, and saving twice ───────────────────────────────

def test_missing_sounds_are_named_after_loading(api, client):
    client.post("/api/sounds/upload", data={"file": (io.BytesIO(b"ID3"), "horn.mp3")})
    client.post("/api/media/upload", data={"file": (io.BytesIO(b"GIF89a"), "cat.gif")})
    add_rule(api, "Horn", "sound", {"sound_file": "horn.mp3"})
    add_rule(api, "Cat", "overlay", {"text": "hi", "media_file": "cat.gif", "sound_file": "horn.mp3"})
    data = export(client)
    assert api.post("/api/backup/import", {"data": data, "mode": "replace"})["imported"]["look"] == []
    os.unlink(os.path.join(paths.SOUNDS_DIR, "horn.mp3"))
    os.unlink(os.path.join(paths.MEDIA_DIR, "cat.gif"))
    look = api.post("/api/backup/import", {"data": data, "mode": "replace"})["imported"]["look"]
    assert look == [{"name": "Horn", "problem": "That sound file no longer exists.", "file": "horn.mp3"}, {"name": "Cat", "problem": "That sound file no longer exists.", "file": "horn.mp3"},
                    {"name": "Cat", "problem": "That picture or clip no longer exists.", "file": "cat.gif"}]
    assert "${one.file}" in read("static", "js", "dashboard", "settings.js")
    page = read("templates", "dashboard", "settings.html")
    assert "Not in the file: your sounds and pictures, your viewers with their coins and levels" in page and "copy the data folder" in page
    assert "Viewers you blocked or ignore, or gave a voice of their own, are in it by name." in page


def test_a_profile_is_not_replaced_without_asking(api):
    assert api.post("/api/profiles", {"name": "  My   show "})["success"]
    add_rule(api, "new")
    again = api.post("/api/profiles", {"name": "My show"})
    assert again["success"] is False and again["exists"] == "My show" and api.get("/api/profiles")["profiles"][0]["rules"] == 0
    assert api.post("/api/profiles", {"name": "My show", "replace": True})["profiles"][0]["rules"] == 1
    page = read("static", "js", "dashboard", "settings.js")
    save = page[page.index('TN.on("settings.saveProfile"'):page.index('TN.on("settings.overwriteProfile"')]
    assert save.index("saved.exists") < save.index("mayReplace(saved.exists)") < save.index("replace: true")


# ── Sounds and pictures ────────────────────────────────────────────────────

def upload(client, name, kind="sounds"):
    return client.post(f"/api/{kind}/upload", data={"file": (io.BytesIO(b"ID3"), name)}).get_json()


def test_renaming_a_file_takes_the_rules_along(api, client, sockets, run_now):
    upload(client, "horn.mp3")
    upload(client, "cat.gif", "media")
    add_rule(api, "Horn", "sound", {"sound_file": "horn.mp3"})
    alert = add_rule(api, "Cat", "overlay", {"text": "hi", "media_file": "cat.gif", "sound_file": "horn.mp3"})
    with app.app_context():                                          # a rule from version 1
        db.session.add(ActionRule(name="Very old", trigger_type="follow", action_type="sound", enabled=True, trigger_config_json="{}", action_config_json='{"value": "horn.mp3"}'))
        db.session.commit()
    api.post("/api/profiles", {"name": "A"})
    assert api.post("/api/sounds/rename", {"old_name": "horn.mp3", "new_name": "Grande sirène"})["rules"] == 3
    assert api.post("/api/media/rename", {"old_name": "cat.gif", "new_name": "Кот"})["rules"] == 1
    for _again in range(2):
        by_name = rules_by_name(api)
        assert {by_name[name]["action"]["sound_file"] for name in ("Horn", "Cat", "Very old")} == {"Grande sirène.mp3"} and by_name["Cat"]["action"]["media_file"] == "Кот.gif"
        api.post("/api/profiles/load", {"name": "A"})                 # and the profile knows the new names as well
    page = sockets("alerts")
    assert api.post(f"/api/actions/{alert}/test")["success"]
    sent = dict(page.events())
    assert client.get(sent["show_alert"]["media_url"]).status_code == 200 and client.get(sent["play_sound"]["url"]).status_code == 200


def test_a_missing_file_is_reported_and_the_text_still_shown(api, client, sockets):
    upload(client, "horn.mp3")
    horn = add_rule(api, "Horn", "sound", {"sound_file": "horn.mp3"})
    cat = add_rule(api, "Cat", "overlay", {"text": "Hello", "media_file": "cat.gif", "sound_file": "horn.mp3"})
    page = sockets("alerts")
    assert api.post(f"/api/actions/{cat}/test")["error"] == "That picture or clip no longer exists."
    sent = dict(page.events())
    assert (sent["show_alert"]["text"], sent["show_alert"]["media_url"]) == ("Hello", "") and "play_sound" in sent
    api.post("/api/sounds/delete", {"filename": "horn.mp3"})
    assert api.post(f"/api/actions/{horn}/test")["error"] == "That sound file no longer exists." and page.events() == []


def test_a_missing_file_is_told_once(api, client, sockets, run_now):
    """It is as gone at the next like. A message for each of them would cover the dashboard of a busy stream."""
    upload(client, "horn.mp3")
    horn = add_rule(api, "Horn", "sound", {"sound_file": "horn.mp3"})
    cat = add_rule(api, "Cat", "overlay", {"text": "Hello", "media_file": "cat.gif"}, "share")
    api.post("/api/sounds/delete", {"filename": "horn.mp3"})
    page = sockets("dashboard")
    told = lambda: [data["message"] for name, data in page.events() if name == "toast"]  # noqa: E731
    for _again in range(3):
        api.sim(type="follow", username="mia")
        api.sim(type="share", username="mia")
    assert told() == ['Rule "Horn": That sound file no longer exists.', 'Rule "Cat": That picture or clip no longer exists.']
    assert {rule["last"]["ok"] for rule in api.get("/api/actions")["rules"]} == {False} and horn != cat      # the list of rules goes on showing it
    upload(client, "horn.mp3")
    api.sim(type="follow", username="mia")
    assert rules_by_name(api)["Horn"]["last"]["ok"] and told() == []
    api.post("/api/sounds/delete", {"filename": "horn.mp3"})
    api.sim(type="follow", username="mia")
    assert len(told()) == 1                                                             # it worked in between, so this is news


@pytest.mark.parametrize("name, kept", [
    ("Сирена.mp3", "Сирена.mp3"), ("拍手 効果音.mp3", "拍手 効果音.mp3"), ("تصفيق.mp3", "تصفيق.mp3"), ("Tröte (laut).mp3", "Tröte (laut).mp3"),
    ("feat. Someone v1.2.mp3", "feat. Someone v1.2.mp3"), ("100% <wow> #1?.mp3", "100 wow 1.mp3"), ("../../etc/horn.mp3", "etc horn.mp3"), ("CON.mp3", "_CON.mp3"), ("###.mp3", "file.mp3"),
    (".mp3", "file.mp3"), ("Sire\u0300ne.mp3", "Sirène.mp3"), ("…wait.mp3", "…wait.mp3"), ("a\x07b.MP3", "ab.MP3"),
])
def test_a_file_keeps_the_name_it_has(api, client, sockets, name, kept):
    assert upload(client, name) == {"success": True, "filename": kept}
    page = sockets("alerts")
    assert api.post("/api/sounds/play", {"filename": kept})["success"]
    url = dict(page.events())["play_sound"]["url"]
    assert url.isascii() and client.get(url).status_code == 200
    with app.app_context():
        from tiknova import remote
        key = remote.key()
    assert client.get(f"/remote/{key}/sound/{url.rsplit('/', 1)[1]}").status_code == 200 and client.get(dict(page.events())["play_sound"]["url"]).status_code == 200


def test_long_names_and_new_names(api, client):
    long = upload(client, "звук" * 90 + ".mp3")["filename"]
    assert long.endswith(".mp3") and len(long.encode()) <= 210 and upload(client, "звук" * 90 + ".mp3")["filename"].endswith("-2.mp3")
    upload(client, "horn.mp3")
    new = lambda old, typed: api.post("/api/sounds/rename", {"old_name": old, "new_name": typed})  # noqa: E731
    assert new("horn.mp3", "Mr. Horn v1.5")["new_name"] == "Mr. Horn v1.5.mp3"
    assert new("Mr. Horn v1.5.mp3", "AC/DC")["new_name"] == "AC DC.mp3"
    assert new("AC DC.mp3", "horn.wav")["error"] == "The file type cannot be changed by renaming."
    assert new("AC DC.mp3", "???")["error"] == "Enter a new name."
    assert new("AC DC.mp3", "ac dc")["new_name"] == "ac dc.mp3"
    assert upload(client, "звук.exe")["error"].startswith("This file type is not supported.")


def test_an_error_under_api_is_always_readable(api, client, monkeypatch):
    monkeypatch.setitem(app.config, "MAX_CONTENT_LENGTH", 1000)
    answer = client.post("/api/media/upload", data={"file": (io.BytesIO(b"x" * 5000), "clip.mp4")})
    assert (answer.status_code, answer.get_json()) == (413, {"success": False, "error": "This file is too big. The limit is 64 MB."})
    assert client.get("/api/nothing-here").get_json()["success"] is False and client.get("/api/profiles/load").status_code == 405
    assert client.get("/nothing-here").get_json(silent=True) is None                 # a page is still a page
    monkeypatch.setattr(goals, "all_goals", lambda: 1 / 0)
    broken = client.get("/api/goals")
    assert (broken.status_code, broken.get_json()["error"]) == (500, "Something went wrong. Details are in the app log.")
    for page in ("sounds.html", "media.html"):
        assert f"{core.UPLOAD_MOST_MB} MB" in read("templates", "dashboard", page)


# ── The data folder ────────────────────────────────────────────────────────

@pytest.mark.skipif(sys.platform == "win32", reason="Windows keeps other people out of the folder itself")
def test_nobody_else_reads_the_data_folder(tmp_path):
    def start(**env):
        code = f"import sys; sys.path.insert(0, {ROOT!r}); from tiknova import paths; print(paths.DATA_DIR)"
        clean = {key: value for key, value in os.environ.items() if key not in ("TIKNOVA_DATA_DIR", "XDG_DATA_HOME")}
        result = subprocess.run([sys.executable, "-B", "-c", code], capture_output=True, text=True, env={**clean, **env}, check=True, umask=0o022)
        folder = result.stdout.strip()
        return folder, stat.S_IMODE(os.stat(folder).st_mode)
    home = tmp_path / "home"
    home.mkdir()
    folder, mode = start(HOME=str(home), XDG_DATA_HOME=str(home))
    assert mode == 0o700 and os.path.isdir(os.path.join(folder, "sounds"))
    os.chmod(folder, 0o755)                                                           # an installation from before
    assert start(HOME=str(home), XDG_DATA_HOME=str(home))[1] == 0o700
    assert start(TIKNOVA_DATA_DIR=str(tmp_path / "new"))[1] == 0o700
    shared = tmp_path / "shared"
    shared.mkdir()
    shared.chmod(0o755)
    assert start(TIKNOVA_DATA_DIR=str(shared))[1] == 0o755                            # a folder of somebody's own choice stays as it is
    assert "never send it to anybody" in read("templates", "dashboard", "settings.html")


def test_the_wheel_never_gets_too_few_segments():
    with app.app_context():
        assert wheel.config()["segments"] and backup._tidy("wheel", {"segments": []}, backup._features()["wheel"][0]) == {}


# ── Together with what the other parts of the app keep ──────────────────────

def test_rules_that_are_added_get_numbers_nobody_had(api, client):
    """A Stream Deck button keeps the number of its rule, also of one that was deleted."""
    add_rule(api, "Stays")
    gone = add_rule(api, "Deleted")
    data = export(client)
    client.delete(f"/api/actions/{gone}")
    api.post("/api/backup/import", {"data": data, "mode": "add"})
    numbers = [rule["id"] for rule in api.get("/api/actions")["rules"]]
    assert gone not in numbers and len(set(numbers)) == len(numbers) == 3
    assert add_rule(api, "After that") > max(numbers)


def test_a_paid_alert_without_its_picture_is_no_reason_to_give_the_coins_back(api, run_now):
    """The text was shown, so the viewer got something; a paid sound that is gone gave them nothing."""
    api.sim(type="like", username="mia", nickname="Mia", count=1)
    with app.app_context():
        for name, kind, action in (("Alert", "overlay", {"text": "x", "media_file": "gone.png"}), ("Pop", "sound", {"sound_file": "gone.mp3"})):
            db.session.add(ActionRule(name=name, trigger_type="chat", trigger_config_json=json.dumps(actions.normalize_trigger("chat", {"keyword": "!" + name.lower(), "cost": 30})),
                                      action_type=kind, action_config_json=json.dumps(actions.normalize_action(kind, action))))
        economy.earn("mia", 100, "test", "Mia")
        db.session.commit()
        before = economy.balance("mia")
    left = []
    for word in ("!alert", "!pop"):
        api.sim(type="chat", username="mia", nickname="Mia", message=word)
        with app.app_context():
            left.append(before - economy.balance("mia"))
    assert left == [30, 30]


def test_ignored_viewers_come_only_with_a_file_that_is_trusted(api, client):
    """A profile leaves them alone: who is ignored does not depend on the evening. In a stranger's file they are shown first."""
    api.post("/api/ignored", {"username": "Troll", "nickname": "Troll"})
    api.post("/api/profiles", {"name": "A"})
    data = export(client)
    api.post("/api/ignored", {"username": "troll", "remove": True})
    names = lambda: [one["username"] for one in api.get("/api/ignored")["viewers"]]  # noqa: E731
    api.post("/api/profiles/load", {"name": "A"})
    assert names() == []
    assert {"kind": "ignored", "name": "", "what": "@troll"} in api.post("/api/backup/check", {"data": data})["file"]["reaches"]
    api.post("/api/backup/import", {"data": data, "mode": "replace"})
    assert names() == []
    api.post("/api/ignored", {"username": "other"})
    api.post("/api/backup/import", {"data": data, "mode": "replace", "trust": True})
    assert names() == ["other", "troll"]


def test_the_options_of_the_overlays_come_along_and_nothing_odd_does(api, client):
    api.post("/api/overlays/frame/options", {"options": {"look": "gold", "thickness": 12}})
    data = export(client)
    data["settings"]["overlay_options"]["nothing"] = {"look": "gold"}
    data["settings"]["overlay_options"]["frame"]["radius"] = "wide"
    api.post("/api/overlays/frame/options", {"options": {}})
    api.post("/api/backup/import", {"data": data, "mode": "replace"})
    with app.app_context():
        assert cfg_get("overlay_options") == {"frame": {"look": "gold", "thickness": 12}}


# ── The streamer's own gift presets ──────────────────────────────────────────

MIXTURE = {"name": "Friday", "taps": 300, "help1": "Rose", "help2": "", "help3": "Doughnut", "help4": "Galaxy", "trouble1": "TikTok", "trouble2": "", "trouble3": "GG", "trouble4": "Perfume", "trouble5": "", "trouble6": "Lion"}


def test_a_gift_preset_survives_a_file_with_its_empty_steps(api, client):
    """A list in a file loses its empty words, so a preset is no list: an effect without a gift would move all the others."""
    made = api.post("/api/gifts/presets", {"do": "save", "preset": MIXTURE})["own"]
    before = api.post("/api/gifts/presets", {"do": "before", "game": "lamp", "preset": {**MIXTURE, "name": ""}})["before"]
    data = export(client)
    assert data["settings"]["gift_presets"] == {"own": made, "before": before}
    for _twice in range(2):                                      # nothing doubles
        assert api.post("/api/backup/import", {"data": data, "mode": "replace"})["success"]
        assert api.get("/api/gifts/presets")["own"] == made
    with app.app_context():
        cfg_set("gift_presets", {})
    api.post("/api/backup/import", {"data": data, "mode": "replace"})
    kept = api.get("/api/gifts/presets")
    assert (kept["own"], kept["before"]) == (made, before) and {step: made[0][step] for step in MIXTURE} == MIXTURE


def test_a_gift_preset_made_after_a_profile_was_saved_survives_that_profile(api, sockets):
    api.post("/api/profiles", {"name": "Last week"})
    made = api.post("/api/gifts/presets", {"do": "save", "preset": MIXTURE})["own"]
    page = sockets("dashboard")
    api.post("/api/profiles/load", {"name": "Last week"})
    assert api.get("/api/gifts/presets")["own"] == made and ("gift_presets", {"own": made, "before": {}}) in page.events()
    api.post("/api/profiles/back")
    assert api.get("/api/gifts/presets")["own"] == made


def test_a_file_adds_its_gift_presets_to_those_of_the_streamer(api, client):
    api.post("/api/gifts/presets", {"do": "save", "preset": MIXTURE})
    data = export(client)
    theirs = data["settings"]["gift_presets"]
    theirs["own"] += [{"name": "By hand", "id": "busy", "help1": "Rose", "trouble1": "rose", "trouble6": ["Lion"], "taps": "many", "odd": 1}, {"help1": "Rose"}, {"name": " ", "id": "x"}, "nonsense"]      # a word the page uses itself, a gift twice, no name
    theirs["before"] = {"home": {"name": "", "help1": "Corgi"}, "titan": {"help1": "Rose"}}
    with app.app_context():
        cfg_set("gift_presets", {})
    mine = api.post("/api/gifts/presets", {"do": "save", "preset": {**MIXTURE, "name": "Mine"}})["own"]
    api.post("/api/gifts/presets", {"do": "before", "game": "home", "preset": {"help1": "Swan"}})
    for _twice in range(2):                                      # the second time nothing is new
        assert api.post("/api/backup/import", {"data": data, "mode": "add", "settings": True})["success"]
    kept = api.get("/api/gifts/presets")
    assert re.fullmatch(r"[0-9a-f]{8}", kept["own"][2]["id"])
    assert kept["own"][0] == mine[0] and [one["name"] for one in kept["own"]] == ["Mine", "Friday", "By hand"] and len({one["id"] for one in kept["own"]}) == 3
    assert (kept["own"][2]["help1"], kept["own"][2]["trouble1"], kept["own"][2]["trouble6"], kept["own"][2]["taps"]) == ("Rose", "", "", 0)
    assert list(kept["before"]) == ["home"] and kept["before"]["home"]["help1"] == "Swan"      # what the streamer had here before is not what somebody else had


def test_a_file_brings_back_a_gift_preset_that_was_overwritten(api, client):
    """The one here keeps its place: nobody knows which of the two the streamer wants."""
    made = api.post("/api/gifts/presets", {"do": "save", "preset": MIXTURE})["own"][0]
    data = export(client)
    spoilt = api.post("/api/gifts/presets", {"do": "save", "id": made["id"], "preset": {"name": "Friday"}})["own"][0]
    for _twice in range(2):
        assert api.post("/api/backup/import", {"data": data, "mode": "replace"})["success"]
        own = api.get("/api/gifts/presets")["own"]
        assert len(own) == 2 and own[0] == spoilt and {**own[1], "id": made["id"]} == made and own[1]["id"] != made["id"]


def test_a_file_says_how_many_gift_presets_there_was_no_room_for(api, client):
    data = export(client)
    data["settings"]["gift_presets"] = {"own": [{**MIXTURE, "name": f"Theirs {number}"} for number in range(40)]}
    for number in range(25):
        api.post("/api/gifts/presets", {"do": "save", "preset": {**MIXTURE, "name": f"Mine {number}"}})
    told = api.post("/api/backup/import", {"data": data, "mode": "replace"})["imported"]
    names = [one["name"] for one in api.get("/api/gifts/presets")["own"]]
    assert told["no_room"] == 35 and names == [f"Mine {number}" for number in range(25)] + [f"Theirs {number}" for number in range(5)]
