"""Station Shine, and what the server does for every 3D game: one window plays, gifts reach it as effects, a won round pays."""
import json
import re
from pathlib import Path

import pytest

from tiknova import economy, play, shine
from tiknova.core import app

GAME = shine.game


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on and opened it: the window "one" has the seat."""
    clock = Clock()
    monkeypatch.setattr(GAME, "clock", clock)
    api.post("/api/shine/config", {"enabled": True, "coins": 40})
    api.post("/api/shine/reset")
    assert api.post("/api/shine/seat", {"page": "one"})["granted"]
    return clock


def state(api):
    return api.get("/api/shine")["state"]


def effects(page):
    return [data for name, data in page.events() if name == "shine_event"]


def gift(api, user, name, coins=1, count=1):
    return api.sim(type="gift", username=user, nickname=user.title(), gift=name, diamonds=coins, count=count)


def test_one_window_plays_and_a_second_one_is_told_so(api, game):
    assert state(api)["open"]
    second = api.post("/api/shine/seat", {"page": "two"})
    assert second["success"] and not second["granted"] and "snapshot" not in second["state"]
    assert api.post("/api/shine/seat", {"page": "one"})["granted"]         # the same window may ask again (a reload)
    assert api.post("/api/shine/report", {"page": "two", "dirt": 5, "total": 10})["error"] == "This window does not play the game."
    game.now += GAME.SEAT_SECONDS + 1                                      # the first window was closed: it no longer reports
    assert not state(api)["open"]
    assert api.post("/api/shine/seat", {"page": "two"})["granted"]
    api.post("/api/shine/leave", {"page": "one"})                          # only the window that sits can leave
    assert state(api)["open"]
    api.post("/api/shine/leave", {"page": "two"})
    assert not state(api)["open"] and api.post("/api/shine/seat", {"page": "three"})["granted"]


def test_a_gift_reaches_the_window_as_the_effect_the_streamer_set(api, sockets):
    page = sockets("overlay")
    gift(api, "mia", "Rose", count=3)
    gift(api, "max", "Ice Cream Cone")
    sent = effects(page)
    assert [(e["effect"], e["times"], e["who"]["nickname"]) for e in sent] == [("drone", 3, "Mia"), ("slime", 1, "Max")]
    assert sent[0]["id"] != sent[1]["id"]
    gift(api, "mia", "Rose", count=50)
    assert effects(page)[0]["times"] == shine.MOST["drone"]                # one gift sent many times does only so much at once


def test_other_gifts_help_by_their_worth_and_a_closed_game_hears_nothing(api, game, sockets):
    page = sockets("overlay")
    gift(api, "yuki", "Paper Crane", coins=99)
    gift(api, "yuki", "Corgi", coins=299, count=2)
    assert [e["effect"] for e in effects(page)] == ["crew", "wave", "zero"]      # two big gifts in a row in a quiet chat: gift power is full
    api.post("/api/shine/config", {"others": False})
    gift(api, "yuki", "Paper Crane", coins=99)
    assert effects(page) == []
    game.now += GAME.SEAT_SECONDS + 1                                      # nobody has the game open
    gift(api, "yuki", "Rose")
    assert effects(page) == []
    assert api.post("/api/shine/try", {"effect": "wave"})["error"].startswith("The game is not open")


def ticks(clock, seconds):
    """So many seconds pass, with the window open all the time."""
    with app.app_context():
        for _ in range(int(seconds)):
            clock.now += 1
            GAME.seat["at"] = clock.now
            GAME.tick()


def test_gifts_drive_the_station_up_to_its_big_moment_and_it_calms_down_by_itself(api, game, sockets):
    page = sockets("overlay")
    ticks(game, 1)
    gift(api, "mia", "Rose", coins=30)
    ticks(game, 1)
    heat = [e for e in effects(page) if e["effect"] == "heat"]
    assert 0.2 < heat[-1]["heat"] <= 0.25 and state(api)["heat"] == pytest.approx(0.24, abs=0.02)      # thirty of the hundred and twenty coins a quiet chat needs
    ticks(game, 120)
    assert state(api)["heat"] == 0 and effects(page)[-1]["heat"] == 0      # nobody gives: it is calm again
    gift(api, "jonas", "Lion", coins=29999)
    assert "zero" not in [e["effect"] for e in effects(page)]              # one gift alone does not do it, however big it is: it takes the chat
    gift(api, "mia", "Rose", coins=1)
    gift(api, "max", "Rose", coins=17999)
    peak = [e for e in effects(page) if e["effect"] == "zero"]
    assert len(peak) == 1 and peak[0]["who"]["nickname"] == "Max" and state(api)["heat"] == GAME.HEAT_AFTER


def test_gift_power_follows_what_this_chat_gives_and_can_be_switched_off(api, game, sockets):
    for _ in range(10):
        gift(api, "whale", "Galaxy", coins=1000)
    page = sockets("overlay")
    api.post("/api/shine/config", {"escalate": True})
    GAME.marks["heat"] = 0.0
    gift(api, "mia", "Rose", coins=100)                                    # in a chat that has just given ten thousand coins, a hundred are little
    assert 0 < state(api)["heat"] < 0.05
    api.post("/api/shine/config", {"escalate": False})
    ticks(game, 1)
    for _ in range(5):
        gift(api, "whale", "Galaxy", coins=9000)
    assert not state(api)["escalate"] and state(api)["heat"] == 0 and "zero" not in [e["effect"] for e in effects(page)]
    assert api.post("/api/shine/try", {"effect": "zero"})["success"] and effects(page)[-1]["effect"] == "zero"      # the streamer can try it all the same


def test_every_shift_is_on_another_deck_or_on_the_one_the_streamer_chose(api, game):
    seen = [state(api)["deck"]]
    for _ in range(len(shine.DECKS)):
        seen.append(api.post("/api/shine/new")["state"]["deck"])
    assert tuple(seen[:-1]) == shine.DECKS and seen[-1] == seen[0]
    api.post("/api/shine/config", {"deck": "zen"})
    assert state(api)["deck"] == seen[-1]                                  # not in the middle of a round
    assert api.post("/api/shine/new")["state"]["deck"] == "zen" and api.post("/api/shine/new")["state"]["deck"] == "zen"
    assert api.post("/api/shine/config", {"deck": "moon"})["config"]["deck"] == "zen"
    GAME.game["deck"] = "gone"                                             # a saved round from a version with other decks
    assert state(api)["deck"] == shine.DECKS[0]


def test_the_page_has_the_same_decks_as_the_server():
    root = Path(__file__).resolve().parent.parent
    order = re.search(r"ORDER = (\[.*?\])", (root / "static/js/games/shine_decks.js").read_text(encoding="utf-8")).group(1)
    assert tuple(json.loads(order)) == shine.DECKS
    page = (root / "templates/overlays/shine.html").read_text(encoding="utf-8")
    dashboard = (root / "templates/dashboard/worlds.html").read_text(encoding="utf-8")
    for deck in shine.DECKS:
        assert f'{deck}: say("' in page and f'("{deck}", "' in dashboard, deck


def test_follows_shares_subscriptions_and_the_first_message_do_their_part(api, sockets):
    page = sockets("overlay")
    api.sim(type="follow", username="luna", nickname="Luna")
    api.sim(type="subscribe", username="max", nickname="Max")
    api.sim(type="chat", username="pete", nickname="Pixel Pete", message="hello")
    api.sim(type="chat", username="pete", nickname="Pixel Pete", message="again")
    sent = effects(page)
    assert [(e["effect"], e["who"]["nickname"]) for e in sent] == [("drone", "Luna"), ("turbo", "Max"), ("name", "Pixel Pete")]
    assert sent[0]["support"] == "follow" and state(api)["named"] == 1


def test_likes_charge_the_pulse_and_the_streamer_fires_it(api, game, sockets):
    page = sockets("overlay")
    assert api.post("/api/shine/pulse")["error"].startswith("The pulse is not charged")
    api.sim(type="like", username="sunny", count=GAME.FIRST_COST // 2)
    assert state(api)["meter"] == 0.5 and not state(api)["ready"]
    api.sim(type="like", username="sunny", count=GAME.FIRST_COST)
    with app.app_context():
        GAME.tick()
    charged = [e for e in effects(page) if e["effect"] == "charge"]
    assert charged[-1]["ready"] and charged[-1]["meter"] == 1
    assert api.post("/api/shine/pulse")["success"]
    assert [e["effect"] for e in effects(page)] == ["pulse"] and not state(api)["ready"] and state(api)["meter"] == 0


def test_tapping_powers_the_game_shows_who_taps_and_sends_a_tappers_own_drone(api, game, sockets):
    page = sockets("overlay")
    api.post("/api/shine/config", {"taps": 30})
    api.sim(type="like", username="sunny", nickname="Sunny", count=12)
    api.sim(type="like", username="max", nickname="Max", count=3)
    with app.app_context():
        GAME.tick()
    tap = [e for e in effects(page) if e["effect"] == "tap"][-1]
    assert tap["power"] == 1 and [(t["who"]["nickname"], t["count"], t["total"]) for t in tap["taps"]] == [("Sunny", 12, 12), ("Max", 3, 3)]
    api.sim(type="like", username="sunny", nickname="Sunny", count=20)      # thirty-two likes: the first thirty are a drone of her own
    sent = [e for e in effects(page) if e["effect"] == "drone"]
    assert len(sent) == 1 and sent[0]["who"]["nickname"] == "Sunny" and sent[0]["support"] == "tap"
    api.sim(type="like", username="sunny", nickname="Sunny", count=5)
    assert not [e for e in effects(page) if e["effect"] == "drone"]         # and the next one at sixty
    game.now += 30
    api.post("/api/shine/report", {"page": "one"})                          # the window is still open
    with app.app_context():
        GAME.tick()
    assert [e for e in effects(page) if e["effect"] == "tap"][-1]["power"] == 0      # nobody taps any more: the power is gone
    api.post("/api/shine/config", {"taps": 0})
    api.sim(type="like", username="max", nickname="Max", count=500)
    assert not [e for e in effects(page) if e["effect"] == "drone"] and state(api)["taps"] == 0


def test_the_window_reports_and_the_dashboard_sees_it(api, game, sockets):
    gift(api, "mia", "Rose")
    gift(api, "jonas", "TikTok")
    page = sockets("dashboard")
    game.now += 2
    answer = api.post("/api/shine/report", {"page": "one", "dirt": 61200, "total": 100000, "elapsed": 42.5, "credits": {"mia": [1800, 0], "jonas": [0, 900], "nobody": [5, 5]}, "snapshot": "AAEC"})
    assert answer == {"success": True, "phase": "play"}
    now = state(api)
    assert (now["dirt"], now["total"], now["elapsed"]) == (61200, 100000, 42.5)
    assert [(p["nickname"], p["cleaned"]) for p in now["top"]] == [("Mia", 1800)] and [(p["nickname"], p["dirtied"]) for p in now["worst"]] == [("Jonas", 900)]
    assert now["helpers"] == 1 and "snapshot" not in now
    assert [data["event"] for name, data in page.events() if name == "shine_updated"] == ["beat"]
    game.now += 2
    assert api.post("/api/shine/report", {"page": "one"})["success"] and state(api)["elapsed"] == 42.5      # "I am still here" changes nothing
    assert api.post("/api/shine/seat", {"page": "one"})["state"]["snapshot"] == "AAEC"      # a window that is opened again finds the deck as it was


def test_a_window_that_is_loaded_again_costs_nobody_what_they_have_done(api, game):
    gift(api, "mia", "Rose")
    for cleaned in (900, 1800):
        api.post("/api/shine/report", {"page": "one", "dirt": 60000, "total": 100000, "elapsed": 40, "credits": {"mia": [cleaned, 0]}})
    api.post("/api/shine/leave", {"page": "one"})
    assert api.post("/api/shine/seat", {"page": "two"})["granted"]                  # the page counts from nothing again
    gift(api, "mia", "Rose")
    for cleaned in (100, 250):
        api.post("/api/shine/report", {"page": "two", "dirt": 50000, "total": 100000, "elapsed": 50, "credits": {"mia": [cleaned, 30]}})
    best = state(api)["top"][0]
    assert (best["nickname"], best["cleaned"], best["dirtied"]) == ("Mia", 2050, 30)
    assert api.post("/api/shine/won", {"page": "two", "seconds": 60, "credits": {"mia": [300, 30]}})["state"]["last"]["winners"][0]["cleaned"] == 2100


def test_a_clean_deck_is_a_round_won_the_best_helpers_earn_coins_and_the_window_starts_the_next_shift(api, game, sockets):
    for user, name in (("mia", "Galaxy"), ("max", "Doughnut"), ("luna", "Rose"), ("jonas", "TikTok")):
        gift(api, user, name)
    page = sockets("overlay")
    assert api.post("/api/shine/begin", {"page": "one"})["error"] == "The round is still running."
    done = api.post("/api/shine/won", {"page": "one", "seconds": 301.4, "credits": {"mia": [52000, 0], "max": [9000, 0], "luna": [800, 0], "jonas": [0, 4000]}})
    last = done["state"]["last"]
    assert [(w["nickname"], w["coins"]) for w in last["winners"]] == [("Mia", 40), ("Max", 20), ("Luna", 10)]
    assert last["record"] and last["seconds"] == 301 and last["worst"][0]["nickname"] == "Jonas" and last["helpers"] == 3
    assert done["state"]["phase"] == "won" and done["state"]["left"] == GAME.PAUSE_SECONDS and done["state"]["won"] == 1 and done["state"]["record"] == 301
    assert [data["event"] for name, data in page.events() if name == "shine_updated"] == ["won"]
    with app.app_context():
        assert economy.viewer("mia").coins >= 40 and economy.viewer("luna").coins >= 10
    assert api.post("/api/shine/won", {"page": "one", "seconds": 5})["error"] == "This round is over already."
    after = api.post("/api/shine/begin", {"page": "one"})["state"]
    assert (after["round"], after["phase"], after["top"], after["record"], after["snapshot"]) == (2, "play", [], 301, "") and after["seed"] != done["state"]["seed"]


def test_a_gift_during_the_celebration_is_thanked_and_works_in_the_next_round(api, game, sockets):
    api.post("/api/shine/won", {"page": "one", "seconds": 200, "credits": {}})
    page = sockets("overlay")
    gift(api, "mia", "Rose", count=2)
    gift(api, "max", "Ice Cream Cone")
    told = page.events()
    assert [(data["game"], data["nickname"], data["gift"], data["count"]) for name, data in told if name == "arcade_gift"] == [("shine", "Mia", "Rose", 2), ("shine", "Max", "Ice Cream Cone", 1)]
    assert not [name for name, _data in told if name == "shine_event"]
    ticks(game, 3)
    assert not [e for e in effects(page) if e["id"]]                       # nothing happens while the round is celebrated
    api.post("/api/shine/begin", {"page": "one"})
    ticks(game, 1)
    assert [(e["effect"], e["times"], e["who"]["nickname"]) for e in effects(page) if e["id"]] == [("drone", 2, "Mia")]
    ticks(game, 3)
    assert [(e["effect"], e["who"]["nickname"]) for e in effects(page) if e["id"]] == [("slime", "Max")]      # one after the other, so everybody sees their own
    ticks(game, 5)
    assert not [e for e in effects(page) if e["id"]]


def test_starting_over_keeps_a_gift_that_was_thanked_for(api, game, sockets):
    api.post("/api/shine/won", {"page": "one", "seconds": 200, "credits": {}})
    gift(api, "mia", "Rose")
    api.post("/api/shine/reset")
    page = sockets("overlay")
    ticks(game, 1)
    assert [e["effect"] for e in effects(page) if e["id"]] == ["drone"]


def test_a_gift_can_do_one_thing_only_and_the_settings_are_kept_in_their_limits(api):
    answer = api.post("/api/shine/config", {"gift_dust": "rose"})
    assert not answer["success"] and "Service drone" in answer["error"]
    answer = api.post("/api/shine/config", {"gift_dust": "", "gift_drone": "Heart Me", "size": "large", "quality": "low", "autopilot": False, "hud": False, "coins": -5})
    now = answer["state"]
    assert (now["size"], now["quality"], now["autopilot"], now["hud"], now["coins"]) == ("large", "low", False, False, 0)
    legend = {row["effect"]: row for row in now["legend"]}
    assert "dust" not in legend and legend["drone"]["gift"] == "Heart Me" and legend["drone"]["side"] == "help" and legend["slime"]["side"] == "trouble"
    assert api.post("/api/shine/config", {"size": "huge", "quality": "ultra"})["state"]["size"] == "large"


def test_switching_it_on_switches_another_game_off_and_the_streamer_can_start_over(api):
    api.post("/api/shine/config", {"enabled": False})
    api.post("/api/lamp/config", {"enabled": True})
    assert api.post("/api/shine/config", {"enabled": True})["stopped"] == ["Lamplighter"]
    assert api.post("/api/shine/new")["state"]["round"] == 2
    assert api.post("/api/shine/reset")["state"]["round"] == 1


def test_a_game_opens_in_the_browser_where_the_app_has_no_window_of_its_own(api, monkeypatch):
    opened = []
    monkeypatch.setattr(play, "_toolkit", lambda: None)
    monkeypatch.setattr(play.webbrowser, "open_new", opened.append)
    assert api.post("/api/play/open", {"game": "shine", "shape": "portrait"})["window"] == "browser"
    assert opened == ["http://localhost/overlay/shine"]
    assert not api.post("/api/play/open", {"game": "titan"})["success"]
    assert api.post("/api/play/fullscreen", {"game": "shine"})["error"] == "This game is not open in a window of the app."
