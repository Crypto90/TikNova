"""Faults an audit found in the giveaway, the wheel, the subathon timer, the coins between viewers and the small games."""
import json
import random
import shutil
import subprocess
import threading
import time
from pathlib import Path

import pytest

from tiknova import actions, backup, chatbot, economy, engine, games, giveaway, server, standstill, timer, tts, updater, wheel
from tiknova.core import LiveEvent, Viewer, app, cfg_get, cfg_set, db

ROOT = Path(__file__).resolve().parent.parent


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture()
def clock(api, monkeypatch):
    clock = Clock()
    monkeypatch.setattr(giveaway, "clock", clock)
    monkeypatch.setattr(giveaway, "_rng", random.Random(7))
    api.post("/api/giveaway/config", {"prize": "A headset", "word": "!win", "minutes": 5, "claim_seconds": 30, "announce": False, "remind_minutes": 0})
    return clock


@pytest.fixture()
def moment(monkeypatch):
    """The same for the games and the timer, which read the time from the time module."""
    clock = Clock()
    for module in (games, timer, standstill, wheel):
        monkeypatch.setattr(module, "time", type("Time", (), {"time": staticmethod(clock), "sleep": staticmethod(lambda _seconds: None)}))
    return clock


@pytest.fixture()
def said(monkeypatch):
    """What the speech reads aloud when it reads every message."""
    lines = []
    monkeypatch.setattr(tts, "speak", lambda text, *_args, **_more: lines.append(text))
    with app.app_context():
        cfg_set("tts", {"enabled": True, "prefix": "", "user_cooldown": 0, "read_name": False, "permissions": "everyone"})
    return lines


def says(api, user, message="!win", **roles):
    return api.sim(type="chat", username=user, nickname=user.title(), message=message, **roles)


def state(api):
    return api.get("/api/giveaway")["state"]


def status(api):
    return {winner["username"]: winner["status"] for winner in state(api)["winners"]}


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 2)):
            clock.now += 0.5
            giveaway.tick()


def give(user, coins):
    with app.app_context():
        economy.earn(user, coins, "test", counts_for_level=False)
        db.session.commit()


def coins_of(user):
    with app.app_context():
        return economy.balance(user)


def drawn(api, clock, *viewers, **settings):
    """A giveaway whose winner waits to answer. Returns the winner's name."""
    api.post("/api/giveaway/config", settings)
    api.post("/api/giveaway/open")
    for user in viewers:
        says(api, user)
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS)
    return state(api)["winners"][0]["username"]


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize("what", ["wheel", "penalty", "clocks", "late", "chances", "missed", "fields"])
def test_the_pages_show_what_the_server_says(what):
    result = subprocess.run(["node", str(ROOT / "tests" / "round2_giveaway_check.js"), what], capture_output=True, encoding="utf-8", timeout=60)
    assert result.returncode == 0 and result.stdout.strip() == "ok", result.stderr


# ── Wheel of Fortune ────────────────────────────────────────────────────────

def spin_now(monkeypatch, *args):
    monkeypatch.setattr(wheel.time, "sleep", lambda _seconds: None)
    wheel._run_spin(*args)


def two_segments(api, **both):
    segments = [{"label": label, "color": "#112233", "weight": 1, **both} for label in ("One", "Two")]
    return api.post("/api/wheel", {"segments": segments})


def test_the_rule_of_a_segment_is_for_the_viewer_who_spun(api, run_now, monkeypatch):
    rule = api.post("/api/actions", {"name": "Prize", "trigger_type": "follow", "enabled": False, "action_type": "coins", "action": {"amount": 40}})["rule"]
    two_segments(api, rule_id=rule["id"])
    says(api, "anna_01", "hello")
    spin_now(monkeypatch, "Anna Banana", "anna_01")
    assert coins_of("anna_01") == 40
    with app.app_context():
        assert Viewer.query.filter_by(username="Anna Banana").count() == 0
        assert LiveEvent.query.filter_by(event_type="wheel").one().username == "anna_01"


def test_the_wheel_that_comes_with_the_app_pays_the_coins_it_promises(api, monkeypatch):
    assert api.get("/api/wheel")["wheel"]["segments"][0] == {"label": "100 Coins", "color": "#f5b301", "weight": 1, "coins": 100}
    monkeypatch.setattr(wheel, "pick", lambda _segments: (0, 10.0))
    spin_now(monkeypatch, "Anna", "anna")
    assert coins_of("anna") == 100


def test_a_wheel_that_was_saved_before_keeps_its_segments(api):
    old = [{"label": "100 Coins", "color": "#f5b301", "weight": 100, "rule_id": None, "coins": 0}, {"label": "B", "color": "#112233", "weight": 1, "rule_id": 3, "coins": 5}]
    with app.app_context():
        cfg_set("wheel", {"segments": old, "auto_hide": True, "spin_seconds": 4})
    api.post("/api/wheel", {"look": "neon"})
    assert api.get("/api/wheel")["wheel"]["segments"] == old


def test_a_rare_prize_is_as_rare_as_the_streamer_says(api):
    segments = [{"label": "Common", "weight": 999}, {"label": "Rare", "weight": 1}, {"label": "Half", "weight": 0.5}, {"label": "Never", "weight": 0}, {"label": "Usual"}]
    saved = api.post("/api/wheel", {"segments": segments})["wheel"]["segments"]
    assert [segment["weight"] for segment in saved] == [999, 1, 0.5, 0, 1]
    ends = [{"label": "Never", "weight": 0}, {"label": "A", "weight": 1}, {"label": "B", "weight": 2}, {"label": "Never", "weight": 0}]
    assert {wheel.pick(ends)[0] for _ in range(300)} == {1, 2}
    for index, angle in (wheel.pick(ends) for _ in range(100)):
        assert (0, 120)[index - 1] < angle < (120, 360)[index - 1]
    refused = api.post("/api/wheel", {"segments": [{"label": "A", "weight": 0}, {"label": "B", "weight": 0}]})
    assert refused["success"] is False and "above 0" in refused["error"]
    script = (ROOT / "static" / "js" / "dashboard" / "wheel.js").read_text(encoding="utf-8")
    assert "weight || 1" not in script and "data-share" in script              # the tab does not turn 0 into 1, and shows the percentage


def test_a_setup_keeps_the_chances_of_the_wheel(api):
    segments = [{"label": "Usual", "weight": 100000}, {"label": "Half", "weight": 0.5}, {"label": "Never", "weight": 0}]
    api.post("/api/wheel", {"segments": segments})
    api.post("/api/profiles", {"name": "Rare"})
    api.post("/api/wheel", {"segments": [{"label": "A"}, {"label": "B"}]})
    api.post("/api/profiles/load", {"name": "Rare"})
    assert [segment["weight"] for segment in api.get("/api/wheel")["wheel"]["segments"]] == [100000, 0.5, 0]


def paid_spin(api, run_now, monkeypatch, *viewers, cost=30):
    """Viewers type !spin, which costs coins, while the wheel is not running yet."""
    api.post("/api/actions", {"name": "Spin", "trigger_type": "chat", "trigger": {"keyword": "!spin", "cost": cost}, "action_type": "wheel_spin", "action": {}})
    for user in viewers:
        give(user, 100)
        says(api, user, "!spin")


def next_spin(monkeypatch):
    monkeypatch.setattr(wheel.time, "sleep", lambda _seconds: None)
    with app.app_context():
        entry = wheel._next()
    if entry:
        wheel._run_spin(entry["by"], entry["username"], entry["id"])
    return entry


def test_waiting_spins_are_shown_and_can_be_cleared_for_their_price(api, run_now, monkeypatch, sockets):
    two_segments(api, coins=5)
    page = sockets("dashboard")
    paid_spin(api, run_now, monkeypatch, "anna", "bob", "cara")
    assert api.get("/api/wheel")["waiting"]["count"] == 3 and coins_of("cara") == 70
    assert [data["count"] for name, data in page.events() if name == "wheel_waiting"][-1] == 3
    assert next_spin(monkeypatch)["username"] == "anna"                        # in the order in which they came
    assert coins_of("anna") == 75 and api.get("/api/wheel")["waiting"]["count"] == 2
    assert api.post("/api/wheel/waiting/clear")["waiting"] == {"count": 0, "left_over": 0, "names": []}
    assert (coins_of("anna"), coins_of("bob"), coins_of("cara")) == (75, 100, 100)
    assert next_spin(monkeypatch) is None
    api.post("/api/wheel/waiting/clear")
    assert coins_of("bob") == 100                                              # nobody gets a price back twice
    wheel._state["running"] = 0


def test_clearing_does_not_give_back_the_spin_that_is_on_show(api, run_now, monkeypatch):
    two_segments(api)
    paid_spin(api, run_now, monkeypatch, "anna", "bob")
    with app.app_context():
        entry = wheel._next()
        assert wheel.queue_state()["count"] == 1
        wheel.clear_waiting()
        assert [left["username"] for left in wheel.waiting()] == ["anna"]      # still written down: a crash now does not lose it
    spin_now(monkeypatch, entry["by"], entry["username"], entry["id"])
    with app.app_context():
        assert wheel.waiting() == []
    assert (coins_of("anna"), coins_of("bob")) == (70, 100)
    wheel._state["running"] = 0


def test_waiting_spins_survive_a_restart_but_not_until_the_next_stream(api, run_now, monkeypatch):
    two_segments(api)
    paid_spin(api, run_now, monkeypatch, "anna", "bob")
    with app.app_context():
        wheel.spin("Gifter", "gifter")                                         # a gift paid for this one, so there are no coins to give back
        at = cfg_get("wheel_waiting")["at"]
        wheel._sort_out(at + 60)                                               # an update: the wheel goes on
        assert [entry["username"] for entry in wheel.waiting()] == ["anna", "bob", "gifter"] and wheel.queue_state()["left_over"] == 0
        wheel._sort_out(at + 86400)                                            # the next day
    assert (coins_of("anna"), coins_of("bob")) == (100, 100)
    assert api.get("/api/wheel")["waiting"] == {"count": 0, "left_over": 1, "names": ["Gifter"]}
    assert next_spin(monkeypatch) is None                                      # not spun into a stream it does not belong to
    assert api.post("/api/wheel/waiting/spin")["waiting"]["count"] == 1        # unless the streamer wants it
    assert next_spin(monkeypatch)["username"] == "gifter"
    wheel._state["running"] = 0


def test_a_spin_that_breaks_off_gives_its_price_back(api, run_now, monkeypatch):
    two_segments(api)
    paid_spin(api, run_now, monkeypatch, "anna")
    with app.app_context():
        entry = wheel._next()
    wheel._failed(entry["id"])
    wheel._failed(entry["id"])
    assert coins_of("anna") == 100
    wheel._state["running"] = 0


def test_the_price_of_a_group_with_two_spins_goes_back_once(api, run_now, monkeypatch):
    two_segments(api)
    spin = api.post("/api/actions", {"name": "Spin", "trigger_type": "follow", "enabled": False, "action_type": "wheel_spin", "action": {}})["rule"]["id"]
    api.post("/api/actions", {"name": "Twice", "trigger_type": "chat", "trigger": {"keyword": "!twice", "cost": 30}, "action_type": "group", "action": {"rule_ids": [spin, spin], "mode": "all"}})
    give("anna", 100)
    says(api, "anna", "!twice")
    assert coins_of("anna") == 70 and api.get("/api/wheel")["waiting"]["count"] == 2
    api.post("/api/wheel/waiting/clear")
    assert coins_of("anna") == 100


# ── Giveaway: one prize, one winner ─────────────────────────────────────────

def test_a_winner_who_turns_up_late_takes_the_place_of_the_replacement(api, clock):
    first = drawn(api, clock, "luna", "mia", "max", prize_coins=1000)
    run(clock, 31)
    assert status(api)[first] == "missed"
    winner = state(api)["winners"][0]
    assert (winner["here"], winner["again"]) == (True, False)                  # somebody else is being drawn already
    assert api.post("/api/giveaway/redraw", {"username": first})["success"] is False
    assert api.post("/api/giveaway/confirm", {"username": first})["success"] is True
    assert (state(api)["phase"], status(api), coins_of(first)) == ("done", {first: "confirmed"}, 1000)


def test_a_prize_that_was_won_is_not_won_again_by_the_one_who_missed_it(api, clock):
    first = drawn(api, clock, "luna", "mia", "max", prize_coins=1000)
    run(clock, 31 + giveaway.REEL_SECONDS)
    second = next(name for name, now in status(api).items() if now == "waiting")
    run(clock, 31 + giveaway.REEL_SECONDS)                                     # the replacement misses it as well
    third = next(name for name, now in status(api).items() if now == "waiting")
    says(api, third, "here")
    assert state(api)["phase"] == "done"
    for name in (first, second):
        assert api.post("/api/giveaway/confirm", {"username": name})["success"] is False
        assert api.post("/api/giveaway/redraw", {"username": name})["success"] is False
    assert (coins_of(first), coins_of(second), coins_of(third)) == (0, 0, 1000)
    assert [(winner["here"], winner["again"]) for winner in state(api)["winners"]] == [(False, False), (False, False), (False, True)]


def test_the_tab_offers_only_what_can_be_done_about_a_winner():
    script = (ROOT / "static" / "js" / "dashboard" / "giveaway.js").read_text(encoding="utf-8")
    assert "${winner.here ? html`<button" in script and "${winner.again ? html`<button" in script
    assert 'winner.status === "missed"' not in script                          # the server says it (giveaway._choices), the page does not guess


def test_the_others_are_seen_again_when_a_late_winner_turns_up(api, clock):
    """Two prizes: while somebody is drawn for the first, that winner turns up after all. The second still has to answer."""
    drawn(api, clock, "luna", "mia", "max", "yuki", winners=2)
    run(clock, giveaway.REEL_SECONDS)
    first, second = list(status(api))
    with app.app_context():
        giveaway._load()["winners"][1]["until"] += 100
    run(clock, 25)
    assert (state(api)["phase"], status(api)[first]) == ("draw", "missed")
    api.post("/api/giveaway/confirm", {"username": first})
    assert (state(api)["phase"], status(api)) == ("claim", {first: "confirmed", second: "waiting"})      # "draw" hides the card with their name


def test_only_coins_are_said_to_be_taken_back(api, clock):
    first = drawn(api, clock, "luna", "mia", prize_coins=0)
    says(api, first, "here")
    assert state(api)["phase"] == "done" and state(api)["paid_out"] is False   # the streamer hands this prize over


def test_two_prizes_still_have_two_winners(api, clock):
    drawn(api, clock, "luna", "mia", "max", "yuki", winners=2)
    run(clock, giveaway.REEL_SECONDS)
    first, second = list(status(api))
    says(api, second, "here")
    run(clock, 31)                                                             # the first misses it, somebody is drawn for that place
    assert api.post("/api/giveaway/confirm", {"username": first})["success"] is True
    assert (state(api)["phase"], status(api)) == ("done", {first: "confirmed", second: "confirmed"})


def test_a_giveaway_of_an_older_version_knows_who_stands_in_for_whom(api, clock):
    """Two prizes; the second winner missed theirs and was replaced. It was stored without saying so."""
    def winner(name, now):
        return {"username": name, "nickname": name.title(), "avatar": "", "status": now, "reveal_at": 0.0, "until": clock.now + 20, "tickets": 1, "chance": 25.0, "paid": False}
    people = {name: {"username": name, "nickname": name.title(), "avatar": "", "at": 1.0, "follower": False, "subscriber": False, "level": 1, "paid": 0} for name in ("anna", "bob", "cara", "dora")}
    api.post("/api/giveaway/config", {"winners": 2})
    with app.app_context():
        cfg_set("giveaway_game", {"number": 4, "phase": "claim", "prize": "A headset", "prize_coins": 0, "word": "!win", "opened_at": clock.now - 300, "ends_at": 0.0, "paused": 0.0, "entrants": people,
                                  "support": {}, "refused": {}, "winners": [winner("anna", "confirmed"), winner("bob", "missed"), winner("cara", "waiting")], "called": False, "reminded": 0.0})
    giveaway.forget()
    assert api.post("/api/giveaway/redraw", {"username": "bob"})["success"] is False
    run(clock, 1)
    says(api, "cara", "here")
    assert (state(api)["phase"], status(api)) == ("done", {"anna": "confirmed", "bob": "missed", "cara": "confirmed"})
    assert api.post("/api/giveaway/confirm", {"username": "bob"})["success"] is False


def test_drawing_again_takes_the_coins_back_first(api, clock):
    first = drawn(api, clock, "luna", "mia", prize_coins=1000)
    other = "mia" if first == "luna" else "luna"
    says(api, first, "here")
    assert coins_of(first) == 1000 and state(api)["paid_out"] is True
    api.post("/api/giveaway/redraw", {"username": first})
    run(clock, giveaway.REEL_SECONDS)
    says(api, other, "here")
    assert (coins_of(first), coins_of(other)) == (0, 1000)
    assert api.post("/api/giveaway/redraw", {"username": other})["success"] is False       # nobody is left, so nothing is taken back either
    assert coins_of(other) == 1000
    assert [entry["number"] for entry in api.get("/api/giveaway/history")["history"]] == [1]


def test_a_cancelled_second_draw_undoes_the_giveaway(api, clock):
    for user in ("luna", "mia"):
        give(user, 50)
    first = drawn(api, clock, "luna", "mia", prize_coins=1000, price=20)
    says(api, first, "here")
    with app.app_context():
        economy.spend(first, 900, "spent on songs")                            # part of the prize is gone
        db.session.commit()
    api.post("/api/giveaway/redraw", {"username": first})
    api.post("/api/giveaway/cancel")
    assert coins_of(first) == 20 and coins_of("mia" if first == "luna" else "luna") == 50  # never below zero, and the entry price is back
    assert api.get("/api/giveaway/history")["history"] == []


def test_cancelling_takes_back_what_the_other_winners_were_paid(api, clock):
    drawn(api, clock, "luna", "mia", "max", winners=2, prize_coins=1000)
    run(clock, giveaway.REEL_SECONDS)
    first, second = list(status(api))
    says(api, first, "here")
    says(api, second, "here")
    api.post("/api/giveaway/redraw", {"username": first})
    api.post("/api/giveaway/cancel")
    assert (coins_of(first), coins_of(second)) == (0, 0)


# ── Giveaway: clocks that wait ──────────────────────────────────────────────

def test_nobody_loses_a_prize_while_tiktok_is_not_connected(api, clock):
    engine.set_connected(True)
    winner = drawn(api, clock, "luna", "mia", "max")
    run(clock, 10)
    engine.set_connected(False)
    run(clock, 300)
    now = state(api)
    assert (now["held"], status(api), round(now["winners"][0]["left"])) == (True, {winner: "waiting"}, 20)
    engine.set_connected(True)
    run(clock, 15)
    assert state(api)["held"] is False and status(api) == {winner: "waiting"}
    says(api, winner, "sorry, I was gone")
    assert status(api) == {winner: "confirmed"}


def test_the_time_to_enter_waits_too_and_a_try_out_without_tiktok_runs(api, clock):
    engine.set_connected(True)
    api.post("/api/giveaway/open")
    run(clock, 60)
    engine.set_connected(False)
    run(clock, 600)
    assert (state(api)["phase"], round(state(api)["left"])) == ("open", 240)
    engine.set_connected(True)
    run(clock, 239)
    assert state(api)["phase"] == "open"
    run(clock, 2)
    assert state(api)["phase"] == "closed"
    engine.set_connected(False)
    api.post("/api/giveaway/open")                                             # opened without TikTok: the streamer tries something out
    run(clock, 301)
    assert state(api)["phase"] == "closed"


def test_closing_tiknova_costs_no_time(api, clock):
    api.post("/api/giveaway/config", {"minutes": 1})
    api.post("/api/giveaway/open")
    says(api, "luna")
    run(clock, 20)
    with app.app_context():
        giveaway._save()
    giveaway.forget()                                                          # closed, and started again an hour later
    clock.now += 3600
    with app.app_context():
        giveaway.tick()
    assert state(api)["phase"] == "open" and 40 <= state(api)["left"] <= 45 and state(api)["span"] == 60


def test_after_a_restart_the_clock_waits_for_tiktok(api, clock):
    engine.set_connected(True)
    winner = drawn(api, clock, "luna", "mia")
    run(clock, 5)
    with app.app_context():
        giveaway._save()
    giveaway.forget()                                                          # the connection takes a while after a start
    clock.now += 900
    run(clock, 40)
    assert status(api) == {winner: "waiting"} and state(api)["held"] is True
    engine.set_connected(True)
    run(clock, 20)
    assert status(api) == {winner: "waiting"}
    run(clock, 12)
    assert status(api)[winner] == "missed"


def test_the_winners_can_be_drawn_after_the_stream(api, clock):
    engine.set_connected(True)
    api.post("/api/giveaway/config", {"claim_seconds": 0})
    api.post("/api/giveaway/open")
    says(api, "luna")
    engine.set_connected(False)
    run(clock, 30)
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS + 1)
    assert (state(api)["phase"], status(api)) == ("done", {"luna": "confirmed"})


def test_an_auction_waits_while_nobody_can_bid(api, moment):
    engine.set_connected(True)
    api.post("/api/games/coinmatch/config", {"seconds": 60, "snipe_seconds": 0})
    api.post("/api/games/poll/config", {"seconds": 60})
    api.post("/api/games/coinmatch/start")
    api.post("/api/games/poll/start")

    def runs(seconds):
        with app.app_context():
            for _ in range(seconds * 2):
                moment.now += 0.5
                games.tick(moment.now)
    runs(20)
    engine.set_connected(False)
    runs(300)
    for game in ("coinmatch", "poll"):
        now = api.get("/api/games/" + game)["state"]
        assert (now["running"], now["held"], round(now["remaining"])) == (True, True, 40), game
    engine.set_connected(True)
    runs(35)
    assert api.get("/api/games/coinmatch")["state"]["running"] is True
    runs(10)
    assert api.get("/api/games/coinmatch")["state"]["running"] is api.get("/api/games/poll")["state"]["running"] is False


def test_an_auction_goes_on_after_a_restart(api, moment):
    api.post("/api/games/coinmatch/config", {"seconds": 60})
    api.post("/api/games/coinmatch/start")
    api.sim(type="gift", username="anna", gift="Rose", diamonds=5, count=1)
    with app.app_context():
        games.tick(moment.now + 1)
        standstill.write_down(moment.now + 1)
        games.forget()
        moment.now += 7200
        games.tick(moment.now)
    now = api.get("/api/games/coinmatch")["state"]
    assert now["running"] is True and 55 <= now["remaining"] <= 60


# ── Giveaway: what viewers are told ─────────────────────────────────────────

def test_viewers_learn_the_price_and_the_conditions_before_they_type_the_word(api, clock, monkeypatch):
    lines = []
    monkeypatch.setattr(giveaway.chatbot, "say", lambda text, speak=False: lines.append(text))
    api.post("/api/economy/config", {"currency_name": "Stars"})
    api.post("/api/giveaway/config", {"announce": True, "remind_minutes": 1, "price": 30, "who": "followers", "min_level": 2, "min_minutes": 10})
    api.post("/api/giveaway/open")
    run(clock, 61)
    rest = "Entering costs 30 Stars. Only followers can enter. You need level 2. You need 10 min of watch time."
    assert lines == ["A giveaway has started: A headset. Type !win to enter.", rest, "Type !win to win: A headset. 0 are in so far. " + rest]
    assert all(len(line) <= 150 for line in lines)                             # TikTok's chat cuts off what is longer, and with it the price
    assert state(api)["terms"] == {"price": 30, "currency": "Stars", "who": "followers", "level": 2, "minutes": 10}


def test_refused_viewers_are_counted_once_for_each_reason(api, clock):
    api.post("/api/giveaway/config", {"who": "followers"})
    api.post("/api/giveaway/open")
    for user in ("anna", "anna", "bob", "anna"):
        says(api, user)
    assert state(api)["refused"] == {"followers": 2}


def test_a_moderator_hears_why_a_command_was_refused(api, clock, sockets, monkeypatch):
    lines = []
    monkeypatch.setattr(giveaway.chatbot, "say", lambda text, speak=False: lines.append(text))
    page = sockets("dashboard")
    says(api, "helper", "!giveaway draw", moderator=True)
    assert [data["message"] for name, data in page.events() if name == "toast"] == ["There is nothing to draw right now."] and lines == []
    api.post("/api/giveaway/config", {"announce": True})
    says(api, "helper", "!giveaway draw", moderator=True)
    assert lines == ["There is nothing to draw right now."]


def test_a_giveaway_nobody_entered_does_not_block_the_next_one(api, clock):
    api.post("/api/giveaway/open")
    api.post("/api/giveaway/close")
    says(api, "helper", "!giveaway open", moderator=True)
    assert (state(api)["phase"], state(api)["number"]) == ("open", 2)
    says(api, "luna")
    api.post("/api/giveaway/close")
    assert api.post("/api/giveaway/open")["success"] is False                  # luna waits for the draw
    api.post("/api/giveaway/cancel")
    api.post("/api/giveaway/config", {"draw_itself": True})
    api.post("/api/giveaway/open")
    api.post("/api/giveaway/close")
    run(clock, 10)
    assert state(api)["phase"] == "closed"
    run(clock, 10)
    assert state(api)["phase"] == "idle"                                       # the empty card leaves the stream


def test_names_in_the_exported_list_are_text(api, client, clock):
    api.post("/api/giveaway/config", {"claim_seconds": 0, "prize": "+1 month VIP"})
    api.post("/api/giveaway/open")
    api.sim(type="chat", username="trick", nickname='=HYPERLINK("http://example.org")', message="!win")
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS + 1)
    raw = client.get("/api/giveaway/history.csv").get_data()
    assert raw.startswith(b"\xef\xbb\xbfgiveaway,date,prize")                  # the mark by which spreadsheets know that é is one letter
    line = raw.decode("utf-8-sig").splitlines()[1]
    assert '"\'=HYPERLINK(""http://example.org"")"' in line and "'+1 month VIP" in line
    assert giveaway._cell("a;=1+1") == "a;'=1+1" and giveaway._cell("\t@x") == "\t'@x" and giveaway._cell("Zoë-Luna") == "Zoë-Luna"
    assert giveaway._cell('a;"=1+1"') == 'a;"\'=1+1"' and giveaway._cell("  =1+1") == "'  =1+1"


# ── Nothing that was paid for is forgotten ──────────────────────────────────

def test_whoever_paid_to_enter_is_in_after_a_crash(api, clock):
    give("luna", 100)
    api.post("/api/giveaway/config", {"price": 30})
    api.post("/api/giveaway/open")
    says(api, "luna")
    giveaway.forget()                                                          # it ended without a chance to save
    assert (state(api)["count"], coins_of("luna")) == (1, 70)
    api.post("/api/giveaway/cancel")
    assert coins_of("luna") == 100


def test_paying_viewers_do_not_make_a_big_giveaway_slow(api, clock, monkeypatch):
    """Only the ones who paid since the last save are written at once, not everybody who is in."""
    for user in ("luna", "mia", "max"):
        give(user, 100)
    api.post("/api/giveaway/config", {"price": 30})
    api.post("/api/giveaway/open")
    says(api, "luna")
    run(clock, 6)                                                              # the usual save
    written, store = [], giveaway.cfg_set
    monkeypatch.setattr(giveaway, "cfg_set", lambda key, value: written.append((key, sorted(value.get("entrants", {})))) or store(key, value))
    says(api, "mia")
    says(api, "max")
    assert written == [("giveaway_paid", ["mia"]), ("giveaway_paid", ["max", "mia"])]
    giveaway.forget()                                                          # a crash
    assert state(api)["count"] == 3
    api.post("/api/giveaway/remove", {"username": "mia"})
    giveaway.forget()                                                          # and another one: whoever was taken out stays out
    assert state(api)["count"] == 2 and coins_of("mia") == 100
    api.post("/api/giveaway/cancel")
    api.post("/api/giveaway/open")
    giveaway.forget()
    assert (state(api)["count"], coins_of("luna"), coins_of("max")) == (0, 100, 100)


def test_the_window_saves_when_it_closes(monkeypatch):
    """Cmd+Q on a Mac ends the process from inside the window's event loop, so the end of app.main() is never reached there."""
    import app as launcher
    order = []

    class Hooks(list):
        def __iadd__(self, call):
            self.append(call)
            return self

    class Toolkit:
        settings, screens = {}, []

        def create_window(self, *_args, **_asked):
            self.window = type("Window", (), {"events": type("Events", (), {"shown": Hooks(), "closing": Hooks(), "closed": Hooks()}), "width": 900, "height": 700, "x": 1, "y": 1})
            return self.window

        def start(self, **_how):
            order.append("open")
            for call in self.window.events.closing:
                call()
            raise SystemExit
    monkeypatch.setitem(__import__("sys").modules, "webview", Toolkit())
    monkeypatch.setattr(launcher.time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(server, "save_everything", lambda *_args: order.append("saved"))
    with pytest.raises(SystemExit):
        launcher._open_window("http://127.0.0.1/", launcher._NoSplash())
    assert order == ["open", "saved"]


def test_closing_tiknova_saves_the_last_seconds(api, clock):
    from tiknova import titan
    economy.unsaved_likes.clear()
    api.post("/api/giveaway/open")
    says(api, "luna")
    api.post("/api/games/poll/start")
    says(api, "mia", "1")
    api.sim(type="like", username="mia", nickname="Mia", count=15)
    titan._marks["dirty"] = True
    server.save_everything()
    giveaway.forget()
    games.forget()
    assert state(api)["count"] == 1 and api.get("/api/games/poll")["state"]["counts"] == [1, 0]
    assert titan._marks["dirty"] is False
    with app.app_context():
        assert Viewer.query.filter_by(username="mia").one().total_likes == 15
    source = (ROOT / "app.py").read_text(encoding="utf-8")
    assert source.index("server.save_everything()") < source.index('logger.info("TikNova shut down.")')


def test_a_save_that_hangs_does_not_keep_the_app_open(monkeypatch):
    hangs = threading.Event()
    monkeypatch.setattr(engine, "save_likes", lambda: hangs.wait(5))
    started = time.monotonic()
    server.save_everything(0.2)
    assert time.monotonic() - started < 2
    hangs.set()
    for worker in threading.enumerate():               # it goes on with the rest: not into the next test
        if worker.name == "tiknova-saving":
            worker.join(10)


def test_every_arcade_game_is_saved_and_one_that_fails_costs_only_itself(api, monkeypatch):
    def notes(game):
        own = getattr(game, "game", None)
        return next(marks for marks in (getattr(own, "marks", None), getattr(game, "_marks", None), getattr(game, "marks", None)) if marks)
    for game in engine.ARCADE:
        notes(game)["dirty"] = True
    monkeypatch.setattr(engine, "ARCADE", (object(), *engine.ARCADE))          # a game that cannot be saved
    server.save_everything(20)
    assert [game for game in engine.ARCADE[1:] if notes(game)["dirty"]] == []


def test_quitting_and_updating_save_first(monkeypatch):
    from tiknova import misc, pads
    order = []
    monkeypatch.setattr(server, "save_everything", lambda *_args: order.append("saved"))
    monkeypatch.setattr(pads, "stop", lambda: order.append("controllers"))      # their process uses the files of this copy
    monkeypatch.setattr(misc, "os", type("Os", (), {"_exit": staticmethod(lambda _code: order.append("ended"))}))
    misc._quit_now()
    assert order == ["saved", "controllers", "ended"]
    order.clear()
    with monkeypatch.context() as quitting:
        quitting.setattr(updater, "os", type("Os", (), {"_exit": staticmethod(lambda _code: order.append("ended"))}))
        updater._quit()
    assert order == ["saved", "controllers", "ended"]
    order.clear()
    for name in ("_download", "_verify", "_unpack", "_try_out", "_stage"):
        monkeypatch.setattr(updater, name, lambda *_args: "file")
    monkeypatch.setattr(updater.time, "sleep", lambda _seconds: None)
    for name in ("_swap", "_relaunch", "_quit"):
        monkeypatch.setattr(updater, name, lambda *_args, step=name: order.append(step) or "")
    updater._install_job({"name": "none"}, {"path": str(ROOT / "nowhere"), "kind": "folder"}, "9.9.9")
    assert order == ["saved", "_swap", "_relaunch", "_quit"]                   # before the new copy reads the database


# ── Speech ──────────────────────────────────────────────────────────────────

def test_votes_and_late_entries_are_not_read_aloud(api, clock, said):
    api.post("/api/giveaway/config", {"word": "win"})
    api.post("/api/games/poll/config", {"options": ["A", "B"], "seconds": 0})
    says(api, "anna", "1")                                                     # no poll runs: an ordinary message
    api.post("/api/games/poll/start")
    for user, message in (("anna", "1"), ("anna", "1"), ("bob", "2"), ("cara", "3")):
        says(api, user, message)
    assert said == ["1", "3"]                                                  # there is no third option, so that is a message
    said.clear()
    api.post("/api/giveaway/open")
    says(api, "luna", "win")
    api.post("/api/giveaway/close")
    says(api, "late", "win")
    says(api, "mia", "win some, lose some")
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS)
    says(api, "later", "win")
    says(api, "luna", "I am here")
    assert said == ["win some, lose some", "I am here"] and status(api) == {"luna": "confirmed"}


# ── Games ───────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("game", ["coinmatch", "battle", "poll", "pointsdrop"])
def test_a_second_press_on_start_keeps_the_round(api, client, game):
    api.post(f"/api/games/{game}/start")
    api.sim(type="gift", username="anna", gift="Rose", diamonds=7, count=1)
    says(api, "bob", "1")
    says(api, "cara", "!get")
    before = api.get("/api/games/" + game)["state"]
    refused = api.post(f"/api/games/{game}/start")
    assert (refused["success"], refused["error"]) == (False, "A round is running already.")
    key = api.get("/api/remote")["key"]
    assert client.get(f"/remote/{key}/game/{game}/start").get_json()["success"] is False       # a Stream Deck button does not pass the page
    after = api.get("/api/games/" + game)["state"]
    what = {"coinmatch": "ranking", "battle": "left", "poll": "counts", "pointsdrop": "winners"}[game]
    assert after[what] == before[what] and after[what] and after["running"]
    api.post(f"/api/games/{game}/reset")
    assert api.post(f"/api/games/{game}/start")["success"] is True


def test_a_corrected_option_keeps_its_votes(api):
    api.post("/api/games/poll/config", {"options": ["Racing", "Shoter", "Puzzle"], "seconds": 0})
    api.post("/api/games/poll/start")
    for user, message in (("a", "1"), ("b", "2"), ("c", "2"), ("d", "3")):
        says(api, user, message)
    assert api.post("/api/games/poll/config", {"options": ["Racing", "Shooter", "Puzzle"]})["state"]["counts"] == [1, 2, 1]
    assert api.post("/api/games/poll/config", {"options": ["Racing", "Shooter", "Puzzle", "Sleep"]})["state"]["counts"] == [1, 2, 1, 0]
    assert api.post("/api/games/poll/config", {"options": ["Shooter", "Puzzle", "Sleep"]})["state"]["counts"] == [2, 1, 0]        # one that is gone takes only its own
    api.post("/api/games/poll/stop")
    assert api.post("/api/games/poll/config", {"options": ["Pizza", "Pasta", "Soup"]})["state"]["counts"] == [0, 0, 0]            # the next poll starts empty


def test_a_command_without_its_mark_gets_one(api):
    for typed, stored in (("drop", "!drop"), ("!Catch now", "!catch"), ("  ", "!get"), ("!!go", "!go")):
        assert api.post("/api/games/pointsdrop/config", {"command": typed})["state"]["command"] == stored


def test_both_teams_need_a_gift_of_their_own(api):
    api.post("/api/games/battle/config", {"left_gift": "Rose", "right_gift": "TikTok"})
    refused = api.post("/api/games/battle/config", {"left_gift": "tiktok"})
    assert refused["success"] is False and "gift of its own" in refused["error"]
    assert api.get("/api/games/battle")["state"]["left_gift"] == "Rose"
    with app.app_context():                                                    # stored by an older version: everything else can still be changed, but it does not start
        cfg_set("game_battle", {"left_gift": "Rose", "right_gift": "Rose"})
    assert api.post("/api/games/battle/config", {"title": "Rose war", "left_gift": "Rose", "right_gift": "Rose"})["state"]["title"] == "Rose war"
    assert api.post("/api/games/battle/start")["success"] is False


def test_a_setup_does_not_bring_a_stopped_clock_along(api, moment):
    """A profile that was saved while an auction waited for TikTok is loaded weeks later while another one runs."""
    def look():
        with app.app_context():
            moment.now += 1
            games.tick(moment.now)
    api.post("/api/games/coinmatch/config", {"seconds": 60})
    engine.set_connected(True)
    api.post("/api/games/coinmatch/start")
    engine.set_connected(False)
    look()
    assert api.get("/api/games/coinmatch")["state"]["held"] is True
    with app.app_context():
        cfg_set("timer", {**timer.DEFAULTS, "missed_end": 540})
        saved = backup.build()
    assert not {"live", "still"} & set(saved["settings"]["game_coinmatch"]) and "missed_end" not in saved["settings"]["timer"]
    saved["settings"]["game_coinmatch"].update(live=True, still=moment.now)    # and one that was written with it
    engine.set_connected(True)
    api.post("/api/games/coinmatch/reset")
    look()
    moment.now += 30 * 86400
    api.post("/api/games/coinmatch/start")
    api.post("/api/backup/import", {"data": saved, "mode": "replace"})
    look()
    now = api.get("/api/games/coinmatch")["state"]
    assert now["running"] is True and 55 <= now["remaining"] <= 60


def test_a_profile_changes_the_poll_that_runs(api):
    api.post("/api/games/poll/config", {"question": "Which game?", "options": ["Racing", "Puzzle"], "seconds": 0})
    api.post("/api/profiles", {"name": "Evening"})
    api.post("/api/games/poll/config", {"question": "Which gaem?", "options": ["Racing", "Shooter"]})
    api.post("/api/games/poll/start")
    says(api, "anna", "1")
    api.post("/api/profiles/load", {"name": "Evening"})
    says(api, "bob", "2")
    with app.app_context():
        games.save_votes()
    games.forget()
    now = api.get("/api/games/poll")["state"]
    assert (now["running"], now["question"], now["options"], now["counts"]) == (True, "Which game?", ["Racing", "Puzzle"], [1, 1])


def test_a_rush_of_votes_is_not_written_vote_by_vote(api, monkeypatch, sockets):
    page = sockets("poll")
    api.post("/api/games/poll/config", {"options": ["A", "B"], "seconds": 0})
    api.post("/api/games/poll/start")
    page.events()
    writes = []
    monkeypatch.setattr(games, "cfg_set", lambda key, value: writes.append(key))
    with app.app_context():
        for number in range(1000):
            assert games.on_message({"username": f"viewer{number}", "message": str(number % 2 + 1)}) is True
        assert "game_poll" not in writes
        for second in range(1, 7):
            games.tick(time.time() + second)
        assert writes.count("game_poll") == 1
    told = [data for name, data in page.events() if name == "game_updated" and data["event"] == "vote"]
    assert 1 <= len(told) < 50 and told[-1]["state"]["counts"] == [500, 500] and set(told[-1]["choices"]) <= {0, 1}
    assert games.on_message({"username": "x", "message": "²"}) is False


def test_an_equal_bid_does_not_overtake_the_first_one(api, moment):
    api.post("/api/games/coinmatch/config", {"seconds": 60})
    api.post("/api/games/coinmatch/start")
    for user, coins in (("late", 10), ("anna", 100), ("late", 90)):
        moment.now += 1
        api.sim(type="gift", username=user, nickname=user.title(), gift="Rose", diamonds=coins, count=1)
    assert [bid["username"] for bid in api.get("/api/games/coinmatch")["state"]["ranking"]] == ["anna", "late"]
    assert api.post("/api/games/coinmatch/stop")["state"]["winner"]["username"] == "anna"
    assert [bid["username"] for bid in games._ranked({"a": {"username": "a", "coins": 5}, "b": {"username": "b", "coins": 9}})] == ["b", "a"]    # stored without a time


# ── Subathon timer ──────────────────────────────────────────────────────────

def test_the_timer_promises_only_what_it_adds(api, moment, sockets):
    page = sockets("timer")

    def shown():
        return [data["added"] for name, data in page.events() if name == "timer_updated"][-1]
    api.post("/api/timer/config", {"default_seconds": 600, "max_seconds": 660, "add_follow": 30, "add_coin": 1})
    api.post("/api/timer/reset")
    api.post("/api/timer/start")
    api.sim(type="follow", username="anna")
    assert shown() == 30
    api.sim(type="gift", username="anna", gift="Lion", diamonds=500, count=1)
    assert shown() == 30 and api.get("/api/timer")["timer"]["remaining"] == 660
    api.sim(type="gift", username="anna", gift="Lion", diamonds=500, count=1)
    assert shown() == 0
    api.post("/api/timer/config", {"max_seconds": 300})                        # it stands above the limit now: nobody's gift may cost time
    api.sim(type="gift", username="anna", gift="Rose", diamonds=1, count=1)
    assert api.get("/api/timer")["timer"]["remaining"] == 660
    assert api.post("/api/timer/add", {"seconds": -60})["timer"]["added"] == -60 and api.get("/api/timer")["timer"]["remaining"] == 600
    assert api.post("/api/timer/add", {"seconds": -9999})["timer"]["added"] == -600


def test_the_end_of_yesterday_starts_nothing_today(api, moment, monkeypatch, sockets):
    ran = []
    monkeypatch.setattr(actions, "run_rule", lambda rule_id, event: ran.append(rule_id))
    page = sockets("dashboard")
    api.post("/api/timer/config", {"default_seconds": 600, "on_end_rule": 5})
    api.post("/api/timer/reset")
    api.post("/api/timer/start")
    with app.app_context():
        timer.tick()
        moment.now += 60
        timer._watched.forget()                                                # closed after a minute
        standstill.write_down(moment.now)
        standstill.forget()
        moment.now += 86400
        timer.tick()
    now = api.get("/api/timer")["timer"]
    assert (now["running"], now["remaining"], now["missed_end"], ran) == (False, 0, 540, [])
    assert "toast" in [name for name, _data in page.events()]
    api.post("/api/timer/start")
    assert api.get("/api/timer")["timer"]["missed_end"] is None
    with app.app_context():
        timer.tick()
        moment.now += 601                                                      # an end that is noticed in time runs its rule as ever
        timer._watched._at = moment.now - 0.25
        timer.tick()
    assert ran == [5] and api.get("/api/timer")["timer"]["missed_end"] is None
    timer._watched.forget()


def test_the_note_about_a_missed_end_goes_with_the_next_time(api, moment):
    with app.app_context():
        cfg_set("timer", {"running": True, "ends_at": moment.now - 5000})      # of an older version, which did not note when it last ran
        timer._watched.forget()
        standstill.forget()
        timer.tick()
    assert api.get("/api/timer")["timer"]["missed_end"] == 0                   # so nobody knows how much was left
    api.post("/api/timer/add", {"seconds": 60})
    api.post("/api/timer/add", {"seconds": -60})
    assert (api.get("/api/timer")["timer"]["remaining"], api.get("/api/timer")["timer"]["missed_end"]) == (0, None)


# ── Coins between viewers ───────────────────────────────────────────────────

@pytest.mark.parametrize("typed, receiver, amount", [
    ("50 @luna.live", "luna.live", 50), ("@luna.live 50", "luna.live", 50), ("50 luna.live", "luna.live", 50), ("1,000 @luna.live", "luna.live", 1000), ("1.000 @luna.live", "luna.live", 1000),
    ("1 000 @luna.live", "luna.live", 1000), ("50 coins to @luna.live", "luna.live", 50), ("50 coins to luna.live", "luna.live", 50), ("50 @Luna Star", "luna.live", 50), ("50 @luna star thank you", "luna.live", 50),
    ("@Luna Star 50", "luna.live", 50), ("50 @Player 99", "p99", 50), ("50 @Luna", "", 0), ("50 @Twin", "", 0), ("@luna.live", "", 0), ("1,50 @luna.live", "", 0), ("² @luna.live", "", 0)])
def test_coins_reach_the_viewer_whose_name_is_on_the_stream(api, monkeypatch, typed, receiver, amount):
    lines = []
    monkeypatch.setattr(chatbot, "say", lambda text, *_args, **_more: lines.append(text))
    for username, nickname in (("luna.live", "Luna Star"), ("p99", "Player 99"), ("twin_a", "Twin"), ("twin_b", "twin")):
        api.sim(type="chat", username=username, nickname=nickname, message="hello")
    give("anna", 5000)
    api.sim(type="chat", username="anna", nickname="Anna", message="!send " + typed)
    assert coins_of("anna") == 5000 - amount and len(lines) == 1
    if receiver:
        assert coins_of(receiver) == amount and lines[0] == f"Anna sent {amount} Coins to @{receiver}."
    else:
        assert "sent" not in lines[0]


@pytest.mark.parametrize("typed, receiver", [("50 @Luna Star", "luna.live"), ("50 @Luna Star!", "luna.live"), ("50 luna star", "luna.live"), ("50 @luna", "luna"), ("50 @luna thanks!", "luna")])
def test_a_shown_name_of_two_words_is_not_the_stranger_with_the_first_one(api, monkeypatch, typed, receiver):
    monkeypatch.setattr(chatbot, "say", lambda *_args, **_more: None)
    says(api, "luna", "hello")
    api.sim(type="chat", username="luna.live", nickname="Luna Star", message="hello")
    give("anna", 500)
    says(api, "anna", "!send " + typed)
    assert coins_of(receiver) == 50


def test_nobody_sends_coins_they_do_not_have_or_to_themselves(api, monkeypatch):
    lines = []
    monkeypatch.setattr(chatbot, "say", lambda text, *_args, **_more: lines.append(text))
    says(api, "bob", "hello")
    give("anna", 10)
    for typed in ("50 @bob", "5 @Anna", "5 @nobody"):
        says(api, "anna", "!send " + typed)
    assert (coins_of("anna"), coins_of("bob")) == (10, 0)
    assert lines == ["Anna: You do not have that many.", "Anna: You cannot send coins to yourself.", "Anna: @nobody has not been seen in this chat yet."]


def test_the_time_a_game_stood_still_survives_a_clock_that_is_set_back():
    """The computer corrects its clock by an hour: nobody gains or loses that hour."""
    with app.app_context():
        watch, game = standstill.Watch(), {"ends_at": 1000.0 + 60}
        watch.look(1000.0)
        assert watch.move(game) is None
        watch.look(1000.0 - 3600)
        game["ends_at"] += watch.move(game)
    assert game["ends_at"] == 1000.0 - 3600 + 60 and json.dumps(game)
