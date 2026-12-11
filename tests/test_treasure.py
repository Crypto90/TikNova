"""Treasure Grid: the rules of the fourth full-page game."""
import random

import pytest

from tiknova import economy, treasure
from tiknova.core import app, db

C7 = treasure.field_of("C7")


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on and buried the treasure on C7, with no small finds and no traps."""
    clock = Clock()
    monkeypatch.setattr(treasure, "clock", clock)
    monkeypatch.setattr(treasure, "_rng", random.Random(5))
    api.post("/api/treasure/config", {"enabled": True, "coin_fields": 0, "trap_fields": 0, "cooldown": 0, "reward": 500})
    api.post("/api/treasure/hide", {"field": "C7"})
    return clock


def state(api):
    return api.get("/api/treasure")["state"]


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
            treasure.tick()


def cell(api, name):
    return state(api)["cells"][treasure.field_of(name)]


def rich(user, coins):
    with app.app_context():
        economy.earn(user, coins, "test")
        db.session.commit()


def test_a_field_can_be_typed_in_many_ways():
    assert treasure.field_of("a1") == 0 and treasure.field_of(" J10 ") == 99 and treasure.field_of("!c7") == C7 == 62
    assert treasure.field_of("7c") == C7 and treasure.field_of("c 7") == C7 and treasure.name_of(C7) == "C7"
    for other in ("k1", "a0", "a11", "c7 please", "hello", "", "77", "cc"):
        assert treasure.field_of(other) is None


def test_switched_off_it_takes_no_word_from_chat(api):
    api.post("/api/treasure/config", {"enabled": False})
    chat(api, "mia", "A1")
    assert cell(api, "A1") is None


def test_an_empty_field_tells_how_close_the_treasure_is(api):
    now = state(api)
    assert now["left"] == 100 and now["hidden_by"] == "streamer" and now["shown"] is None and "treasure" not in now
    chat(api, "mia", "c6")          # next to it
    chat(api, "max", "F7")          # three fields away
    chat(api, "tom", "j1")          # far away
    chat(api, "mia", "hello")       # not a field
    now = state(api)
    assert (cell(api, "C6"), cell(api, "F7"), cell(api, "J1")) == ("hot", "warm", "cold")
    assert now["left"] == 97 and now["digger_count"] == 3 and now["phase"] == "dig"


def test_whoever_digs_up_the_treasure_gets_it_and_a_new_one_is_buried(api, game):
    chat(api, "mia", "A1")
    chat(api, "max", "C7")
    now = state(api)
    assert now["phase"] == "found" and now["cells"][C7] == "treasure" and now["shown"]["treasure"] == C7
    assert now["last"]["finder"]["nickname"] == "Max" and now["last"]["finder"]["coins"] == 500 and now["last"]["dug"] == 2 and now["last"]["field"] == "C7"
    with app.app_context():
        assert economy.balance("max") == 500 and economy.balance("mia") == 0
    chat(api, "mia", "B2")          # nothing is dug while the treasure is celebrated
    assert cell(api, "B2") is None
    run(game, treasure.PAUSE_SECONDS)
    now = state(api)
    assert now["phase"] == "dig" and now["game"] == 3 and now["left"] == 100 and now["hidden_by"] == "game" and now["found"] == 1 and now["shown"] is None


def test_digging_takes_energy_that_comes_back_and_that_likes_refill(api, game):
    for name in ("A1", "A2", "A3", "A4", "A5"):
        chat(api, "mia", name)
    now = state(api)
    assert now["left"] == 95 and now["energy"] == 0 and now["can_dig"] is False
    chat(api, "mia", "J6")
    assert cell(api, "J6") is None                        # no energy, no dig
    run(game, treasure.TRICKLE_SECONDS)
    chat(api, "mia", "J6")
    assert cell(api, "J6") == "cold"                      # one dig came back by itself
    like(api, "max", treasure.FIRST_COST * 2)
    assert state(api)["energy"] == pytest.approx(2 / treasure.ENERGY_MOST, abs=0.01)
    like(api, "max", 100000)
    assert state(api)["energy"] == 1                      # the energy has a most


def test_what_a_dig_costs_follows_the_chat(api, game):
    api.post("/api/treasure/config", {"pace": 6})
    for _ in range(30):                                   # a busy chat: 1200 likes in half a minute
        like(api, "max", 40)
        run(game, 1)
    with app.app_context():
        assert 180 <= treasure._load()["cost"] <= 200     # about 1200 likes in the last minute for six digs
    run(game, 90)
    with app.app_context():
        assert treasure._load()["cost"] == treasure.FIRST_COST


def test_the_same_viewer_waits_before_digging_again(api, game):
    api.post("/api/treasure/config", {"cooldown": 10})
    chat(api, "mia", "A1")
    chat(api, "mia", "A2")
    chat(api, "max", "J3")
    assert (cell(api, "A1"), cell(api, "A2"), cell(api, "J3")) == ("cold", None, "cold")
    run(game, 10)
    chat(api, "mia", "A2")
    assert cell(api, "A2") == "cold"


def test_small_finds_pay_and_traps_cost(api, game):
    with app.app_context():
        board = treasure._load()
        board["coins"], board["traps"] = [treasure.field_of("A1")], [treasure.field_of("B1"), treasure.field_of("D1")]
    api.post("/api/treasure/config", {"find_coins": 25, "trap_coins": 50})
    rich("max", 30)
    chat(api, "mia", "A1")
    chat(api, "max", "B1")
    chat(api, "max", "E1")                                # trapped: has to sit out
    assert (cell(api, "A1"), cell(api, "B1"), cell(api, "E1")) == ("coins", "trap", None)
    with app.app_context():
        assert economy.balance("mia") == 25 and economy.balance("max") == 0       # a trap takes what is there, never more
    run(game, treasure.TRAP_SECONDS)
    chat(api, "max", "E1")
    assert cell(api, "E1") == "cold"


def test_a_small_gift_lights_the_row_the_sender_typed_last(api, game):
    chat(api, "mia", "A7")
    gift(api, "mia", 1, count=5)
    now = state(api)
    assert now["left"] == 99 and len(now["hints"]) == 9                          # lit, not dug
    assert now["hints"][str(treasure.field_of("B7"))] == "hot" and now["hints"][str(C7)] == "hot" and now["hints"][str(treasure.field_of("J7"))] == "cold"
    chat(api, "max", "B7")
    assert str(treasure.field_of("B7")) not in state(api)["hints"]                # a dug field needs no hint
    gift(api, "tom", 1)                                                          # tom typed nothing: the row where most is left
    assert len(state(api)["hints"]) == 8 + 10


def test_a_big_gift_is_a_bomb_that_digs_nine_fields(api, game):
    with app.app_context():
        treasure._load()["traps"] = [treasure.field_of("F2")]
    api.post("/api/treasure/config", {"trap_coins": 1000000})                    # a trap that would take everything
    rich("mia", 100)
    chat(api, "mia", "G2")
    gift(api, "mia", 1000, name="Galaxy")
    now = state(api)
    assert now["left"] == 91 and cell(api, "F1") == "cold" and cell(api, "H3") == "cold" and cell(api, "F2") == "trap"
    with app.app_context():
        assert economy.balance("mia") >= 100                                     # a bomb sets a trap off without anybody in it
    gift(api, "max", 1000, name="Galaxy")                                        # one gift is one bomb, however big
    assert 82 <= state(api)["left"] <= 87
    chat(api, "tom", "D8")
    gift(api, "tom", 100, name="Lion")                                           # and a bomb can dig up the treasure
    now = state(api)
    assert now["phase"] == "found" and now["last"]["finder"]["nickname"] == "Tom"
    with app.app_context():
        assert economy.balance("tom") >= 500


def test_the_streamer_can_bury_it_show_it_and_fill_the_energy(api, game):
    assert api.post("/api/treasure/hide", {"field": "Z9"})["success"] is False
    for name in ("A1", "A2", "A3", "A4", "A5"):
        chat(api, "mia", name)
    assert api.post("/api/treasure/refill")["state"]["energy"] == 1
    shown = api.post("/api/treasure/show")["state"]
    assert shown["phase"] == "found" and shown["last"]["finder"] is None and shown["shown"]["treasure"] == C7 and shown["found"] == 0
    assert api.post("/api/treasure/show")["success"] is False and api.post("/api/treasure/new")["success"] is False
    assert api.post("/api/treasure/hide", {"field": "j10"})["state"]["next_hidden"] is True      # for the game that comes next
    run(game, treasure.PAUSE_SECONDS)
    now = state(api)
    assert now["phase"] == "dig" and now["hidden_by"] == "streamer" and now["next_hidden"] is False
    chat(api, "max", "J10")
    assert state(api)["phase"] == "found"
    run(game, treasure.PAUSE_SECONDS)
    assert api.post("/api/treasure/new")["state"]["game"] == state(api)["game"]
    now = api.post("/api/treasure/reset")["state"]
    assert now["game"] == 1 and now["found"] == 0 and now["last"] is None
    assert api.post("/api/treasure/dance")["success"] is False


def test_the_game_hides_finds_and_traps_but_never_on_the_treasure(api):
    api.post("/api/treasure/config", {"coin_fields": 30, "trap_fields": 30})
    for _ in range(5):
        api.post("/api/treasure/new")
        with app.app_context():
            board = treasure._load()
            assert len(board["coins"]) == 30 and len(board["traps"]) == 30
            assert len({board["treasure"], *board["coins"], *board["traps"]}) == 61


def test_a_follow_gives_energy(api, game):
    for name in ("A1", "A2", "A3", "A4", "A5"):
        chat(api, "mia", name)
    api.sim(type="follow", username="max", nickname="Max")
    assert state(api)["energy"] == pytest.approx(1 / treasure.ENERGY_MOST)


def test_a_restart_loses_nothing(api, game):
    chat(api, "mia", "A1")
    gift(api, "mia", 1)
    run(game, 9)
    treasure.forget()                                     # the app starts again
    now = state(api)
    assert now["cells"][0] == "cold" and len(now["hints"]) == 9 and now["hidden_by"] == "streamer"
    chat(api, "max", "C7")
    assert state(api)["phase"] == "found"


def test_settings_stay_inside_their_limits(api):
    stored = api.post("/api/treasure/config", {"pace": 0, "coin_fields": 99, "trap_fields": -3, "cooldown": 9999, "bomb_coins": 0, "volume": 400})["config"]
    assert (stored["pace"], stored["coin_fields"], stored["trap_fields"], stored["cooldown"], stored["bomb_coins"], stored["volume"]) == (1, 30, 0, 600, 1, 100)


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/treasure")
    assert page.status_code == 200 and "treasure_digs" in page.get_data(as_text=True)
    assert any(overlay["id"] == "treasure" for overlay in client.get("/api/overlays").get_json()["overlays"])
