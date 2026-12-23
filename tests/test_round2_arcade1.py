"""The Arcade on an ordinary evening: gifts at the wrong moment, a break in the middle of a round, long names,
long words, and a game that was left on."""
import json
import random
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from tiknova import arcade, clash, comet, drift, economy, guard, island, pond, skyline, sprint, stardrop, titan, treasure, versus
from tiknova.core import app, cfg_get, cfg_set

ROOT = Path(__file__).resolve().parent.parent
MINUTE, HOUR = 60, 3600


class Clock:
    """Time that only moves when a test moves it. It stands in for the ``time`` module too."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now

    time = __call__


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    shared = Clock()
    for module in (titan, clash):
        monkeypatch.setattr(module, "time", shared)
    for module in (comet, treasure, skyline, drift, island, stardrop, versus, guard, pond):
        monkeypatch.setattr(module, "clock", shared)
    monkeypatch.setattr(sprint.game, "clock", shared)
    monkeypatch.setattr(arcade, "clock", shared)
    monkeypatch.setitem(arcade._marks, "beat", 0.0)
    return shared


class Game:
    """One game of the Arcade, switched on, with its clock."""

    def __init__(self, api, clock, key, module, **settings):
        self.api, self.clock, self.key, self.module = api, clock, key, module
        self.set(enabled=True, **settings)

    def set(self, **settings):
        return self.api.post(f"/api/{self.key}/config", settings)

    def do(self, action, **data):
        return self.api.post(f"/api/{self.key}/{action}", data)

    @property
    def state(self):
        return self.api.get(f"/api/{self.key}")["state"]

    @property
    def stored(self):
        with app.app_context():
            return (self.module.game if self.key == "sprint" else self.module).__getattribute__("load" if self.key == "sprint" else "_load")()

    def beat(self):
        """What the game's watcher does four times a second."""
        inner = self.module.game if self.key == "sprint" else self.module
        with app.app_context():
            getattr(inner, "go_on" if self.key == "sprint" else "_go_on", lambda: None)()
            inner.tick()

    def run(self, seconds):
        for _ in range(round(seconds * 4)):
            self.clock.now += 0.25
            self.beat()

    def restart(self, seconds):
        """The app is closed and started again after so many seconds."""
        self.module.forget()
        self.clock.now += seconds
        self.beat()

    def chat(self, user, message):
        self.api.sim(type="chat", username=user, nickname=user.title(), message=str(message))

    def like(self, user, count=10):
        self.api.sim(type="like", username=user, nickname=user.title(), count=count)

    def gift(self, user, coins=1, count=1, name="Rose"):
        self.api.sim(type="gift", username=user, nickname=user.title(), gift=name, diamonds=coins, count=count)


@pytest.fixture
def play(api, clock):
    return lambda key, module, **settings: Game(api, clock, key, module, **settings)


def coins(user):
    with app.app_context():
        return economy.balance(user)


def heard(page, name):
    return [data for event, data in page.events() if event == name]


# ── A game that was paused, or whose app was closed, goes on where it stopped ─

def test_a_stored_time_is_moved_wherever_it_lies_and_one_that_is_not_planned_stays_empty():
    game = {"ends_at": 10.0, "won_at": 0.0, "racers": {"mia": {"stun_until": 5.0, "p": 0.5}, "stun_until": {"stun_until": 0.0, "p": 1}}, "heroes": {1: 20.0}}
    arcade.shift(game, ("ends_at", "won_at", "nowhere", "racers.*.stun_until", "heroes.*"), 100)
    assert game == {"ends_at": 110.0, "won_at": 0.0, "racers": {"mia": {"stun_until": 105.0, "p": 0.5}, "stun_until": {"stun_until": 0.0, "p": 1}}, "heroes": {1: 120.0}}


def test_versus_you_find_your_turn_as_you_left_it(play):
    game = play("versus", versus, opponent="streamer", move_seconds=40, vote_seconds=10)
    game.chat("mia", 4)
    game.run(11)
    assert game.state["phase"] == "you"
    game.run(10)
    left = game.state["left"]
    game.set(enabled=False)
    game.run(20 * MINUTE)
    game.set(enabled=True)
    game.run(5)
    now = game.state
    assert now["phase"] == "you" and now["moves"] == 1, "the computer moved although nobody was asked"
    assert left - 6 < now["left"] < left


def test_sprint_a_question_waits_for_the_streamer_who_answers_the_door(play):
    game = play("sprint", sprint, questions=3, answer_seconds=20, memory=False)
    game.chat("mia", "sprint")
    game.run(8)
    assert game.state["phase"] == "ask"
    left = game.state["left"]
    game.set(enabled=False)
    game.run(3 * MINUTE)
    assert game.set(enabled=True)["state"]["left"] == pytest.approx(left, abs=0.5)      # the page has the right clock at once
    game.run(5)
    assert game.state["phase"] == "ask" and game.state["number"] == 1


def test_a_paused_game_shows_a_clock_that_stands_still(play, sockets):
    game, page = play("island", island, drifters=6, lobby_seconds=40), sockets("island")
    game.chat("mia", "join")
    game.run(10)
    game.set(enabled=False)
    page.events()
    game.run(5 * MINUTE)
    assert game.state["left"] == pytest.approx(30, abs=0.5) and game.set(volume=50)["state"]["left"] == pytest.approx(30, abs=0.5)
    source = page_of("_game") + page_of("titan") + "".join(page_of(name) for name in ("clash", "comet", "skyline", "drift", "island", "versus", "_round", "guard", "treasure"))
    assert source.count("function moment(enabled)") == 2 and source.count("moment(next.enabled)") == source.count("moment(state.enabled)") == 10
    assert "still = next.enabled ? 0 : next.server_time" in page_of("comet")      # and the comets on the track stand still with it


def test_an_event_that_is_quicker_than_the_first_tick_after_a_sleep_plans_nothing_for_tomorrow(play):
    game = play("clash", clash, minutes=10)
    game.run(1)
    game.clock.now += 8 * HOUR                              # the computer slept, and a message that was on its way comes in before the next tick
    game.chat("mia", "pink")
    game.beat()
    assert game.state["left"] == pytest.approx(600, abs=1)


@pytest.mark.parametrize("break_", [30, 5 * MINUTE, 3 * HOUR])
def test_versus_a_game_that_was_started_during_the_break_begins_at_once_afterwards(play, break_):
    game = play("versus", versus, opponent="computer", vote_seconds=5)
    game.run(1)
    game.set(enabled=False)
    game.run(4 * MINUTE)
    game.do("new")                                          # the streamer, that is the computer, has the first move
    game.clock.now += break_
    now = game.set(enabled=True)["state"]
    assert now["phase"] == "you" and 0 < now["left"] <= versus.THINK_SECONDS
    game.run(versus.THINK_SECONDS + 1)
    assert game.state["moves"] == 1, "the computer sits there and does nothing"


def test_versus_the_computer_takes_over_at_once_when_it_was_chosen_during_the_break(play):
    game = play("versus", versus, opponent="streamer", vote_seconds=5, move_seconds=40)
    game.chat("mia", 4)
    game.run(6)
    assert game.state["phase"] == "you"
    game.set(enabled=False)
    game.run(5 * MINUTE)
    game.set(opponent="computer")
    game.run(MINUTE)
    game.set(enabled=True)
    game.run(versus.THINK_SECONDS + 1)
    assert game.state["moves"] == 2


def test_what_is_planned_during_a_break_is_counted_from_there(play):
    game = play("skyline", skyline, storm_minutes=10)
    game.like("mia", 200)
    game.run(5)
    game.set(enabled=False)
    game.run(9 * MINUTE)
    assert game.set(storm_minutes=5)["state"]["storm"]["in"] == pytest.approx(300, abs=1)
    game = play("drift", drift, vote_seconds=12)
    game.run(1)
    game.set(enabled=False)
    game.run(5 * MINUTE)
    assert game.do("new")["state"]["left"] == pytest.approx(12, abs=0.5)


def test_guard_a_wave_does_not_arrive_all_at_once_after_a_pause(play, monkeypatch):
    monkeypatch.setattr(guard, "_rng", random.Random(8))
    game = play("guard", guard)
    game.chat("mia", 3)
    game.run(6)
    before = game.state
    assert before["phase"] == "wave" and before["coming"] > 3
    game.set(enabled=False)
    game.run(2 * MINUTE)
    game.set(enabled=True)
    game.run(1)
    assert len(game.state["creatures"]) <= len(before["creatures"]) + 1


def test_a_running_race_goes_on_after_a_pause_and_after_a_restart(play):
    game = play("comet", comet, rivals=0, lobby_seconds=10, seconds=60)
    for user in ("mia", "max"):
        game.chat(user, "join")
    game.run(10 + comet.COUNTDOWN + 12)
    before = max(racer["p"] for racer in game.state["racers"])
    assert game.state["phase"] == "race" and before < 0.5
    game.set(enabled=False)
    game.run(3 * MINUTE)
    game.set(enabled=True)
    game.run(1)
    assert game.state["phase"] == "race" and game.state["last"] is None
    game.run(8)                                             # long enough to be written down
    game.restart(4 * MINUTE)
    game.run(1)
    assert game.state["phase"] == "race" and max(racer["p"] for racer in game.state["racers"]) >= before


@pytest.mark.parametrize("phase", ["lobby", "race", "results"])
def test_yesterdays_race_is_not_the_first_thing_a_stream_shows(play, phase):
    game = play("comet", comet, rivals=0, lobby_seconds=45, seconds=60)
    game.chat("mia", "join")
    game.gift("max")                                        # somebody paid for a shield
    if phase != "lobby":
        game.do("start")
        game.run(comet.COUNTDOWN + 9)
    if phase == "results":
        game.do("finish")
        game.gift("max")
    game.run(9)
    assert game.state["phase"] == phase
    game.restart(20 * HOUR)
    now = game.state
    assert now["phase"] == "lobby" and "Mia" not in [racer["nickname"] for racer in now["racers"]]
    assert [racer["nickname"] for racer in now["racers"]] == ([] if phase == "race" else ["Max"])      # the shield that was paid for is still there
    game.run(5 * MINUTE)
    assert game.state["phase"] == "lobby" and game.state["race"] == (2 if phase == "results" else 1), "a race of absent viewers was run"
    game.chat("max" if phase == "results" else "yuki", "join")
    game.run(46)
    assert game.state["phase"] == "race"                    # and the first one who is here starts the clock


@pytest.mark.parametrize("back", ["like", "gift"])
def test_comet_whoever_paid_for_a_shield_starts_the_line_up_with_whatever_they_do(play, back):
    game = play("comet", comet, rivals=0, lobby_seconds=20, seconds=60, max_racers=2)
    for user in ("mia", "max", "yuki"):
        game.gift(user)
    game.run(9)
    game.restart(20 * HOUR)
    now = game.state
    assert [racer["nickname"] for racer in now["racers"]] == ["Mia", "Max"] and now["waiting"] == 1 and now["lobby_left"] is None      # nobody's shield is lost, also with a full grid
    getattr(game, back)("mia")
    assert game.state["lobby_left"] == 20
    game.run(21)
    assert game.state["phase"] == "race"


def test_yesterdays_castaways_do_not_play_today(play):
    game = play("island", island, drifters=6, lobby_seconds=40)
    game.chat("mia", "join")
    game.run(20)
    game.restart(20 * HOUR)
    assert game.state["phase"] == "idle" and game.state["players"] == []


def test_clash_a_round_left_open_goes_on_instead_of_ending_at_once(play):
    game = play("clash", clash, minutes=10)
    game.chat("mia", "pink")
    game.like("mia", 30)
    game.run(2 * MINUTE)
    left = game.state["left"]
    game.restart(20 * HOUR)
    now = game.state
    assert now["last"] is None and now["pause_left"] == 0 and left - 1 < now["left"] <= left + 60
    game.set(enabled=False)
    game.run(20 * MINUTE)
    assert game.set(enabled=True)["state"]["left"] == pytest.approx(now["left"], abs=1)


def test_clash_a_restart_while_the_winner_is_celebrated_does_not_pay_the_round_twice(play):
    game = play("clash", clash, minutes=1, reward=300)
    game.chat("mia", "pink")
    game.like("mia", 30)
    game.run(62)
    paid = coins("mia")
    assert game.state["pause_left"] > 0 and paid >= 300
    game.restart(5)
    game.run(5)
    now = game.state
    assert coins("mia") == paid and now["fleets"][1]["wins"] == 1 and now["round"] == 2


def test_titan_nothing_strikes_or_runs_out_while_the_raid_is_paused(play):
    game = play("titan", titan)
    game.like("mia", 10)
    game.do("rally")
    game.do("strike")
    game.run(2)
    game.set(enabled=False)
    game.run(2 * MINUTE)
    assert game.state["out_count"] == 0
    now = game.set(enabled=True)["state"]
    assert 16 < now["rally_left"] <= 18.5 and 3 < now["charge_left"] <= 4.5


def test_skyline_a_storm_that_was_called_waits_with_its_warning(play):
    game = play("skyline", skyline, storm_minutes=0)
    game.like("mia", 200)
    game.do("storm")
    game.run(2)
    game.set(enabled=False)
    game.run(MINUTE)
    game.set(enabled=True)
    game.run(5)
    assert game.state["last_storm"] is None and game.state["storm"]["in"] == pytest.approx(skyline.SENT_SECONDS - 7, abs=1)


@pytest.mark.parametrize("key,module,field", [("stardrop", stardrop, "bonus_left"), ("pond", pond, "frenzy_left")])
def test_a_bonus_does_not_run_out_behind_the_streamers_back(play, key, module, field):
    game = play(key, module)
    game.do("bonus" if key == "stardrop" else "frenzy")
    game.run(5)
    left = game.state[field]
    assert left > 5
    game.set(enabled=False)
    game.run(10 * MINUTE)
    assert game.set(enabled=True)["state"][field] == pytest.approx(left, abs=0.5)


# ── A gift always does something ─────────────────────────────────────────────

def fell(game):
    """Gifts bring the Titan down."""
    for index in range(6):
        if not game.state["fallen_left"]:
            game.gift(f"whale{index}", 29999, name="Lion")
    assert game.state["fallen_left"] > 0


def test_titan_a_gift_during_the_celebration_is_thanked_and_strikes_the_next_titan(play, sockets):
    game, page = play("titan", titan), sockets("titan")
    fell(game)
    page.events()
    game.gift("mia", 5, name="Heart")
    thanks = heard(page, "arcade_gift")
    assert [(gift["game"], gift["nickname"], gift["gift"]) for gift in thanks if gift["nickname"] == "Mia"] == [("titan", "Mia", "Heart")]
    game.run(titan.FALLEN_SECONDS + 1)
    assert game.state["level"] == 2 and any(hit["nickname"] == "Mia" and hit["kind"] == "gift" for batch in heard(page, "titan_hits") for hit in batch["hits"])
    assert [helper["nickname"] for helper in game.state["helpers"]][:1] != [] and any(helper["nickname"] == "Mia" for helper in game.state["helpers"])


def test_titan_the_gifts_of_a_celebration_do_not_kill_the_next_titan_at_once(play):
    game = play("titan", titan)
    fell(game)
    for index in range(20):
        game.gift(f"giver{index}", 5000, name="Galaxy")
    game.run(titan.FALLEN_SECONDS + 40)
    now = game.state
    assert now["level"] == 2 and now["fallen"] == 1 and now["health"] >= now["max_health"] * 0.45
    hits = [helper["damage"] for helper in game.stored["helpers"].values()]
    assert min(hits) > now["max_health"] * 0.02 and max(hits) < now["max_health"] * 0.03      # they are alike, so every one of them is the same hit
    assert len({helper["nickname"] for helper in now["helpers"]}) == 8 and now["helper_count"] == 20      # and every one of them helped


def test_clash_a_gift_during_the_celebration_launches_ships_in_the_next_round(play, sockets):
    game, page = play("clash", clash, minutes=1), sockets("clash")
    game.chat("mia", "pink")
    game.like("mia", 30)
    game.run(62)
    assert game.state["pause_left"] > 0
    page.events()
    game.gift("max", 20)
    assert len(heard(page, "arcade_gift")) == 1
    game.run(clash.PAUSE_SECONDS + 2)
    assert {pilot["nickname"]: pilot["power"] for pilot in game.state["pilots"]} == {"Max": 200}


def test_treasure_a_gift_during_the_celebration_digs_in_the_next_field(play, sockets, monkeypatch):
    monkeypatch.setattr(treasure, "_rng", random.Random(5))
    game, page = play("treasure", treasure, coin_fields=0, trap_fields=0, cooldown=0), sockets("treasure")
    game.do("hide", field="C7")
    game.chat("max", "C7")
    assert game.state["phase"] == "found"
    page.events()
    game.gift("mia", 1)
    assert len(heard(page, "arcade_gift")) == 1
    game.run(treasure.PAUSE_SECONDS + 1)
    assert game.state["phase"] == "dig" and len(game.state["hints"]) == 10


def test_drift_a_gift_after_the_flight_is_for_the_next_one(play, sockets):
    game, page = play("drift", drift, vote_seconds=10, jump_coins=100), sockets("drift")
    game.stored.update(hull=0, phase="fly", ends_at=game.clock.now)
    game.run(1)
    assert game.state["phase"] == "over"
    page.events()
    game.gift("mia", 500, name="Galaxy")
    assert len(heard(page, "arcade_gift")) == 1
    game.run(drift.PAUSE_SECONDS + 1)
    assert game.state["flight"] == 2 and game.state["jump"] is True


def test_versus_a_gift_after_the_game_counts_in_the_next_one(play, sockets):
    game, page = play("versus", versus, move_seconds=0, vote_seconds=10), sockets("versus")
    game.stored["board"][:4] = [versus.CHAT] * 3 + [0]
    game.chat("mia", 1)
    game.run(11)
    assert game.state["phase"] == "over" and game.state["winner"] == versus.CHAT
    page.events()
    game.gift("mia")
    assert len(heard(page, "arcade_gift")) == 1
    game.run(versus.PAUSE_SECONDS + 1)
    game.do("move", column=7)
    game.chat("mia", 1)
    assert game.state["votes"][0] == versus.GIFT_WEIGHT


def test_sprint_a_gift_on_the_podium_helps_in_the_next_round_and_one_that_finds_the_game_waiting_starts_a_round(play, sockets):
    game, page = play("sprint", sprint, questions=1, answer_seconds=10, memory=False), sockets("sprint")
    game.gift("max")
    assert game.state["phase"] == "ready" and game.state["boosted"] == ["max"]      # like the start word
    game.run(5)
    answer = game.stored["question"]["answer"]
    game.chat("mia", answer)
    game.run(18)
    assert game.state["phase"] == "podium"
    page.events()
    game.gift("mia")
    assert len(heard(page, "arcade_gift")) == 1
    game.run(16)
    assert game.state["round"] == 2 and "mia" in game.state["boosted"]


def test_island_a_gift_is_a_way_to_join_and_never_lost(play, sockets, monkeypatch):
    monkeypatch.setattr(island, "_rng", random.Random(3))
    game, page = play("island", island, drifters=0, lobby_seconds=20, pick_seconds=10, comeback_coins=100), sockets("island")
    game.gift("mia")                                        # nobody plays: the gift opens the line-up
    now = game.state
    assert now["phase"] == "lobby" and [(player["nickname"], player["belts"]) for player in now["players"]] == [("Mia", 1)]
    game.chat("max", "join")
    game.run(20)
    assert game.state["phase"] == "pick"
    page.events()
    game.gift("yuki", 5)                                    # not in this game
    game.gift("mia", 1)
    game.gift("mia", 1)                                     # has two lifebelts already
    assert [gift["nickname"] for gift in heard(page, "arcade_gift")] == ["Yuki", "Mia"]
    game.do("stop")
    game.run(5)
    assert game.state["phase"] == "idle", "the streamer ended the game, and it began again by itself"
    game.do("start")
    game.run(5)
    now = game.state
    assert now["phase"] == "lobby" and {player["nickname"]: player["belts"] for player in now["players"]} == {"Yuki": 1, "Mia": 1}


def test_sprint_a_round_the_streamer_ended_does_not_begin_again_by_itself(play):
    game = play("sprint", sprint, questions=1, answer_seconds=10, memory=False)
    game.chat("mia", "sprint")
    game.run(5)
    game.chat("mia", game.stored["question"]["answer"])
    game.run(18)
    assert game.state["phase"] == "podium"
    game.gift("mia")
    game.do("stop")
    game.run(10)
    assert game.state["phase"] == "idle" and game.state["boosted"] == []
    game.chat("max", "sprint")                              # the next round is somebody's wish, and now the gift counts
    game.run(1)
    assert game.state["phase"] == "ready" and game.state["boosted"] == ["mia"]


@pytest.mark.parametrize("key,module", [("titan", titan), ("clash", clash), ("treasure", treasure), ("drift", drift), ("versus", versus), ("sprint", sprint), ("island", island)])
def test_starting_over_does_not_lose_a_gift_that_was_thanked_for(play, key, module):
    game = play(key, module)
    event = {"username": "mia", "nickname": "Mia", "gift": "Rose", "count": 1, "diamonds_total": 1}
    with app.app_context():
        arcade.keep(key, game.stored, event, game.clock.now)
    game.do("reset")
    game.run(2)
    if key in ("sprint", "island"):                         # they wait until somebody begins
        assert game.state["phase"] == "idle" and len(game.stored["gifts"]) == 1
        game.do("start")
        game.run(1)
    assert game.stored["gifts"] == []
    seen = json.dumps(game.stored)
    assert '"mia"' in seen, "the gift did nothing"


def test_comet_a_gift_on_the_podium_is_the_shield_the_scene_promises(play, sockets):
    game, page = play("comet", comet, rivals=0, lobby_seconds=10, seconds=60), sockets("comet")
    for user in ("mia", "max"):
        game.chat(user, "join")
    game.do("start")
    game.run(8)
    for user in ("mia", "max"):
        game.like(user)
    game.do("finish")
    game.gift("mia")
    assert [gift["nickname"] for gift in heard(page, "arcade_gift")] == ["Mia"]
    game.run(comet.PAUSE_SECONDS + 11 + comet.COUNTDOWN)
    shields = {racer["nickname"]: racer["shield"] for racer in game.state["racers"]}
    assert game.state["phase"] == "race" and shields["Mia"] > 5 and shields["Max"] == 0


def test_comet_a_gift_from_a_comet_that_is_home_is_for_the_next_race(play, sockets):
    game, page = play("comet", comet, rivals=0, lobby_seconds=10, seconds=60), sockets("comet")
    for user in ("mia", "max"):
        game.chat(user, "join")
    game.do("start")
    game.run(8)
    game.stored["racers"]["mia"].update(p=1.0, done=8.0)
    page.events()
    game.gift("mia", 1)
    assert [data["by"] for data in heard(page, "comet_updated") if data["event"] == "ready"] == ["Mia"]


def test_comet_two_gifts_before_the_start_are_a_longer_shield(play):
    game = play("comet", comet, rivals=0, lobby_seconds=10, seconds=60)
    game.gift("mia")
    game.chat("max", "join")
    game.gift("max")
    game.gift("max")
    game.do("start")
    game.run(comet.COUNTDOWN + 11)
    shields = {racer["nickname"]: racer["shield"] for racer in game.state["racers"]}
    assert shields["Mia"] == 0 and shields["Max"] > 5


def test_drift_two_jumps_are_two_safe_forks_and_a_gift_with_nothing_to_repair_charges_the_shield(play):
    game = play("drift", drift, vote_seconds=5, jump_coins=100)
    game.gift("mia", 100, name="Galaxy")
    game.gift("max", 100, name="Galaxy")
    for expected in (True, False):
        game.run(5)
        assert game.state["phase"] == "fly" and game.state["jump"] is expected
        game.run(drift.FLY_SECONDS)
    before = game.state["meter"]
    game.stored["hull"] = drift.HULL
    game.gift("yuki", 1)
    assert game.state["meter"] == pytest.approx(before + drift.GIFT_CHARGE)


def test_versus_two_gifts_are_two_strong_votes_and_one_sent_during_your_move_survives_the_end_of_the_game(play):
    game = play("versus", versus, move_seconds=0, vote_seconds=5)
    game.gift("mia")
    game.gift("mia")
    for expected in (3, 3, 1):
        game.chat("mia", 1)
        assert game.state["votes"][0] == expected
        game.run(6)
        game.do("move", column=7 if game.state["moves"] % 4 == 1 else 6)
    game.gift("mia")
    game.do("new")
    assert game.stored["boost"] == {"mia": 1}


def test_versus_a_gift_stored_by_an_older_version_still_counts(play):
    game = play("versus", versus, move_seconds=0, vote_seconds=5)
    game.stored["boost"]["mia"] = True
    game.chat("mia", 1)
    assert game.state["votes"][0] == versus.GIFT_WEIGHT
    game.run(6)
    assert game.stored["boost"] == {}


def test_a_kept_gift_survives_a_restart_but_not_a_night(play):
    game = play("treasure", treasure, coin_fields=0, trap_fields=0)
    for wait, lit in ((60, 10), (20 * HOUR, 0)):
        game.do("show")
        game.gift("mia", 1)
        with app.app_context():
            treasure._save()
        game.restart(wait)
        game.run(treasure.PAUSE_SECONDS + 2)
        assert game.state["phase"] == "dig" and len(game.state["hints"]) == lit
    assert game.stored["gifts"] == []


def test_a_flood_of_gifts_is_kept_within_bounds_and_the_big_ones_stay():
    game, now = {}, 1000.0
    with app.app_context():
        for number in range(arcade.GIFTS_KEPT + 30):
            arcade.keep("titan", game, {"username": f"u{number}", "nickname": "U", "gift": "Rose", "count": 1, "diamonds_total": number}, now)
    assert len(game["gifts"]) == arcade.GIFTS_KEPT and min(gift["diamonds_total"] for gift in game["gifts"]) == 30
    json.dumps(game)                                        # it is stored with the game
    first = arcade.kept(game, now)
    assert first["username"] == "u30" and arcade.kept(game, now + 0.25) is None and arcade.kept(game, now + 2)["username"] == "u31"      # one after the other


# ── Titan Raid ───────────────────────────────────────────────────────────────

def test_titan_one_gift_never_fells_it(play):
    game = play("titan", titan)
    game.like("mia", 100)
    game.gift("whale", 29999, name="Lion")
    now = game.state
    assert now["health"] == titan.FIRST_HEALTH - 100 - int(titan.FIRST_HEALTH * titan.GIFT_SHARE) and now["fallen_left"] == 0
    game.do("rally")
    game.gift("whale", 29999, name="Lion")
    assert game.state["health"] > 0                         # not even in a rally


def test_titan_every_helper_shares_the_reward(play):
    game = play("titan", titan, reward=500)
    for index in range(40):
        game.like(f"viewer{index}", 5)
    fell(game)
    assert all(coins(f"viewer{index}") >= 1 for index in range(40))
    assert game.state["last"]["helpers"] == 44              # and the four whales


def test_titan_a_minute_of_gifts_does_not_make_the_next_one_last_for_hours(play):
    game = play("titan", titan, minutes=30)
    for round_ in range(6):
        game.gift(f"whale{round_}", 100)
        game.run(4)
        if game.state["fallen_left"]:
            break
    assert game.state["fallen_left"] > 0
    game.run(titan.FALLEN_SECONDS)
    now = game.state
    assert now["level"] == 2 and titan.FIRST_HEALTH <= now["max_health"] <= titan.FIRST_HEALTH * titan.GROWTH_MOST


def test_titan_next_titan_gives_a_chat_one_of_its_own_size(play):
    game = play("titan", titan, minutes=10, attack_every=0)
    game.stored.update(level=2, health=90000, max_health=90000)
    for _ in range(12):
        game.like("mia", 50)
        game.run(10)                                        # five likes a second: 3,300 in ten minutes, not 90,000
    skipped = game.do("next")["state"]
    assert skipped["level"] == 3 and titan.FIRST_HEALTH <= skipped["max_health"] <= 6000


# ── Star Clash ───────────────────────────────────────────────────────────────

def test_clash_an_empty_round_is_not_won_by_the_first_fleet(play):
    game = play("clash", clash, minutes=1, reward=300)
    game.chat("mia", "cyan")
    before = coins("mia")
    game.run(5 * MINUTE)
    now = game.state
    assert [fleet["wins"] for fleet in now["fleets"]] == [0, 0, 0, 0] and coins("mia") == before and now["round"] == 1
    assert now["left"] is None                              # the scene asks for pilots again …
    game.like("mia", 10)
    assert game.state["left"] > 50                          # … and the first move starts the round


def test_clash_only_pilots_who_did_something_are_paid_and_a_draw_goes_to_the_fleet_that_did(play):
    game = play("clash", clash, minutes=1, reward=300)
    for user, word in (("idle", "violet"), ("mia", "violet"), ("cy", "cyan")):
        game.chat(user, word)
    before = coins("idle")
    game.like("mia", 3)                                     # not enough for a field: 7 to 7 to 7 to 7
    game.run(62)
    last = game.state["last"]
    assert last["winner"] == 2 and [winner["nickname"] for winner in last["winners"]] == ["Mia"] and coins("idle") == before


def test_clash_a_fleet_in_which_nobody_did_anything_never_wins(play):
    game = play("clash", clash, minutes=1, reward=300)
    game.chat("mia", "pink")
    game.like("mia", 3)
    ring = [cell for cell, owner in enumerate(game.stored["cells"]) if owner == 1 and cell not in clash.HOMES]
    for cell in ring[:3]:                                   # a storm hit pink and nobody else
        game.stored["cells"][cell] = -1
    game.run(62)
    last = game.state["last"]
    assert last["winner"] == 1 and [winner["nickname"] for winner in last["winners"]] == ["Mia"]


def test_clash_a_round_nobody_played_leaves_no_craters_in_the_map(play):
    game = play("clash", clash, minutes=2, storm_minutes=1)
    game.chat("mia", "cyan")
    game.run(121)
    assert game.state["left"] is None and [fleet["cells"] for fleet in game.state["fleets"]] == [7, 7, 7, 7]


def test_clash_the_streamer_cannot_end_a_round_nobody_played(play):
    game = play("clash", clash)
    game.chat("mia", "cyan")
    assert game.do("finish")["success"] is False
    game.like("mia", 5)
    assert game.do("finish")["success"] is True


def test_clash_counts_the_pilots_who_are_here(play):
    game = play("clash", clash)
    for index in range(8):
        game.chat(f"old{index}", "cyan")
    game.run(1)
    game.clock.now += 16 * MINUTE
    game.chat("mia", "pink")
    game.chat("max", "pink")
    now = game.state
    assert [fleet["members"] for fleet in now["fleets"]] == [0, 2, 0, 0] and now["pilot_count"] == 2
    game.gift("giver", 1)
    assert game.state["fleets"][0]["members"] == 1          # the fleet with eight absent pilots is the smallest one now
    game.like("old1", 10)
    assert game.stored["pilots"]["old1"]["team"] == 0 and game.state["fleets"][0]["members"] == 2      # who comes back is still a pilot


def test_clash_reads_the_pilots_of_an_older_version_and_makes_room_when_there_are_too_many(play, clock):
    old = {f"old{index}": {"username": f"old{index}", "nickname": f"Old {index}", "avatar": "//p16.example/" + "x" * 300, "team": 0, "power": 0} for index in range(clash.PILOTS_MOST + 500)}
    with app.app_context():
        cfg_set("clash_game", {**clash._fresh(), "pilots": old})
        clash.forget()
    game = play("clash", clash)
    assert game.state["pilot_count"] == 0                   # nobody of them is here now
    game.like("old3", 10)
    game.chat("mia", "pink")
    pilots = game.stored["pilots"]
    assert len(pilots) == clash.PILOTS_MOST and {"old3", "mia"} <= set(pilots) and "old1" not in pilots
    with app.app_context():
        clash._save()
        stored = cfg_get("clash_game")
    assert "p16.example" not in json.dumps(stored)
    game.restart(1)
    game.like("old3", 10)
    assert game.state["pilots"][0]["nickname"] == "Old3"


# ── Treasure Grid ────────────────────────────────────────────────────────────

def test_treasure_a_second_bomb_and_a_second_light_do_something(play, monkeypatch):
    monkeypatch.setattr(treasure, "_rng", random.Random(5))
    game = play("treasure", treasure, coin_fields=0, trap_fields=0, cooldown=0, bomb_coins=100)
    game.do("hide", field="J10")
    game.chat("mia", "B2")
    game.gift("mia", 100, name="Galaxy")
    first = {index for index, cell in enumerate(game.state["cells"]) if cell}
    game.gift("mia", 100, name="Galaxy")
    second = {index for index, cell in enumerate(game.state["cells"]) if cell} - first
    assert first == {row * 10 + col for row in range(3) for col in range(3)} and len(second) >= 3
    assert all(index % 10 <= 5 and index // 10 <= 5 for index in second)      # next to where the first one went off
    game.gift("mia", 1)
    lit = len(game.state["hints"])
    game.gift("mia", 1)
    assert lit > 0 and len(game.state["hints"]) > lit


def test_treasure_a_light_is_energy_when_every_row_is_lit(play, sockets, monkeypatch):
    monkeypatch.setattr(treasure, "_rng", random.Random(5))
    game = play("treasure", treasure, coin_fields=0, trap_fields=0, cooldown=0)
    for _ in range(10):
        game.gift("mia", 1)
    assert len(game.state["hints"]) == 100
    game.run(0.25)
    page = sockets("treasure")
    page.events()
    game.stored["energy"] = 0.0
    game.gift("mia", 1)
    game.run(0.25)
    told = [event for batch in heard(page, "treasure_digs") for event in batch["events"]]
    assert game.state["can_dig"] is True and [(event["kind"], event["gift"]) for event in told] == [("energy", "Rose")]      # and the scene says so


# ── Nebula Drift ─────────────────────────────────────────────────────────────

def test_drift_the_shield_meter_follows_the_taps(play, sockets):
    game, page = play("drift", drift, vote_seconds=60), sockets("drift")
    page.events()
    for _ in range(12):
        game.like("mia", 2)
        game.run(0.25)
    told = [data["meter"] for data in heard(page, "drift_meter")]
    assert 4 <= len(told) <= 7 and told == sorted(told) and told[-1] > 0.5      # it moves, and at most twice a second
    game.run(5)
    assert heard(page, "drift_meter") in ([], [{"meter": round(game.state["meter"], 3)}])      # and is quiet when nobody taps


def test_drift_a_ship_nobody_steers_sets_no_record(play):
    game = play("drift", drift, vote_seconds=5)
    game.stored.update(hull=0, far=80, phase="fly", ends_at=game.clock.now)
    game.run(1)
    now = game.state
    assert now["last"]["far"] == 80 and now["last"]["record"] is False and now["record"] == 0 and now["flights"] == []
    game.run(drift.PAUSE_SECONDS)
    game.chat("mia", 1)
    game.stored.update(hull=0, far=30, phase="fly", ends_at=game.clock.now)
    game.run(1)
    assert game.state["last"]["record"] is True and game.state["record"] == 30


def test_drift_a_record_an_empty_ship_set_in_an_older_version_is_forgotten_and_a_real_one_stays(play):
    for steered, kept in ((0, 0), (4, 80)):
        with app.app_context():
            cfg_set("drift_game", {**drift._fresh(), "record": 80, "record_by": steered})
            drift.forget()
        assert play("drift", drift).state["record"] == kept


def test_drift_asteroids_hit_one_fork_once(play, monkeypatch):
    game = play("drift", drift, vote_seconds=5)
    game.chat("mia", 1)
    risks = [way["risk"] for way in game.stored["ways"]]
    assert game.do("asteroids")["success"] is True
    once = [way["risk"] for way in game.stored["ways"]]
    refused = game.do("asteroids")
    assert refused["success"] is False and "on their way" in refused["error"]
    assert [way["risk"] for way in game.stored["ways"]] == once and once != risks
    monkeypatch.setattr(drift, "_fork", lambda one: [{"key": "open", "risk": 0.05 + (0.25 if one["rough"] else 0), "hidden": False, "far": 1}, {"key": "field", "risk": 0.3, "hidden": False, "far": 3}])
    game.run(5 + drift.FLY_SECONDS + 1)
    assert game.state["phase"] == "vote" and game.stored["ways"][0]["risk"] == 0.05      # the next fork is what it always was
    game.run(5)
    assert game.state["phase"] == "fly" and game.do("asteroids")["success"] is True      # pressed between two forks it is for the next one
    game.run(drift.FLY_SECONDS + 1)
    assert game.stored["ways"][0]["risk"] == pytest.approx(0.3)


# ── Star Drop ────────────────────────────────────────────────────────────────

def test_stardrop_every_prize_means_the_jackpot_too(play, monkeypatch):
    monkeypatch.setattr(stardrop, "LID", 1.0)
    monkeypatch.setattr(stardrop, "fall", lambda chute: [chute * 2])
    game = play("stardrop", stardrop, unit=1, jackpot=100, grow=0, cooldown=0)
    layout = [1, 2, 3, 5, None, 8, 12, 5, 2]
    for bonus, prize in ((False, 100), (True, 300)):
        if bonus:
            game.do("bonus")
        game.stored["craters"] = list(layout)
        before = coins("mia")
        game.chat("mia", 5)
        assert game.state["last_hit"]["coins"] == prize and coins("mia") - before >= prize


# ── The streamer's buttons ───────────────────────────────────────────────────

@pytest.mark.parametrize("path", ["titan/rally", "titan/strike", "comet/start", "comet/boost", "skyline/storm", "treasure/refill", "drift/asteroids", "clash/storm", "guard/repair", "island/wave", "stardrop/shuffle", "sprint/skip"])
def test_a_button_of_a_game_that_is_off_says_so(api, path):
    result = api.post("/api/" + path)
    assert result["success"] is False and result["error"] == "Switch the game on first."
    api.post(f"/api/{path.split('/')[0]}/config", {"enabled": True})
    assert api.post("/api/" + path).get("error") != "Switch the game on first."


def test_a_press_while_the_game_is_off_has_no_late_effect(play):
    game = play("skyline", skyline, storm_minutes=0)
    game.like("mia", 200)
    game.set(enabled=False)
    game.do("storm")
    game.set(enabled=True)
    assert game.state["storm"]["in"] is None


def test_starting_over_works_while_a_game_is_off(api):
    for path in ("titan/reset", "titan/next", "clash/reset", "comet/reset", "treasure/new", "skyline/new", "drift/new", "island/reset", "versus/new", "sprint/reset", "pond/empty"):
        assert api.post("/api/" + path)["success"] is True, path


# ── The pages ────────────────────────────────────────────────────────────────

def page_of(name):
    return (ROOT / "templates" / "overlays" / (name + ".html")).read_text(encoding="utf-8")


def rules(source, selector):
    """Every declaration a selector gets in a page's styles, outside the landscape block."""
    found = re.findall(r"(?:^|\} ?|\n)\s*" + re.escape(selector) + r" \{([^}]*)\}", source)
    assert found, f"no rule for {selector}"
    return " ".join(found)


@pytest.mark.parametrize("page,selector", [("_game", "#card ol"), ("titan", "#winners"), ("titan", "#helper-list"), ("comet", "#rank-list, #champions"), ("skyline", "#builder-list"), ("_round", "#standings"), ("pond", "#feed, #best"), ("guard", "#best"), ("vault", "#list")])
def test_a_long_name_is_cut_and_does_not_push_its_row_out_of_the_box(page, selector):
    """A list laid out as a grid is as wide as its longest name unless its column says otherwise."""
    assert "grid-template-columns: minmax(0, 1fr)" in rules(page_of(page), selector)


def test_the_join_words_on_the_clash_scene_follow_the_settings():
    body = re.search(r"list\.forEach\(function \(fleet, index\) \{(.*?)\n  \}\);", page_of("clash"), re.S).group(1)
    assert re.search(r'\$\("join"\)\.children\[index \+ 1\]\.textContent = fleet\.word', body)


def test_the_word_that_saves_the_tower_is_never_cut():
    source = page_of("skyline")
    assert "ellipsis" not in rules(source, "#storm-how") and 'TN.fitLine($("storm-how"))' in source


def test_the_fallen_titans_heart_goes_out():
    assert "animation: none" in rules(page_of("titan"), "#stage.fallen #titan .soft")


@pytest.mark.parametrize("page", ["_game", "titan"])
def test_every_game_page_thanks_for_a_gift_that_is_kept(page):
    source = page_of(page)
    assert 'TN.on("arcade_gift"' in source and "TN.thank(gift, say(" in source


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_eyes_of_every_titan_keep_their_colour_in_later_rounds():
    """The group "hue" turns all colours in it from level 11 on. An eye in it no longer shows whether the Titan is angry."""
    script = """
      global.window = {}; require(process.argv[1]);
      const inside = window.BOSSES.filter(function (boss) {
        const start = boss.svg.indexOf('<g class="hue">'), tag = /<g\\b[^>]*?(\\/?)>|<\\/g>/g;
        let depth = 0, end = start, found;
        tag.lastIndex = start;
        while ((found = tag.exec(boss.svg))) { if (found[0] === "</g>") depth--; else if (!found[1]) depth++; if (!depth) { end = tag.lastIndex; break; } }
        return start < 0 || end <= start || /class="[^"]*\\beye\\b/.test(boss.svg.slice(start, end)) || !/class="[^"]*\\beye\\b/.test(boss.svg);
      });
      console.log(JSON.stringify(inside.map(function (boss) { return boss.id; })));"""
    result = subprocess.run(["node", "-e", script, str(ROOT / "static" / "js" / "bosses.js")], capture_output=True, encoding="utf-8", timeout=60)
    assert result.stdout.strip() == "[]", result.stdout + result.stderr
