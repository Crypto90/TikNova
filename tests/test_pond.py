"""Moon Pond: viewers fish and collect thirty creatures in an album that stays from stream to stream."""
import random

import pytest

from tiknova import economy, pond
from tiknova.core import app


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    clock = Clock()
    monkeypatch.setattr(pond, "clock", clock)
    monkeypatch.setattr(pond, "_rng", random.Random(21))
    api.post("/api/pond/config", {"enabled": True, "unit": 1, "album_reward": 500, "epic_coins": 100, "cast_word": "cast"})
    return clock


def state(api):
    return api.get("/api/pond")["state"]


def chat(api, user, message):
    return api.sim(type="chat", username=user, nickname=user.title(), message=message)


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 4)):
            clock.now += 0.25
            pond.tick()


def album_of(user):
    with app.app_context():
        return dict(pond.albums().get(user, {"got": {}})["got"])


def test_there_are_thirty_creatures_and_every_rarity_and_weather_has_some():
    assert len(pond.CREATURES) == 30 and len(set(pond.KEYS)) == 30 and len({creature[1] for creature in pond.CREATURES}) == 30
    assert {rarity: len(pond.BY_RARITY[rarity]) for rarity in pond.RARITIES} == {"common": 12, "uncommon": 8, "rare": 6, "epic": 3, "legendary": 1}
    assert {creature[7] for creature in pond.CREATURES} == set(pond.WEATHERS) and sum(pond.ODDS.values()) == 1000
    shapes = {"fish", "eel", "round", "snail", "strider", "newt", "shrimp", "crab", "turtle", "frog", "axolotl", "ray", "whale"}
    assert {creature[3] for creature in pond.CREATURES} == shapes          # every shape the page can draw is used, and no other


def test_what_bites_follows_the_odds_the_weather_and_the_bait():
    pond._rng = random.Random(4)
    caught = [pond.bites("clear") for _ in range(6000)]
    share = {rarity: sum(1 for creature in caught if creature[2] == rarity) / 6000 for rarity in pond.RARITIES}
    assert 0.56 < share["common"] < 0.64 and 0.23 < share["uncommon"] < 0.31 and 0.07 < share["rare"] < 0.13 and share["epic"] < 0.05 and share["legendary"] < 0.012
    common = [creature for creature in caught if creature[2] == "common"]
    likes_clear = sum(1 for creature in common if creature[7] == "clear") / len(common)
    assert likes_clear > 0.5                                # four of the twelve like a clear night, and they bite four times as often
    assert all(pond.bites("rain", "rare")[2] in ("rare", "epic", "legendary") for _ in range(300))
    assert all(pond.bites("rain", "epic")[2] in ("epic", "legendary") for _ in range(300))


def test_switched_off_nobody_fishes(api, game):
    api.post("/api/pond/config", {"enabled": False})
    chat(api, "mia", "cast")
    assert state(api)["fishing"] == 0


def test_a_cast_a_bite_and_the_catch_goes_into_the_album(api, game):
    chat(api, "mia", "!Cast")
    chat(api, "mia", "cast")                                # one line a viewer
    chat(api, "max", "hello")
    now = state(api)
    assert now["fishing"] == 1 and now["lines"][0]["nickname"] == "Mia" and now["catches"] == 0
    run(game, pond.BITE_SECONDS[0] - 0.5)
    assert state(api)["fishing"] == 1                       # nothing bites before its time
    run(game, pond.BITE_SECONDS[1] - pond.BITE_SECONDS[0] + 1)
    now = state(api)
    assert now["fishing"] == 0 and now["catches"] == 1 and now["recent"][0]["nickname"] == "Mia" and now["recent"][0]["new"] is True
    got = album_of("mia")
    assert list(got.values()) == [1] and now["best"][0] == {**now["best"][0], "nickname": "Mia", "species": 1, "catches": 1}
    rarity = next(creature[2] for creature in pond.CREATURES if creature[0] == now["recent"][0]["key"])
    with app.app_context():
        assert economy.balance("mia") == pond.WORTH[rarity]
    chat(api, "mia", "cast")                                # and again
    assert state(api)["fishing"] == 1


def test_a_gift_is_golden_bait_for_the_line_that_is_out_or_the_next_one(api, game):
    chat(api, "mia", "cast")
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=1)         # onto the line that is out
    api.sim(type="gift", username="max", nickname="Max", gift="Galaxy", diamonds=1000, count=1)    # kept for max's next cast
    assert state(api)["lines"][0]["bait"] == "rare"
    chat(api, "max", "cast")
    assert {line["nickname"]: line["bait"] for line in state(api)["lines"]} == {"Mia": "rare", "Max": "epic"}
    run(game, pond.BITE_SECONDS[1] + 1)
    caught = {one["nickname"]: one["rarity"] for one in state(api)["recent"]}
    assert caught["Mia"] in ("rare", "epic", "legendary") and caught["Max"] in ("epic", "legendary")
    chat(api, "max", "cast")
    assert state(api)["lines"][0]["bait"] == ""             # the bait is used up


def test_likes_call_a_feeding_frenzy(api, game):
    chat(api, "mia", "cast")
    api.sim(type="like", username="max", nickname="Max", count=pond.FIRST_COST)
    now = state(api)
    assert now["frenzy_left"] == pond.FRENZY_SECONDS and now["meter"] == 0
    run(game, pond.BITE_SECONDS[1] / pond.FRENZY_SPEED + 0.5)
    assert state(api)["catches"] == 1                       # the line that was out bit three times as fast
    chat(api, "mia", "cast")
    run(game, pond.BITE_SECONDS[1] / pond.FRENZY_SPEED + 0.5)
    assert state(api)["catches"] == 2
    run(game, pond.FRENZY_SECONDS)
    assert state(api)["frenzy_left"] == 0


def test_a_full_album_makes_a_master_and_is_paid_once(api, game):
    with app.app_context():
        pond.albums()["mia"] = {"username": "mia", "nickname": "Mia", "avatar": "", "got": {key: 1 for key in pond.KEYS if key != "minnow"}, "seen": 0}
        before = economy.balance("mia")
        settings, state_ = pond.config(), pond._load()
        pond._rng = type("Dice", (), {"choices": staticmethod(lambda options, weights: [next((one for one in options if one == "common" or (isinstance(one, tuple) and one[0] == "minnow")), options[0])])})()
        caught = pond._catch(settings, state_, {"username": "mia", "nickname": "Mia", "avatar": "", "bait": ""})
        assert caught["key"] == "minnow" and caught["new"] is True and caught["full"] is True and caught["species"] == 30
        assert economy.balance("mia") == before + 1 + 500
        again = pond._catch(settings, state_, {"username": "mia", "nickname": "Mia", "avatar": "", "bait": ""})
        assert again["new"] is False and again["full"] is False and economy.balance("mia") == before + 1 + 500 + 1
    assert state(api)["masters"] == [{"nickname": "Mia", "username": "mia"}] and state(api)["best"][0]["species"] == 30


def test_the_album_stays_and_can_be_shown(api, game, monkeypatch):
    chat(api, "mia", "cast")
    run(game, pond.BITE_SECONDS[1] + 1)
    got = album_of("mia")
    with app.app_context():
        pond._save()
    pond.forget()                                           # the app starts again: the next stream
    assert album_of("mia") == got and state(api)["collectors"] == 1
    told = []
    monkeypatch.setattr(pond, "emit", lambda event, payload=None, **_more: told.append((event, payload)))
    chat(api, "mia", "album")
    chat(api, "eva", "album")                               # eva has caught nothing: an empty album is an album too
    shown = [payload for event, payload in told if event == "pond_album"]
    assert shown[0]["got"] == got and shown[0]["nickname"] == "Mia" and shown[1]["got"] == {}


def test_the_weather_changes_by_itself_and_the_streamer_can_change_it(api, game):
    assert state(api)["weather"] == "clear"
    run(game, 1)
    run(game, pond.WEATHER_SECONDS)
    first = state(api)["weather"]
    assert first != "clear" and first in pond.WEATHERS
    assert api.post("/api/pond/weather", {"weather": "aurora"})["state"]["weather"] == "aurora"
    assert api.post("/api/pond/weather", {"weather": "snow"})["success"] is False
    assert api.post("/api/pond/weather")["state"]["weather"] != "aurora"
    assert api.post("/api/pond/frenzy")["state"]["frenzy_left"] == pond.FRENZY_SECONDS


def test_settings_stay_inside_their_limits_and_albums_can_be_emptied(api, game):
    stored = api.post("/api/pond/config", {"unit": 0, "album_reward": -1, "epic_coins": 0, "cast_word": " !Angeln ", "volume": 400})["config"]
    assert (stored["unit"], stored["album_reward"], stored["epic_coins"], stored["cast_word"], stored["volume"]) == (1, 0, 1, "angeln", 100)
    chat(api, "mia", "angeln")
    run(game, pond.BITE_SECONDS[1] + 1)
    assert state(api)["collectors"] == 1
    now = api.post("/api/pond/empty")["state"]
    assert (now["collectors"], now["catches"], now["best"]) == (0, 0, [])
    assert api.post("/api/pond/dance")["success"] is False


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/pond")
    assert page.status_code == 200 and "pond_catches" in page.get_data(as_text=True)
    assert any(overlay["id"] == "pond" for overlay in client.get("/api/overlays").get_json()["overlays"])
