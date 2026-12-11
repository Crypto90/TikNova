"""Nebula Drift: chat steers one ship by majority; the safe way is short and the long way is dangerous."""
import random

import pytest

from tiknova import drift, economy
from tiknova.core import app


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


class Dice:
    """Chance that does what a test says: ``crash`` decides whether a way ends in a crash."""

    def __init__(self, seed=6):
        self.real, self.crash = random.Random(seed), False

    def random(self):
        return 0.0 if self.crash else 0.999

    def __getattr__(self, name):
        return getattr(self.real, name)


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on; a fork is open for ten seconds."""
    clock, dice = Clock(), Dice()
    monkeypatch.setattr(drift, "clock", clock)
    monkeypatch.setattr(drift, "_rng", dice)
    api.post("/api/drift/config", {"enabled": True, "vote_seconds": 10, "coins": 2, "jump_coins": 100})
    clock.dice = dice
    return clock


def state(api):
    return api.get("/api/drift")["state"]


def vote(api, user, word):
    return api.sim(type="chat", username=user, nickname=user.title(), message=str(word))


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 4)):
            clock.now += 0.25
            drift.tick()


def test_every_fork_has_a_safe_short_way_and_a_dangerous_long_one():
    drift._rng = random.Random(2)
    game = {**drift._launch(), "far": 0}
    seen = set()
    for _ in range(400):
        game["hull"] = random.Random(len(seen)).choice((1, 2, 3))
        first, second = drift._fork(game)
        seen.update((first["key"], second["key"]))
        assert first["key"] != second["key"]
        safe, risky = sorted((first, second), key=lambda way: 0.4 if way["hidden"] else drift.WAY[way["key"]]["risk"])
        assert safe["far"] <= risky["far"] and 0 <= safe["risk"] <= 0.9 and 0 <= risky["risk"] <= 0.9
        assert "dock" not in (first["key"], second["key"]) or game["hull"] < drift.HULL          # a dock only while a plate is missing
    assert seen == set(drift.WAY)                           # every kind of way comes


def test_the_canyon_gets_rougher_with_the_distance():
    drift._rng = random.Random(2)
    near, far = {**drift._launch(), "far": 0}, {**drift._launch(), "far": 500}
    risk = lambda game: sum(way["risk"] for _ in range(300) for way in drift._fork(game) if not way["hidden"]) / 600  # noqa: E731
    assert risk(far) > risk(near) + 0.2


def test_switched_off_it_takes_no_vote(api, game):
    api.post("/api/drift/config", {"enabled": False})
    vote(api, "mia", 1)
    assert state(api)["voted"] == 0


def test_the_way_with_more_votes_is_flown(api, game):
    now = state(api)
    assert (now["phase"], now["far"], now["hull"], now["flight"], len(now["ways"]), now["left"]) == ("vote", 0, 3, 1, 2, 10)
    vote(api, "mia", "2")
    vote(api, "max", "right")
    vote(api, "tom", "L")
    vote(api, "mia", "1")                                   # one vote a viewer and fork
    vote(api, "eva", "3")                                   # no way
    assert state(api)["votes"] == [1, 2] and state(api)["voted"] == 3
    gain = state(api)["ways"][1]["far"]
    run(game, 10)
    now = state(api)
    assert (now["phase"], now["took"], now["crashed"], now["far"], now["forks"], now["pilots"]) == ("fly", 1, False, gain, 1, 3)
    vote(api, "mia", "1")                                   # no fork to vote at while the ship flies
    assert state(api)["voted"] == 0 or state(api)["phase"] == "fly"
    run(game, drift.FLY_SECONDS)
    now = state(api)
    assert now["phase"] == "vote" and now["votes"] == [0, 0] and now["took"] is None


def test_a_nebula_keeps_its_danger_to_itself_until_it_is_flown(api, game):
    with app.app_context():
        drift._load()["ways"] = [{"key": "nebula", "risk": 0.33, "hidden": True, "far": 4}, {"key": "open", "risk": 0.05, "hidden": False, "far": 1}]
    assert state(api)["ways"][0]["risk"] is None and state(api)["ways"][1]["risk"] == 0.05
    vote(api, "mia", 1)
    run(game, 10)
    assert state(api)["ways"][0]["risk"] == 0.33


def test_three_crashes_end_the_flight_and_everybody_who_steered_is_paid(api, game):
    game.dice.crash = False
    vote(api, "mia", 1)
    vote(api, "max", 1)
    run(game, 10 + drift.FLY_SECONDS)                       # one fork flown without a crash
    far = state(api)["far"]
    game.dice.crash = True
    for hull in (2, 1, 0):
        with app.app_context():
            drift._load()["ways"] = [{"key": "belt", "risk": 0.55, "hidden": False, "far": 6}, {"key": "open", "risk": 0.05, "hidden": False, "far": 1}]
        vote(api, "mia", 1)
        run(game, 10)
        assert state(api)["crashed"] is True and state(api)["hull"] == hull
        far += 6
        run(game, drift.FLY_SECONDS)
    now = state(api)
    assert now["phase"] == "over" and now["last"] == {"flight": 1, "far": far, "forks": 4, "pilots": 2, "coins": far * 2, "paid": 2, "record": True} and now["record"] == far
    with app.app_context():
        assert economy.balance("mia") == far * 2 and economy.balance("max") == far * 2
    game.dice.crash = False
    run(game, drift.PAUSE_SECONDS)
    now = state(api)
    assert (now["phase"], now["flight"], now["far"], now["hull"], now["record"], now["pilots"]) == ("vote", 2, 0, 3, far, 0)


def test_likes_charge_a_shield_that_takes_one_crash(api, game):
    api.sim(type="like", username="max", nickname="Max", count=drift.FIRST_COST // 2)
    assert state(api)["shield"] is False and 0.4 < state(api)["meter"] < 0.6
    api.sim(type="like", username="max", nickname="Max", count=drift.FIRST_COST)
    assert state(api)["shield"] is True and state(api)["meter"] == 0
    api.sim(type="like", username="max", nickname="Max", count=drift.FIRST_COST * 2)       # a shield that is up is not charged again
    assert state(api)["meter"] == 0
    game.dice.crash = True
    vote(api, "mia", 1)
    run(game, 10)
    now = state(api)
    assert now["crashed"] is True and now["hull"] == 3 and now["shield"] is False       # the shield took it


def test_a_gift_repairs_and_a_big_gift_is_a_jump(api, game):
    with app.app_context():
        drift._load()["hull"] = 1
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=1)
    assert state(api)["hull"] == 2 and state(api)["jump"] is False
    api.sim(type="gift", username="mia", nickname="Mia", gift="Galaxy", diamonds=1000, count=1)
    assert state(api)["jump"] is True and state(api)["hull"] == 2
    game.dice.crash = True                                  # whatever lies ahead, the jump flies past it
    vote(api, "mia", 1)
    run(game, 10)
    now = state(api)
    assert now["crashed"] is False and now["hull"] == 2 and now["jump"] is False
    run(game, drift.FLY_SECONDS)
    vote(api, "mia", 1)
    run(game, 10)
    assert state(api)["crashed"] is True                    # one jump, one fork


def test_with_no_votes_the_ship_drifts_and_a_tie_is_settled_by_chance(api, game):
    run(game, 10)
    assert state(api)["phase"] == "fly" and state(api)["took"] in (0, 1) and state(api)["pilots"] == 0
    run(game, drift.FLY_SECONDS)
    vote(api, "mia", 1)
    vote(api, "max", 2)
    run(game, 10)
    assert state(api)["took"] in (0, 1) and state(api)["forks"] == 2


def test_the_streamer_takes_the_wheel_and_throws_in_asteroids(api, game):
    assert api.post("/api/drift/wheel", {"side": "up"})["success"] is False
    vote(api, "mia", 1)
    vote(api, "max", 1)
    risks = [way["risk"] for way in state(api)["ways"]]
    now = api.post("/api/drift/asteroids")["state"]
    assert all(after >= before for before, after in zip(risks, [way["risk"] or 0 for way in now["ways"]])) and now["rough"] is True
    assert api.post("/api/drift/wheel", {"side": "right"})["state"]["wheel"] == 1
    run(game, 10)
    assert state(api)["took"] == 1                          # chat voted left; the wheel was the streamer's
    assert api.post("/api/drift/wheel", {"side": "left"})["success"] is False      # no fork while the ship flies
    now = api.post("/api/drift/new")["state"]
    assert (now["flight"], now["far"], now["phase"]) == (2, 0, "vote")
    with app.app_context():
        drift._load()["record"] = 77
    now = api.post("/api/drift/reset")["state"]
    assert (now["flight"], now["record"]) == (1, 0)
    assert api.post("/api/drift/dance")["success"] is False


def test_settings_stay_inside_their_limits_and_a_restart_loses_nothing(api, game):
    stored = api.post("/api/drift/config", {"vote_seconds": 1, "coins": 99999, "jump_coins": 0, "volume": 400})["config"]
    assert (stored["vote_seconds"], stored["coins"], stored["jump_coins"], stored["volume"]) == (5, 1000, 1, 100)
    vote(api, "mia", 2)
    ways = state(api)["ways"]
    with app.app_context():
        drift._save()
    drift.forget()                                          # the app starts again
    assert state(api)["ways"] == ways and state(api)["votes"] == [0, 1]


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/drift")
    assert page.status_code == 200 and "drift_updated" in page.get_data(as_text=True)
    assert any(overlay["id"] == "drift" for overlay in client.get("/api/overlays").get_json()["overlays"])
