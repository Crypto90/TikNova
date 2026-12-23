"""Gate Guard: viewers man a wall with five lanes while waves of creatures march on the gate."""
import random

import pytest

from tiknova import economy, guard
from tiknova.core import app


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    clock = Clock()
    monkeypatch.setattr(guard, "clock", clock)
    monkeypatch.setattr(guard, "_rng", random.Random(8))
    api.post("/api/guard/config", {"enabled": True, "reward": 10, "hero_coins": 100})
    return clock


def state(api):
    return api.get("/api/guard")["state"]


def post_on(api, user, lane):
    return api.sim(type="chat", username=user, nickname=user.title(), message=str(lane))


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 4)):
            clock.now += 0.25
            guard.tick()


def test_switched_off_it_takes_no_defender(api, game):
    api.post("/api/guard/config", {"enabled": False})
    post_on(api, "mia", 3)
    assert state(api)["phase"] == "idle" and state(api)["defenders"] == 0


def test_the_first_defender_wakes_the_wall_and_a_viewer_can_change_lanes(api, game):
    assert state(api)["phase"] == "idle"
    post_on(api, "mia", 3)
    post_on(api, "max", "hello")                            # no lane
    post_on(api, "max", 7)                                  # no lane either
    now = state(api)
    assert (now["phase"], now["defenders"], now["gate"], now["wall"][2]["count"]) == ("rest", 1, 100, 1)
    post_on(api, "mia", 5)
    now = state(api)
    assert now["wall"][2]["count"] == 0 and now["wall"][4]["defenders"][0]["nickname"] == "Mia" and now["defenders"] == 1
    run(game, 4)
    now = state(api)
    assert now["phase"] == "wave" and now["wave"] == 1 and now["coming"] + len(now["creatures"]) == 8


def test_creatures_walk_to_the_gate_and_damage_it(api, game):
    post_on(api, "mia", 1)
    run(game, 4)
    with app.app_context():
        guard._load().update(creatures=[{"id": 900, "kind": "ogre", "lane": 3, "at": 0.5, "hp": 50, "most": 50}], to_spawn=[])
    run(game, guard.KINDS["ogre"]["walk"] / 2 - 1)
    now = state(api)
    assert now["gate"] == 100 and 0 < now["creatures"][0]["at"] < 0.06       # nearly there; mia stands on another lane
    run(game, 1.5)
    now = state(api)
    assert now["gate"] == 100 - guard.KINDS["ogre"]["bite"] and now["creatures"] == [] and now["phase"] == "rest"       # the wave is over when nothing is left


def test_a_defender_shoots_by_itself_and_likes_are_shots_more(api, game):
    post_on(api, "mia", 2)
    post_on(api, "max", 4)
    run(game, 4)
    with app.app_context():
        guard._load().update(creatures=[{"id": 900, "kind": "ogre", "lane": 1, "at": 0.95, "hp": 30, "most": 30}, {"id": 901, "kind": "ogre", "lane": 1, "at": 0.6, "hp": 30, "most": 30}], to_spawn=[])
    run(game, guard.FIRE_SECONDS * 2)
    hp = {one["id"]: one["hp"] for one in state(api)["creatures"]}
    assert hp[901] in (27, 28) and hp[900] == 30            # a shot every few seconds, at the one that is closest to the gate
    api.sim(type="like", username="mia", nickname="Mia", count=5)
    api.sim(type="like", username="eva", nickname="Eva", count=50)           # eva has no defender: her likes shoot nothing
    run(game, 1)
    assert {one["id"]: one["hp"] for one in state(api)["creatures"]}[901] <= hp[901] - 5
    api.sim(type="like", username="mia", nickname="Mia", count=500)          # shots do not pile up without end
    with app.app_context():
        assert guard._load()["defenders"]["mia"]["shots"] == guard.LIKE_SHOTS_MOST
    assert state(api)["best"][0]["nickname"] == "Mia" and state(api)["best"][0]["hits"] >= 7


def test_a_beaten_wave_pays_the_defenders_who_hit_and_the_next_one_follows(api, game):
    post_on(api, "mia", 2)
    post_on(api, "max", 4)
    run(game, 4)
    with app.app_context():
        guard._load().update(creatures=[{"id": 900, "kind": "imp", "lane": 1, "at": 0.9, "hp": 1, "most": 1}], to_spawn=[])
    run(game, guard.FIRE_SECONDS + 0.5)
    now = state(api)
    assert now["phase"] == "rest" and now["kills"] == 1 and now["left"] > 0
    with app.app_context():
        assert (economy.balance("mia"), economy.balance("max")) == (10, 0)       # max stood on an empty lane
    run(game, guard.REST_SECONDS)
    assert state(api)["phase"] == "wave" and state(api)["wave"] == 2


def test_the_waves_grow_with_what_the_wall_shoots(api, game):
    quiet = {"wave": 4, "power": 0.0, "defenders": {"a": {}, "b": {}}}
    loud = {"wave": 3, "power": 4000.0, "defenders": {"a": {}, "b": {}}}
    strength = lambda game_: sum(one["hp"] for one in guard._muster(game_))  # noqa: E731
    assert 43 <= strength(quiet) <= 53                      # two quiet defenders: (8 + 4 × 4) × 2
    assert 3300 <= strength(loud) <= 3700                   # a chat that shot 4,000 in twenty seconds gets nine tenths of that
    assert any(one["kind"] == "chief" for one in guard._muster({"wave": 5, "power": 0.0, "defenders": {}}))
    assert not any(one["kind"] == "chief" for one in guard._muster({"wave": 4, "power": 0.0, "defenders": {}}))


def test_a_gift_bombs_the_lane_and_a_big_gift_calls_a_hero(api, game):
    post_on(api, "mia", 2)
    run(game, 4)
    with app.app_context():
        guard._load().update(creatures=[{"id": 900, "kind": "ogre", "lane": 1, "at": 0.9, "hp": 80, "most": 80}, {"id": 901, "kind": "imp", "lane": 1, "at": 0.8, "hp": 4, "most": 4},
                                        {"id": 902, "kind": "ogre", "lane": 3, "at": 0.9, "hp": 80, "most": 80}], to_spawn=[])
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=1)
    hp = {one["id"]: one["hp"] for one in state(api)["creatures"]}
    assert hp == {900: 80 - guard.BOMB, 902: 80}            # the imp is gone, the other lane is untouched
    api.sim(type="gift", username="mia", nickname="Mia", gift="Galaxy", diamonds=1000, count=1)
    assert state(api)["heroes"] == [1]
    run(game, 3)
    assert {one["id"]: one["hp"] for one in state(api)["creatures"]}.get(900, 0) <= 80 - guard.BOMB - 3 * 4 * guard.HERO_HIT + 2
    run(game, guard.HERO_SECONDS)
    assert state(api)["heroes"] == []


def test_the_gate_falls_and_the_waves_held_are_the_record(api, game):
    post_on(api, "mia", 1)
    run(game, 4)
    with app.app_context():
        guard._load().update(wave=4, gate=10, creatures=[{"id": 900, "kind": "ogre", "lane": 4, "at": 0.01, "hp": 99, "most": 99}], to_spawn=[])
    run(game, 1)
    now = state(api)
    assert now["phase"] == "over" and now["gate"] == 0 and now["last"]["held"] == 3 and now["last"]["record"] is True and now["record"] == 3
    post_on(api, "mia", 2)                                  # no new game while the fallen gate is shown
    assert state(api)["phase"] == "over"
    run(game, guard.PAUSE_SECONDS)
    now = state(api)
    assert (now["phase"], now["game"], now["defenders"], now["gate"], now["record"]) == ("rest", 2, 1, 100, 3)      # mia is still there: the next game starts by itself


def test_the_streamer_calls_a_wave_and_repairs_the_gate(api, game):
    assert api.post("/api/guard/repair")["success"] is False
    post_on(api, "mia", 1)
    assert api.post("/api/guard/wave")["state"]["phase"] == "wave"            # no waiting for the rest to end
    assert api.post("/api/guard/wave")["success"] is False
    with app.app_context():
        guard._load()["gate"] = 40
    assert api.post("/api/guard/repair")["state"]["gate"] == 65
    with app.app_context():
        guard._load()["gate"] = 95
    assert api.post("/api/guard/repair")["state"]["gate"] == 100
    now = api.post("/api/guard/reset")["state"]
    assert (now["phase"], now["game"], now["record"]) == ("idle", 1, 0)
    assert api.post("/api/guard/dance")["success"] is False


def test_the_page_is_told_where_everything_is(api, game, monkeypatch):
    told = []
    monkeypatch.setattr(guard, "emit", lambda event, payload=None, **_more: told.append((event, payload)))
    post_on(api, "mia", 1)
    run(game, 4 + 3)
    moves = [payload for event, payload in told if event == "guard_moves"]
    assert len(moves) >= 4 and all(len(row) == 6 for move in moves for row in move["creatures"]) and len(moves[-1]["shots"]) == 5
    seen = [row for move in moves for row in move["creatures"]]
    assert seen and all(row[4] in guard.KINDS for row in seen)


def test_a_restart_loses_nothing(api, game):
    post_on(api, "mia", 3)
    run(game, 6)
    before = state(api)
    with app.app_context():
        guard._save()
    guard.forget()
    now = state(api)
    assert (now["phase"], now["wave"], now["defenders"], len(now["creatures"]) + now["coming"]) == (before["phase"], before["wave"], 1, len(before["creatures"]) + before["coming"])


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/guard")
    assert page.status_code == 200 and "guard_moves" in page.get_data(as_text=True)
    assert any(overlay["id"] == "guard" for overlay in client.get("/api/overlays").get_json()["overlays"])
