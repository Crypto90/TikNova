"""Lamplighter: the streamer's ship lights a dark sky; gifts help or make trouble; a lit sky is a night won."""
import random

import pytest

from tiknova import economy, lamp
from tiknova.core import app


SKY = 48 * 42                       # the stars of the small sky the tests play in


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on: a small sky, all dark, the ship in the middle."""
    clock = Clock()
    monkeypatch.setattr(lamp, "clock", clock)
    monkeypatch.setattr(lamp, "_rng", random.Random(11))
    api.post("/api/lamp/config", {"enabled": True, "sky": "small", "lantern": 10, "coins": 40, "autopilot": True})
    api.post("/api/lamp/reset")
    return clock


def state(api):
    return api.get("/api/lamp")["state"]


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 10)):
            clock.now += 0.1
            lamp.tick()


def gift(api, user, name, coins=1, count=1):
    return api.sim(type="gift", username=user, nickname=user.title(), gift=name, diamonds=coins, count=count)


def light_all_but(amount):
    """Leave only this many stars dark, around the ship, so the ship can finish the night."""
    with app.app_context(), lamp._lock:
        game = lamp._load()
        keep = {cell for cell, _delay in lamp._ring(game, lamp._ship["x"], lamp._ship["y"], amount, 1, 1.0)[0]}
        for cell in range(len(lamp._sky)):
            if cell not in keep:
                lamp._set(game, cell, 1)


def test_a_night_starts_dark_with_the_ship_in_the_middle(api):
    night = state(api)
    assert (night["cols"], night["rows"], night["total"], night["dark"]) == (48, 42, 2016, 2016)
    assert night["phase"] == "play" and night["night"] == 1
    assert (night["ship"]["x"], night["ship"]["y"]) == (24, 21)
    assert set(night["sky"]) == {"A", "="} or set(night["sky"]) == {"A"}           # no star is lit


def test_the_ship_lights_stars_by_itself_as_fast_as_its_lantern(api, game):
    run(game, 10)
    night = state(api)
    lit = night["total"] - night["dark"]
    assert 85 <= lit <= 102                                       # ten stars a second, never more
    assert night["ship"]["mode"] == "auto" and night["by_ship"] == lit
    assert lamp._unpack(night["sky"], night["total"]).count(1) == lit       # the sky a page gets is the sky the server has


def test_a_held_key_flies_the_ship_and_it_waits_before_it_flies_by_itself_again(api, game):
    assert api.post("/api/lamp/steer", {"x": 1, "y": 0})["success"]
    run(game, 1)
    ship = state(api)["ship"]
    assert ship["mode"] == "hand" and 29.5 <= ship["x"] <= 30.5 and ship["y"] == 21       # an eighth of the sky's width a second
    api.post("/api/lamp/steer", {"x": 0, "y": 0})
    run(game, 2)
    assert state(api)["ship"]["mode"] == "hand" and abs(state(api)["ship"]["x"] - ship["x"]) < 0.01
    run(game, 1.5)
    assert state(api)["ship"]["mode"] == "auto"


def test_a_key_that_is_not_confirmed_lets_go(api, game):
    api.post("/api/lamp/steer", {"x": 0, "y": -1})
    run(game, 3)                                                  # the page that held the key was closed
    assert 6 <= 21 - state(api)["ship"]["y"] <= 8.5


def test_a_click_sends_the_ship_there(api, game):
    assert api.post("/api/lamp/goto", {"x": 5, "y": 36})["success"]
    run(game, 6)
    ship = state(api)["ship"]
    assert abs(ship["x"] - 5) < 0.2 and abs(ship["y"] - 36) < 0.2
    assert api.post("/api/lamp/goto", {"x": "there"})["error"]


def test_a_rose_sends_a_spark_with_the_senders_name(api, game, sockets):
    page = sockets("overlay")
    gift(api, "mia", "Rose")
    night = state(api)
    assert [spark["nickname"] for spark in night["sparks"]] == ["Mia"]
    told = [data for name, data in page.events() if name == "lamp_updated" and data["event"] == "effect"]
    assert told[-1]["effect"] == "spark" and told[-1]["who"]["nickname"] == "Mia"
    run(game, 12)
    assert state(api)["top"][0]["nickname"] == "Mia" and 40 <= state(api)["top"][0]["lit"] <= 75      # six stars a second, minus the way there
    run(game, 14)
    assert state(api)["sparks"] == []                             # after 25 seconds it has burnt out


def test_many_roses_are_many_sparks_but_the_sky_takes_only_so_many(api):
    gift(api, "mia", "Rose", count=50)
    assert len(state(api)["sparks"]) == lamp.MOST["spark"]
    for index in range(5):
        gift(api, f"viewer{index}", "Rose", count=10)
    assert len(state(api)["sparks"]) == lamp.SPARKS_MOST


def test_a_bright_lantern_lights_three_times_as_fast(api, game):
    gift(api, "max", "Finger Heart", coins=5)
    assert state(api)["ship"]["boost"] == 15
    run(game, 10)
    night = state(api)
    assert 270 <= night["total"] - night["dark"] <= 305


def test_a_meteor_shower_and_a_supernova_light_a_share_of_the_sky(api, sockets):
    page = sockets("overlay")
    gift(api, "luna", "Doughnut", coins=30)
    assert state(api)["dark"] == SKY - round(SKY * 0.06)
    gift(api, "luna", "Galaxy", coins=1000)
    assert state(api)["dark"] == SKY - round(SKY * 0.06) - round(SKY * 0.3)
    waves = [data["wave"] for name, data in page.events() if name == "lamp_updated" and data.get("wave")]
    assert [wave["kind"] for wave in waves] == ["shower", "supernova"]
    for wave in waves:
        assert wave["lit"] == 1 and len(wave["cells"]) == len(wave["delays"]) == len(set(wave["cells"]))
        assert max(wave["delays"]) <= wave["seconds"] * 100
    assert state(api)["top"][0]["lit"] == SKY - state(api)["dark"]       # all of it is Luna's


def test_a_dark_cloud_puts_out_stars_on_its_way_across(api, game):
    light_all_but(0)
    with app.app_context():
        lamp._load()["dark"] = 0
        lamp._marks["wave_until"] = game.now + 999                # the night is not won while a test looks at the cloud
    gift(api, "jonas", "TikTok")
    assert len(state(api)["clouds"]) == 1
    run(game, 10)
    night = state(api)
    assert night["darkest"][0]["nickname"] == "Jonas"
    assert 0 < night["darkest"][0]["dark"] <= round(SKY * lamp.CLOUD_SHARE)       # no more than a cloud can carry
    run(game, 12)
    assert state(api)["clouds"] == []                             # it has left the sky


def test_frost_stops_the_ship_until_it_is_hammered_free(api, game, sockets):
    gift(api, "amira", "Ice Cream Cone")
    ship = state(api)["ship"]
    assert ship["frozen"] == lamp.ICE and ship["mode"] in ("auto", "frozen")
    before = state(api)["dark"]
    run(game, 0.5)
    assert state(api)["dark"] == before and state(api)["ship"]["mode"] == "frozen"       # a frozen lantern lights nothing
    assert api.post("/api/lamp/goto", {"x": 1, "y": 1})["error"] == "The ship is frozen."
    page = sockets("overlay")
    for _ in range(lamp.ICE):
        assert api.post("/api/lamp/crack")["success"]
    assert state(api)["ship"]["frozen"] == 0
    assert [data["event"] for name, data in page.events() if name == "lamp_updated"] == ["free"]
    assert api.post("/api/lamp/crack")["error"] == "The ship is not frozen."


def test_a_frozen_ship_works_itself_free_when_nobody_helps(api, game):
    gift(api, "amira", "Ice Cream Cone")
    run(game, lamp.ICE * lamp.THAW_SECONDS + 2)
    assert state(api)["ship"]["frozen"] == 0 and state(api)["ship"]["mode"] == "auto"


def test_a_black_hole_an_eclipse_and_the_new_moon_put_stars_out(api, game):
    api.post("/api/lamp/try", {"effect": "supernova"})
    api.post("/api/lamp/try", {"effect": "supernova"})
    lit = SKY - state(api)["dark"]
    assert lit == 2 * round(SKY * 0.3)
    gift(api, "max", "Perfume", coins=20)
    after_hole = SKY - state(api)["dark"]
    assert lit - after_hole == round(SKY * 0.08)
    gift(api, "max", "Hand Heart", coins=100)
    after_eclipse = SKY - state(api)["dark"]
    assert 0.55 * after_hole < after_eclipse < 0.78 * after_hole             # about a third of what was lit
    gift(api, "max", "Lion", coins=29999)
    night = state(api)
    assert night["dark"] == SKY and night["darkest"][0]["dark"] == lit      # everything that was lit, Max put out


def test_a_gift_that_is_not_in_the_list_helps_by_its_worth_unless_that_is_switched_off(api):
    gift(api, "yuki", "Paper Crane", coins=99)
    assert state(api)["dark"] == SKY - 3 * round(SKY * 0.06)    # worth three meteor showers of 30 coins
    gift(api, "yuki", "GG", coins=1, count=2)
    assert len(state(api)["sparks"]) == 2
    api.post("/api/lamp/config", {"others": False})
    gift(api, "yuki", "Corgi", coins=299)
    assert state(api)["dark"] == SKY - 3 * round(SKY * 0.06) and state(api)["ship"]["boost"] == 0


def test_likes_charge_the_flare_and_the_streamer_fires_it(api, game):
    assert api.post("/api/lamp/flare")["error"].startswith("The flare is not charged")
    api.post("/api/lamp/steer", {"x": 0, "y": 0})
    api.sim(type="like", username="sunny", count=lamp.FIRST_COST // 2)
    assert state(api)["meter"] == 0.5 and not state(api)["flare"]
    api.sim(type="like", username="sunny", count=lamp.FIRST_COST)
    assert state(api)["flare"]
    before = state(api)["dark"]
    assert api.post("/api/lamp/flare")["success"]
    night = state(api)
    assert before - night["dark"] == round(SKY * 0.04) and not night["flare"] and night["meter"] == 0


def test_the_flare_goes_off_by_itself_when_nobody_is_at_the_wheel(api, game):
    api.sim(type="like", username="sunny", count=lamp.FIRST_COST)
    run(game, lamp.FLARE_WAIT + 0.5)
    assert not state(api)["flare"] and state(api)["dark"] < SKY - round(SKY * 0.04)


def test_the_first_message_of_a_viewer_names_a_star_and_the_ship_comes_to_light_it(api, game, sockets):
    page = sockets("overlay")
    answer = api.sim(type="chat", username="pete", nickname="Pixel Pete", message="hello everybody")
    assert answer["success"]
    named = state(api)["named"]
    assert [star["nickname"] for star in named] == ["Pixel Pete"]
    api.sim(type="chat", username="pete", nickname="Pixel Pete", message="again")
    assert len(state(api)["named"]) == 1                          # one star a night for everybody
    run(game, 12)
    assert state(api)["named"] == []
    events = page.events()
    assert [data["nickname"] for name, data in events if name == "lamp_wish"] == ["Pixel Pete"]
    assert [data["cell"] for name, data in events if name == "lamp_named"] == [named[0]["cell"]]


def test_a_follow_sends_a_short_spark_and_a_subscription_a_bright_lantern(api):
    api.sim(type="follow", username="luna", nickname="Luna")
    assert [spark["nickname"] for spark in state(api)["sparks"]] == ["Luna"]
    api.sim(type="subscribe", username="max", nickname="Max")
    assert state(api)["ship"]["boost"] == lamp.BOOST_SECONDS


def test_a_lit_sky_is_a_night_won_the_best_helpers_earn_coins_and_the_next_night_is_dark(api, game, sockets):
    gift(api, "mia", "Galaxy", coins=1000)
    gift(api, "max", "Doughnut", coins=30)
    light_all_but(30)
    page = sockets("overlay")
    run(game, 25)                                                 # the last dark stars lie in a ring around the supernova
    night = state(api)
    assert night["phase"] == "lit" and night["dark"] == 0 and night["left"] > 0
    last = night["last"]
    assert [(winner["nickname"], winner["coins"]) for winner in last["winners"]] == [("Mia", 40), ("Max", 20)]
    assert last["record"] and last["night"] == 1 and night["nights"] == 1 and night["record"] == last["seconds"]
    assert "lit" in [data["event"] for name, data in page.events() if name == "lamp_updated"]
    with app.app_context():
        assert economy.viewer("mia").coins >= 40 and economy.viewer("max").coins >= 20
    gift(api, "mia", "Lion", coins=29999)                         # a gift during the celebration does nothing
    assert state(api)["dark"] == 0
    run(game, lamp.PAUSE_SECONDS + 1)
    night = state(api)
    assert night["phase"] == "play" and night["night"] == 2 and night["dark"] > SKY - 400 and night["top"] == []
    assert night["record"] == last["seconds"]                     # the record stays


def test_a_gift_can_do_one_thing_only_and_an_effect_without_a_gift_is_off(api):
    answer = api.post("/api/lamp/config", {"gift_cloud": "rose"})
    assert not answer["success"] and "Spark" in answer["error"]
    assert api.post("/api/lamp/config", {"gift_cloud": "", "gift_spark": "Heart Me"})["success"]
    legend = {row["effect"]: row for row in state(api)["legend"]}
    assert "cloud" not in legend and legend["spark"]["gift"] == "Heart Me" and legend["spark"]["side"] == "help" and legend["frost"]["side"] == "trouble"
    gift(api, "mia", "Heart Me")
    assert len(state(api)["sparks"]) == 1


def test_the_sky_survives_a_restart(api, game):
    run(game, 5)
    gift(api, "mia", "Doughnut", coins=30)
    before = state(api)
    with app.app_context():
        lamp._save()
    lamp.forget()
    after = state(api)
    assert (after["dark"], after["sky"], after["seed"], after["night"]) == (before["dark"], before["sky"], before["seed"], before["night"])
    assert after["top"][0]["nickname"] == "Mia"


def test_a_bigger_sky_starts_with_the_next_night_and_a_game_that_is_off_stands_still(api, game):
    api.post("/api/lamp/config", {"sky": "large"})
    assert state(api)["total"] == SKY
    assert api.post("/api/lamp/night")["state"]["total"] == 96 * 84
    api.post("/api/lamp/config", {"enabled": False})
    run(game, 5)
    assert state(api)["dark"] == 96 * 84 and not state(api)["enabled"]
    assert api.post("/api/lamp/steer", {"x": 1, "y": 0})["error"] == "The game is switched off."


def test_switching_it_on_switches_another_game_off(api):
    api.post("/api/lamp/config", {"enabled": False})
    api.post("/api/drift/config", {"enabled": True})
    answer = api.post("/api/lamp/config", {"enabled": True})
    assert answer["stopped"] == ["Nebula Drift"] and not api.get("/api/drift")["state"]["enabled"]


def test_the_pages_are_told_where_everything_is_five_times_a_second(api, game, sockets):
    page = sockets("overlay")
    gift(api, "mia", "Rose")
    page.events()
    run(game, 2)
    ticks = [data for name, data in page.events() if name == "lamp_tick"]
    assert 9 <= len(ticks) <= 11
    assert sum(len(tick["lit"]) for tick in ticks) == SKY - ticks[-1]["dark"]       # every star that was lit was told once
    assert len(ticks[-1]["sparks"]) == 1 and len(ticks[-1]["sparks"][0]) == 5 and set(ticks[-1]["ship"]) == {"x", "y", "vx", "vy", "mode", "frozen", "boost"}
