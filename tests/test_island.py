"""Last Island: before every wave everybody picks an island, and the fullest one goes under."""
import random

import pytest

from tiknova import economy, island
from tiknova.core import app


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on, without drifters: only viewers play."""
    clock = Clock()
    monkeypatch.setattr(island, "clock", clock)
    monkeypatch.setattr(island, "_rng", random.Random(3))
    api.post("/api/island/config", {"enabled": True, "drifters": 0, "lobby_seconds": 20, "pick_seconds": 10, "reward": 100, "belt_likes": 40, "comeback_coins": 100})
    return clock


def state(api):
    return api.get("/api/island")["state"]


def chat(api, user, message):
    return api.sim(type="chat", username=user, nickname=user.title(), message=message)


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 4)):
            clock.now += 0.25
            island.tick()


def lined_up(api, clock, *users):
    """These viewers have joined, the line-up is over and the first pick is open."""
    for user in users:
        chat(api, user, "join")
    run(clock, 20)
    assert state(api)["phase"] == "pick"


def wave(api, clock, picks):
    """Everybody picks as told, and the wave comes: when the time is up, or sooner if every viewer has picked."""
    for user, letter in picks.items():
        chat(api, user, letter)
    for _ in range(40):
        run(clock, 0.25)
        if state(api)["phase"] != "pick":
            break
    return state(api)


def alive(api):
    return sorted(player["nickname"] for player in state(api)["players"] if player["alive"])


def test_the_islands_get_fewer_with_the_castaways():
    assert [island.islands_for(count) for count in (40, 9, 8, 4, 3, 2)] == [4, 4, 3, 3, 2, 2]


def test_switched_off_it_takes_no_word(api, game):
    api.post("/api/island/config", {"enabled": False})
    chat(api, "mia", "join")
    assert state(api)["phase"] == "idle" and state(api)["joined"] == 0


def test_the_first_castaway_opens_the_line_up_and_nobody_plays_alone(api, game):
    assert state(api)["phase"] == "idle" and state(api)["join_word"] == "join"
    chat(api, "mia", "!Join")
    now = state(api)
    assert (now["phase"], now["joined"], now["left"]) == ("lobby", 1, 20)
    chat(api, "mia", "join")                                # twice is once
    assert state(api)["joined"] == 1
    run(game, 20)
    assert state(api)["phase"] == "idle" and state(api)["joined"] == 0       # one castaway and no drifters: no game


def test_the_fullest_island_goes_under_and_nobody_sees_the_picks_before(api, game):
    lined_up(api, game, "mia", "max", "tom", "eva", "ben")
    now = state(api)
    assert (now["wave"], now["islands"], now["alive"], now["picked"]) == (1, 3, 5, 0)
    chat(api, "mia", "a")
    chat(api, "mia", "b")                                   # the first pick counts
    chat(api, "max", "D")                                   # there is no island D with five castaways
    now = state(api)
    assert now["picked"] == 1 and all(player["pick"] is None for player in now["players"]) and now["sunk"] is None and now["counts"] == []
    now = wave(api, game, {"max": "a", "tom": "a", "eva": "b", "ben": "c"})
    assert (now["phase"], now["sunk"], now["counts"]) == ("wave", 0, [3, 1, 1])
    assert sorted(now["lost"]) == ["max", "mia", "tom"] and alive(api) == ["Ben", "Eva"]
    assert {player["nickname"]: player["pick"] for player in now["players"]}["Eva"] == 1         # now everybody sees who stood where
    run(game, island.SHOW_SECONDS)
    now = state(api)
    assert (now["phase"], now["wave"], now["islands"], now["alive"]) == ("pick", 2, 2, 2)


def test_the_last_one_standing_wins_and_the_last_three_are_paid(api, game):
    lined_up(api, game, "mia", "max", "tom", "eva")
    wave(api, game, {"mia": "a", "max": "a", "tom": "b", "eva": "c"})          # mia and max go under
    run(game, island.SHOW_SECONDS)
    with app.app_context():
        island._rng = random.Random(1)                      # one against one on two islands: the sea chooses
    now = wave(api, game, {"tom": "a", "eva": "b"})
    assert now["phase"] == "wave" and len(now["lost"]) == 1
    winner = alive(api)[0]
    second = "Tom" if winner == "Eva" else "Eva"
    run(game, island.SHOW_SECONDS)
    now = state(api)
    assert now["phase"] == "podium" and now["last"]["waves"] == 2 and now["last"]["castaways"] == 4
    assert [(one["nickname"], one["coins"], one["place"]) for one in now["last"]["winners"]][:2] == [(winner, 100, 1), (second, 50, 2)]
    assert now["last"]["winners"][2]["coins"] == 25 and now["last"]["winners"][2]["nickname"] in ("Mia", "Max")
    assert now["champions"][0]["nickname"] == winner
    with app.app_context():
        assert economy.balance(winner.lower()) == 100 and economy.balance(second.lower()) == 50
    run(game, island.PAUSE_SECONDS)
    assert (state(api)["phase"], state(api)["game"], state(api)["joined"]) == ("idle", 2, 0)


def test_when_the_last_ones_go_under_together_they_share_the_win(api, game):
    lined_up(api, game, "mia", "max")
    wave(api, game, {"mia": "a", "max": "a"})
    run(game, island.SHOW_SECONDS)
    now = state(api)
    assert now["phase"] == "podium" and sorted(one["nickname"] for one in now["last"]["winners"] if one["place"] == 1) == ["Max", "Mia"]
    with app.app_context():
        assert economy.balance("mia") == 100 and economy.balance("max") == 100


def test_who_says_nothing_stays_where_they_are(api, game):
    lined_up(api, game, "mia", "max", "tom", "eva", "ben")
    wave(api, game, {"mia": "a", "max": "b", "tom": "b", "eva": "c", "ben": "c"})     # b or c goes under
    sunk = state(api)["sunk"]
    assert sunk in (1, 2) and "Mia" in alive(api)
    run(game, island.SHOW_SECONDS)
    survivors = alive(api)
    now = wave(api, game, {})                               # nobody types: mia stays on a; whose island is gone is washed onto one by chance
    assert {player["nickname"]: player["pick"] for player in now["players"]}["Mia"] == 0 and sum(now["counts"]) == len(survivors) == 3 and len(now["counts"]) == 2


def test_a_lifebelt_from_likes_or_a_gift_saves_once(api, game):
    lined_up(api, game, "mia", "max", "tom", "eva", "ben")
    api.sim(type="like", username="mia", nickname="Mia", count=39)
    assert state(api)["players"][0]["belts"] == 0
    api.sim(type="like", username="mia", nickname="Mia", count=1)
    api.sim(type="like", username="mia", nickname="Mia", count=400)           # one lifebelt a game from likes
    api.sim(type="gift", username="max", nickname="Max", gift="Rose", diamonds=1, count=1)
    belts = {player["nickname"]: player["belts"] for player in state(api)["players"]}
    assert (belts["Mia"], belts["Max"], belts["Tom"]) == (1, 1, 0)
    now = wave(api, game, {"mia": "a", "max": "a", "tom": "a", "eva": "b", "ben": "c"})
    assert now["sunk"] == 0 and now["lost"] == ["tom"] and sorted(now["saved"]) == ["max", "mia"]
    belts = {player["nickname"]: (player["belts"], player["alive"], player["island"]) for player in now["players"]}
    assert belts["Mia"][:2] == (0, True) and belts["Mia"][2] in (1, 2) and belts["Tom"][1] is False       # the belt is used up, and it carried her to another island
    for _ in range(3):
        api.sim(type="gift", username="eva", nickname="Eva", gift="Rose", diamonds=1, count=1)
    assert {player["nickname"]: player["belts"] for player in state(api)["players"]}["Eva"] == island.BELTS_MOST


def test_a_big_gift_brings_a_viewer_back_once_and_not_in_the_final(api, game):
    lined_up(api, game, "mia", "max", "tom", "eva", "ben")
    wave(api, game, {"mia": "a", "max": "a", "tom": "b", "eva": "b", "ben": "c"})
    out = [player["username"] for player in state(api)["players"] if not player["alive"]]
    assert len(out) == 2 and state(api)["alive"] == 3
    api.sim(type="gift", username=out[0], nickname=out[0].title(), gift="Rose", diamonds=1, count=1)          # too small
    assert state(api)["alive"] == 3
    api.sim(type="gift", username=out[0], nickname=out[0].title(), gift="Galaxy", diamonds=1000, count=1)
    assert state(api)["alive"] == 4 and out[0].title() in alive(api)
    run(game, island.SHOW_SECONDS)
    survivors = [name.lower() for name in alive(api)]
    wave(api, game, {user: "a" if user in (out[0], survivors[0]) else "b" for user in survivors})
    still_out = [player["username"] for player in state(api)["players"] if not player["alive"]]
    before = state(api)["alive"]
    if out[0] in still_out:
        api.sim(type="gift", username=out[0], nickname=out[0].title(), gift="Galaxy", diamonds=1000, count=1)  # once a game
        assert state(api)["alive"] == before
    if before <= 2:
        api.sim(type="gift", username=out[1], nickname=out[1].title(), gift="Galaxy", diamonds=1000, count=1)  # two are left: no way back into the final
        assert state(api)["alive"] == before


def test_drifters_fill_a_small_game_and_win_no_coins(api, game):
    api.post("/api/island/config", {"drifters": 6})
    chat(api, "mia", "join")
    run(game, 20)
    now = state(api)
    assert now["phase"] == "pick" and now["joined"] == 6 and sum(1 for player in now["players"] if player["drifter"]) == 5
    for _ in range(12):                                     # mia never picks: she is washed out sooner or later, or wins
        run(game, 10 + island.SHOW_SECONDS)
        if state(api)["phase"] in ("podium", "idle"):
            break
    assert state(api)["phase"] in ("podium", "idle")
    with app.app_context():
        assert economy.balance("~coral") == 0 and all(not entry["username"].startswith("~") for entry in island._load()["champions"].values())


def test_the_wave_comes_early_when_every_viewer_has_picked(api, game):
    lined_up(api, game, "mia", "max", "tom")
    for user, letter in (("mia", "a"), ("max", "b"), ("tom", "b")):
        chat(api, user, letter)
    run(game, 2)
    assert state(api)["phase"] == "pick"                    # three seconds for the stream to see that everybody is in
    run(game, 1)
    assert state(api)["phase"] == "wave"


def test_the_streamer_starts_sends_the_wave_rescues_and_stops(api, game):
    assert api.post("/api/island/wave")["success"] is False and api.post("/api/island/rescue")["success"] is False and api.post("/api/island/stop")["success"] is False
    assert api.post("/api/island/start")["state"]["phase"] == "lobby"
    for user in ("mia", "max", "tom"):
        chat(api, user, "join")
    assert api.post("/api/island/start")["state"]["phase"] == "pick"          # the second press begins at once
    assert api.post("/api/island/start")["success"] is False
    chat(api, "mia", "a")
    chat(api, "max", "a")
    chat(api, "tom", "b")
    now = api.post("/api/island/wave")["state"]
    assert now["phase"] == "wave" and sorted(now["lost"]) == ["max", "mia"]
    now = api.post("/api/island/rescue")["state"]
    assert now["alive"] == 2                                # the one who went under last is back
    assert api.post("/api/island/stop")["state"]["phase"] == "idle"
    now = api.post("/api/island/reset")["state"]
    assert now["game"] == 1 and now["champions"] == []
    assert api.post("/api/island/dance")["success"] is False


def test_settings_stay_inside_their_limits_and_a_restart_loses_nothing(api, game):
    stored = api.post("/api/island/config", {"lobby_seconds": 1, "pick_seconds": 999, "drifters": 40, "join_word": " !Rein ", "reward": -3, "volume": 400})["config"]
    assert (stored["lobby_seconds"], stored["pick_seconds"], stored["drifters"], stored["join_word"], stored["reward"], stored["volume"]) == (5, 120, 8, "rein", 0, 100)
    api.post("/api/island/config", {"drifters": 0, "lobby_seconds": 20, "pick_seconds": 10, "join_word": "join"})
    lined_up(api, game, "mia", "max", "tom")
    chat(api, "mia", "b")
    with app.app_context():
        island._save()
    island.forget()                                         # the app starts again
    now = state(api)
    assert (now["phase"], now["alive"], now["picked"]) == ("pick", 3, 1)


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/island")
    assert page.status_code == 200 and "island_updated" in page.get_data(as_text=True)
    assert any(overlay["id"] == "island" for overlay in client.get("/api/overlays").get_json()["overlays"])
