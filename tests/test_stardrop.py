"""Star Drop: a star falls through bumpers into craters worth coins. Drops are free; nobody stakes anything."""
import random

import pytest

from tiknova import economy, stardrop
from tiknova.core import app


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    clock = Clock()
    monkeypatch.setattr(stardrop, "clock", clock)
    monkeypatch.setattr(stardrop, "_rng", random.Random(12))
    api.post("/api/stardrop/config", {"enabled": True, "unit": 1, "jackpot": 100, "grow": 2, "cooldown": 10, "shower_coins": 100})
    return clock


def state(api):
    return api.get("/api/stardrop")["state"]


def drop(api, user, chute):
    return api.sim(type="chat", username=user, nickname=user.title(), message=str(chute))


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 4)):
            clock.now += 0.25
            stardrop.tick()


def craters(layout):
    with app.app_context():
        stardrop._load()["craters"] = list(layout)


def test_a_star_bounces_off_every_row_and_lands_in_a_crater():
    stardrop._rng = random.Random(1)
    landed = {chute: [] for chute in range(9)}
    for chute in range(9):
        for _ in range(600):
            way = stardrop.fall(chute)
            assert len(way) == stardrop.ROWS and all(0 <= at <= 16 for at in way) and way[-1] % 2 == 0
            assert all(abs(after - before) == 1 for before, after in zip([chute * 2] + way, way))       # one half crater left or right at every bumper
            landed[chute].append(way[-1] // 2)
    assert set(landed[4]) >= {2, 3, 4, 5, 6} and sum(landed[4]) / 600 == pytest.approx(4, abs=0.3)      # a star strays, but it lands around where it was dropped
    assert sum(landed[0]) / 600 < 2 and sum(landed[8]) / 600 > 6


def test_switched_off_it_drops_no_star(api, game):
    api.post("/api/stardrop/config", {"enabled": False})
    drop(api, "mia", 5)
    assert state(api)["drops"] == 0


def test_a_star_is_free_pays_its_crater_and_feeds_the_jackpot(api, game):
    craters([3, 3, 3, 3, 3, 3, 3, 3, 3])                    # every crater is worth three
    assert state(api)["jackpot"] == 100 and state(api)["times"] == 1
    drop(api, "mia", 5)
    drop(api, "mia", 0)                                     # no chute
    drop(api, "mia", "hello")
    now = state(api)
    assert now["drops"] == 1 and now["jackpot"] == 102 and now["recent"][-1] == {"nickname": "Mia", "coins": 3, "jackpot": False} and now["best"][0]["coins"] == 3
    with app.app_context():
        assert economy.balance("mia") == 3                  # paid at once, and nothing was staked
    drop(api, "mia", 5)                                     # too soon
    assert state(api)["drops"] == 1
    game.now += 10
    drop(api, "mia", 5)
    assert state(api)["drops"] == 2


def test_the_jackpot_has_a_lid_and_moves_when_it_is_hit(api, game, monkeypatch):
    class Dice:
        """Chance that lands every star in the middle and opens the lid when a test says so."""
        opened, real = False, random.Random(5)

        def __init__(self):
            self.turn = 0

        def choice(self, options):
            if list(options) == [-1, 1]:
                self.turn += 1
                return (-1, 1)[self.turn % 2]               # left, right, left, right: straight down
            return self.real.choice(options)

        def random(self):
            return 0.0 if self.opened else 0.99

        def __getattr__(self, name):
            return getattr(self.real, name)

    dice = Dice()
    monkeypatch.setattr(stardrop, "_rng", dice)
    craters([1, 2, 3, 5, None, 8, 12, 5, 2])
    drop(api, "mia", 5)                                     # onto the jackpot, but its lid is shut: the star rolls next door
    now = state(api)
    assert now["hits"] == 0 and now["jackpot"] == 102 and now["recent"][-1]["coins"] in (5, 8)
    dice.opened = True
    drop(api, "max", 5)
    now = state(api)
    assert now["hits"] == 1 and now["jackpot"] == 100 and now["last_hit"] == {"nickname": "Max", "coins": 102} and now["recent"][-1]["jackpot"] is True
    assert sorted(prize for prize in now["craters"] if prize is not None) == sorted(stardrop.PRIZES) and now["craters"].count(None) == 1
    with app.app_context():
        assert economy.balance("max") == 102


def test_likes_double_every_prize_for_a_while(api, game):
    craters([3] * 9)
    api.sim(type="like", username="max", nickname="Max", count=stardrop.FIRST_COST)
    now = state(api)
    assert now["times"] == 2 and now["double_left"] == stardrop.DOUBLE_SECONDS and now["meter"] == 0 and now["craters"] == [3] * 9
    drop(api, "mia", 5)
    assert state(api)["recent"][-1]["coins"] == 6
    api.sim(type="like", username="max", nickname="Max", count=stardrop.FIRST_COST)      # while it is doubled the meter rests
    assert state(api)["meter"] == 0
    run(game, stardrop.DOUBLE_SECONDS)
    assert state(api)["times"] == 1


def test_a_gift_is_a_golden_star_and_a_big_gift_a_shower(api, game):
    craters([3] * 9)
    drop(api, "mia", 5)
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=1)
    drop(api, "mia", 5)                                     # a golden star does not wait, and counts double
    now = state(api)
    assert now["drops"] == 2 and now["recent"][-1]["coins"] == 6
    drop(api, "mia", 5)                                     # the next one is an ordinary star again: too soon
    assert state(api)["drops"] == 2
    api.sim(type="gift", username="max", nickname="Max", gift="Galaxy", diamonds=1000, count=1)
    now = state(api)
    assert now["drops"] == 2 + stardrop.SHOWER and now["best"][0] ["nickname"] == "Max" and now["best"][0]["coins"] == 6 * stardrop.SHOWER


def test_the_streamer_starts_a_bonus_round_and_moves_the_craters(api, game):
    craters([3] * 9)
    assert api.post("/api/stardrop/bonus")["state"]["times"] == 3
    api.sim(type="like", username="max", nickname="Max", count=stardrop.FIRST_COST)
    assert state(api)["times"] == 6                         # doubled on top
    drop(api, "mia", 5)
    assert state(api)["recent"][-1]["coins"] == 18
    run(game, stardrop.BONUS_SECONDS)
    assert state(api)["times"] == 1
    craters([1, 2, 3, 5, 8, 12, 5, 2, None])
    layouts = {tuple(api.post("/api/stardrop/shuffle")["state"]["craters"]) for _ in range(6)}
    assert len(layouts) > 1
    run(game, stardrop.SHUFFLE_SECONDS + 1)                 # and they move by themselves now and then
    now = api.post("/api/stardrop/reset")["state"]
    assert (now["drops"], now["jackpot"], now["best"]) == (0, 100, [])
    assert api.post("/api/stardrop/dance")["success"] is False


def test_settings_stay_inside_their_limits_and_a_restart_loses_nothing(api, game):
    stored = api.post("/api/stardrop/config", {"unit": 0, "jackpot": -5, "grow": 99999, "cooldown": 9999, "volume": 400})["config"]
    assert (stored["unit"], stored["jackpot"], stored["grow"], stored["cooldown"], stored["volume"]) == (1, 0, 1000, 600, 100)
    api.post("/api/stardrop/config", {"unit": 5, "grow": 2, "cooldown": 0})
    craters([3] * 9)
    assert state(api)["craters"] == [15] * 9                # the unit multiplies what the page shows
    drop(api, "mia", 5)
    with app.app_context():
        stardrop._save()
    stardrop.forget()
    now = state(api)
    assert now["drops"] == 1 and now["best"][0]["coins"] == 15


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/stardrop")
    assert page.status_code == 200 and "stardrop_stars" in page.get_data(as_text=True)
    assert any(overlay["id"] == "stardrop" for overlay in client.get("/api/overlays").get_json()["overlays"])
