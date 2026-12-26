"""Station Shine, and what the server does for every 3D game: one window plays, gifts reach it as effects, a won round pays."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from tiknova import economy, engine, play, shine, standstill
from tiknova.core import app, cfg_set, cfg_update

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
    assert [(e["effect"], e["times"]) for e in effects(page)] == [("crew", 3), ("crew", 3), ("zero", 1)]      # the crew costs 30 and the wave 1000; two big gifts in a row in a quiet chat: gift power is full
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
    for _ in range(3 * len(shine.DECKS) - 1):
        seen.append(api.post("/api/shine/new")["state"]["deck"])
    tours = [seen[n:n + len(shine.DECKS)] for n in range(0, len(seen), len(shine.DECKS))]
    assert seen[0] == shine.DECKS[0] and all(set(tour) == set(shine.DECKS) for tour in tours)      # by chance, but none twice until all of them have had their turn
    assert all(one != other for one, other in zip(seen, seen[1:])) and tours[0] != tours[1]
    api.post("/api/shine/config", {"deck": "zen"})
    assert state(api)["deck"] == seen[-1]                                  # not in the middle of a round
    assert api.post("/api/shine/new")["state"]["deck"] == "zen" and api.post("/api/shine/new")["state"]["deck"] == "zen"
    assert api.post("/api/shine/config", {"deck": "moon"})["config"]["deck"] == "zen"
    GAME.game["deck"] = "gone"                                             # a saved round from a version with other decks
    assert state(api)["deck"] == shine.DECKS[0]


def began(api, page="one", seconds=12):
    """Somebody has played for a while."""
    api.post("/api/shine/report", {"page": page, "total": 1000, "dirt": 900, "elapsed": seconds, "snapshot": "AAEC"})


def test_the_level_that_is_chosen_is_the_one_that_opens(api, game):
    began(api)
    api.post("/api/shine/leave", {"page": "one"})
    after = api.post("/api/shine/play", {"deck": "zen"})["state"]          # another one, while a round was left unfinished
    assert (after["deck"], after["round"], after["begun"]) == ("zen", 2, False)
    seat = api.post("/api/shine/seat", {"page": "two"})["state"]
    assert (seat["deck"], seat["snapshot"], seat["seed"]) == ("zen", "", after["seed"])
    api.post("/api/shine/leave", {"page": "two"})
    api.post("/api/shine/seat", {"page": "three"})
    assert api.post("/api/shine/play", {"deck": "zen"})["state"]["seed"] == after["seed"]      # it stands ready: nothing is built anew
    swapped = api.post("/api/shine/play", {"deck": "ice"})["state"]
    assert (swapped["deck"], swapped["round"]) == ("ice", 2) and "zen" not in GAME.game["toured"]      # nobody has played in the zen garden: it still has its turn on the tour
    began(api, "three")
    again = api.post("/api/shine/play", {"deck": "ice"})["state"]          # started over
    assert (again["deck"], again["round"], again["begun"]) == ("ice", 3, False) and again["seed"] != swapped["seed"]
    assert api.post("/api/shine/play", {"deck": "moon"})["error"] == "This level is not open on this computer." and state(api)["seed"] == again["seed"]


def test_what_the_streamer_sets_next_comes_without_a_vote_and_then_the_chat_votes_again(api, game, sockets):
    began(api)
    page = sockets("overlay")
    told = api.post("/api/shine/then", {"deck": "zen"})["state"]
    assert (told["next"], told["after"], told["deck"]) == ("zen", "vote", shine.DECKS[0])
    assert [data["event"] for name, data in page.events() if name == "shine_updated"] == ["config"]
    assert finish(api, 90)["vote"] == [] and state(api)["left"] == GAME.PAUSE_SECONDS
    after = api.post("/api/shine/begin", {"page": "one"})["state"]
    assert (after["deck"], after["next"], after["voted"]) == ("zen", "", False)
    places = [choice["deck"] for choice in finish(api, 90)["vote"]]        # nothing is set any more: the chat has its say
    vote(api, "mia", "2")
    assert len(places) == 3 and api.post("/api/shine/then", {"deck": "mine"})["state"]["vote"] == []      # the streamer decides while it votes
    assert [choice["votes"] for choice in api.post("/api/shine/then", {"deck": ""})["state"]["vote"]] == [0, 1, 0]      # and takes it back
    api.post("/api/shine/then", {"deck": "mine"})
    after = api.post("/api/shine/begin", {"page": "one"})["state"]
    assert (after["deck"], after["voted"]) == ("mine", False)
    assert not api.post("/api/shine/then", {"deck": "moon"})["success"] and state(api)["next"] == ""


def test_who_stays_in_one_place_moves_with_what_they_choose(api, game):
    api.post("/api/shine/config", {"deck": state(api)["deck"]})
    began(api)
    api.post("/api/shine/then", {"deck": "zen"})
    assert state(api)["after"] == "same" and finish(api, 90)["vote"] == []
    assert [api.post("/api/shine/begin", {"page": "one"})["state"]["deck"], finish(api, 90)["next"], api.post("/api/shine/begin", {"page": "one"})["state"]["deck"]] == ["zen", "", "zen"]
    api.post("/api/shine/play", {"deck": "ice"})
    assert api.post("/api/shine/seat", {"page": "one"})["state"]["deck"] == "ice" and api.get("/api/shine")["config"]["deck"] == "ice"
    api.post("/api/shine/then", {"deck": "zen"})
    tour = api.post("/api/shine/then", {"deck": "tour"})                   # the tile of the tour: a new place every round again, and nothing set
    assert (tour["state"]["after"], tour["state"]["next"], tour["state"]["deck"], tour["config"]["deck"]) == ("vote", "", "ice", "tour")
    assert api.post("/api/shine/config", {"vote": False})["state"]["after"] == "tour"


def test_what_was_given_just_before_another_level_counts_in_it(api, game):
    """A gift that waited while the streamer chose a level is at work in the new one: who gave it is one of its helpers."""
    began(api)
    gift(api, "mia", "Rose")
    api.post("/api/shine/play", {"deck": "zen"})
    assert not state(api)["begun"]                                         # a place that stands ready is not begun by somebody from before
    api.post("/api/shine/report", {"page": "one", "total": 1000, "dirt": 500, "elapsed": 9, "credits": {"mia": [400, 0], "nobody": [90, 0]}})
    assert [(one["username"], one["nickname"], one["cleaned"]) for one in state(api)["top"]] == [("mia", "Mia", 400)]


def test_a_place_that_stands_ready_is_the_one_the_streamer_chooses(api, game):
    """An older version kept the place to stay in only for the next round: then another one stood ready."""
    ready = state(api)["deck"]
    cfg_update("shine", {"deck": "zen"}, GAME.defaults)
    assert (state(api)["deck"], state(api)["stay"], state(api)["after"]) == (ready, "zen", "same")
    api.post("/api/shine/play", {"deck": ready})
    assert state(api)["stay"] == ready and api.post("/api/shine/seat", {"page": "one"})["state"]["deck"] == ready


def test_a_window_hears_that_its_level_was_closed(api, game, sockets, monkeypatch):
    api.post("/api/shine/play", {"deck": "zen"})
    began(api)
    page = sockets("overlay")
    monkeypatch.setattr(GAME, "playable", lambda: shine.DECKS[:1])         # TikNova was started again, and the membership has ended
    assert api.post("/api/shine/seat", {"page": "one"})["state"]["deck"] == shine.DECKS[0]
    told = [data for name, data in page.events() if name == "shine_updated"]
    assert [(data["event"], data["state"]["deck"]) for data in told] == [("round", shine.DECKS[0])]


def test_a_place_that_is_set_but_not_open_any_more_does_not_come(api, game, monkeypatch):
    api.post("/api/shine/then", {"deck": "zen"})
    monkeypatch.setattr(GAME, "playable", lambda: shine.DECKS[:3])         # a membership has ended
    assert state(api)["next"] == "" and api.post("/api/shine/new")["state"]["deck"] in shine.DECKS[1:3]


def test_a_window_that_has_not_heard_of_the_new_round_says_nothing_about_it(api, game):
    old = state(api)["seed"]
    api.post("/api/shine/play", {"deck": "zen"})
    began(api)
    api.post("/api/shine/play", {"deck": "ice"})
    assert api.post("/api/shine/report", {"page": "one", "seed": old, "total": 1000, "dirt": 5, "elapsed": 300, "snapshot": "AAAA"})["success"] and state(api)["open"]
    assert (state(api)["elapsed"], state(api)["begun"], GAME.game["snapshot"]) == (0, False, "")
    assert not api.post("/api/shine/won", {"page": "one", "seed": old, "seconds": 5})["success"] and state(api)["phase"] == "play"
    assert api.post("/api/shine/won", {"page": "one", "seed": state(api)["seed"], "seconds": 5})["success"]


def test_the_list_in_the_games_window_has_every_deck_with_its_picture(api, game):
    told = api.get("/api/shine/places")
    assert tuple(one["deck"] for one in told["places"]) == shine.DECKS and told["records"] == {}
    root = Path(__file__).resolve().parent.parent
    assert all((root / one["picture"].lstrip("/")).is_file() for one in told["places"])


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
    assert done["state"]["phase"] == "won" and done["state"]["left"] == GAME.VOTE_SECONDS and done["state"]["won"] == 1 and done["state"]["record"] == 301
    assert [data["event"] for name, data in page.events() if name == "shine_updated"] == ["won"]
    with app.app_context():
        assert economy.viewer("mia").coins >= 40 and economy.viewer("luna").coins >= 10
    assert api.post("/api/shine/won", {"page": "one", "seconds": 5})["error"] == "This round is over already."
    after = api.post("/api/shine/begin", {"page": "one"})["state"]
    assert (after["round"], after["phase"], after["top"], after["record"], after["snapshot"]) == (2, "play", [], 0, "") and after["seed"] != done["state"]["seed"]


def finish(api, seconds, page="one"):
    """The round that runs is won after so many seconds."""
    api.post("/api/shine/report", {"page": page, "total": 1000, "dirt": 10, "elapsed": seconds - 1})
    return api.post("/api/shine/won", {"page": page, "seconds": seconds, "credits": {}})["state"]


def test_every_place_has_a_record_and_a_star_for_each_size(api, game, sockets):
    api.post("/api/shine/config", {"deck": "zen", "size": "small"})
    api.post("/api/shine/seat", {"page": "one"})
    first = finish(api, 90)
    assert (first["record"], first["stars"], first["last"]["record"], first["last"]["before"]) == (90, ["small"], True, 0)
    api.post("/api/shine/begin", {"page": "one"})
    assert state(api)["record"] == 90
    slower = finish(api, 120)
    assert slower["record"] == 90 and not slower["last"]["record"]
    api.post("/api/shine/config", {"size": "large"})                       # another size: a record and a star of its own
    page = sockets("overlay")
    api.post("/api/shine/begin", {"page": "one"})
    assert state(api)["record"] == 0 and state(api)["stars"] == ["small"]
    large = finish(api, 600)
    assert (large["record"], large["stars"], large["last"]["before"]) == (600, ["small", "large"], 0)
    api.post("/api/shine/config", {"deck": "ice"})
    api.post("/api/shine/begin", {"page": "one"})
    assert (state(api)["deck"], state(api)["record"], state(api)["stars"]) == ("ice", 0, [])
    assert api.get("/api/shine")["records"] == {"zen": {"small": 90, "large": 600}}
    told = [data for name, data in page.events() if name == "shine_updated"]
    assert all(("records" in data) == (data["event"] in ("won", "round")) for data in told)      # not with every beat
    api.post("/api/shine/reset")
    assert api.get("/api/shine")["records"] == {} and state(api)["stars"] == []


def test_a_round_whose_size_was_changed_on_the_way_is_no_record(api, game):
    api.post("/api/shine/config", {"deck": "zen", "size": "large"})
    api.post("/api/shine/seat", {"page": "one"})
    api.post("/api/shine/config", {"size": "small"})                       # nobody has played yet: the round is simply a small one
    assert api.post("/api/shine/seat", {"page": "one"})["success"] and GAME.game["size"] == "small"
    api.sim(type="chat", username="mia", nickname="Mia", message="hello")
    api.post("/api/shine/report", {"page": "one", "total": 1000, "dirt": 990, "elapsed": 4})
    api.post("/api/shine/config", {"size": "medium"})
    api.post("/api/shine/seat", {"page": "one"})
    assert GAME.game["size"] == "medium"                                   # somebody has written and four seconds are gone, but the window starts it from the beginning
    api.post("/api/shine/report", {"page": "one", "total": 1000, "dirt": 400, "elapsed": 40, "snapshot": "AAAA"})
    api.post("/api/shine/config", {"size": "large"})
    api.post("/api/shine/seat", {"page": "one"})                           # the window builds the place anew and goes on
    api.post("/api/shine/config", {"size": "small"})
    api.post("/api/shine/seat", {"page": "one"})
    done = finish(api, 50)
    assert done["phase"] == "won" and not done["last"]["record"] and api.get("/api/shine")["records"] == {}


def test_a_game_that_was_saved_by_an_older_version_goes_on(api, game):
    old = {key: value for key, value in GAME.game.items() if key not in ("records", "been", "next", "toured", "size", "voted", "vote", "votes", "live", "still")}

    def load(**values):
        with app.app_context():
            cfg_set("shine_game", {**old, "record": 77, "phase": "play", **values})
        GAME.forget()
    load(deck="lagoon")                                                    # nobody has played this round yet, and a place was chosen before the update
    api.post("/api/shine/config", {"deck": "zen"})
    assert api.post("/api/shine/seat", {"page": "one"})["state"]["deck"] == "zen"
    api.post("/api/shine/config", {"deck": "tour"})
    load(elapsed=12.0)
    assert state(api)["record"] == 0 and state(api)["vote"] == [] and api.get("/api/shine")["records"] == {}      # nobody knows any more in which place and size the old one was set
    assert api.post("/api/shine/seat", {"page": "one"})["granted"]
    done = finish(api, 200)
    assert done["last"]["record"] and done["record"] == 200
    assert api.post("/api/shine/begin", {"page": "one"})["success"]


def vote(api, who, text):
    return api.sim(type="chat", username=who, nickname=who.title(), message=text)


def test_the_chat_votes_for_the_next_place(api, game, sockets, monkeypatch):
    read = []
    monkeypatch.setattr("tiknova.tts.handle_chat", lambda event: read.append(event["message"]))
    here = state(api)["deck"]
    vote(api, "mia", "2")                                                  # during a round a number is a message like any other
    assert read.pop() == "2" and state(api)["vote"] == []
    choices = finish(api, 90)["vote"]
    places = [choice["deck"] for choice in choices]
    assert len(set(places)) == 3 and here not in places and set(places) <= set(shine.DECKS) and all(choice["votes"] == 0 for choice in choices)
    page = sockets("overlay")
    for who, text in (("mia", "1"), ("max", "3"), ("luna", " #3 "), ("jonas", "3!"), ("mia", "３"), ("ben", "3\ufe0f\u20e3"), ("lia", "(3)"), ("tom", "3?"), ("yuki", "4"), ("amira", "0"), ("sunny", "1 more please"), ("pete", "22")):
        vote(api, who, text)
    assert read == ["4", "0", "1 more please", "22"]                       # what was a vote is not read aloud
    ticks(game, 1)
    assert [e["votes"] for e in effects(page) if e["effect"] == "vote"] == [[0, 0, 7]]      # Mia has changed her mind; a number in another script or typed as a picture counts
    ticks(game, 1)
    assert not [e for e in effects(page) if e["effect"] == "vote"]         # told once
    assert [choice["votes"] for choice in state(api)["vote"]] == [0, 0, 7]
    assert [[face["username"] for face in choice["faces"]] for choice in state(api)["vote"]] == [[], [], ["tom", "lia", "ben", "mia", "jonas"]]      # the last five, the newest first
    api.post("/api/ignored", {"username": "TOM", "nickname": "Tom"})       # the streamer ignores somebody: their picture and their vote go at once
    ticks(game, 1)
    assert effects(page)[-1]["votes"] == [0, 0, 6] and [face["username"] for face in state(api)["vote"][2]["faces"]] == ["lia", "ben", "mia", "jonas", "luna"]
    after = api.post("/api/shine/begin", {"page": "one"})["state"]
    assert (after["deck"], after["voted"], after["vote"]) == (places[2], True, [])
    assert api.post("/api/shine/seat", {"page": "one"})["state"]["deck"] == places[2]      # the window is loaded again at once: it stays the place the chat wanted


def test_a_vote_that_comes_too_late_is_not_read_aloud_and_wipes_nothing(api, game, sockets, monkeypatch):
    read = []
    monkeypatch.setattr("tiknova.tts.handle_chat", lambda event: read.append(event["message"]))
    finish(api, 90)
    vote(api, "mia", "2")
    page = sockets("overlay")
    api.post("/api/shine/begin", {"page": "one"})                          # before the page was told of Mia's vote
    ticks(game, 1)
    assert not [e for e in effects(page) if e["effect"] == "vote"]         # the card that closes keeps its numbers
    vote(api, "max", "1")
    vote(api, "luna", "7")
    assert read == ["7"] and "max" in GAME.game["people"]                  # he saw the card some seconds late
    ticks(game, GAME.LATE_SECONDS)
    vote(api, "max", "1")
    assert read == ["7", "1"]


def test_a_number_belongs_to_the_chat_poll_while_one_runs(api, game):
    api.post("/api/games/poll/config", {"question": "Pizza?", "options": ["Yes", "No", "Maybe"], "seconds": 0})
    api.post("/api/games/poll/start")
    done = finish(api, 90)
    assert done["vote"] == [] and done["left"] == GAME.PAUSE_SECONDS
    api.post("/api/games/poll/stop")
    api.post("/api/shine/begin", {"page": "one"})
    places = [choice["deck"] for choice in finish(api, 90)["vote"]]
    vote(api, "mia", "2")
    api.post("/api/games/poll/start")                                      # in the middle of the celebration
    vote(api, "max", "3")
    vote(api, "luna", "3")
    assert [choice["votes"] for choice in state(api)["vote"]] == [0, 1, 0]
    assert sum(api.post("/api/games/poll/stop")["state"]["counts"]) == 2
    assert api.post("/api/shine/begin", {"page": "one"})["state"]["deck"] == places[1]


def test_what_the_streamer_chooses_ends_the_vote_at_once(api, game):
    for change, back in (({"deck": "mine"}, {"deck": "tour"}), ({"vote": False}, {"vote": True})):
        places = [choice["deck"] for choice in finish(api, 90)["vote"]]
        vote(api, "mia", "2")
        assert api.post("/api/shine/config", change)["state"]["vote"] == []        # the card does not ask any longer
        vote(api, "max", "3")
        assert GAME.game["votes"] == {"mia": 1}
        assert [choice["deck"] for choice in api.post("/api/shine/config", back)["state"]["vote"]] == places
        api.post("/api/shine/config", change)
        after = api.post("/api/shine/begin", {"page": "one"})["state"]
        assert not after["voted"] and (change.get("deck") in (None, after["deck"]))
        api.post("/api/shine/config", back)


def test_the_time_to_vote_waits_while_the_chat_is_away(api, game):
    engine.set_connected(True)
    try:
        places = [choice["deck"] for choice in finish(api, 90)["vote"]]
        ticks(game, 4)
        assert (state(api)["left"], state(api)["held"]) == (30, False)
        engine.set_connected(True, False)                                  # a gap in the connection
        ticks(game, 60)
        held = state(api)
        assert held["held"] and 29 <= held["left"] <= 31 and not api.post("/api/shine/begin", {"page": "one"})["success"]
        engine.set_connected(True)
        ticks(game, 1)
        vote(api, "mia", "2")
        back = state(api)
        assert not back["held"] and 28 <= back["left"] <= 31
        ticks(game, 5)
        engine.set_connected(False)                                        # the stream is over: the streamer plays on
        ticks(game, GAME.HOLD_SECONDS - 5)
        assert state(api)["held"]
        ticks(game, 10)
        assert not state(api)["held"] and 0 < state(api)["left"] < 30
        ticks(game, 30)
        assert state(api)["left"] == 0 and api.post("/api/shine/begin", {"page": "one"})["state"]["deck"] == places[1]
    finally:
        engine.set_connected(False)


def test_a_place_the_streamer_chooses_ends_the_waiting(api, game, sockets):
    engine.set_connected(True)
    try:
        finish(api, 90)
        ticks(game, 4)
        engine.set_connected(True, False)
        ticks(game, 3)
        assert state(api)["held"]
        page = sockets("overlay")
        page.events()
        api.post("/api/shine/config", {"deck": "zen"})                     # there is nothing left to vote for
        ticks(game, 1)
        assert not state(api)["held"] and [data["event"] for name, data in page.events() if name == "shine_updated"][-1] == "clock"
        ticks(game, GAME.VOTE_SECONDS)
        assert api.post("/api/shine/begin", {"page": "one"})["state"]["deck"] == "zen"
    finally:
        engine.set_connected(False)


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_window_while_a_won_round_is_celebrated(api, client, game, tmp_path):
    """Opened late, a chat that is away, TikNova started again, news while a place is built: the real page in Node (tests/world_check.mjs)."""
    gift(api, "mia", "Rose", coins=5)
    api.post("/api/shine/report", {"page": "one", "total": 1000, "dirt": 10, "elapsed": 89, "credits": {"mia": [400, 0]}})
    won = api.post("/api/shine/won", {"page": "one", "seconds": 90, "credits": {"mia": [500, 0]}})["state"]
    vote(api, "mia", "2")
    ticks(game, GAME.VOTE_SECONDS + 1)
    after = api.post("/api/shine/begin", {"page": "one"})["state"]
    assert won["vote"] and won["last"]["winners"] and after["voted"] and after["phase"] == "play"
    (tmp_path / "page.html").write_text(client.get("/overlay/shine").get_data(as_text=True), encoding="utf-8")
    (tmp_path / "states.json").write_text(json.dumps({"won": won, "next": after}), encoding="utf-8")
    result = subprocess.run(["node", str(Path(__file__).with_name("world_check.mjs")), str(tmp_path / "page.html"), str(tmp_path / "states.json")],
                            capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert result.returncode == 0, "\n".join(line for line in result.stdout.splitlines() if not line.startswith("ok")) + result.stderr[-2000:]


def test_a_vote_goes_on_after_the_app_was_closed(api, game):
    places = [choice["deck"] for choice in finish(api, 90)["vote"]]
    vote(api, "mia", "3")
    ticks(game, 14)
    with app.app_context():
        GAME._save()
    GAME.forget()
    standstill.forget()
    game.now += 3600
    with app.app_context():
        GAME.tick()
    assert 15 <= state(api)["left"] <= 25                                  # as much as was left, give or take the last look at the clock
    assert not api.post("/api/shine/begin", {"page": "one"})["success"]    # nobody has the seat
    assert api.post("/api/shine/seat", {"page": "one"})["granted"]
    assert api.post("/api/shine/begin", {"page": "one"})["state"]["deck"] == places[2]


def test_without_a_vote_the_tour_goes_on_and_no_place_comes_twice_in_a_row(api, game):
    seen = [state(api)["deck"]]
    for n in range(40):
        choices = [choice["deck"] for choice in finish(api, 90)["vote"]]
        if n % 3 == 1:
            GAME.game["votes"] = {"mia": choices.index(next((deck for deck in choices if deck == shine.DECKS[(n + 2) % 11]), choices[0]))}      # often the one the tour goes to next
        seen.append(api.post("/api/shine/begin", {"page": "one"})["state"]["deck"])
        assert (seen[-1] in choices) if n % 3 == 1 else not state(api)["voted"]
    assert all(one != other for one, other in zip(seen, seen[1:])) and set(seen) == set(shine.DECKS)


def test_nobody_votes_where_there_is_nothing_to_choose(api, game, monkeypatch):
    api.post("/api/shine/config", {"vote": False})
    done = finish(api, 90)
    assert done["vote"] == [] and done["left"] == GAME.PAUSE_SECONDS
    api.post("/api/shine/config", {"vote": True, "enabled": False})        # viewers are not asked for what would not count
    api.post("/api/shine/begin", {"page": "one"})
    assert finish(api, 90)["vote"] == []
    api.post("/api/shine/config", {"enabled": True, "deck": "zen"})        # the streamer stays in one place
    api.post("/api/shine/begin", {"page": "one"})
    assert finish(api, 90)["vote"] == []
    api.post("/api/shine/config", {"deck": "tour"})
    api.post("/api/shine/begin", {"page": "one"})
    vote_on = [choice["deck"] for choice in finish(api, 90)["vote"]]
    vote(api, "mia", "1")
    api.post("/api/shine/config", {"deck": "mine"})                        # what the streamer chooses meanwhile wins
    after = api.post("/api/shine/begin", {"page": "one"})["state"]
    assert len(vote_on) == 3 and after["deck"] == "mine" and not after["voted"]
    api.post("/api/shine/config", {"deck": "tour"})
    for many, choices in ((1, 0), (2, 2), (3, 2), (4, 3)):
        monkeypatch.setattr(GAME, "playable", lambda many=many: shine.DECKS[:many])
        api.post("/api/shine/new")
        assert len(finish(api, 90)["vote"]) == choices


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
