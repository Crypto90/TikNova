"""Star Clash: the rules of the second full-page game."""
import time

import pytest

from tiknova import clash, economy
from tiknova.core import app

FIELDS = clash.SIZE * clash.SIZE


@pytest.fixture(autouse=True)
def running(api):
    """The streamer has switched the game on."""
    api.post("/api/clash/config", {"enabled": True})


def state(api):
    return api.get("/api/clash")["state"]


def chat(api, user, message):
    api.post("/api/simulate", {"type": "chat", "username": user, "nickname": user.title(), "message": message})


def like(api, user, count=10):
    api.post("/api/simulate", {"type": "like", "username": user, "nickname": user.title(), "count": count})


def gift(api, user, coins, count=1, name="Rose"):
    api.post("/api/simulate", {"type": "gift", "username": user, "nickname": user.title(), "gift": name, "diamonds": coins, "count": count})


def run(seconds, step=0.25):
    """Let the game's clock run on."""
    start = time.time()
    with app.app_context():
        for index in range(int(seconds / step) + 1):
            clash.tick(start + index * step)


def fields(api):
    return [fleet["cells"] for fleet in state(api)["fleets"]]


def test_the_map_starts_with_four_bases_and_free_space(api):
    start = state(api)
    assert fields(api) == [7, 7, 7, 7] and start["cells"].count(-1) == FIELDS - 28
    assert start["left"] is None and start["round"] == 1             # the round starts with its first pilot
    assert all(start["cells"][home] == fleet for fleet, home in enumerate(start["homes"]))


def test_every_field_has_its_neighbours():
    assert all(2 <= len(near) <= 6 for near in clash.NEIGHBOURS)
    assert all(cell in clash.NEIGHBOURS[other] for cell, near in enumerate(clash.NEIGHBOURS) for other in near)     # being neighbours goes both ways


def test_a_viewer_joins_a_fleet_by_typing_its_colour(api):
    like(api, "luna", 50)                                            # not a pilot yet: just a like
    assert state(api)["pilot_count"] == 0
    chat(api, "luna", "cyan")
    chat(api, "max", "!PINK")
    now = state(api)
    assert [fleet["members"] for fleet in now["fleets"]] == [1, 1, 0, 0] and now["left"] > 590
    chat(api, "luna", "cyan")                                        # typing it again changes nothing
    assert state(api)["pilot_count"] == 2


def test_a_fleets_word_is_not_handed_on_to_the_voice_or_the_chatbot():
    with app.app_context():
        assert clash.on_chat({"username": "luna", "nickname": "Luna", "message": "violet"}) is True
        assert clash.on_chat({"username": "luna", "nickname": "Luna", "message": "I like violet"}) is False


def test_likes_take_free_fields_one_by_one(api):
    chat(api, "luna", "cyan")
    like(api, "luna", 35)
    run(8)
    assert fields(api) == [10, 7, 7, 7]                              # 35 power at 10 a field: three fields, five left over
    assert state(api)["fleets"][0]["ready"] == 0.5
    assert state(api)["pilots"][0]["nickname"] == "Luna" and state(api)["pilots"][0]["power"] == 35


def test_a_fleet_never_takes_more_than_one_field_at_a_time(api):
    chat(api, "luna", "cyan")
    gift(api, "luna", 1, count=10)                                   # enough for ten fields
    run(1)
    assert fields(api)[0] <= 8


def test_a_gift_signs_its_sender_up_with_the_smallest_fleet(api):
    chat(api, "luna", "cyan")
    gift(api, "whale", 5)
    now = state(api)
    assert [fleet["members"] for fleet in now["fleets"]] == [1, 1, 0, 0]


def test_one_huge_gift_is_a_big_strike_but_not_the_whole_map(api):
    chat(api, "luna", "cyan")
    gift(api, "luna", 29999, name="Lion")
    run(60)
    assert 7 + 10 <= fields(api)[0] <= 7 + clash.BIGGEST
    assert state(api)["pilots"][0]["power"] == 299990                # what counts for the reward is the whole gift


def test_a_small_fleet_gets_more_out_of_every_like(api):
    for viewer in ("a", "b", "c", "d", "e", "f"):
        chat(api, viewer, "cyan")
    chat(api, "lonely", "pink")
    chat(api, "x", "violet")
    like(api, "a", 10)
    like(api, "lonely", 10)
    crew = {pilot["nickname"]: pilot["power"] for pilot in state(api)["pilots"]}
    assert crew["A"] == 10 and crew["Lonely"] == 20                   # two pilots a fleet on average, Pink has one


def test_pilots_vote_which_fleet_to_attack(api):
    chat(api, "luna", "cyan")
    with app.app_context():                                          # Cyan on the left, Pink on the right, one free column between them
        game = clash._load()
        game["cells"] = [0 if cell % clash.SIZE < 5 else 1 if cell % clash.SIZE > 5 else -1 for cell in range(FIELDS)]
        for fleet, home in enumerate(clash.HOMES):
            game["cells"][home] = fleet
        game["fleets"][0]["energy"] = 40
        assert clash._advance(game, 0) and clash._moves[-1]["was"] == -1          # nobody voted: a free field first
    chat(api, "luna", "pink")                                        # a pilot of Cyan typing pink: attack Pink
    assert state(api)["fleets"][0]["target"] == 1 and state(api)["fleets"][0]["members"] == 1
    with app.app_context():
        game = clash._load()
        game["fleets"][0]["energy"] = 40
        assert clash._advance(game, 0) and clash._moves[-1]["was"] == 1           # now Pink's field comes first, although free ones are left


def test_an_enemy_field_costs_twice_a_free_one(api):
    chat(api, "luna", "cyan")
    with app.app_context():
        game = clash._load()
        game["cells"] = [0 if cell % clash.SIZE < 6 else 1 for cell in range(FIELDS)]      # no free field left
        for fleet, home in enumerate(clash.HOMES):
            game["cells"][home] = fleet
    before = fields(api)[0]
    like(api, "luna", 15)
    run(3)
    assert fields(api)[0] == before                                  # 15 is not enough for a field that costs 20
    like(api, "luna", 5)
    run(3)
    assert fields(api)[0] == before + 1


def test_a_base_can_never_be_taken(api):
    chat(api, "luna", "cyan")
    with app.app_context():
        assert not any(home in clash._frontier(clash._load(), 0) for home in clash.HOMES)


def test_the_round_ends_and_the_best_pilots_of_the_winner_are_paid(api):
    chat(api, "luna", "cyan")
    chat(api, "max", "cyan")
    chat(api, "mia", "pink")
    like(api, "luna", 60)
    like(api, "max", 20)
    like(api, "mia", 30)
    run(20)
    over = api.post("/api/clash/finish")["state"]
    assert over["pause_left"] > 0 and over["last"]["winner"] == 0 and over["last"]["crew"] == 2
    winners = over["last"]["winners"]
    assert [winner["nickname"] for winner in winners] == ["Luna", "Max"] and winners[0]["coins"] > winners[1]["coins"] >= 1
    assert abs(sum(winner["coins"] for winner in winners) - 300) <= 2 and over["fleets"][0]["wins"] == 1
    with app.app_context():
        assert economy.balance("luna") >= winners[0]["coins"] and economy.balance("mia") < winners[1]["coins"] + 100
    like(api, "luna", 50)
    assert state(api)["pilots"][0]["power"] == 60                    # nothing counts while the winner is celebrated


def test_the_next_round_starts_fresh_and_pilots_stay_with_their_fleet(api):
    chat(api, "luna", "cyan")
    like(api, "luna", 40)
    run(10)
    api.post("/api/clash/finish")
    run(clash.PAUSE_SECONDS + 1)
    following = state(api)
    assert following["round"] == 2 and fields(api) == [7, 7, 7, 7] and following["pilots"] == []
    assert following["fleets"][0]["members"] == 1 and following["fleets"][0]["wins"] == 1 and following["left"] > 0


def test_a_round_ends_by_itself_when_its_time_is_up(api):
    api.post("/api/clash/config", {"minutes": 1})
    chat(api, "luna", "cyan")
    like(api, "luna", 5)
    run(61, step=1)
    assert state(api)["pause_left"] > 0 and state(api)["last"]["round"] == 1


def test_an_asteroid_storm_sets_fields_free_but_no_base(api):
    chat(api, "luna", "cyan")
    like(api, "luna", 300)
    run(40)
    before = sum(fields(api))
    result = api.post("/api/clash/storm")
    assert result["success"] is True and sum(fields(api)) < before
    assert all(state(api)["cells"][home] == fleet for fleet, home in enumerate(state(api)["homes"]))


def test_the_game_survives_a_restart(api):
    chat(api, "luna", "cyan")
    like(api, "luna", 30)
    run(10)
    held = fields(api)
    clash.forget()                                                    # the app starts again
    assert fields(api) == held and state(api)["pilot_count"] == 1


def test_the_game_is_off_until_the_streamer_starts_it(api):
    assert clash.DEFAULTS["enabled"] is False and clash.DEFAULTS["sound"] is True
    api.post("/api/clash/config", {"enabled": False})
    chat(api, "luna", "cyan")
    assert state(api)["pilot_count"] == 0
    with app.app_context():
        assert clash.on_chat({"username": "luna", "nickname": "Luna", "message": "cyan"}) is False      # chat is plain chat again


def test_the_streamer_sets_the_rules(api):
    result = api.post("/api/clash/config", {"word_1": "!Blau ", "word_2": "rot", "minutes": 999, "volume": 40})
    assert result["config"]["word_1"] == "blau" and result["config"]["minutes"] == 180 and result["state"]["sound"]["volume"] == 40
    assert result["state"]["fleets"][0]["word"] == "blau"
    chat(api, "luna", "Blau")
    assert state(api)["fleets"][0]["members"] == 1
    refused = api.post("/api/clash/config", {"word_3": "rot"})
    assert refused["success"] is False and api.get("/api/clash")["config"]["word_3"] == "violet"


def test_a_new_season_empties_the_fleets(api, client):
    chat(api, "luna", "cyan")
    api.post("/api/clash/finish")
    fresh = api.post("/api/clash/reset")["state"]
    assert fresh["round"] == 1 and fresh["pilot_count"] == 0 and [fleet["wins"] for fleet in fresh["fleets"]] == [0, 0, 0, 0]
    assert api.post("/api/clash/finish")["success"] is False         # no round is running
    assert client.post("/api/clash/dance").status_code == 404
