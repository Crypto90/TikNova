"""Skyline: the rules of the fifth full-page game."""
import random

import pytest

from tiknova import economy, skyline
from tiknova.core import app

COST = skyline.FIRST_COST


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on; no storms come by themselves."""
    clock = Clock()
    monkeypatch.setattr(skyline, "clock", clock)
    monkeypatch.setattr(skyline, "_rng", random.Random(3))
    api.post("/api/skyline/config", {"enabled": True, "storm_minutes": 0, "floor_coins": 20, "vote_every": 5})
    return clock


def state(api):
    return api.get("/api/skyline")["state"]


def chat(api, user, message):
    api.sim(type="chat", username=user, nickname=user.title(), message=message)


def like(api, user, count=10):
    api.sim(type="like", username=user, nickname=user.title(), count=count)


def gift(api, user, coins, count=1, name="Rose"):
    api.sim(type="gift", username=user, nickname=user.title(), gift=name, diamonds=coins, count=count)


def run(clock, seconds, step=0.25):
    with app.app_context():
        for _ in range(round(seconds / step)):
            clock.now += step
            skyline.tick()


def floors(api, user, count):
    """A viewer lays the bricks of so many floors."""
    for _ in range(count):
        like(api, user, COST)


def test_switched_off_nothing_is_built_and_no_word_is_taken(api):
    api.post("/api/skyline/config", {"enabled": False})
    like(api, "mia", 500)
    chat(api, "mia", "1")
    gift(api, "mia", 100)
    now = state(api)
    assert now["height"] == 0 and now["builders"] == 0 and now["vote"]["counts"] == [0, 0, 0]


def test_likes_are_bricks_and_enough_bricks_are_a_floor(api):
    like(api, "mia", COST // 2)
    now = state(api)
    assert now["height"] == 0 and now["progress"] == 0.5 and now["builders"] == 1
    like(api, "max", COST // 2)
    now = state(api)
    assert now["height"] == 1 and now["progress"] == 0 and now["floors"][0] == {"kind": "plain", "name": None, "by": None, "n": 1, "record": True}
    assert now["record"] == 1 and now["builders"] == 2 and now["top_builders"][0]["bricks"] == COST // 2
    with app.app_context():
        assert economy.balance("mia") == 10 and economy.balance("max") == 10        # whoever laid the bricks shares the floor's coins


def test_one_flood_of_likes_is_one_floor(api):
    like(api, "mia", COST * 40)
    now = state(api)
    assert now["height"] == 1 and now["progress"] == skyline.CARRY


def test_how_many_bricks_a_floor_takes_follows_the_chat(api, game):
    api.post("/api/skyline/config", {"floor_seconds": 30})
    for _ in range(70):                                   # a busy chat: 100 likes a second
        like(api, "max", 100)
        run(game, 1)
    assert 2800 <= state(api)["cost"] <= 3000             # what the chat sends in thirty seconds
    run(game, 90)
    assert state(api)["cost"] == COST


def test_a_gift_is_a_floor_with_the_senders_name(api):
    gift(api, "mia", 1)
    gift(api, "max", 30, name="Perfume")
    gift(api, "tom", 1000, count=3, name="Galaxy")          # one gift is one floor, however big
    now = state(api)
    assert now["height"] == 3 and now["anchor"] == 3
    assert [(floor["kind"], floor["name"], floor["by"], floor["tier"]) for floor in now["floors"]] == [("gift", "Lounge", "Mia", 0), ("gift", "Garden", "Max", 1), ("gift", "Penthouse", "Tom", 3)]


def test_every_few_floors_chat_votes_what_the_next_one_becomes(api):
    options = state(api)["vote"]["options"]
    assert len(set(options)) == 3 and state(api)["vote"]["in"] == 4
    chat(api, "mia", "2")
    chat(api, "max", "!2")
    chat(api, "tom", "3")
    chat(api, "tom", "1")                                 # the last word counts
    chat(api, "eva", "4")                                 # not a vote
    assert state(api)["vote"]["counts"] == [1, 2, 0]
    floors(api, "mia", 4)
    now = state(api)
    assert now["height"] == 4 and now["vote"]["in"] == 0 and all(floor["kind"] == "plain" for floor in now["floors"])
    floors(api, "mia", 1)
    now = state(api)
    assert now["floors"][-1]["kind"] == "voted" and now["floors"][-1]["name"] == options[1] and now["floors"][-1]["votes"] == 2
    assert now["vote"]["counts"] == [0, 0, 0] and now["vote"]["in"] == 4 and now["vote"]["options"] != options      # and the next vote begins


def test_a_storm_takes_floors_unless_enough_builders_hold_the_tower(api, game):
    api.post("/api/skyline/config", {"storm_minutes": 5, "storm_floors": 4})
    floors(api, "mia", 10)
    run(game, 1)
    now = state(api)
    assert now["storm"]["in"] == pytest.approx(300, abs=1.5) and now["storm"]["warn"] is False and now["storm"]["need"] == 1
    run(game, 150)
    chat(api, "mia", "1")                                                          # still there, but not holding
    run(game, 150 - skyline.WARN_SECONDS)
    assert state(api)["storm"]["warn"] is True and state(api)["height"] == 10
    run(game, skyline.WARN_SECONDS + 1)
    now = state(api)
    assert now["height"] == 6 and now["last_storm"] == {"lost": 4, "held": False, "braced": 0, "need": 1, "height": 6}
    assert now["storm"]["in"] == pytest.approx(299, abs=1.5)                      # and the next one is on its way
    assert now["record"] == 10                                                     # the record stays


def test_no_storm_hits_a_tower_nobody_is_building(api, game):
    api.post("/api/skyline/config", {"storm_minutes": 5, "storm_floors": 3})
    floors(api, "mia", 10)
    run(game, 3600, step=1)
    assert state(api)["height"] == 10                                              # nobody was there who could have held it
    chat(api, "mia", "1")
    game.now += 72_000                                                             # the app was closed for the night
    run(game, 1)
    now = state(api)
    assert now["height"] == 10 and now["storm"]["in"] == pytest.approx(300, abs=2)      # a new storm, and it will be announced
    assert api.post("/api/skyline/storm")["success"]                               # the streamer's own storm comes all the same
    run(game, skyline.SENT_SECONDS + 1)
    assert state(api)["height"] < 10


def test_holding_the_tower_saves_it(api, game):
    api.post("/api/skyline/config", {"storm_floors": 4})
    for user in ("mia", "max", "tom", "eva", "kai", "zoe", "ben"):
        floors(api, user, 2)                              # seven builders: three of them have to hold
    assert api.post("/api/skyline/storm")["state"]["storm"]["need"] == 3
    chat(api, "mia", "hold")
    chat(api, "max", "!HOLD")
    chat(api, "mia", "hold")                              # twice is once
    assert state(api)["storm"]["braced"] == 2
    run(game, skyline.SENT_SECONDS + 0.5)
    now = state(api)
    assert now["last_storm"]["lost"] == 1 and now["height"] == 13                 # two of three held: the storm takes a third of four floors
    api.post("/api/skyline/storm")
    for user in ("mia", "max", "tom", "eva"):
        chat(api, user, "hold")
    run(game, skyline.SENT_SECONDS + 0.5)
    now = state(api)
    assert now["last_storm"]["held"] is True and now["height"] == 13


def test_a_hold_from_long_ago_does_not_count(api, game):
    floors(api, "mia", 5)
    chat(api, "mia", "hold")
    run(game, skyline.BRACE_SECONDS + 1)
    assert state(api)["storm"]["braced"] == 0


def test_a_storm_never_takes_a_gifted_floor_or_what_is_under_it(api, game):
    api.post("/api/skyline/config", {"storm_floors": 50})
    floors(api, "mia", 3)
    gift(api, "max", 1)
    floors(api, "mia", 2)
    api.post("/api/skyline/storm")
    run(game, skyline.SENT_SECONDS + 0.5)
    now = state(api)
    assert now["height"] == 4 and now["floors"][-1]["kind"] == "gift" and now["last_storm"]["lost"] == 2


def test_the_streamer_can_send_a_storm_call_it_off_and_start_a_new_tower(api, game):
    assert api.post("/api/skyline/calm")["success"] is False                      # no storm is on its way
    floors(api, "mia", 6)
    assert api.post("/api/skyline/storm")["state"]["storm"]["in"] == skyline.SENT_SECONDS
    assert api.post("/api/skyline/calm")["state"]["storm"]["in"] is None
    run(game, 60)
    assert state(api)["height"] == 6
    now = api.post("/api/skyline/new")["state"]
    assert now["height"] == 0 and now["record"] == 6 and now["builders"] == 0
    now = api.post("/api/skyline/reset")["state"]
    assert now["record"] == 0
    assert api.post("/api/skyline/dance")["success"] is False


def test_a_tall_tower_keeps_only_its_highest_floors_one_by_one(api):
    floors(api, "mia", skyline.KEPT + 20)
    now = state(api)
    assert now["height"] == skyline.KEPT + 20 and len(now["floors"]) == 24 and now["floors"][-1]["n"] == skyline.KEPT + 20
    with app.app_context():
        assert len(skyline._load()["top"]) == skyline.KEPT


def test_a_follow_lays_bricks(api):
    api.sim(type="follow", username="mia", nickname="Mia")
    assert state(api)["progress"] == skyline.SUPPORT["follow"]


def test_settings_stay_inside_their_limits(api):
    stored = api.post("/api/skyline/config", {"floor_seconds": 1, "vote_every": 1, "storm_floors": 0, "storm_minutes": 9999, "hold_word": " !Halten ", "name": "  Nova   Tower  ", "volume": 400})["config"]
    assert (stored["floor_seconds"], stored["vote_every"], stored["storm_floors"], stored["storm_minutes"], stored["volume"]) == (5, 2, 1, 600, 100)
    assert stored["hold_word"] == "halten" and stored["name"] == "Nova Tower"
    assert api.post("/api/skyline/config", {"hold_word": "2"})["success"] is False     # that is a vote


def test_a_restart_loses_nothing(api, game):
    floors(api, "mia", 3)
    gift(api, "max", 100, name="Lion")
    chat(api, "mia", "3")
    run(game, 9)
    skyline.forget()                                      # the app starts again
    now = state(api)
    assert now["height"] == 4 and now["floors"][-1]["name"] == "Sky pool" and now["vote"]["counts"] == [0, 0, 1] and now["record"] == 4


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/skyline")
    assert page.status_code == 200 and "skyline_bricks" in page.get_data(as_text=True)
    assert any(overlay["id"] == "skyline" for overlay in client.get("/api/overlays").get_json()["overlays"])
