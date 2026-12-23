"""Rules, coins, goals and hotkeys: what must hold when a stream is busy, when a service is gone and when something is deleted.

Many of these run real threads on purpose: the faults they guard against only showed when things happened at the same moment."""
import importlib.util
import json
import shutil
import subprocess
import sys
import threading
import time
import types
from pathlib import Path

import pytest
import requests

from tiknova import actions, economy, engine, games, goals, hotkeys, integrations, keys, obs, paths, state, timer, translate
from tiknova.core import ActionRule, GoalConfig, LiveEvent, Transaction, Viewer, app, as_int, cfg_get, cfg_set, cfg_update, db, ensure_schema, reset_config_cache, text
from tiknova.state import session

ROOT = Path(__file__).resolve().parent.parent


def rule(trigger_type, action_type="overlay", action=None, trigger=None, **extra):
    data = {"name": "r", "trigger_type": trigger_type, "trigger": trigger or {}, "action_type": action_type,
            "action": {"text": "{user}"} if action is None else action}
    data.update(extra)
    return data


def made(api, *args, **extra):
    answer = api.post("/api/actions", rule(*args, **extra))
    assert answer["success"], answer
    return answer["rule"]["id"]


def last(api, rule_id):
    return next(r["last"] for r in api.get("/api/actions")["rules"] if r["id"] == rule_id)


def until(true, seconds=10):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        found = true()
        if found:
            return found
        time.sleep(0.01)
    raise AssertionError("it did not happen in time")


def give(username, coins):
    with app.app_context():
        economy.earn(username, coins, "test", counts_for_level=False)
        db.session.commit()


def held(username):
    with app.app_context():
        return economy.balance(username)


@pytest.fixture(autouse=True)
def nothing_left_behind():
    """What still runs in the background ends before the next test begins. A job may go on in another lane, so look again."""
    yield
    while state._lanes:
        lanes = dict(state._lanes)
        state._lanes.clear()
        for workers in lanes.values():
            workers.shutdown(wait=True)


def together(*jobs):
    """Run all jobs at the same moment, each in a thread of its own, and hand on what goes wrong."""
    start, problems = threading.Barrier(len(jobs)), []

    def run(job):
        with app.app_context():
            start.wait(10)
            try:
                job()
            except Exception as error:  # noqa: BLE001
                problems.append(error)
    threads = [threading.Thread(target=run, args=(job,)) for job in jobs]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(60)
    assert not problems, problems


# ── Slow work holds up nothing else ──────────────────────────────────────────

@pytest.fixture()
def stuck(monkeypatch):
    """Everything outside TikNova hangs until the test is over: held keys, OBS, a webhook, the Minecraft server, the voice service."""
    release = threading.Event()

    def hang(*_args, **_kwargs):
        release.wait(20)
        raise requests.ConnectionError("gone")
    monkeypatch.setattr(keys, "press", hang)
    monkeypatch.setattr(obs, "set_scene", hang)
    monkeypatch.setattr(requests, "post", hang)
    monkeypatch.setattr(requests, "get", hang)
    monkeypatch.setattr(integrations, "minecraft_command", hang)
    from tiknova import tts
    monkeypatch.setattr(tts, "synthesize", hang)
    yield release
    release.set()


def test_an_alert_waits_for_no_key_and_no_service(api, sockets, stuck):
    """The alert of a gift came 45 seconds late while the voice service did not answer, and 20 seconds late behind held keys."""
    for action_type, action in (("keystroke", {"keys": "w", "hold_ms": 5000}), ("obs_scene", {"scene": "Big"}), ("webhook", {"url": "http://127.0.0.1:1/"}),
                                ("minecraft", {"command": "say hi"}), ("tts", {"text": "hi"})):
        made(api, "gift", action_type, action, trigger={"gift_name": "Lion"})
    made(api, "follow")
    page = sockets("alerts")
    for number in range(8):
        api.sim(type="gift", gift="Lion", diamonds=1, username=f"v{number}")
    started = time.monotonic()
    api.sim(type="follow", username="mia")
    until(lambda: any(name == "show_alert" and data["nickname"] == "Mia" for name, data in page.events()))
    assert time.monotonic() - started < 3 and not stuck.is_set()


def test_a_group_with_a_held_key_shows_its_alert_at_once_and_keeps_its_order(api, sockets, monkeypatch):
    """Ten gifts with the group "alert, hold a key, sound" stood behind each other, alerts and all."""
    done, release = [], threading.Event()
    monkeypatch.setattr(keys, "press", lambda *_: (release.wait(20), done.append("key")))
    real = actions.execute

    def noted(action_type, action, event, times=1):
        if action_type != "keystroke":
            done.append(f"{action_type} {event['username']}")
        return real(action_type, action, event, times)
    monkeypatch.setattr(actions, "execute", noted)
    parts = [made(api, "share"), made(api, "share", "keystroke", {"keys": "w"}), made(api, "share", "chat", {"text": "done"})]
    group = made(api, "gift", "group", {"rule_ids": parts, "mode": "all"})
    for number in range(9):
        api.sim(type="gift", gift="Rose", username=f"v{number}")
    until(lambda: len(done) == 9)
    assert done == [f"overlay v{number}" for number in range(9)]           # nine alerts, although the first key is still held
    release.set()
    until(lambda: len(done) == 27)
    for number in range(9):                                                # after the alert the key, and only then the line of the chatbot
        assert done.index(f"overlay v{number}") < done.index(f"chat v{number}")
        assert done[:done.index(f"chat v{number}")].count("key") > number
    until(lambda: last(api, group))
    assert last(api, group)["message"] == "Ran 3 rules"


def test_actions_of_one_kind_keep_the_order_of_the_events(api, sockets):
    made(api, "chat", "coins", {"amount": 1}, trigger={"keyword": "hi"})
    made(api, "chat", trigger={"keyword": "hi"}, action={"text": "{message}"})
    page = sockets("alerts")
    for number in range(30):
        api.sim(type="chat", username="mia", message=f"hi {number}")
    shown = []
    until(lambda: shown.extend(d["text"] for n, d in page.events() if n == "show_alert") or len(shown) == 30)
    assert shown == [f"hi {number}" for number in range(30)]


def test_a_picture_that_cannot_be_fetched_is_left_alone_for_a_while(monkeypatch):
    asked = []

    def gone(url, **_kwargs):
        asked.append(url)
        raise requests.ConnectionError("gone")
    monkeypatch.setattr(requests, "get", gone)
    monkeypatch.setattr(state, "run_async", lambda fn, *args: fn(*args))
    for _ in range(5):
        assert state.avatar_for("nobody_here", "https://example.test/a.jpg", keep=True) == "https://example.test/a.jpg"
    assert len(asked) == 1
    monkeypatch.setattr(state, "AVATAR_RETRY", -1)
    state.avatar_for("nobody_here", "https://example.test/a.jpg", keep=True)
    assert len(asked) == 2


def test_an_obs_that_does_not_answer_is_not_asked_for_every_gift(api, run_now, monkeypatch):
    asked = []

    def silent(key):
        asked.append(key)
        raise TimeoutError("timed out")
    monkeypatch.setattr(obs, "_new_client", silent)
    obs.disconnect()
    scene = made(api, "gift", "obs_scene", {"scene": "Big"})
    for _ in range(5):
        api.sim(type="gift", gift="Rose", username="mia")
    assert len(asked) == 1 and "OBS is not reachable" in last(api, scene)["message"]
    obs.disconnect()                                 # "Save and connect" asks in any case
    api.get("/api/obs/status")
    assert len(asked) == 2
    obs.disconnect()


# ── Paying for a rule ────────────────────────────────────────────────────────

def test_a_rule_that_fails_gives_the_coins_back(api, run_now, monkeypatch):
    monkeypatch.setattr(obs, "set_scene", lambda _name: (_ for _ in ()).throw(RuntimeError("OBS is not reachable.")))
    give("mia", 100)
    broken = made(api, "chat", "obs_scene", {"scene": "Big"}, trigger={"keyword": "!big", "cost": 40})
    api.sim(type="chat", username="mia", message="!big")
    assert held("mia") == 100 and not last(api, broken)["ok"]
    assert [t["delta"] for t in api.get("/api/economy/transactions?username=mia")["transactions"]][:2] == [40, -40]
    with app.app_context():
        assert Viewer.query.filter_by(username="mia").first().total_earned == 0      # coins that come back do not raise the level
    works = made(api, "chat", trigger={"keyword": "!small", "cost": 40})
    api.sim(type="chat", username="mia", message="!small")
    assert held("mia") == 60 and last(api, works)["ok"]


@pytest.mark.parametrize("at_once", [True, False])
def test_speech_nobody_heard_gives_the_coins_back(api, monkeypatch, request, at_once):
    """The rule only handed the text over and called that a success, so a viewer paid for silence when the voice service was gone."""
    from tiknova import tts
    if at_once:
        request.getfixturevalue("run_now")
    works = [False, True]

    def voice(*_args):
        if works.pop(0):
            return "/tts/hi.mp3"
        raise tts.SpeechError("The voice service did not answer.")
    monkeypatch.setattr(tts, "synthesize", voice)
    give("mia", 100)
    says = made(api, "chat", "tts", {"text": "{message}"}, trigger={"keyword": "!say", "cost": 40})
    api.sim(type="chat", username="mia", message="!say hello")
    until(lambda: last(api, says))
    until(lambda: held("mia") == 100)
    assert last(api, says)["message"] == "The speech could not be made."
    api.sim(type="chat", username="mia", message="!say hello")
    until(lambda: last(api, says)["ok"])
    assert held("mia") == 60


def test_a_group_fails_only_if_all_of_it_fails(api, run_now, monkeypatch):
    monkeypatch.setattr(obs, "set_scene", lambda _name: (_ for _ in ()).throw(RuntimeError("OBS is not reachable.")))
    give("mia", 100)
    scenes = [made(api, "share", "obs_scene", {"scene": name}) for name in ("One", "Two")]
    group = made(api, "chat", "group", {"rule_ids": scenes, "mode": "all"}, trigger={"keyword": "!go", "cost": 30})
    api.sim(type="chat", username="mia", message="!go")
    assert held("mia") == 100 and not last(api, group)["ok"] and last(api, group)["message"] == "OBS is not reachable."
    alert = made(api, "share")
    half = made(api, "chat", "group", {"rule_ids": scenes + [alert], "mode": "all"}, trigger={"keyword": "!half", "cost": 30})
    api.sim(type="chat", username="mia", message="!half")
    assert held("mia") == 70 and last(api, half)["ok"] and last(api, half)["message"] == "Ran 1 of 3 rules"


def test_a_viewer_without_coins_starts_no_pause(api, run_now):
    give("rich", 50)
    ran = made(api, "chat", trigger={"keyword": "!go", "cost": 50}, cooldown_seconds=600)
    api.sim(type="chat", username="poor", message="!go")
    assert last(api, ran) is None
    api.sim(type="chat", username="rich", message="!go")
    assert last(api, ran)["ok"] and held("rich") == 0


def test_a_viewer_without_coins_cannot_block_a_command(api, sockets):
    """Somebody without coins typed !vip once a minute, and nobody else could use it."""
    api.post("/api/commands", {"command": "vip", "response_template": "{user} is a VIP", "cooldown_seconds": 60, "coin_cost": 50})
    give("rich", 50)
    page = sockets("chat")
    for username in ("poor", "poor", "poor", "rich", "poor"):
        api.sim(type="chat", username=username, message="!vip")
    said = [data["text"] for name, data in page.events() if name == "chatbot_message"]
    assert said == ["Poor needs 50 Coins for !vip.", "Rich is a VIP"] and held("rich") == 0


# ── Coins and goals when much happens at once ────────────────────────────────

def test_no_coin_is_lost_or_paid_twice_in_a_burst(api):
    """Rules, games and events change the same balance in different threads. Some of the coins they gave were missing afterwards."""
    give("mia", 1000)

    def earns():
        for _ in range(40):
            economy.earn("mia", 3, "burst")
            db.session.commit()

    def spends():
        for _ in range(40):
            economy.spend("mia", 2, "burst")
            db.session.commit()
    together(*[earns] * 5, *[spends] * 3)
    assert held("mia") == 1000 + 5 * 40 * 3 - 3 * 40 * 2
    with app.app_context():
        assert db.session.query(db.func.sum(Transaction.delta)).filter_by(username="mia").scalar() == held("mia")
        assert Viewer.query.filter_by(username="mia").first().total_earned == 5 * 40 * 3


def test_the_last_coins_can_be_spent_only_once(api):
    give("mia", 50)
    paid = []

    def pays():
        paid.append(economy.spend("mia", 50, "one song"))
        db.session.commit()
    together(*[pays] * 8)
    assert sorted(paid) == [False] * 7 + [True] and held("mia") == 0


def test_rules_and_events_together_lose_nothing(api):
    """The same through the front door: a gift rush with rules that give coins and move a goal, while the minute of watching is paid."""
    api.post("/api/economy/config", {"coins_per_gift_diamond": 1, "coins_per_minute": 5})
    counted = api.post("/api/goals", {"name": "Votes", "goal_type": "custom", "target_value": 100000})["goal"]["id"]
    made(api, "gift", "coins", {"amount": 7})
    made(api, "gift", "goal", {"goal_id": counted, "mode": "add", "amount": 2})

    def gifts():
        for _ in range(25):
            engine.dispatch(engine.make_event("gift", "mia", gift="Rose", diamonds=1, count=1))

    def by_hand():
        for _ in range(25):
            assert goals.change(counted, "add", 1)

    def watching():
        for _ in range(10):
            economy.tick_watch_time()
    engine.dispatch(engine.make_event("gift", "mia", gift="Rose", diamonds=1, count=1))
    together(gifts, gifts, by_hand, watching)
    until(lambda: api.get("/api/goals")["goals"][0]["current_value"] == 51 * 2 + 25)
    until(lambda: held("mia") == 51 * (1 + 7) + 10 * 5)


def test_paying_a_winner_and_saving_a_setting_do_not_wait_for_each_other(api):
    """A game that pays its winner and then saves itself held the database and waited for the settings, while somebody who
    saved a setting did it the other way round. Both stood still for 15 seconds."""
    paid = threading.Event()

    def game():
        economy.earn("mia", 5, "prize")              # from here on this thread holds the database
        paid.set()
        time.sleep(0.3)                              # long enough for the other one to stand in cfg_set
        cfg_set("game_probe", {"a": 1})

    def dashboard():
        paid.wait(5)
        cfg_update("other_probe", {"b": 2})
    started = time.monotonic()
    together(game, dashboard)
    assert time.monotonic() - started < 5 and held("mia") == 5


def test_coins_a_rule_takes_never_go_below_zero(api, run_now):
    give("mia", 30)
    made(api, "chat", "coins", {"amount": -50}, trigger={"keyword": "!lose"})
    api.sim(type="chat", username="mia", message="!lose")
    assert held("mia") == 0
    assert api.get("/api/economy/transactions?username=mia")["transactions"][0]["delta"] == -30


def test_all_balances_can_be_reduced_in_one_go(api):
    give("mia", 101); give("tom", 7)
    api.post("/api/economy/halve", {"percent": 50})
    assert (held("mia"), held("tom")) == (50, 3)


# ── One row per viewer ───────────────────────────────────────────────────────

def test_two_rules_that_greet_a_newcomer_create_one_viewer(api):
    """Both looked, both found nobody, and both made a viewer. The coins of the second one were out of reach."""
    for number in range(5):
        def greets(username=f"new{number}"):
            economy.earn(username, 5, "welcome")
            db.session.commit()
        together(*[greets] * 6)
    with app.app_context():
        assert [(v.username, v.coins) for v in Viewer.query.order_by(Viewer.username)] == [(f"new{number}", 30) for number in range(5)]


def test_viewers_an_older_version_stored_twice_become_one():
    with app.app_context():
        db.session.execute(text('DROP INDEX "ix_viewer_username"'))
        db.session.execute(text('CREATE INDEX "ix_viewer_username" ON "viewer" (username)'))       # as the versions before had it
        db.session.execute(text("""INSERT INTO viewer (username, nickname, coins, watch_time, total_gifts_coins, total_earned, total_likes, total_messages, last_seen)
            VALUES ('mia', 'Mia', 100, 10, 5, 120, 7, 1, '2026-01-01 10:00:00.000000'), ('mia', 'Mia M', 20, NULL, 0, 20, 3, 2, '2026-02-01 10:00:00.000000'),
                   ('tom', 'Tom', 9, 1, 0, 9, 0, 0, NULL)"""))
        db.session.commit()
        ensure_schema()
        ensure_schema()                                       # a second start changes nothing
        rows = [(v.username, v.nickname, v.coins, v.watch_time, v.total_gifts_coins, v.total_earned, v.total_likes, v.total_messages)
                for v in Viewer.query.order_by(Viewer.username)]
        assert rows == [("mia", "Mia M", 120, 10, 5, 140, 10, 3), ("tom", "Tom", 9, 1, 0, 9, 0, 0)]
        unique = [row for row in db.session.execute(text("PRAGMA index_list('viewer')")) if row[1] == "ix_viewer_username"]
        assert unique and unique[0][2] == 1


# ── Levels by watching ───────────────────────────────────────────────────────

def watch(usernames, minutes=1):
    with app.app_context():
        for username in usernames:
            economy.viewer(username, username.title())
            session.remember(username, username.title(), "")
        db.session.commit()
        for _ in range(minutes):
            economy.tick_watch_time()


def test_a_level_reached_by_watching_is_announced_in_one_line(api, sockets):
    api.post("/api/economy/config", {"coins_per_minute": 10, "level_points": 20, "announce_levels": True})
    points = api.post("/api/goals", {"name": "Coins", "goal_type": "points", "target_value": 1000})["goal"]["id"]
    page = sockets("points")
    names = [f"v{number}" for number in range(8)]
    watch(names, minutes=1)
    assert not [name for name, _ in page.events() if name == "level_up"]
    watch(names, minutes=1)
    happened = page.events()
    assert len([1 for name, _ in happened if name == "level_up"]) == economy.LEVEL_UPS_SHOWN
    said = [data["text"] for name, data in happened if name == "chatbot_message"]
    assert len(said) == 1 and said[0].endswith("and 3 more reached level 2!") and said[0].count("V") == 5
    assert next(g for g in api.get("/api/goals")["goals"] if g["id"] == points)["current_value"] == 8 * 2 * 10


def test_subscribers_earn_their_bonus_for_watching_too(api):
    api.post("/api/economy/config", {"coins_per_minute": 2, "subscriber_multiplier": 3})
    api.sim(type="chat", username="sub", subscriber=True)
    api.sim(type="chat", username="fan")
    with app.app_context():
        economy.tick_watch_time()
    assert (held("sub"), held("fan")) == (6, 2)


# ── Once for every gift of a combo ───────────────────────────────────────────

def test_a_combo_can_press_the_key_once_for_every_gift(api, run_now, monkeypatch):
    pressed = []
    monkeypatch.setattr(keys, "press", lambda text, hold: pressed.append(text))
    old = made(api, "gift", "keystroke", {"keys": "a"}, trigger={"gift_name": "Rose"})
    made(api, "gift", "keystroke", {"keys": "b"}, trigger={"gift_name": "Rose", "per_gift": True, "per_gift_most": 100})
    made(api, "gift", "keystroke", {"keys": "c"}, trigger={"gift_name": "Rose", "per_gift": True})
    api.sim(type="gift", gift="Rose", diamonds=1, count=60, username="mia")
    assert (pressed.count("a"), pressed.count("b"), pressed.count("c")) == (1, 60, 20)       # as before, every one, and up to the limit
    with app.app_context():                          # a rule stored by an older version knows nothing of this and stays as it was
        stored = db.session.get(ActionRule, old)
        stored.trigger_config_json = json.dumps({"who": "everyone", "gift_name": "Rose"})
        db.session.commit()
    pressed.clear()
    api.sim(type="gift", gift="Rose", diamonds=1, count=60, username="mia")
    assert pressed.count("a") == 1


def test_per_gift_adds_up_what_can_be_added_up(api, run_now, sockets):
    each = {"per_gift": True, "per_gift_most": 50}
    votes = api.post("/api/goals", {"name": "Votes", "goal_type": "custom", "target_value": 1000})["goal"]["id"]
    api.post("/api/timer/reset")
    before = api.get("/api/timer")["timer"]["remaining"]
    api.post("/api/economy/config", {"coins_per_gift_diamond": 0})
    for action_type, action in (("coins", {"amount": 5}), ("timer_add", {"seconds": 10}), ("goal", {"goal_id": votes, "mode": "add", "amount": 2}),
                                ("control", {"do": "wins_more"}), ("overlay", None)):
        made(api, "gift", action_type, action, trigger=each)
    page = sockets("alerts")
    api.sim(type="gift", gift="Rose", diamonds=1, count=20, username="mia")
    assert held("mia") == 100 and api.get("/api/timer")["timer"]["remaining"] == before + 200
    assert api.get("/api/goals")["goals"][0]["current_value"] == 40 and api.get("/api/games")["games"]["wingoal"]["wins"] == 20
    assert [name for name, _ in page.events()].count("show_alert") == 1        # twenty alerts would only cover each other


def test_a_combo_that_jumps_over_the_wins_to_reach_celebrates(api, run_now, monkeypatch):
    told = []
    monkeypatch.setattr(games, "emit", lambda name, data, **_kwargs: told.append(data["event"]) if name == "game_updated" else None)
    api.post("/api/games/wingoal/config", {"target": 10, "wins": 8})
    made(api, "gift", "control", {"do": "wins_more"}, trigger={"per_gift": True})
    api.sim(type="gift", gift="Rose", diamonds=1, count=5, username="mia")
    assert api.get("/api/games")["games"]["wingoal"]["wins"] == 13 and told.count("reached") == 1
    api.post("/api/games/wingoal/add", {"amount": 1})
    api.post("/api/games/wingoal/add", {"amount": -4})                         # going back to ten is no reason to celebrate
    assert told.count("reached") == 1


def test_a_combo_is_paid_once(api, run_now, monkeypatch):
    pressed = []
    monkeypatch.setattr(keys, "press", lambda text, hold: pressed.append(text))
    api.post("/api/economy/config", {"coins_per_gift_diamond": 0})
    give("mia", 100)
    made(api, "gift", "keystroke", {"keys": "a"}, trigger={"per_gift": True, "cost": 30}, user_cooldown_seconds=60)
    for _ in range(2):
        api.sim(type="gift", gift="Rose", diamonds=1, count=5, username="mia")
    assert len(pressed) == 5 and held("mia") == 70


def test_a_sound_for_every_gift_is_one_message(api, run_now, sockets):
    (Path(paths.SOUNDS_DIR) / "pop.mp3").write_bytes(b"x")
    made(api, "gift", "sound", {"sound_file": "pop.mp3"}, trigger={"per_gift": True})
    page = sockets("alerts")
    api.sim(type="gift", gift="Rose", diamonds=1, count=12, username="mia")
    assert [data["times"] for name, data in page.events() if name == "play_sound"] == [12]


def test_every_gift_of_a_combo_draws_from_a_group_anew(api, run_now, monkeypatch):
    pressed = []
    monkeypatch.setattr(keys, "press", lambda text, hold: pressed.append(text))
    members = [made(api, "share", "keystroke", {"keys": key}) for key in "abc"]
    made(api, "gift", "group", {"rule_ids": members, "mode": "random"}, trigger={"per_gift": True, "per_gift_most": 200})
    api.sim(type="gift", gift="Rose", diamonds=1, count=200, username="mia")
    assert len(pressed) == 200 and set(pressed) == {"a", "b", "c"}


# ── Rules that run a game, the timer or the songs ────────────────────────────

def control(api, what):
    return api.post(f"/api/actions/{made(api, 'chat', 'control', {'do': what}, trigger={'keyword': '!x'})}/run")


def test_a_hotkey_counts_a_win(api, run_now):
    win = made(api, "chat", "control", {"do": "wins_more"}, trigger={"keyword": "!win"})
    with app.app_context():
        hotkeys._run(win)
        hotkeys._run(win)
    assert api.get("/api/games")["games"]["wingoal"]["wins"] == 2
    assert control(api, "wins_less")["success"] and api.get("/api/games")["games"]["wingoal"]["wins"] == 1


def test_a_rule_starts_a_poll_but_never_starts_a_running_game_again(api):
    assert control(api, "poll_start")["success"]
    api.sim(type="chat", username="mia", message="1")
    again = control(api, "poll_start")
    assert not again["success"] and again["error"] == "That game is already running."
    assert api.get("/api/games")["games"]["poll"]["total"] == 1                # the vote is still there
    assert control(api, "poll_stop")["success"] and not control(api, "poll_stop")["success"]
    for game in ("coinmatch", "battle", "penalty", "pointsdrop"):
        assert control(api, game + "_start")["success"] and api.get("/api/games")["games"][game]["running"], game


def test_every_choice_of_the_control_action_does_something(api, monkeypatch):
    from tiknova import music
    skipped = []
    monkeypatch.setattr(music, "control", lambda what: skipped.append(what))
    assert not control(api, "song_skip")["success"]                            # nothing plays
    monkeypatch.setattr(music, "playing", lambda: object())
    assert control(api, "song_skip")["success"] and skipped == ["skip"]
    assert control(api, "timer_start")["success"] and api.get("/api/timer")["timer"]["running"]
    assert control(api, "timer_toggle")["success"] and not api.get("/api/timer")["timer"]["running"]
    assert control(api, "timer_toggle")["success"] and control(api, "timer_pause")["success"] and not api.get("/api/timer")["timer"]["running"]
    api.post("/api/timer/add", {"seconds": 600})
    assert control(api, "timer_reset")["success"] and api.get("/api/timer")["timer"]["remaining"] == 3600
    with app.app_context():
        for what in actions.CONTROLS:
            about, do = what.split("_")
            assert about in ("wins", "timer", "song") or (about in games._ACTIONS and do in ("start", "stop"))
    page, script = (ROOT / "templates/dashboard/_modals.html").read_text("utf-8"), (ROOT / "static/js/dashboard/actions.js").read_text("utf-8")
    for what in actions.CONTROLS:
        assert f'<option value="{what}">' in page and what + ": " in script
    assert json.dumps(list(actions.PER_GIFT)) in script


# ── Goals ────────────────────────────────────────────────────────────────────

def test_a_goal_for_the_viewer_count_celebrates_once(api, sockets):
    """With 120 viewers the bar stood at 20 of 100, and the celebration went off every few seconds."""
    api.post("/api/goals", {"name": "100 here", "goal_type": "viewers", "target_value": 100, "on_complete": "repeat"})
    page = sockets("goals")
    reached = 0
    for count, all_so_far in ((60, 0), (120, 1), (121, 1), (98, 1), (103, 1), (91, 1), (130, 1), (80, 1), (105, 2), (99, 2), (100, 2)):
        api.sim(type="viewer_count", count=count)
        reached += [name for name, _ in page.events()].count("goal_reached")
        goal = api.get("/api/goals")["goals"][0]
        assert (goal["current_value"], goal["target_value"], goal["on_complete"], reached) == (count, 100, "stay", all_so_far)


def test_a_viewer_goal_that_becomes_another_goal_does_what_the_editor_showed(api, client):
    goal = api.post("/api/goals", {"name": "G", "goal_type": "viewers", "target_value": 10, "on_complete": "repeat"})["goal"]     # as older versions stored it
    assert goal["on_complete"] == "stay"
    assert client.put(f"/api/goals/{goal['id']}", json={"goal_type": "like"}).get_json()["goal"]["on_complete"] == "stay"         # only what was changed is sent


def test_a_goal_for_a_few_viewers_can_be_reached_again_in_the_next_stream(api, sockets):
    api.post("/api/goals", {"name": "3 here", "goal_type": "viewers", "target_value": 3})
    page = sockets("goals")
    for count in (1, 3, 2, 3, 0, 1, 3):
        api.sim(type="viewer_count", count=count)
    assert [name for name, _ in page.events()].count("goal_reached") == 2


def test_a_viewer_goal_with_another_target_or_a_new_one_can_be_reached(api, client, sockets):
    """That the old target was celebrated says nothing about the new one, nor about the next goal that gets the same number."""
    goal = api.post("/api/goals", {"name": "100 here", "goal_type": "viewers", "target_value": 100})["goal"]["id"]
    page = sockets("goals")

    def reached(*counts):
        for count in counts:
            api.sim(type="viewer_count", count=count)
        return [name for name, _ in page.events()].count("goal_reached")
    assert reached(105) == 1
    client.put(f"/api/goals/{goal}", json={"target_value": 110})
    assert reached(108, 112, 113) == 1
    client.delete(f"/api/goals/{goal}")
    api.post("/api/goals", {"name": "110 again", "goal_type": "viewers", "target_value": 110})
    assert reached(114, 115) == 1


def test_saving_a_goal_keeps_the_steps_it_raises_its_target_by(api, client):
    goal = api.post("/api/goals", {"name": "G", "goal_type": "custom", "target_value": 100, "on_complete": "raise"})["goal"]["id"]
    api.post(f"/api/goals/{goal}/change", {"amount": 150})
    assert api.get("/api/goals")["goals"][0]["target_value"] == 200
    client.put(f"/api/goals/{goal}", json={"name": "New name", "target_value": 200})
    api.post(f"/api/goals/{goal}/change", {"amount": 60})
    assert api.get("/api/goals")["goals"][0]["target_value"] == 300              # steps of 100, not of 200
    assert api.post(f"/api/goals/{goal}/reset")["goal"]["target_value"] == 100
    client.put(f"/api/goals/{goal}", json={"target_value": 50})
    api.post(f"/api/goals/{goal}/change", {"amount": 50})
    assert api.get("/api/goals")["goals"][0]["target_value"] == 100              # a target somebody typed is the new step


def test_a_like_storm_does_not_send_the_goals_for_every_like(api, client, sockets, run_now):
    goal = api.post("/api/goals", {"name": "Likes", "goal_type": "like", "target_value": 500})["goal"]["id"]
    alert = made(api, "share")
    client.put(f"/api/goals/{goal}", json={"rule_id": alert})
    page = sockets("goals")
    for number in range(300):
        engine.dispatch(engine.make_event("like", f"v{number % 7}", count=2))
    assert [name for name, _ in page.events()].count("goals_updated") < 100
    with app.app_context():
        goals.settle()                               # what the housekeeping does every second
    assert api.get("/api/goals")["goals"][0]["current_value"] == 600 and last(api, alert)["ok"]


def test_who_was_last_is_stored_later_but_shown_at_once(api):
    stored = []
    for number in range(20):
        api.sim(type="chat", username=f"v{number}", message="hi")
        with app.app_context():
            stored.append(cfg_get("lastx").get("commenter"))
    assert api.get("/api/lastx")["lastx"]["commenter"]["username"] == "v19" and stored == [None] * 20
    with app.app_context():
        state.lastx_save()
        reset_config_cache()
        assert cfg_get("lastx")["commenter"]["username"] == "v19"


def test_storing_likes_does_not_hold_up_events(api):
    with app.app_context():
        economy.viewer("v3", "Old name").total_likes = 5
        db.session.commit()
    for number in range(500):
        session.remember(f"v{number}", f"V {number}", "")
        economy.unsaved_likes[f"v{number}"] = number + 1
    done = []

    def store():
        with app.app_context():
            engine.save_likes()
            done.append(True)
    with engine._lock:                               # an event is just being handled
        other = threading.Thread(target=store)
        other.start()
        other.join(20)
        assert done
    with app.app_context():
        rows = {v.username: v for v in Viewer.query.all()}
        assert len(rows) == 500 and rows["v3"].total_likes == 9 and rows["v499"].total_likes == 500
        assert rows["v3"].nickname == "V 3" and rows["v499"].coins == 0 and rows["v499"].last_seen
    assert not economy.unsaved_likes


# ── Test viewers ─────────────────────────────────────────────────────────────

def test_viewers_of_test_events_can_be_taken_out_again(api):
    """After trying the overlays, "stream_queen" led the all-time gifters on stream, and only "Forget all viewers" helped."""
    engine.dispatch(engine.make_event("gift", "regular", gift="Rose", diamonds=1, count=2))
    engine.dispatch(engine.make_event("follow", "regular"))
    api.sim(type="gift", username="stream_queen", gift="Lion", diamonds=29999)
    api.sim(type="follow", username="stream_queen")
    api.sim(type="like", username="stream_queen", count=50)
    api.sim(type="chat", username="regular", message="hi")                  # a test with the name of somebody real makes nobody a test
    api.sim(type="gift", username="comes_later", gift="Rose")
    engine.dispatch(engine.make_event("chat", "comes_later", message="now for real"))
    users = api.get("/api/economy/users")
    assert users["tests"] == 1 and {u["username"]: u["made_up"] for u in users["users"]} == {"regular": False, "stream_queen": True, "comes_later": False}
    assert [g["name"] for g in api.get("/api/gifts")["gifts"]] == ["Rose"]    # nor does a made-up gift enter the catalogue
    assert api.post("/api/economy/users/forget", {"tests": True})["removed"] == 1
    with app.app_context():
        engine.save_likes()
        assert {v.username for v in Viewer.query.all()} == {"regular", "comes_later"}
        assert not LiveEvent.query.filter_by(username="stream_queen").count() and not Transaction.query.filter_by(username="stream_queen").count()
        reset_config_cache()
        assert "follower" not in cfg_get("lastx")
    assert api.get("/api/leaderboard?kind=alltime_gifters")["rows"][0]["username"] == "regular"
    assert [row["username"] for row in api.get("/api/leaderboard?kind=gifters")["rows"]] == ["regular", "comes_later"]
    assert api.get("/api/stats")["gifts"]["top_gift"] is None
    assert "follower" not in api.get("/api/lastx")["lastx"]


def test_a_test_viewer_stays_one_after_everybody_was_forgotten(api):
    api.sim(type="gift", username="stream_queen", gift="Lion", diamonds=100)
    api.post("/api/economy/reset", {"everything": True})
    api.sim(type="gift", username="stream_queen", gift="Lion", diamonds=100)
    assert [(u["username"], u["made_up"]) for u in api.get("/api/economy/users")["users"]] == [("stream_queen", True)]


def test_the_test_button_of_a_rule_makes_no_real_viewer(api):
    coins = made(api, "follow", "coins", {"amount": 5})
    assert api.post(f"/api/actions/{coins}/test")["success"]
    assert [u["made_up"] for u in api.get("/api/economy/users")["users"]] == [True]


def test_one_viewer_can_be_removed(api):
    for username in ("mia", "tom"):
        engine.dispatch(engine.make_event("chat", username, message="hi"))
        give(username, 10)
    assert api.post("/api/economy/users/forget", {"username": "mia"})["removed"] == 1
    assert [u["username"] for u in api.get("/api/economy/users")["users"]] == ["tom"]
    assert [m["username"] for m in api.get("/api/chat?limit=10")["messages"]] == ["tom"]
    assert api.post("/api/economy/users/forget", {"username": "mia"})["success"] is False
    assert api.post("/api/economy/users/forget", {})["success"] is False and held("tom") == 10


# ── Deleting a rule ──────────────────────────────────────────────────────────

def test_a_deleted_rule_is_run_by_nothing_and_its_number_is_not_used_again(api, client):
    keep, gone = made(api, "share"), made(api, "share")
    group = made(api, "share", "group", {"rule_ids": [keep, gone], "mode": "all"})
    api.post("/api/hotkeys", {"list": [{"keys": "ctrl+1", "rule_id": gone}, {"keys": "ctrl+2", "rule_id": keep}]})
    api.post("/api/wheel", {"segments": [{"label": "A", "rule_id": gone, "weight": 3}, {"label": "B", "rule_id": keep}]})
    api.post("/api/timer/config", {"on_end_rule": gone})
    api.post("/api/giveaway/config", {"rule_id": gone})
    api.post("/api/goals", {"name": "G", "goal_type": "like", "target_value": 5, "rule_id": gone})
    assert client.delete(f"/api/actions/{gone}").get_json()["success"]
    assert [item["rule_id"] for item in api.get("/api/hotkeys")["list"]] == [keep]
    segments = api.get("/api/wheel")["wheel"]["segments"]
    assert [(s["label"], s["rule_id"], s["weight"]) for s in segments] == [("A", None, 3), ("B", keep, 1)]
    assert api.get("/api/timer")["timer"]["on_end_rule"] == 0 and api.get("/api/goals")["goals"][0]["rule_id"] == 0
    assert next(r for r in api.get("/api/actions")["rules"] if r["id"] == group)["action"]["rule_ids"] == [keep]
    with app.app_context():
        assert cfg_get("giveaway")["rule_id"] == 0
    client.delete(f"/api/actions/{group}")
    assert made(api, "share") > group                # a Stream Deck button of the deleted rule must not run the next one


@pytest.mark.parametrize("place", ["hotkeys", "wheel", "group", "goal", "timer", "giveaway"])
def test_a_link_an_older_version_left_behind_does_not_run_a_new_rule(api, place):
    """Older versions left the number of a deleted rule in the hotkeys and elsewhere, and SQLite gives it to the next rule."""
    first = made(api, "share")
    gone = first + 1                                 # was deleted before the update, so nothing cleaned up behind it
    with app.app_context():
        cfg_set("rules", {})
        if place == "hotkeys":
            cfg_set("hotkeys", {"list": [{"keys": "ctrl+1", "rule_id": gone}]})
        elif place == "wheel":
            cfg_set("wheel", {"segments": [{"label": "A", "rule_id": gone}, {"label": "B", "rule_id": None}]})
        elif place in ("timer", "giveaway"):
            cfg_set(place, {"on_end_rule" if place == "timer" else "rule_id": gone})
        elif place == "goal":
            db.session.add(GoalConfig(name="G", goal_type="like", target_value=5, on_reach_rule=gone))
            db.session.commit()
        else:
            db.session.get(ActionRule, first).action_type = "group"
            db.session.get(ActionRule, first).action_config_json = json.dumps({"rule_ids": [gone], "mode": "all"})
            db.session.commit()
    assert made(api, "share") == gone + 1


# ── One feature's mistake ────────────────────────────────────────────────────

@pytest.mark.parametrize("sign", ["²", "٣", "①"])
def test_a_strange_digit_in_chat_does_not_stop_the_rules(api, run_now, sign):
    api.post("/api/games/poll/start")
    seen = made(api, "chat", trigger={"keyword": sign, "match": "contains"})
    api.sim(type="chat", username="mia", message=sign)
    assert last(api, seen)["ok"]
    made_to_pay = made(api, "chat", trigger={"keyword": "!send"})
    api.sim(type="chat", username="mia", message=f"!send {sign} @tom")
    assert last(api, made_to_pay)["ok"]


def test_a_broken_game_does_not_take_the_alert_with_it(api, sockets, run_now, monkeypatch):
    def broken(*_args, **_kwargs):
        raise ValueError("a mistake")
    for module, name in ((games, "on_gift"), (games, "on_like"), (games, "on_message"), (timer, "on_event"), (translate, "on_chat"), (goals, "add")):
        monkeypatch.setattr(module, name, broken)
    page = sockets("alerts")
    for kind in ("gift", "like", "chat", "follow"):
        made(api, kind, trigger={"keyword": "hello"})
        api.sim(type=kind, username="mia", message="hello")
    happened = [name for name, _ in page.events()]
    assert happened.count("show_alert") == 4 and happened.count("live_event") == 3


def test_a_number_beyond_all_limits_is_read_as_the_default():
    assert as_int("1e999", 7) == 7 and as_int(float("inf"), 7, 0, 5) == 5 and as_int("nan", 3) == 3


# ── Keys on a Mac ────────────────────────────────────────────────────────────

def test_a_mac_that_blocks_keys_says_so(api, monkeypatch):
    """macOS gives no error: the dashboard said "listening", and nothing happened."""
    allowed = {"listen": False, "press": False}

    class Listener:
        def __init__(self, mapping):
            self.mapping = mapping
        start = stop = wait = lambda self: None
    keyboard = types.SimpleNamespace(GlobalHotKeys=Listener, Controller=object, Key=object)
    monkeypatch.setitem(sys.modules, "pynput", types.SimpleNamespace(keyboard=keyboard))
    monkeypatch.setitem(sys.modules, "pynput.keyboard", keyboard)
    monkeypatch.setitem(sys.modules, "Quartz", types.SimpleNamespace(CGPreflightListenEventAccess=lambda: allowed["listen"]))
    monkeypatch.setitem(sys.modules, "HIServices", types.SimpleNamespace(AXIsProcessTrusted=lambda: allowed["press"]))
    run = made(api, "share")
    monkeypatch.setattr(sys, "platform", "darwin")
    try:
        blocked = api.post("/api/hotkeys", {"list": [{"keys": "ctrl+1", "rule_id": run}]})["status"]
        assert not blocked["active"] and "Input Monitoring" in blocked["reason"]
        usable = api.get("/api/integrations/keys")
        assert not usable["available"] and "Accessibility" in usable["reason"]
        with pytest.raises(RuntimeError, match="Accessibility"):
            keys.press("w")
        allowed.update(listen=True, press=True)       # allowed while TikNova runs
        assert api.get("/api/hotkeys")["status"] == {"active": True, "reason": ""} and api.get("/api/integrations/keys")["available"]
        monkeypatch.setattr(sys, "platform", "linux")
        allowed.update(listen=False, press=False)     # nobody else is asked
        assert api.get("/api/hotkeys")["status"]["active"]
    finally:
        api.post("/api/hotkeys", {"list": []})


def test_what_a_mac_streamer_is_told_can_be_translated():
    """The collector of texts passes over a sentence that starts with "macOS" or has a > in it, and takes a selector for one."""
    spec = importlib.util.spec_from_file_location("i18n_build", ROOT / "scripts" / "i18n_build.py")
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    for name, setting in (("hotkeys", "Input Monitoring"), ("keys", "Accessibility")):
        assert any(setting in said for said in build.said_by_server((ROOT / "tiknova" / f"{name}.py").read_text("utf-8")))
    assert not [found for found in build.from_strings((ROOT / "static/js/dashboard/core.js").read_text("utf-8")) if "textarea" in found]


# ── The pages ────────────────────────────────────────────────────────────────

@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_pages_of_goals_dock_and_saving():
    """The Goals table under a rush of likes, the goal editor, the dock's Reset, and fields whose value was refused."""
    result = subprocess.run(["node", str(ROOT / "tests" / "round2_rules_check.js")], capture_output=True, encoding="utf-8", timeout=60)
    assert result.returncode == 0, result.stdout + result.stderr
