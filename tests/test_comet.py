"""Comet Run: the rules of the third full-page game."""
import random

import pytest

from tiknova import comet, economy
from tiknova.core import app


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


class Even(random.Random):
    """Chance without surprises: every comet flies at the plain pace."""
    def uniform(self, low, high):
        return (low + high) / 2


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on: a one-minute track, ten seconds to line up, no computer comets."""
    clock = Clock()
    monkeypatch.setattr(comet, "clock", clock)
    monkeypatch.setattr(comet, "_rng", Even(7))
    api.post("/api/comet/config", {"enabled": True, "rivals": 0, "lobby_seconds": 10, "seconds": 60})
    return clock


def state(api):
    return api.get("/api/comet")["state"]


def chat(api, user, message="join"):
    api.sim(type="chat", username=user, nickname=user.title(), message=message)


def like(api, user, count=10):
    api.sim(type="like", username=user, nickname=user.title(), count=count)


def gift(api, user, coins, count=1, name="Rose"):
    api.sim(type="gift", username=user, nickname=user.title(), gift=name, diamonds=coins, count=count)


def run(clock, seconds, step=0.25):
    """Let the game's clock run on."""
    with app.app_context():
        for _ in range(round(seconds / step)):
            clock.now += step
            comet.tick()


def comet_of(api, user):
    return next(racer for racer in state(api)["racers"] if racer["username"] == user)


def race(api, clock, *users):
    """These viewers line up, and the race is on its first metres."""
    for user in users:
        chat(api, user)
    run(clock, 10 + comet.COUNTDOWN)


def boost(api, clock, seconds, **likes):
    """Some viewers tap along: name=likes every quarter of a second."""
    for _ in range(round(seconds * 4)):
        for user, count in likes.items():
            like(api, user, count)
        run(clock, 0.25)


def over(api, clock):
    """Let the race run to its end; returns the state with the podium."""
    for _ in range(200):
        if state(api)["phase"] == "results":
            return state(api)
        run(clock, 1)
    raise AssertionError("the race never ended")


def test_switched_off_it_takes_no_word_from_chat(api):
    api.post("/api/comet/config", {"enabled": False})
    chat(api, "mia")
    assert state(api)["racers"] == [] and state(api)["waiting"] == 0


def test_a_viewer_lines_up_and_the_race_starts_when_the_time_is_over(api, game):
    assert state(api)["phase"] == "lobby" and state(api)["lobby_left"] is None      # nobody there: nothing counts down
    chat(api, "mia")
    chat(api, "max", "!JOIN")
    chat(api, "mia")                                                                # asking twice is one comet
    now = state(api)
    assert [racer["username"] for racer in now["racers"]] == ["mia", "max"] and now["lobby_left"] == 10
    assert now["racers"][0]["colour"] != now["racers"][1]["colour"]
    run(game, 9.5)
    assert state(api)["phase"] == "lobby"
    run(game, 0.5)
    now = state(api)
    assert now["phase"] == "race" and now["starts_in"] == comet.COUNTDOWN           # three, two, one
    run(game, comet.COUNTDOWN - 0.25)
    assert all(racer["p"] == 0 for racer in state(api)["racers"])
    run(game, 2)
    assert all(racer["p"] > 0 for racer in state(api)["racers"])


def test_a_comet_that_nobody_boosts_needs_about_the_time_that_was_set(api, game):
    race(api, game, "mia")
    run(game, 52)
    assert state(api)["phase"] == "race" and 0.85 < comet_of(api, "mia")["p"] < 1
    run(game, 9)
    last = state(api)["last"]
    assert state(api)["phase"] == "results" and 55 <= last["results"][0]["time"] <= 61      # the boost pads on the track save a few seconds


def test_likes_are_boost_but_a_comet_has_one_top_speed(api, game):
    race(api, game, "mia", "max", "tom")
    boost(api, game, 10, mia=2, tom=500)                    # mia taps along, tom sends a flood
    mia, max_, tom = (comet_of(api, user)["p"] for user in ("mia", "max", "tom"))
    assert mia > max_ * 1.4                                 # boosting pays
    assert tom == pytest.approx(mia, rel=0.02)              # a flood of likes is not more than boosting


def test_a_small_gift_is_a_shield_and_a_big_one_lays_a_trap_for_the_leader(api, game):
    race(api, game, "mia", "max")
    boost(api, game, 2, mia=20)                             # mia leads
    gift(api, "max", 1)
    assert comet_of(api, "max")["shield"] == comet.SHIELD_LEAST + 1 and state(api)["traps"] == []
    gift(api, "max", 100, name="Galaxy")
    trap = state(api)["traps"][0]
    assert trap["at"] == pytest.approx(comet_of(api, "mia")["p"] + comet.TRAP_AHEAD, abs=0.001)
    assert comet_of(api, "max")["shield"] == comet.SHIELD_MOST          # the big gift shields its sender too
    run(game, 3)
    mia = comet_of(api, "mia")
    assert mia["stun"] > 0 and mia["p"] == trap["at"] and state(api)["traps"] == []
    run(game, 0.5)
    assert comet_of(api, "mia")["p"] == trap["at"]          # it tumbles on the spot
    run(game, comet.STUN_SECONDS)
    assert comet_of(api, "mia")["p"] > trap["at"]           # and flies on


def test_a_shield_takes_the_trap_and_breaks(api, game):
    race(api, game, "mia", "max")
    boost(api, game, 2, mia=20)
    gift(api, "mia", 5)
    assert comet_of(api, "mia")["shield"] == comet.SHIELD_LEAST + 5
    gift(api, "max", 100, name="Galaxy")
    run(game, 3)
    mia = comet_of(api, "mia")
    assert mia["stun"] == 0 and mia["shield"] == 0 and state(api)["traps"] == []


def test_a_trapped_comet_is_safe_for_a_while_and_nobody_falls_into_their_own_trap(api, game):
    race(api, game, "mia", "max")
    boost(api, game, 2, mia=20)
    gift(api, "max", 100, name="Galaxy")
    run(game, 3)
    assert comet_of(api, "mia")["stun"] > 0
    gift(api, "max", 100, name="Galaxy")                    # and at once the next trap in front of her
    second = state(api)["traps"][0]["at"]
    run(game, 6)
    mia = comet_of(api, "mia")
    assert mia["stun"] == 0 and mia["p"] > second and len(state(api)["traps"]) == 1     # she flew over it; it still lies there
    with app.app_context():
        own = comet._load()["racers"]["max"]
        own["p"] = second + 0.001
        comet._cross(comet._load(), own, second - 0.001, game.now)
    assert comet_of(api, "max")["stun"] == 0 and len(state(api)["traps"]) == 1


def test_many_big_gifts_are_at_most_three_traps(api, game):
    race(api, game, "mia", "max")
    for _ in range(6):
        gift(api, "max", 500, name="Galaxy")
    assert len(state(api)["traps"]) == comet.TRAPS_MOST


def test_the_first_three_earn_coins_and_the_winner_becomes_champion(api, game):
    api.post("/api/comet/config", {"reward": 100})
    race(api, game, "mia", "max", "tom", "eva")
    for moment in range(160):                               # forty seconds: mia always boosts, max half of the time, tom a quarter
        like(api, "mia", 4)
        if moment % 8 < 4:
            like(api, "max", 1)
        if moment % 8 < 2:
            like(api, "tom", 1)
        run(game, 0.25)
    now = over(api, game)
    results = now["last"]["results"]
    assert [row["username"] for row in results] == ["mia", "max", "tom", "eva"]
    assert [row["coins"] for row in results] == [100, 50, 25, 0]
    assert results[0]["time"] is not None and now["last"]["comets"] == 4
    assert now["champions"] == [{"nickname": "Mia", "avatar_url": now["champions"][0]["avatar_url"], "wins": 1}]
    with app.app_context():
        assert (economy.balance("mia"), economy.balance("max"), economy.balance("tom"), economy.balance("eva")) == (100, 50, 25, 0)


def test_the_race_closes_a_few_seconds_after_the_winner(api, game):
    race(api, game, "mia", "max")
    boost(api, game, 36, mia=4)
    now = state(api)
    assert now["phase"] == "race" and now["racers"][0]["done"] is not None and now["closing"] is not None
    run(game, comet.FINISH_SECONDS)
    results = state(api)["last"]["results"]
    assert state(api)["phase"] == "results" and results[1]["username"] == "max" and results[1]["time"] is None       # ranked by how far it came


def test_whoever_did_something_stays_lined_up_and_the_track_is_new(api, game):
    race(api, game, "mia", "max")
    first = state(api)["seed"]
    api.post("/api/comet/finish")
    run(game, comet.PAUSE_SECONDS)
    now = state(api)
    assert now["phase"] == "lobby" and now["race"] == 2 and now["seed"] != first
    assert {racer["username"] for racer in now["racers"]} == {"mia", "max"} and now["lobby_left"] == 10      # they asked to race: one more race
    run(game, 10 + comet.COUNTDOWN)
    like(api, "mia")                                        # in this race only mia does something
    api.post("/api/comet/finish")
    run(game, comet.PAUSE_SECONDS)
    assert [racer["username"] for racer in state(api)["racers"]] == ["mia"]
    run(game, 10 + comet.COUNTDOWN)
    api.post("/api/comet/finish")
    run(game, comet.PAUSE_SECONDS + 30)
    now = state(api)
    assert now["phase"] == "lobby" and now["racers"] == [] and now["lobby_left"] is None                     # nobody plays: the game waits


def test_joining_during_a_race_waits_for_the_next_one_and_a_gift_brings_a_shield_along(api, game):
    race(api, game, "mia")
    chat(api, "max")
    gift(api, "tom", 1)                                     # tom does not race: the gift signs him up
    now = state(api)
    assert [racer["username"] for racer in now["racers"]] == ["mia"] and now["waiting"] == 2
    api.post("/api/comet/finish")
    run(game, comet.PAUSE_SECONDS)
    now = state(api)
    assert [racer["username"] for racer in now["racers"]] == ["max", "tom", "mia"]      # whoever waited comes first
    assert [racer["ready"] for racer in now["racers"]] == [False, True, False]
    gift(api, "max", 1)                                     # a gift while the race lines up does the same
    assert comet_of(api, "max")["ready"] is True
    run(game, 10 + comet.COUNTDOWN)
    assert comet_of(api, "tom")["shield"] > 0 and comet_of(api, "max")["shield"] > 0 and comet_of(api, "mia")["shield"] == 0


def test_the_grid_has_a_limit(api):
    api.post("/api/comet/config", {"max_racers": 2})
    for user in ("mia", "max", "tom"):
        chat(api, user)
    now = state(api)
    assert [racer["username"] for racer in now["racers"]] == ["mia", "max"] and now["waiting"] == 1


def test_computer_comets_fill_a_small_grid_and_win_nothing(api, game):
    api.post("/api/comet/config", {"rivals": 4})
    chat(api, "mia")
    run(game, 10 + comet.COUNTDOWN + 20)
    racers = state(api)["racers"]
    assert len(racers) == 4 and sum(racer["bot"] for racer in racers) == 3 and all(racer["p"] > 0.2 for racer in racers)
    now = over(api, game)
    assert all(row["coins"] == 0 for row in now["last"]["results"] if row["bot"])
    assert all(entry["nickname"] == "Mia" for entry in now["champions"])              # a computer comet is no champion
    run(game, comet.PAUSE_SECONDS)
    assert [racer["username"] for racer in state(api)["racers"]] == ["mia"]           # and they leave the grid again


def test_the_streamer_races_along_with_a_comet_of_their_own(api, game):
    assert api.post("/api/comet/boost")["success"] is False                           # no comet of their own yet
    api.post("/api/comet/config", {"host": " @Nova   Star "})
    assert api.get("/api/comet")["config"]["host"] == "Nova Star"
    chat(api, "mia")
    run(game, 10 + comet.COUNTDOWN)
    assert [racer["nickname"] for racer in state(api)["racers"] if racer["host"]] == ["Nova Star"]
    for _ in range(140):
        assert api.post("/api/comet/boost")["success"] is True
        run(game, 0.25)
        if state(api)["phase"] != "race" or comet_of(api, comet.HOST)["done"] is not None:
            break
    now = over(api, game)
    winner = now["last"]["results"][0]
    assert winner["host"] and winner["coins"] == 0 and now["last"]["results"][1]["coins"] == 50       # the viewer keeps the second prize
    assert now["champions"][0]["nickname"] == "Nova Star"


def test_the_streamer_can_start_and_end_a_race(api, game):
    assert api.post("/api/comet/start")["success"] is False                           # nobody lined up
    assert api.post("/api/comet/finish")["success"] is False                          # no race
    chat(api, "mia")
    assert api.post("/api/comet/start")["state"]["phase"] == "race"                   # without waiting for the line-up time
    assert api.post("/api/comet/start")["success"] is False
    assert api.post("/api/comet/finish")["state"]["phase"] == "results"
    assert api.post("/api/comet/start")["success"] is False
    now = api.post("/api/comet/reset")["state"]
    assert now["race"] == 1 and now["racers"] == [] and now["champions"] == [] and now["last"] is None
    assert api.post("/api/comet/dance")["success"] is False


def test_a_follow_is_a_tailwind(api, game):
    race(api, game, "mia", "max")
    api.sim(type="follow", username="mia", nickname="Mia")
    run(game, comet.SUPPORT["follow"])
    assert comet_of(api, "mia")["p"] > comet_of(api, "max")["p"] * 1.3


def test_settings_stay_inside_their_limits(api):
    stored = api.post("/api/comet/config", {"seconds": 3, "lobby_seconds": 9999, "rivals": 99, "max_racers": 1, "join_word": "  !Los Jetzt ", "volume": 400})["config"]
    assert (stored["seconds"], stored["lobby_seconds"], stored["rivals"], stored["max_racers"]) == (20, 600, len(comet.RIVALS), 2)
    assert stored["join_word"] == "losjetzt" and stored["volume"] == 100
    chat(api, "mia", "LosJetzt")
    assert len(state(api)["racers"]) == 1


def test_a_restart_loses_nothing(api, game):
    race(api, game, "mia", "max")
    run(game, 12)
    before = comet_of(api, "mia")["p"]
    comet.forget()                                          # the app starts again
    now = state(api)
    assert now["phase"] == "race" and len(now["racers"]) == 2 and 0 < comet_of(api, "mia")["p"] <= before
    run(game, 5)
    assert comet_of(api, "mia")["p"] > before


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/comet")
    assert page.status_code == 200 and "comet_moves" in page.get_data(as_text=True)
    assert any(overlay["id"] == "comet" for overlay in client.get("/api/overlays").get_json()["overlays"])
