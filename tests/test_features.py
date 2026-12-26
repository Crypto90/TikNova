"""Timer, wheel, goals, chatbot, speech, songs, games and backup."""
import json
import time

import pytest

from tiknova import chatbot, songs, timer, tts, wheel
from tiknova.core import app


# ── Timer ────────────────────────────────────────────────────────────────────

def test_timer_runs_on_the_server_clock(api, monkeypatch):
    clock = {"now": 1000.0}
    monkeypatch.setattr(timer.time, "time", lambda: clock["now"])
    api.post("/api/timer/config", {"default_seconds": 600, "add_follow": 30, "add_coin": 2, "add_likes_100": 10})
    api.post("/api/timer/reset")
    assert api.post("/api/timer/start")["timer"]["running"] is True
    clock["now"] += 100
    assert api.get("/api/timer")["timer"]["remaining"] == 500
    api.sim(type="follow", username="anna")                       # +30
    api.sim(type="gift", gift="Rose", diamonds=1, count=5, username="anna")   # +10
    api.sim(type="like", count=250, username="anna")              # two full hundreds: +20
    assert api.get("/api/timer")["timer"]["remaining"] == 560
    paused = api.post("/api/timer/pause")["timer"]
    clock["now"] += 500
    assert api.get("/api/timer")["timer"]["remaining"] == paused["remaining"] == 560   # a paused timer does not move
    api.sim(type="follow", username="bob")
    assert api.get("/api/timer")["timer"]["remaining"] == 560     # and takes no time while paused


def test_timer_gift_times_cap_and_end(api, monkeypatch):
    clock = {"now": 1000.0}
    monkeypatch.setattr(timer.time, "time", lambda: clock["now"])
    api.post("/api/timer/config", {"default_seconds": 60, "max_seconds": 120, "add_coin": 1, "gift_times": [{"gift": "Rose", "seconds": 20}]})
    api.post("/api/timer/reset"); api.post("/api/timer/start")
    api.sim(type="gift", gift="rose", diamonds=1, count=2, username="anna")   # 2 x 20 s, not 2 x 1 s
    assert api.get("/api/timer")["timer"]["remaining"] == 100
    api.sim(type="gift", gift="Lion", diamonds=500, username="anna")           # would be +500, capped
    assert api.get("/api/timer")["timer"]["remaining"] == 120
    clock["now"] += 121
    with app.app_context():
        config = timer._load()
        assert timer._remaining(config) == 0


# ── Wheel ────────────────────────────────────────────────────────────────────

def test_wheel_pick_lands_inside_the_winning_slice():
    segments = [{"label": "A", "weight": 1}, {"label": "B", "weight": 3}]
    seen = set()
    for _ in range(400):
        index, angle = wheel.pick(segments)
        seen.add(index)
        low, high = (0, 90) if index == 0 else (90, 360)
        assert low < angle < high
    assert seen == {0, 1}


def test_wheel_needs_two_segments_and_keeps_its_rule_links(api):
    assert api.post("/api/wheel", {"segments": [{"label": "Only one", "color": "#ff0000"}]})["success"] is False
    saved = api.post("/api/wheel", {"segments": [{"label": "A", "color": "#ff0000", "weight": 2, "rule_id": 7}, {"label": "B", "color": "nonsense"}]})["wheel"]
    assert saved["segments"] == [{"label": "A", "color": "#ff0000", "weight": 2, "rule_id": 7, "coins": 0},
                                 {"label": "B", "color": "#6366f1", "weight": 1, "rule_id": None, "coins": 0}]


def test_the_wheel_has_four_looks_and_keeps_the_one_it_knows(api):
    assert api.get("/api/wheel")["wheel"]["look"] == "gold"
    for look in wheel.LOOKS:
        assert api.post("/api/wheel", {"look": look})["wheel"]["look"] == look
    assert api.post("/api/wheel", {"look": "glitter"})["wheel"]["look"] == "minimal"      # an unknown look changes nothing
    assert api.post("/api/wheel", {"spin_seconds": 5})["wheel"]["look"] == "minimal"


def test_a_spin_announces_the_same_winner_to_every_page(api, sockets, monkeypatch):
    monkeypatch.setattr(wheel.time, "sleep", lambda _s: None)
    overlay, dashboard = sockets("wheel"), sockets("dashboard")
    wheel._run_spin("Luna")
    spin, result = dict(overlay.events()), dict(dashboard.events())
    assert spin["wheel_spin"]["label"] == spin["wheel_result"]["label"] == result["wheel_result"]["label"]
    assert spin["wheel_spin"]["triggered_by"] == "Luna"
    assert api.get("/api/events")["events"][0]["type"] == "wheel"


# ── Goals ────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("mode,expected", [("stay", (12, 10)), ("repeat", (2, 10)), ("raise", (12, 20))])
def test_goal_when_reached(api, sockets, mode, expected):
    overlay = sockets("goals")
    api.post("/api/goals", {"name": "G", "goal_type": "follow", "target_value": 10, "on_complete": mode})
    for i in range(12):
        api.sim(type="follow", username=f"fan{i}")
    goal = api.get("/api/goals")["goals"][0]
    assert (goal["current_value"], goal["target_value"]) == expected
    assert [name for name, _ in overlay.events()].count("goal_reached") == 1


def test_a_goal_that_raises_itself_takes_a_huge_step_at_once(api):
    """It went up in steps of one, a thousand million times, and nobody else could write to the database meanwhile."""
    goal = api.post("/api/goals", {"name": "G", "goal_type": "custom", "target_value": 3, "on_complete": "raise"})["goal"]["id"]
    began = time.monotonic()
    changed = api.post(f"/api/goals/{goal}/change", {"mode": "add", "amount": 1_000_000_000})["goal"]
    assert (changed["current_value"], changed["target_value"]) == (1_000_000_000, 1_000_000_002) and time.monotonic() - began < 2


def test_the_search_takes_signs_as_they_are_written(api):
    for text in ("100% yes", "1000 yes", "a_b", "acb"):
        api.sim(type="chat", username="mia", message=text)
    assert [message["message"] for message in api.get("/api/chat?search=100%25")["messages"]] == ["100% yes"]
    assert [message["message"] for message in api.get("/api/chat?search=A_B")["messages"]] == ["a_b"]
    assert api.get("/api/chat?page=99999999999999999999999")["messages"] == [], "a number no database holds"
    assert len(api.get("/api/chat?before=99999999999999999999999999")["messages"]) == 4


# ── Chatbot ──────────────────────────────────────────────────────────────────

def test_new_installation_has_three_commands_and_they_answer(api, sockets):
    overlay = sockets("chat")
    assert [c["command"] for c in api.get("/api/commands")["commands"]] == ["coins", "commands", "song"]
    api.sim(type="gift", gift="Rose", diamonds=1, count=7, username="anna", nickname="Anna")
    api.sim(type="chat", message="!coins", username="anna", nickname="Anna")
    answers = [data["text"] for name, data in overlay.events() if name == "chatbot_message"]
    assert answers == ["Anna, you have 7 Coins."]


def test_command_price_and_pause(api, sockets, monkeypatch):
    clock = {"now": 100.0}
    monkeypatch.setattr(chatbot.time, "time", lambda: clock["now"])
    overlay = sockets("chat")
    api.post("/api/commands", {"command": "!vip", "response_template": "{user} is VIP now", "coin_cost": 10, "cooldown_seconds": 30})
    api.sim(type="chat", message="!vip", username="anna", nickname="Anna")          # no coins yet
    clock["now"] += 31
    api.sim(type="gift", gift="Rose", diamonds=1, count=15, username="anna", nickname="Anna")
    api.sim(type="chat", message="!vip", username="anna", nickname="Anna")          # pays 10
    api.sim(type="chat", message="!vip", username="anna", nickname="Anna")          # inside the pause: silent
    answers = [data["text"] for name, data in overlay.events() if name == "chatbot_message"]
    assert answers == ["Anna needs 10 Coins for !vip.", "Anna is VIP now"]
    assert api.get("/api/economy/users")["users"][0]["coins"] == 5


def test_command_names_are_checked(api):
    assert api.post("/api/commands", {"command": "two words", "response_template": "x"})["success"] is False
    assert api.post("/api/commands", {"command": "sr", "response_template": "x"})["success"] is False       # taken by song requests
    assert api.post("/api/commands", {"command": "coins", "response_template": "x"})["success"] is False    # exists already


def test_a_tiktok_login_kept_by_an_earlier_version_is_deleted(api):
    """TikNova does not write into the TikTok chat, so the login it once asked for is of no use and must not stay on the disk."""
    from tiknova.core import cfg_get, cfg_set
    with app.app_context():
        cfg_set("chatbot", {"session_id": "secret-session", "tt_target_idc": "useast5", "post_to_tiktok": True, "speak_replies": True, "seeded": True})
        chatbot.seed_defaults()
        assert cfg_get("chatbot") == {"speak_replies": True, "seeded": True}
    assert api.get("/api/chatbot/config")["config"] == {"reply_on_overlay": True, "speak_replies": True}


# ── Text to speech ───────────────────────────────────────────────────────────

@pytest.fixture()
def spoken(monkeypatch):
    said = []
    monkeypatch.setattr(tts, "speak", lambda text, voice=None, volume=None: said.append(text))
    return said


def test_chat_is_read_only_when_the_settings_allow_it(api, spoken):
    api.sim(type="chat", message="hello", username="anna")
    assert spoken == []                                                            # switched off by default
    api.post("/api/tts/config", {"enabled": True, "prefix": "!tts", "permissions": "followers", "user_cooldown": 0, "read_name": False,
                                 "filter_words": ["badword"], "max_length": 20})
    api.sim(type="chat", message="!tts hi there", username="anna")                 # not a follower
    api.sim(type="chat", message="!ttshi", username="bob", follower=True)          # not the command
    api.sim(type="chat", message="no prefix", username="bob", follower=True)
    api.sim(type="chat", message="!tts some BADWORD here", username="bob", follower=True)
    api.sim(type="chat", message="!tts " + "x" * 50, username="bob", follower=True)
    api.sim(type="chat", message="!tts mods may always", username="mod", moderator=True)
    assert spoken == ["x" * 20, "mods may always"]


def test_without_a_prefix_every_message_but_no_command_is_read(api, spoken):
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "read_name": True, "user_cooldown": 30})
    api.sim(type="chat", message="first", username="anna", nickname="Anna")
    api.sim(type="chat", message="second, too soon", username="anna", nickname="Anna")
    api.sim(type="chat", message="!coins", username="bob")
    assert spoken == ["Anna says first"]


def test_speech_falls_back_to_the_second_service(monkeypatch):
    monkeypatch.setattr(tts, "_tiktok_synthesize", lambda text, voice: None)
    used = []
    monkeypatch.setattr(tts, "_edge_synthesize", lambda text, voice, rate=0, pitch=0: used.append(voice) or b"audio")
    assert tts.synthesize("unique fallback text", "de_002").startswith("/tts/")
    assert used == ["de-DE-ConradNeural"]
    assert tts.clean_text("look https://spam.example  loooooooool") == "look loool"


# ── Songs ────────────────────────────────────────────────────────────────────

def test_song_request_limits(api, run_now, monkeypatch):
    found = {"n": 0}

    def fake_resolve(text):
        found["n"] += 1
        return [{"video_id": f"vid{found['n']}", "title": text, "duration": 700 if "long" in text else 200, "channel": "c"}]
    monkeypatch.setattr(songs, "resolve", fake_resolve)
    api.post("/api/songs/config", {"max_per_user": 2, "max_duration": 600})
    for text in ("one", "two", "three", "long song"):
        api.sim(type="chat", message="!sr " + text, username="anna")
    api.sim(type="chat", message="!sr long song", username="bob")
    assert [s["title"] for s in api.get("/api/queue")["queue"]] == ["one", "two"]
    assert api.post("/api/add_manual", {"video_id": "host1", "title": "host pick", "duration": 9000})["success"] is True   # the host has no limits


def test_queue_controls_and_charts_reset_keep_the_queue(api, client):
    for i in range(3):
        api.post("/api/add_manual", {"video_id": f"v{i}", "title": f"song {i}"})
    playing = client.get("/api/widget_sync").get_json()["song"]
    assert playing["title"] == "song 0"
    api.post("/api/mark_played", {"id": playing["id"]})
    api.post("/api/charts/reset")
    assert [s["title"] for s in api.get("/api/queue")["queue"]] == ["song 1", "song 2"]
    assert api.get("/api/charts")["total_plays"] == 0


# ── Games ────────────────────────────────────────────────────────────────────

def test_gift_battle(api, sockets):
    overlay = sockets("battle")
    api.post("/api/games/battle/config", {"left_gift": "Rose", "right_gift": "TikTok", "target": 10, "count": "gifts"})
    api.sim(type="gift", gift="Rose", diamonds=1, count=5, username="a")        # not started yet
    api.post("/api/games/battle/start")
    api.sim(type="gift", gift="Rose", diamonds=1, count=6, username="a")
    api.sim(type="gift", gift="Lion", diamonds=500, username="b")               # not part of the battle
    api.sim(type="gift", gift="tiktok", diamonds=1, count=10, username="c")
    state = api.get("/api/games/battle")["state"]
    assert (state["left"], state["right"], state["winner"], state["running"]) == (6, 10, "right", False)
    assert [data["event"] for name, data in overlay.events() if name == "game_updated"][-1] == "won"


def test_coin_match_highest_bidder_wins_and_late_bids_extend(api, monkeypatch):
    from tiknova import games
    clock = {"now": 1000.0}
    monkeypatch.setattr(games.time, "time", lambda: clock["now"])
    api.post("/api/games/coinmatch/config", {"seconds": 60, "snipe_seconds": 10, "min_gift": 5})
    api.post("/api/games/coinmatch/start")
    api.sim(type="gift", gift="Rose", diamonds=1, count=3, username="tiny")     # below the smallest bid
    api.sim(type="gift", gift="Rose", diamonds=1, count=20, username="anna")
    clock["now"] += 55
    api.sim(type="gift", gift="Rose", diamonds=1, count=30, username="bob")     # 5 s before the end
    assert api.get("/api/games/coinmatch")["state"]["remaining"] == 10          # extended
    state = api.post("/api/games/coinmatch/stop")["state"]
    assert state["winner"]["username"] == "bob" and [b["username"] for b in state["ranking"]] == ["bob", "anna"]


def test_win_goal(api):
    api.post("/api/games/wingoal/config", {"target": 3})
    for _ in range(2):
        api.post("/api/games/wingoal/add", {"amount": 1})
    assert api.post("/api/games/wingoal/add", {"amount": -5})["state"]["wins"] == 0   # never below zero


# ── Backup ───────────────────────────────────────────────────────────────────

def test_backup_round_trip_without_secrets(api, client):
    api.post("/api/actions", {"name": "Follow alert", "trigger_type": "follow", "trigger": {}, "action_type": "overlay", "action": {"text": "hi"}})
    api.post("/api/goals", {"name": "G", "goal_type": "like", "target_value": 50})
    api.post("/api/integrations/discord", {"webhook_url": "https://discord.com/api/webhooks/1/abc"})
    backup = json.loads(client.get("/api/backup/export").data)
    assert "webhook" not in json.dumps(backup) and len(backup["rules"]) == 1 and len(backup["commands"]) == 3
    added = api.post("/api/backup/import", {"data": backup, "mode": "add"})["imported"]
    assert (added["rules"], added["commands"], added["goals"]) == (1, 0, 1)          # commands exist already
    replaced = api.post("/api/backup/import", {"data": backup, "mode": "replace"})["imported"]
    assert (replaced["rules"], replaced["commands"]) == (1, 3) and len(api.get("/api/actions")["rules"]) == 1
    assert api.post("/api/backup/import", {"data": {"format": "something else"}})["success"] is False
