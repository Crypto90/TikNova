"""Where the parts of the app meet: speech and rules, songs and ignored viewers, clocks and the connection, coins and quitting."""
import json
import os
import re
import sys
import threading
import time
import types

import pytest
from fake_tiktok import chat, gift, person, until
from test_more import rule
from test_round2_tiktok import go_live, stage  # noqa: F401 - stage is a fixture

from tiknova import (actions, backup, chatbot, economy, engine, giveaway, goals, guess, hotkeys, i18n, integrations, logbook, misc, moderation, room, server, songs,
                     standstill, state, streams, tiktok, tts, updater, wheel)
from tiknova.core import app, db
from tiknova.state import session

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def give(user, coins):
    with app.app_context():
        economy.earn(user, coins, "set by the streamer")
        db.session.commit()


def coins_of(user):
    with app.app_context():
        return economy.balance(user)


def queue_song(requester, video="abc", paid=0):
    with app.app_context():
        assert songs.add_song({"video_id": video, "title": "A song"}, requester, paid=paid)[0]


@pytest.fixture()
def voice(monkeypatch):
    """The voice service: ``open`` lets the speech out that is being made, ``works`` is whether it can make any, ``asked`` what it was asked for."""
    service = types.SimpleNamespace(open=threading.Event(), works=True, asked=[])

    def make(text, *_args, **_more):
        service.asked.append(text)
        assert service.open.wait(20)
        if not service.works:
            raise tts.SpeechError("No voice service answered.")
        return "/tts/x.mp3"
    monkeypatch.setattr(tts, "synthesize", make)
    tts._line.clear()
    yield service
    service.open.set()
    state.finish(10)


def spoken(page):
    return [data["text"] for name, data in page.events() if name == "play_tts"]


# ── Speech that is paid for, stopped or taken back ───────────────────────────


@pytest.mark.parametrize("stop", ["all speech", "the viewer"])
def test_a_paid_message_that_was_stopped_is_given_back_and_not_called_read(api, sockets, voice, stop):
    page = sockets("alerts")
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "coin_cost": 10, "read_name": False})
    give("luna", 10)
    api.sim(type="chat", username="luna", message="hello")
    assert until(lambda: coins_of("luna") == 0)
    api.post("/api/audio/clear") if stop == "all speech" else api.post("/api/ignored", {"username": "luna"})
    voice.open.set()
    assert until(lambda: api.get("/api/tts/log")["log"][0]["read"] is False)
    assert api.get("/api/tts/log")["log"][0]["status"] == "stopped before it was read (coins given back)" and coins_of("luna") == 10 and spoken(page) == []


def test_stop_all_speech_also_stops_the_rules_that_still_wait(api, sockets, voice):
    page = sockets("alerts")
    api.post("/api/actions", rule("chat", trigger={"keyword": "say", "cost": 5}, action_type="tts", action={"text": "{user} speaks"}))
    for number in range(8):                                                     # more than the lane has workers
        give(f"u{number}", 5)
        api.sim(type="chat", username=f"u{number}", message="say")
    api.post("/api/audio/clear")
    voice.open.set()
    assert until(lambda: all(coins_of(f"u{number}") == 5 for number in range(8)))
    assert spoken(page) == []
    assert len(voice.asked) < 8, "what still waited is not made any more: whoever speaks next does not wait for it"


@pytest.mark.parametrize("mode", ["all", "random"])
@pytest.mark.parametrize("fault", ["a filtered word", "no voice"])
def test_coins_come_back_from_a_group_too(api, voice, mode, fault):
    api.post("/api/tts/config", {"filter_words": "badword"})
    voice.works = fault != "no voice"
    voice.open.set()
    member = api.post("/api/actions", rule("share", action_type="tts", action={"text": "{message}"}))["rule"]["id"]
    made = api.post("/api/actions", rule("chat", trigger={"keyword": "say", "cost": 50, "match": "contains"}, action_type="group", action={"rule_ids": [member], "mode": mode}))
    assert made["success"], made
    give("luna", 50)
    api.sim(type="chat", username="luna", message="say badword" if fault == "a filtered word" else "say hello")
    assert until(lambda: not state._jobs) and until(lambda: coins_of("luna") == 50)


def test_what_the_bot_says_for_a_rule_goes_with_the_viewer(api, sockets, voice):
    page = sockets("alerts")
    api.post("/api/chatbot/config", {"speak_replies": True})
    api.post("/api/actions", rule("chat", trigger={"keyword": "hey", "match": "contains"}, action_type="chat", action={"text": "{user} says {message}"}))
    api.sim(type="chat", username="troll", message="hey you")
    api.sim(type="chat", username="troll", message="!send 5 @rude words")
    assert until(lambda: len(tts._line) == 2)
    api.post("/api/ignored", {"username": "troll"})
    voice.open.set()
    assert until(lambda: not tts._line) and until(lambda: not state._jobs)
    assert spoken(page) == []


def test_messages_a_moderator_deletes_are_not_read_out_a_moment_later(api, sockets, voice):
    page = sockets("alerts")
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "read_name": False})
    engine.dispatch(engine.make_event("chat", "luna", "Luna", message="one", tiktok_user=77, tiktok_id=5))
    assert until(lambda: len(tts._line) == 1)
    with app.app_context():
        moderation.deleted_on_tiktok([], [77])
    engine.dispatch(engine.make_event("chat", "luna", "Luna", message="two", tiktok_user=77, tiktok_id=6))      # what comes later is read
    voice.open.set()
    assert until(lambda: not tts._line) and until(lambda: not state._jobs)
    assert spoken(page) == ["two"]


def test_a_paid_command_whose_answer_reaches_nobody_is_free(api, voice):
    voice.open.set()
    api.post("/api/tts/config", {"filter_words": "badword"})
    api.post("/api/chatbot/config", {"reply_on_overlay": False})
    api.post("/api/commands", {"command": "say", "response_template": "{args}", "speak": True, "coin_cost": 10})
    give("luna", 20)
    api.sim(type="chat", username="luna", message="!say badword")
    assert until(lambda: coins_of("luna") == 20)
    api.sim(type="chat", username="luna", message="!say hello")
    assert until(lambda: not state._jobs) and coins_of("luna") == 10


def test_a_bot_that_answers_nowhere_does_not_break_a_song_request(api):
    api.post("/api/chatbot/config", {"reply_on_overlay": False, "speak_replies": False})
    with app.app_context():
        assert chatbot.heard() is False
    queue_song("luna")
    song = api.get("/api/widget_sync")["song"]
    assert api.post("/api/mark_played", {"id": song["id"], "failed": True})["success"] is True


def test_the_sounds_that_wait_move_to_the_overlay_that_is_heard(sockets):
    first, second = sockets("alerts&v=1"), sockets("alerts&v=1")
    second.emit("stage", 5)
    first.events(), second.events()
    first.emit("pass_on", [["play_tts", {"url": "/tts/1.mp3"}], ["play_sound", {"url": "/user/sounds/a.mp3"}], ["toast", {"url": "/x"}],
                           ["play_sound", {"url": "https://example.org/a.mp3"}], ["play_sound", {"url": "//example.org/a.mp3"}], "nonsense"])
    assert [(name, data["url"]) for name, data in second.events()] == [("play_tts", "/tts/1.mp3"), ("play_sound", "/user/sounds/a.mp3")]
    assert first.events() == []


# ── Coins that are paid for something ────────────────────────────────────────


def test_a_discord_message_that_was_paid_for_and_refused_is_free(api, monkeypatch):
    monkeypatch.setattr(integrations.requests, "post", lambda *_a, **_k: types.SimpleNamespace(status_code=404, ok=False, text="", headers={}, json=dict))
    api.post("/api/integrations/discord", {"webhook_url": "https://discord.com/api/webhooks/1/abc"})
    api.post("/api/actions", rule("chat", trigger={"keyword": "post", "cost": 50}, action_type="discord", action={"message": "hi"}))
    give("luna", 50)
    api.sim(type="chat", username="luna", message="post")
    assert until(lambda: not state._jobs) and until(lambda: coins_of("luna") == 50)


def test_every_spin_of_a_combo_carries_its_part_of_the_price(api, run_now):
    api.post("/api/actions", rule("gift", trigger={"cost": 52, "per_gift": True}, action_type="wheel_spin", action={}))
    give("luna", 100)
    api.sim(type="gift", username="luna", gift="Rose", diamonds=1, count=5)
    with app.app_context():
        assert sorted((entry["paid"] for entry in wheel.waiting()), reverse=True) in ([11, 11, 10, 10, 10], [11, 10, 10, 10])      # the first may be on show already


def test_a_paid_picture_that_is_gone_is_free(api):
    with app.app_context():
        row = actions.ActionRule(name="clip", trigger_type="chat", trigger_config_json=json.dumps({"keyword": "pic", "cost": 50}), action_type="overlay",
                                 action_config_json=json.dumps({"text": "", "media_file": "gone.png"}), enabled=True)
        db.session.add(row)
        db.session.commit()
    give("luna", 50)
    api.sim(type="chat", username="luna", message="pic")
    assert until(lambda: not state._jobs) and until(lambda: coins_of("luna") == 50)


def test_what_coins_are_for_is_said_in_words(api):
    with app.app_context():
        said = {reason: economy.why(reason, "en") for reason in ('back: rule "Lights"', 'rule "Lights"', "song request given back", "!say given back", "spent", "gift", "Moon Pond", "sent to @mia", "from @tom")}
    assert said == {'back: rule "Lights"': "coins given back", 'rule "Lights"': "Lights", "song request given back": "coins given back", "!say given back": "coins given back",
                    "spent": "a chat command", "gift": "for a gift", "Moon Pond": "Moon Pond", "sent to @mia": "to @mia", "from @tom": "from @tom"}
    give("luna", 5)
    assert api.get("/api/economy/transactions")["transactions"][0]["why"] == "from the streamer"


def test_points_are_stored_together_with_what_they_were_paid_for(api):
    """Whoever pays many viewers in one go must not find the coins stored and the list of who is owed not (guard._pay)."""
    api.post("/api/goals", {"name": "Points", "goal_type": "points", "target_value": 1000})
    api.post("/api/economy/config", {"announce_levels": True, "level_points": 10})
    with app.app_context():
        economy.earn("luna", 500, "Gate Guard")
        db.session.rollback()                                                   # TikNova ended here
    state.finish(5)
    assert coins_of("luna") == 0


# ── Viewers who are ignored or removed ───────────────────────────────────────


def test_an_ignored_viewer_takes_songs_and_spins_along(api, run_now, sockets):
    queue_song("troll", "one", paid=20)
    queue_song("mia", "two")
    api.get("/api/widget_sync")
    with app.app_context():
        wheel._store_waiting([{"id": 91, "name": "Troll", "username": "troll", "paid": 30, "at": time.time()}, {"id": 92, "name": "Mia", "username": "mia", "paid": 0, "at": time.time()}])
    page = sockets("points")
    page.events()
    api.post("/api/ignored", {"username": "troll"})
    assert [song["requester"] for song in api.get("/api/queue")["queue"]] == ["mia"]
    with app.app_context():
        assert [entry["username"] for entry in wheel.waiting()] == ["mia"]
        assert songs.add_song({"video_id": "three", "title": "x"}, "troll") == (False, "")      # one that was still being looked up
    assert coins_of("troll") == 50 and not any(name == "coins_changed" for name, _data in page.events())


def test_test_viewers_that_were_removed_are_out_of_everything(api, run_now):
    api.post("/api/giveaway/config", {"price": 10, "command": "!win"})
    api.post("/api/giveaway/open")
    for user in ("t1", "t2"):
        api.sim(type="gift", username=user, gift="Rose", diamonds=20, count=1)
        api.sim(type="chat", username=user, message="!win")
    with app.app_context():
        assert giveaway.public()["count"] == 2
    api.post("/api/economy/users/forget", {"tests": True})
    with app.app_context():
        assert giveaway.public()["count"] == 0
    api.post("/api/giveaway/cancel")
    assert api.get("/api/economy/users")["users"] == []


def test_the_live_page_shows_what_comes_after_removed_viewers(api, run_now):
    for number in range(5):
        api.sim(type="chat", username=f"t{number}", message="test")
        api.sim(type="gift", username=f"t{number}", gift="Rose", diamonds=1, count=1)
    with app.app_context():
        moderation.take_off(ids=[2])
    api.post("/api/live/clear", {"what": "chat"})
    api.post("/api/live/clear", {"what": "activity"})
    api.post("/api/economy/users/forget", {"tests": True})
    for number in range(3):
        engine.dispatch(engine.make_event("chat", "luna", "Luna", message=f"real {number}"))
        engine.dispatch(engine.make_event("gift", "luna", "Luna", gift="Rose", diamonds=1, count=1))
    assert len(api.get("/api/chat?live=1")["messages"]) == 3 and len(api.get("/api/events?live=1")["events"]) == 3
    numbers = [row["id"] for row in api.get("/api/chat?live=1")["messages"]]
    with app.app_context():
        assert all(moderation.may_speak({"id": number, "username": "luna", **moderation.moment()}) for number in numbers)


# ── Setups ───────────────────────────────────────────────────────────────────


def test_a_setup_with_lists_that_begin_empty_can_be_loaded_again(api):
    api.post("/api/songs/config", {"blocked_words": "nightcore", "blocked_viewers": "early"})
    api.post("/api/integrations/game", {"not_a_game": "Blender"})
    saved = api.post("/api/profiles", {"name": "Evening"})
    assert saved["success"], saved
    api.post("/api/songs/config", {"blocked_viewers": "early\ntroll", "blocked_words": ""})
    loaded = api.post("/api/profiles/load", {"name": "Evening"})
    assert loaded["success"], loaded
    settings = api.get("/api/songs/config")["config"]
    assert settings["blocked_words"] == ["nightcore"] and settings["blocked_viewers"] == ["early", "troll"]      # nobody who was blocked comes back in


def test_every_list_in_a_setup_has_an_example_of_what_is_in_it():
    with app.app_context():
        found = [f"{name}.{key}" for name, (example, out) in backup._features().items() if isinstance(example, dict) for key, value in example.items() if value == [] and key not in out]
    assert found == []


# ── The connection ───────────────────────────────────────────────────────────


def test_the_clocks_wait_from_the_first_second_without_tiktok(stage):  # noqa: F811
    go_live(stage)
    assert until(lambda: standstill._live.is_set())
    stage.error = ConnectionError("no signature")
    stage.drops()
    assert until(lambda: not standstill._live.is_set()) and engine._connected.is_set()      # the stream goes on, but nobody can answer
    with app.app_context():
        assert logbook._live() is True


def test_the_last_gifts_belong_to_the_stream_that_ends(stage, api, monkeypatch):      # noqa: F811
    go_live(stage)
    slow = engine._handle

    def handle(event):
        time.sleep(0.01)
        slow(event)
    monkeypatch.setattr(engine, "_handle", handle)
    stage.says(*[gift(person("luna"), count=1, combo=False, coins=5) for _ in range(40)])
    stage.says(chat(person("luna"), "last words"))
    assert until(lambda: session.gifts > 0)
    tiktok.disconnect()
    assert until(lambda: tiktok._events.unfinished_tasks == 0)
    assert api.get("/api/streams")["streams"][0]["gifts"] == session.gifts == 40


def test_a_stream_that_follows_without_a_visible_end_leaves_the_first_one_complete(api, monkeypatch):
    streams._live.update(on=False, open=False)
    streams.set_live(True)
    engine.enter_stream(1)
    engine.dispatch(engine.make_event("gift", "luna", "Luna", gift="Lion", diamonds=500, count=1))
    session.began -= 60
    engine.enter_stream(2)
    engine.dispatch(engine.make_event("chat", "luna", "Luna", message="new stream"))
    rows = api.get("/api/streams")["streams"]
    streams._live.update(on=False, open=False)
    assert [row["diamonds"] for row in rows] == [0, 500]


def test_a_combo_is_written_down_soon_after_it_was_counted():
    room._saved_at = time.time()
    entry = {"count": 50, "booked": 0, "event": engine.make_event("gift", "luna", "Luna", gift="Rose", diamonds=1, count=1)}
    room.Combos._book(entry)
    assert time.time() - room._saved_at >= room.SAVE_SECONDS - room.COMBO_SECONDS - 1


def test_all_goals_at_zero_stay_at_zero(api):
    api.post("/api/goals", {"name": "Likes", "goal_type": "like", "target_value": 100000})
    for _ in range(40):
        engine.dispatch(engine.make_event("like", "luna", "Luna", count=15))
    api.post("/api/goals/reset")
    with app.app_context():
        goals.settle()
    assert api.get("/api/goals")["goals"][0]["current_value"] == 0


def test_counters_from_zero_do_not_make_two_streams_of_one(api):
    streams._live.update(on=False, open=False)
    streams.set_live(True)
    engine.enter_stream(1)
    began = session.began = session.began - 7200
    engine.dispatch(engine.make_event("gift", "luna", "Luna", gift="Rose", diamonds=1, count=3))
    api.get("/api/streams")
    api.post("/api/stats/reset")
    engine.dispatch(engine.make_event("gift", "luna", "Luna", gift="Rose", diamonds=1, count=1))
    rows = api.get("/api/streams")["streams"]
    streams._live.update(on=False, open=False)
    assert [(row["began"], row["gifts"]) for row in rows] == [(int(began), 1)]


def test_a_viewer_who_was_removed_does_not_come_back_with_the_numbers_from_before_a_restart(api):
    engine.enter_stream(77)
    for user, coins in (("mia", 1000), ("tom", 5)):
        engine.dispatch(engine.make_event("gift", user, user.title(), gift="Rose", diamonds=coins, count=1))
    room.save()
    session.reset()
    room.load()
    api.post("/api/economy/users/forget", {"username": "mia"})
    engine.enter_stream(77)
    assert session.user_diamonds == {"tom": 5}


@pytest.mark.parametrize("number, told", [(77, True), (78, False)])
def test_the_live_page_asks_again_when_the_numbers_from_before_a_restart_are_back(api, sockets, number, told):
    """An open page fills its list as soon as the app answers, and the likes in it are known only once TikTok is connected."""
    engine.enter_stream(77)
    engine.dispatch(engine.make_event("like", "mia", "Mia", count=60))
    room.save()
    session.reset()
    room.load()
    page = sockets("dashboard")
    assert api.get("/api/events?live=1")["likes"] == []
    engine.enter_stream(number)
    assert ("live_restored" in [name for name, _data in page.events()]) is told
    assert [(who["username"], who["total"]) for who in api.get("/api/events?live=1")["likes"]] == ([("mia", 60)] if told else [])
    engine.enter_stream(number)                                                   # a connection that comes back brings nothing new, and whoever reads further up keeps their place
    assert "live_restored" not in [name for name, _data in page.events()]


@pytest.mark.parametrize("which, stands", [("this one", 40), ("an earlier one", 0)])
def test_a_goal_for_one_stream_comes_back_with_the_numbers_of_that_stream_only(api, client, which, stands):
    goal = api.post("/api/goals", {"name": "Tonight", "goal_type": "custom", "target_value": 100, "each_stream": True})["goal"]
    api.post(f"/api/goals/{goal['id']}/change", {"amount": 40})
    assert api.get("/api/goals")["goals"][0]["current_value"] == 40
    api.post("/api/profiles", {"name": "Gaming"})
    api.post(f"/api/goals/{goal['id']}/reset")
    assert client.delete(f"/api/goals/{goal['id']}").get_json()["success"]
    if which == "an earlier one":
        session.reset()
        session.began += 60
    assert api.post("/api/profiles/load", {"name": "Gaming"})["success"]
    assert api.get("/api/goals")["goals"][0]["current_value"] == stands


# ── The Arcade ───────────────────────────────────────────────────────────────


@pytest.fixture()
def arcade_clock(monkeypatch):
    """One clock for every game, moved by the test; nothing ticks by itself."""
    from tiknova import arcade, clash, comet, drift, guard, island, lamp, pond, quiz, skyline, stardrop, titan, treasure, vault, versus
    time_ = types.SimpleNamespace(now=1_000_000.0)
    games = types.SimpleNamespace(clash=clash, comet=comet, drift=drift, guard=guard, island=island, lamp=lamp, pond=pond, quiz=quiz, skyline=skyline, stardrop=stardrop,
                                  titan=titan, treasure=treasure, vault=vault, versus=versus)
    for module in (arcade, *vars(games).values()):
        if hasattr(module, "clock"):
            monkeypatch.setattr(module, "clock", lambda: time_.now)
    time_.games = games
    return time_


@pytest.mark.parametrize("game, word", [("titan", "FIRE!"), ("clash", "Cyan!"), ("comet", "join!"), ("treasure", "C7!"), ("drift", "1!"), ("versus", "4!"), ("island", "join!"), ("pond", "cast!")])
def test_a_word_with_a_sign_behind_it_counts_in_every_game(api, monkeypatch, game, word):
    """And is not read aloud then: it was meant for the game."""
    read = []
    monkeypatch.setattr(tts, "handle_chat", read.append)
    assert api.post(f"/api/{game}/config", {"enabled": True})["success"]
    if game == "drift":
        api.sim(type="like", username="luna", count=5)
    api.sim(type="chat", username="luna", message=word)
    api.sim(type="chat", username="luna", message="hello there")
    assert [event["message"] for event in read] == ["hello there"]


@pytest.mark.parametrize("game, kept", [("vault", "owed"), ("lamp", "owed"), ("stardrop", "gold"), ("pond", "bait"), ("guard", "bombs")])
def test_a_new_season_keeps_what_was_paid_for(api, arcade_clock, game, kept):
    module = getattr(arcade_clock.games, game)
    api.post(f"/api/{game}/config", {"enabled": True})
    paid = {"owed": [{"username": "mia", "nickname": "Mia", "avatar_remote": "", "gift": "Rose", "count": 1, "diamonds_total": 1}], "gold": {"mia": 5}, "bait": {"mia": ["rare"]}, "bombs": [{"lane": 0, "username": "mia", "nickname": "Mia"}]}[kept]
    with app.app_context():
        module._load()[kept] = paid
    assert api.post(f"/api/{game}/" + ("empty" if game == "pond" else "reset"))["success"]
    with app.app_context():
        assert module._load()[kept] == paid


def test_vault_and_lamplighter_wait_while_they_are_switched_off(api, arcade_clock):
    vault, lamp = arcade_clock.games.vault, arcade_clock.games.lamp
    api.post("/api/vault/config", {"enabled": True})
    with app.app_context():
        vault.tick()
        vault._load().update(phase="shut", pause_until=arcade_clock.now + 12)
    api.post("/api/vault/config", {"enabled": False})
    arcade_clock.now += 60
    assert round(api.get("/api/vault")["state"]["pause_left"]) == 12 and "Switch the game on first." in str(api.post("/api/vault/extra"))
    assert round(api.post("/api/vault/config", {"enabled": True})["state"]["pause_left"]) == 12
    api.post("/api/lamp/config", {"enabled": True})
    with app.app_context():
        lamp.tick()
        lamp._ship["boost_until"] = arcade_clock.now + 14
    api.post("/api/lamp/config", {"enabled": False})
    arcade_clock.now += 60
    api.post("/api/lamp/config", {"enabled": True})
    assert round(lamp._ship["boost_until"] - arcade_clock.now) == 14


def test_the_games_wait_while_tiktok_is_gone_for_a_moment(api):
    from tiknova import arcade
    try:
        engine.set_connected(True, True)
        assert arcade.waits() is False
        engine.set_connected(True, False)                                       # the stream goes on, nobody can answer
        assert arcade.waits() is True
        engine.set_connected(False, False)                                      # it is over: the streamer may try things out
        assert arcade.waits() is False
    finally:
        engine.set_connected(False)
    for name in ("clash", "comet", "drift", "guard", "island", "lamp", "pond", "rounds", "skyline", "stardrop", "titan", "treasure", "vault", "versus"):
        with open(f"{ROOT}/tiknova/{name}.py", encoding="utf-8") as handle:
            assert re.search(r"def _watch\(.*?\n\s+if arcade\.waits\(\):\n\s+continue\n\s+try:", handle.read(), re.S), name


def test_a_game_that_fails_does_not_cost_the_event(api, monkeypatch):
    from tiknova import arcade
    monkeypatch.setattr(arcade, "awake", lambda: 1 / 0)
    api.sim(type="gift", username="luna", gift="Rose", diamonds=1, count=2)
    assert session.gifts == 2 and api.get("/api/events")["events"]


def test_questions_that_were_taken_out_stay_out_on_a_new_computer(api):
    with app.app_context():
        backup.cfg_set("quiz_left_out", {"marks": ["capital:France"]})
        record = backup.build(shared=True)
        backup.cfg_set("quiz_left_out", {"marks": ["capital:Spain"]})
        backup._put(backup.read(record), True) if hasattr(backup, "_put") else None
    assert record["settings"]["quiz_left_out"] == {"marks": ["capital:France"]}


# ── Hotkeys ──────────────────────────────────────────────────────────────────


def test_one_key_listener_starts_at_a_time_and_none_is_left_behind(api, monkeypatch):
    """Two that begin at the same moment end the whole program on a Mac, and one that is stopped before it runs goes on for good."""
    begun, listening, most = [], set(), []

    class Listener(threading.Thread):
        """Like the one of pynput: ready a moment after it was started, and stop() does nothing before that."""
        def __init__(self, mapping):
            super().__init__(daemon=True)
            self.mapping, self.running, self.ready = mapping, False, threading.Event()

        def run(self):
            begun.append(self)
            most.append(len(begun))
            time.sleep(0.05)
            begun.remove(self)
            self.running = True
            listening.add(self)
            self.ready.set()

        def wait(self):
            self.ready.wait()

        def stop(self):
            if self.running:
                listening.discard(self)
    keyboard = types.ModuleType("pynput.keyboard")
    keyboard.GlobalHotKeys = Listener
    package = types.ModuleType("pynput")
    package.keyboard = keyboard
    monkeypatch.setitem(sys.modules, "pynput", package)
    monkeypatch.setitem(sys.modules, "pynput.keyboard", keyboard)
    monkeypatch.setattr(hotkeys.keys, "may_listen", lambda: True)
    rules = [api.post("/api/actions", rule("follow", name=f"r{number}"))["rule"]["id"] for number in range(4)]
    api.post("/api/hotkeys", {"list": [{"keys": f"f{number + 1}", "rule_id": number_} for number, number_ in enumerate(rules)]})
    for number in rules[:3]:                                                    # deleted one right after the other
        with app.app_context():
            hotkeys.drop_rule(number)
    assert max(most) == 1 and len(listening) == 1 and list(next(iter(listening)).mapping) == ["<f4>"]
    api.post("/api/hotkeys", {"list": []})
    assert not listening


# ── Quitting ─────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("way", [misc._quit_now, updater._quit])
def test_nobody_pays_for_what_quitting_cuts_off_and_everything_is_saved(api, monkeypatch, way):
    order, going = [], threading.Event()

    def look(_text):
        going.set()
        time.sleep(0.5)
        return []
    monkeypatch.setattr(songs, "find", look)
    save = server.save_everything
    monkeypatch.setattr(server, "save_everything", lambda: order.append("saved") or save())
    module = misc if way is misc._quit_now else updater
    monkeypatch.setattr(module.os, "_exit", lambda _code: order.append("gone"))
    api.post("/api/songs/config", {"enabled": True, "cost": 50, "who": "everyone"})
    give("luna", 100)
    api.sim(type="chat", username="luna", message="!sr some song")
    assert going.wait(5) and coins_of("luna") == 50
    way()
    assert order == ["saved", "gone"] and coins_of("luna") == 100


# ── What the viewers read ────────────────────────────────────────────────────


def test_the_song_player_is_told_the_language_of_the_stream(api):
    api.post("/api/i18n", {"language": "en", "audience": "de"})
    assert api.get("/api/widget_sync")["language"] == "de"


def test_the_rules_of_the_starter_pack_are_named_in_the_language_of_the_audience(api):
    api.post("/api/i18n", {"language": "de", "audience": "fr"})
    api.post("/api/actions/starter")
    api.post("/api/actions", rule("share", name="Mein eigener Name"))
    details = [item["detail"] for item in api.get("/api/interactions")["interactions"]]
    with app.app_context():
        assert i18n.t("Gift alert", "fr") in details and i18n.t("Gift alert", "de") not in details and "Mein eigener Name" in details


def test_a_gift_rule_from_an_earlier_version_is_still_known_as_the_usual_one(api):
    api.post("/api/i18n", {"language": "de", "audience": "ko"})
    with app.app_context():
        assert all(actions.usual_text(text) for text in ("{user} sent {count}x {gift}!", "{user} hat {count}x {gift} gesendet!", i18n.t("{user} sent {count}x {gift}!", "de"),
                                                         i18n.t("{user} sent {count}x {gift}!", "ko"), "{user} отправил {count}x {gift}!"))
        assert not actions.usual_text("{user} is great")


def test_a_test_alert_speaks_the_language_of_the_audience(api, sockets):
    api.post("/api/i18n", {"language": "en", "audience": "de"})
    page = sockets("alerts")
    page.events()
    api.post("/api/overlays/alerts/test", {"event_type": "follow"})
    with app.app_context():
        assert [data["text"] for name, data in page.events() if name == "show_alert"] == [i18n.t("{user} just followed!", "de").replace("{user}", "Test Viewer")]


def test_a_guess_may_be_written_the_way_the_page_writes_it():
    assert [guess.number(word) for word in ("142,984", "1,42,984", "12,34,567", "1.50", "12,5")] == [142984, 142984, 1234567, 1.5, 12.5]


def test_quitting_waits_for_an_update_that_is_being_put_in_place(monkeypatch, tmp_path):
    new, old = tmp_path / "unpacked" / "TikNova", tmp_path / "TikNova"
    new.parent.mkdir()
    new.write_text("new")
    old.write_text("old")
    held, rename = [], os.rename

    def slow(source, target):
        if source == str(new) and len(held) < 2:
            held.append(1)
            raise PermissionError("the virus scanner has it")
        rename(source, target)
    monkeypatch.setattr(updater.os, "rename", slow)
    swap = threading.Thread(target=updater._swap, args=({"kind": "file", "path": str(old)}, str(new)))
    swap.start()
    assert until(lambda: held)
    updater.let_it_finish()
    assert old.read_text() == "new"
    swap.join(5)
