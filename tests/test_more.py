"""Points and levels, the newer games, rule extras and the tools for other programs."""
import json
import socket
import struct
import threading
import time

import pytest

from tiknova import actions, economy, engine, games, hotkeys, integrations, tts
from tiknova.core import app


def rule(trigger_type, trigger=None, action_type="overlay", action=None, **extra):
    data = {"name": "r", "trigger_type": trigger_type, "trigger": trigger or {}, "action_type": action_type, "action": action or {"text": "x"}}
    data.update(extra)
    return data


def coins(api, username):
    return next(u for u in api.get("/api/economy/users")["users"] if u["username"] == username)


# ── Points and levels ────────────────────────────────────────────────────────

def test_levels_need_more_coins_each_time():
    settings = {"level_points": 100, "level_factor": 150}
    assert [economy.level_for(total, settings) for total in (0, 99, 100, 249, 250, 475)] == [1, 1, 2, 2, 3, 4]


def test_viewers_earn_in_several_ways_and_subscribers_get_a_bonus(api):
    api.post("/api/economy/config", {"coins_per_follow": 20, "coins_per_share": 5, "coins_per_100_likes": 10, "coins_per_message": 1,
                                     "coins_per_gift_diamond": 2, "subscriber_multiplier": 3})
    api.sim(type="follow", username="anna")
    api.sim(type="share", username="anna")
    api.sim(type="like", count=250, username="anna")          # two full hundreds
    api.sim(type="chat", message="hi", username="anna")
    api.sim(type="gift", gift="Rose", diamonds=1, count=5, username="anna")
    assert coins(api, "anna")["coins"] == 20 + 5 + 20 + 1 + 10
    api.sim(type="gift", gift="Rose", diamonds=1, count=5, username="sub", subscriber=True)
    assert coins(api, "sub")["coins"] == 30
    log = api.get("/api/economy/transactions?username=anna")["transactions"]
    assert sorted(t["reason"] for t in log) == ["chat", "follow", "gift", "like", "share"]


def test_send_moves_coins_between_viewers(api, sockets):
    overlay = sockets("chat")
    api.sim(type="gift", gift="Rose", diamonds=1, count=60, username="anna", nickname="Anna")
    api.sim(type="chat", message="hi", username="bob", nickname="Bob")
    api.sim(type="chat", message="!send 25 @bob", username="anna", nickname="Anna")
    api.sim(type="chat", message="!send 500 bob", username="anna", nickname="Anna")       # more than she has
    api.sim(type="chat", message="!send 5 @nobody", username="anna", nickname="Anna")
    assert (coins(api, "anna")["coins"], coins(api, "bob")["coins"]) == (35, 25)
    answers = [data["text"] for name, data in overlay.events() if name == "chatbot_message"]
    assert answers == ["Anna sent 25 Coins to @bob.", "Anna: You do not have that many.", "Anna: @nobody has not been seen in this chat yet."]


def test_halving_keeps_levels(api):
    api.sim(type="gift", gift="Lion", diamonds=1000, count=1, username="anna")
    level = coins(api, "anna")["level"]
    api.post("/api/economy/halve", {"percent": 50})
    assert (coins(api, "anna")["coins"], coins(api, "anna")["level"]) == (500, level) and level > 1


# ── Games ────────────────────────────────────────────────────────────────────

def test_likeathon_scores_melt(api):
    api.sim(type="like", count=100, username="anna")
    api.sim(type="like", count=10, username="bob")
    assert [(r["username"], r["value"]) for r in api.get("/api/leaderboard?kind=likeathon")["rows"]] == [("anna", 100), ("bob", 10)]
    with app.app_context():
        for _ in range(30):
            games._melt_likeathon(10)
    rows = api.get("/api/leaderboard?kind=likeathon")["rows"]
    assert [r["username"] for r in rows] == ["anna"] and rows[0]["value"] < 10          # bob has melted away


def test_points_drop_one_piece_per_viewer(api, sockets):
    overlay = sockets("pointsdrop")
    api.post("/api/games/pointsdrop/config", {"amount": 40, "pieces": 2, "seconds": 60})
    api.sim(type="chat", message="!get", username="early")                                # nothing is falling yet
    api.post("/api/games/pointsdrop/start")
    for name in ("anna", "anna", "bob", "cara"):
        api.sim(type="chat", message="!get", username=name)
    state = api.get("/api/games/pointsdrop")["state"]
    assert [w["username"] for w in state["winners"]] == ["anna", "bob"] and state["running"] is False
    assert coins(api, "anna")["coins"] == 40 and all(u["username"] != "cara" or u["coins"] == 0 for u in api.get("/api/economy/users")["users"])
    assert [d["event"] for n, d in overlay.events() if n == "game_updated"].count("catch") == 2


def test_penalty_battle(api, monkeypatch):
    assert 0.4 < games.goal_chance(1) < 0.5 and games.goal_chance(30000) == 0.9
    rolls = iter([0.0, 0.99])                                                             # first kick scores, second is saved
    monkeypatch.setattr(games._rng, "random", lambda: next(rolls))
    api.post("/api/games/penalty/start")
    api.sim(type="chat", message="!keeper", username="kim", nickname="Kim")
    api.sim(type="gift", gift="Rose", diamonds=1, count=1, username="anna")
    api.sim(type="gift", gift="Rose", diamonds=1, count=1, username="anna")
    state = api.get("/api/games/penalty")["state"]
    assert (state["goals"], state["saves"], state["keeper"]["nickname"], state["keeper"]["saves"]) == (1, 1, "Kim", 1)
    assert (state["ranking"][0]["username"], state["ranking"][0]["goals"], state["ranking"][0]["shots"]) == ("anna", 1, 2)


# ── Rules ────────────────────────────────────────────────────────────────────

def ran(api):
    return [r["id"] for r in api.get("/api/actions")["rules"] if r["last"]]


def test_first_activity_fires_once_per_viewer_and_stream(api, run_now):
    api.post("/api/actions", rule("first_activity"))
    fired = []
    api.sim(type="chat", message="hi", username="anna"); fired.append(len(ran(api)))
    actions._results.clear()
    api.sim(type="like", count=5, username="anna"); fired.append(len(ran(api)))
    assert fired == [1, 0]


def test_a_rule_can_cost_coins_and_ask_for_a_level_or_a_top_gifter(api, run_now):
    paid = api.post("/api/actions", rule("chat", {"keyword": "!boom", "cost": 30}))["rule"]["id"]
    api.sim(type="chat", message="!boom", username="anna")                                # no coins: nothing happens
    assert ran(api) == []
    api.sim(type="gift", gift="Rose", diamonds=1, count=50, username="anna")
    api.sim(type="chat", message="!boom", username="anna")
    assert ran(api) == [paid] and coins(api, "anna")["coins"] == 20
    actions._results.clear()
    api.post("/api/actions", rule("chat", {"keyword": "vip", "match": "contains", "who": "top_gifters", "top_n": 1}))
    api.sim(type="chat", message="vip", username="bob")
    api.sim(type="chat", message="vip", username="anna")                                  # the only gifter so far
    assert len(ran(api)) == 1
    actions._results.clear()
    api.post("/api/economy/config", {"level_points": 1000})
    api.post("/api/actions", rule("chat", {"keyword": "elite", "match": "contains", "min_level": 2}))
    api.sim(type="chat", message="elite", username="anna")
    assert ran(api) == []


def test_bot_coin_goal_and_group_actions(api, sockets, run_now, monkeypatch):
    overlay = sockets("chat")
    goal = api.post("/api/goals", {"name": "Votes", "goal_type": "custom", "target_value": 10})["goal"]["id"]
    say = api.post("/api/actions", rule("share", action_type="chat", action={"text": "Thanks {user}!"}, enabled=False))["rule"]["id"]
    vote = api.post("/api/actions", rule("share", action_type="goal", action={"goal_id": goal, "mode": "add", "amount": 3}, enabled=False))["rule"]["id"]
    api.post("/api/actions", rule("follow", action_type="group", action={"rule_ids": [say, vote], "mode": "all"}))
    api.post("/api/actions", rule("follow", action_type="coins", action={"amount": 15}))
    api.sim(type="follow", username="anna", nickname="Anna")
    assert api.get("/api/goals")["goals"][0]["current_value"] == 3
    assert coins(api, "anna")["coins"] == 15
    assert [d["text"] for n, d in overlay.events() if n == "chatbot_message"] == ["Thanks Anna!"]
    assert api.post("/api/actions", rule("follow", action_type="group", action={"rule_ids": []}))["success"] is False


def test_goal_runs_a_rule_when_reached_and_follows_the_viewer_count(api, run_now):
    spin = api.post("/api/actions", rule("share", action_type="timer_add", action={"seconds": 30}, enabled=False))["rule"]["id"]
    api.post("/api/goals", {"name": "Crowd", "goal_type": "viewers", "target_value": 100, "rule_id": spin, "hide_done": True})
    api.sim(type="viewer_count", count=40)
    assert api.get("/api/goals")["goals"][0]["current_value"] == 40 and ran(api) == []
    api.sim(type="viewer_count", count=120)
    goal = api.get("/api/goals")["goals"][0]
    assert goal["current_value"] == 120 and goal["hide_done"] is True and ran(api) == [spin]


def test_timer_boost_message_time_and_rule_at_zero(api, run_now, monkeypatch):
    from tiknova import timer
    clock = {"now": 1000.0}
    monkeypatch.setattr(timer.time, "time", lambda: clock["now"])
    end = api.post("/api/actions", rule("share", action_type="coins", action={"amount": 1}, enabled=False))["rule"]["id"]
    api.post("/api/timer/config", {"default_seconds": 100, "add_message": 2, "add_follow": 10, "multiplier": 3, "on_end_rule": end})
    api.post("/api/timer/reset"); api.post("/api/timer/start")
    api.sim(type="chat", message="hi", username="anna")       # 2 s x 3
    api.sim(type="follow", username="anna")                   # 10 s x 3
    assert api.get("/api/timer")["timer"]["remaining"] == 136
    api.post("/api/timer/add", {"seconds": 10})               # added by hand: no boost
    assert api.get("/api/timer")["timer"]["remaining"] == 146


def test_wheel_coin_prize_goes_to_the_viewer_who_spun(api, monkeypatch):
    from tiknova import wheel
    monkeypatch.setattr(wheel.time, "sleep", lambda _s: None)
    api.sim(type="chat", message="hi", username="anna", nickname="Anna")
    api.post("/api/wheel", {"segments": [{"label": "Jackpot", "color": "#ff0000", "coins": 77}, {"label": "Also jackpot", "color": "#00ff00", "coins": 77}]})
    wheel._run_spin("Anna", "anna")
    assert coins(api, "anna")["coins"] == 77


# ── Speech and songs ─────────────────────────────────────────────────────────

def test_speech_per_viewer_voice_ban_cost_and_log(api, monkeypatch):
    said = []
    monkeypatch.setattr(tts, "speak", lambda text, voice=None, volume=None: said.append((text, voice)))
    tts._log.clear()
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "read_name": False, "user_cooldown": 0, "coin_cost": 10,
                                 "skip_mentions": True, "latin_only": True, "voice": "en_us_001"})
    api.post("/api/tts/users", {"username": "Anna", "voice": "de_002"})
    api.post("/api/tts/users", {"username": "troll", "blocked": True})
    api.sim(type="chat", message="no coins yet", username="anna")
    api.sim(type="gift", gift="Rose", diamonds=1, count=25, username="anna")
    api.sim(type="chat", message="now I can talk", username="anna")
    api.sim(type="chat", message="hey @bob", username="anna")
    api.sim(type="chat", message="привет", username="anna")
    api.sim(type="chat", message="let me speak", username="troll")
    assert said == [("now I can talk", "de_002")] and coins(api, "anna")["coins"] == 15
    reasons = [entry["status"].split(":")[0] for entry in reversed(api.get("/api/tts/log")["log"])]
    assert reasons == ["not enough coins (10 needed)", "read aloud", "skipped", "skipped", "blocked"]
    assert [u["username"] for u in api.get("/api/tts/users")["users"]] == ["anna", "troll"]


def test_song_commands(api, run_now, monkeypatch):
    from tiknova import songs
    counter = {"n": 0}

    def fake(text):
        counter["n"] += 1
        return [{"video_id": f"v{counter['n']}", "title": text, "duration": 100}]
    monkeypatch.setattr(songs, "resolve", fake)
    api.post("/api/songs/config", {"who": "followers", "cost": 5})
    api.sim(type="chat", message="!sr one", username="guest")                       # not a follower
    api.sim(type="chat", message="!sr two", username="anna", follower=True)         # no coins
    api.sim(type="gift", gift="Rose", diamonds=1, count=12, username="anna", follower=True)
    api.sim(type="chat", message="!sr three", username="anna", follower=True)
    api.sim(type="chat", message="!sr four", username="anna", follower=True)
    assert [s["title"] for s in api.get("/api/queue")["queue"]] == ["three", "four"] and coins(api, "anna")["coins"] == 2
    api.sim(type="chat", message="!revoke", username="anna")
    assert [s["title"] for s in api.get("/api/queue")["queue"]] == ["three"]
    api.get("/api/widget_sync")                                                     # "three" starts playing
    api.sim(type="chat", message="!skip", username="anna")                          # only moderators may skip
    api.sim(type="chat", message="!skip", username="mod", moderator=True)
    assert api.get("/api/queue")["queue"] == []


# ── Other programs ───────────────────────────────────────────────────────────

class FakeMinecraft(threading.Thread):
    """A tiny RCON server: checks the password, records the commands."""
    def __init__(self, password):
        super().__init__(daemon=True)
        self.password, self.commands = password, []
        self.server = socket.socket()
        self.server.bind(("127.0.0.1", 0))
        self.server.listen(1)
        self.port = self.server.getsockname()[1]

    def run(self):
        conn, _ = self.server.accept()
        with conn:
            while True:
                head = conn.recv(4)
                if len(head) < 4:
                    return
                data = conn.recv(struct.unpack("<i", head)[0])
                request_id, kind = struct.unpack("<ii", data[:8])
                text = data[8:-2].decode()
                if kind == 3:
                    reply_id, reply = (request_id if text == self.password else -1), ""
                else:
                    self.commands.append(text)
                    reply_id, reply = request_id, "done"
                body = struct.pack("<ii", reply_id, 2 if kind == 3 else 0) + reply.encode() + b"\x00\x00"
                conn.sendall(struct.pack("<i", len(body)) + body)


def test_minecraft_commands_go_through_rcon(api, run_now):
    server = FakeMinecraft("secret"); server.start()
    api.post("/api/integrations/minecraft", {"host": "127.0.0.1", "port": server.port, "password": "secret", "player": "Steve"})
    api.post("/api/actions", rule("gift", action_type="minecraft", action={"command": "/give {player} diamond {count}\nsay Thanks {user}"}))
    api.sim(type="gift", gift="Rose", diamonds=1, count=3, username="anna", nickname="Anna")
    server.join(timeout=3)
    assert server.commands == ["give Steve diamond 3", "say Thanks Anna"]
    api.post("/api/integrations/minecraft", {"password": "wrong", "port": FakeMinecraft("secret").port})
    with app.app_context(), pytest.raises(integrations.MinecraftError):
        integrations.minecraft_command("list")


def test_streamerbot_gets_the_action_and_who_did_it(api, run_now, monkeypatch):
    calls = []
    monkeypatch.setattr(integrations.requests, "post", lambda url, json=None, timeout=None: calls.append((url, json)) or type("R", (), {"status_code": 204})())
    api.post("/api/actions", rule("follow", action_type="streamerbot", action={"action": "Confetti"}))
    api.sim(type="follow", username="anna", nickname="Anna")
    assert calls == [("http://127.0.0.1:7474/DoAction", {"action": {"name": "Confetti"}, "args": {
        "user": "Anna", "userName": "anna", "gift": "", "count": 1, "coins": 0, "message": "", "source": "TikNova"}})]


def test_remote_links_need_the_key(api, client, run_now):
    key = api.get("/api/remote")["key"]
    rule_id = api.post("/api/actions", rule("share", action_type="timer_add", action={"seconds": 30}, enabled=False))["rule"]["id"]
    before = api.get("/api/timer")["timer"]["remaining"]
    assert client.get(f"/remote/wrong/rule/{rule_id}").status_code == 403
    assert client.get(f"/remote/{key}/rule/{rule_id}").get_json()["success"] is True
    assert client.get(f"/remote/{key}/timer/add?seconds=45").get_json()["timer"]["remaining"] == before + 75
    assert client.get(f"/remote/{key}/game/wingoal/add?amount=2").get_json()["state"]["wins"] == 2
    new_key = api.post("/api/remote")["key"]
    assert new_key != key and client.get(f"/remote/{key}/wheel/spin").status_code == 403    # old links stop working


def test_event_feed_for_other_programs(client, api):
    response = client.get("/events", buffered=False)
    lines = response.response
    assert next(lines).startswith(b": TikNova")
    api.sim(type="follow", username="anna", nickname="Anna")
    event = json.loads(next(lines).decode()[len("data: "):])
    assert (event["event"], event["data"]["username"], event["data"]["nickname"]) == ("follow", "anna", "Anna")
    response.close()


def test_hotkey_names_and_profiles(api):
    assert hotkeys.to_pynput("ctrl+alt+1") == "<ctrl>+<alt>+1" and hotkeys.to_pynput("f9") == "<f9>"
    assert api.post("/api/hotkeys", {"list": [{"keys": "a, b", "rule_id": 1}]})["success"] is False     # a sequence is not a hotkey
    api.post("/api/actions", rule("follow"))
    api.post("/api/profiles", {"name": "Gaming"})
    api.post("/api/actions", rule("share"))
    assert [p["name"] for p in api.get("/api/profiles")["profiles"]] == ["Gaming"] and len(api.get("/api/actions")["rules"]) == 2
    api.post("/api/profiles/load", {"name": "Gaming"})
    assert [r["trigger_type"] for r in api.get("/api/actions")["rules"]] == ["follow"]
    api.post("/api/profiles/delete", {"name": "Gaming"})
    assert api.get("/api/profiles")["profiles"] == []


def test_gift_catalogue_and_interactions(api):
    engine.dispatch(engine.make_event("gift", "anna", gift="Rose", diamonds=1, count=3, gift_image="https://example.test/rose.png"))
    engine.dispatch(engine.make_event("gift", "anna", gift="Lion", diamonds=29999, count=1))
    assert [(g["name"], g["coins"], bool(g["image_url"])) for g in api.get("/api/gifts")["gifts"]] == [("Rose", 1, True), ("Lion", 29999, False)]
    api.post("/api/actions", rule("gift", {"gift_name": "Rose"}, name="Rose alert"))
    titles = [i["title"] for i in api.get("/api/interactions")["interactions"]]
    assert "Send Rose" in titles and "Type !coins" in titles and "Type !sr and a song" in titles
    saved = api.post("/api/widgets/socials", {"items": [{"platform": "instagram", "handle": "@me"}, {"platform": "nonsense", "handle": "x"}]})
    assert saved["socials"]["items"] == [{"platform": "instagram", "handle": "@me"}]


# ── Poll, alert screens, docks ───────────────────────────────────────────────

def test_chat_poll_one_vote_each_and_a_tie_has_no_winner(api, sockets):
    overlay = sockets("poll")
    api.post("/api/games/poll/config", {"question": "Next game?", "options": ["Racing", "Shooter", "Puzzle"], "seconds": 0})
    api.sim(type="chat", message="1", username="early")                                   # not running yet
    api.post("/api/games/poll/start")
    for username, message in (("anna", "1"), ("bob", "2"), ("bob", "2"), ("cara", "2"), ("anna", "3"), ("dora", "9"), ("eve", "2 please")):
        api.sim(type="chat", message=message, username=username)
    state = api.get("/api/games/poll")["state"]
    assert (state["counts"], state["total"], state["running"]) == ([0, 2, 1], 3, True)
    with app.app_context():
        games.tick(time.time() + 1)                                                       # the pages are told a few times a second, not at every vote
    told = [d["choices"] for n, d in overlay.events() if n == "game_updated" and d["event"] == "vote"]
    assert sorted({choice for some in told for choice in some}) == [0, 1, 2] and all(told)      # in one go, or in several where the computer took its time
    assert api.post("/api/games/poll/stop")["state"]["winner"] == 1
    api.post("/api/games/poll/start")
    api.sim(type="chat", message="1", username="anna"); api.sim(type="chat", message="2", username="bob")
    assert api.post("/api/games/poll/stop")["state"]["winner"] is None
    kept = api.post("/api/games/poll/config", {"options": ["Only one"]})["state"]["options"]            # a poll needs two options
    assert kept == ["Racing", "Shooter", "Puzzle"]


def test_an_alert_names_its_screen(api, sockets, run_now):
    overlay = sockets("alerts")
    api.post("/api/actions", rule("follow", action={"text": "hi", "screen": 3}))
    api.post("/api/actions", rule("share", action={"text": "hi", "screen": 99}))
    api.sim(type="follow", username="anna"); api.sim(type="share", username="anna")
    assert [d["screen"] for n, d in overlay.events() if n == "show_alert"] == [3, 8]


def test_docks_and_new_overlays_are_served(client, api):
    docks = api.get("/api/docks")["docks"]
    assert [d["id"] for d in docks] == ["activity", "chat", "controls"]
    for dock in docks:
        page = client.get(dock["path"])
        assert page.status_code == 200 and b'data-role="dock"' in page.data
    assert client.get("/dock/nonsense").status_code == 404
    ids = {o["id"] for o in api.get("/api/overlays")["overlays"]}
    assert {"pointsdrop", "penalty", "poll", "buddies", "points", "socials", "interactions", "ticker", "frame"} <= ids


def test_speech_speed_and_pitch_reach_the_voice(api, monkeypatch):
    seen = []
    monkeypatch.setattr(tts, "_edge_synthesize", lambda text, voice, rate=0, pitch=0: seen.append((voice, rate, pitch)) or b"audio")
    api.post("/api/tts/config", {"rate": 500, "pitch": -20})                              # the speed is limited to +100
    assert (api.get("/api/tts/config")["config"]["rate"], api.get("/api/tts/config")["config"]["pitch"]) == (100, -20)
    api.post("/api/tts/speak", {"text": "one two three", "voice": "edge:en-US-AriaNeural"})
    assert seen == [("en-US-AriaNeural", 100, -20)]


def test_the_app_shows_its_licence(client):
    page = client.get("/license")
    text = page.get_data(as_text=True)
    assert page.status_code == 200 and page.mimetype == "text/plain"
    assert "Required Notice: Based on TikNova by gamernova.net" in text and "PolyForm Noncommercial License 1.0.0" in text and "The name and the icon" in text
    assert "GNU LESSER GENERAL PUBLIC LICENSE" in text and "GNU AFFERO GENERAL PUBLIC LICENSE" in text and "is missing from this copy" not in text   # what the components ask for


def test_the_app_can_be_closed_from_the_dashboard(api, monkeypatch):
    from tiknova import misc
    closed = []
    monkeypatch.setattr(misc, "_quit_now", lambda: closed.append(True))
    monkeypatch.setattr(misc.threading, "Timer", lambda _seconds, action: type("Now", (), {"start": staticmethod(action)})())
    assert api.post("/api/app/quit")["success"] is True and closed == [True]
    assert isinstance(api.get("/api/app")["started_at"], float)


def test_the_tiktok_username_is_stored_the_way_tiktok_writes_it(api, monkeypatch):
    from tiknova import tiktok
    asked = []
    monkeypatch.setattr(tiktok, "connect", lambda username: asked.append(username))
    for typed in ("Crypto90", "  @CRYPTO90 ", "https://www.tiktok.com/@Crypto90/live?lang=en", "tiktok.com/@crypto90"):
        assert api.post("/api/settings", {"tiktok_username": typed, "reconnect": True})["tiktok_username"] == "crypto90"
    assert asked == ["crypto90"] * 4
    assert tiktok.clean_username("Some.Name_1") == "some.name_1" and tiktok.clean_username(None) == ""
    assert api.post("/api/settings", {"tiktok_username": "two words"})["success"] is False


def test_a_username_saved_with_capitals_by_an_older_version_is_corrected_at_start(monkeypatch):
    from tiknova import account, tiktok
    from tiknova.core import app, db, get_settings
    asked = []
    monkeypatch.setattr(tiktok, "connect", lambda username: asked.append(username))
    monkeypatch.setattr(tiktok.threading, "Thread", lambda **_k: type("Idle", (), {"start": staticmethod(lambda: None)})())
    with app.app_context():
        get_settings().tiktok_username = "@Crypto90"
        db.session.commit()
    account.start_background()
    with app.app_context():
        assert get_settings().tiktok_username == "crypto90"
    assert asked == ["crypto90"]
