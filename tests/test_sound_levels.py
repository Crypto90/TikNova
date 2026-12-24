"""Game sounds and game music: two switches and two volumes in every full-page game and every 3D game."""
import os
import re

import pytest

from tiknova import arcade
from tiknova.core import app, cfg_get, cfg_set

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAMES = sorted(arcade._GAMES)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as handle:
        return handle.read()


@pytest.mark.parametrize("game", GAMES)
def test_music_and_sounds_do_not_touch_each_other(api, game):
    assert api.get(f"/api/{game}")["state"]["sound"] == {"on": True, "volume": 70, "music": True, "music_volume": 70}
    silent = api.post(f"/api/{game}/config", {"ambience": False})["state"]["sound"]      # music of their own on the stream
    assert silent == {"on": True, "volume": 70, "music": False, "music_volume": 70}
    softer = api.post(f"/api/{game}/config", {"ambience": True, "music_volume": 25})
    assert softer["state"]["sound"] == {"on": True, "volume": 70, "music": True, "music_volume": 25} and softer["config"]["music_volume"] == 25
    assert api.post(f"/api/{game}/config", {"sound": False, "volume": 90})["state"]["sound"] == {"on": False, "volume": 90, "music": True, "music_volume": 25}


@pytest.mark.parametrize("stored, heard", [
    ({"volume": 30}, {"on": True, "volume": 30, "music": True, "music_volume": 21}),                       # as loud as before, both of them: 21 of the music is what 30 was up to version 2.3.1
    ({"sound": False}, {"on": False, "volume": 70, "music": False, "music_volume": 70}),                   # a silent game stays silent
    ({"ambience": False, "volume": 55}, {"on": True, "volume": 55, "music": False, "music_volume": 38}),
    ({"enabled": False}, {"on": True, "volume": 70, "music": True, "music_volume": 70}),
])
def test_what_was_stored_before_the_split_sounds_the_same(api, stored, heard):
    with app.app_context():
        cfg_set("clash", dict(stored))
    assert api.get("/api/clash")["state"]["sound"] == heard
    api.post("/api/clash/config", {"volume": 80})                                                          # and from then on they go separate ways
    assert api.get("/api/clash")["state"]["sound"] == {**heard, "volume": 80}
    with app.app_context():
        assert all(cfg_get("clash")[key] == value for key, value in stored.items() if key == "enabled")


def test_every_game_page_listens_to_both():
    for name in sorted(os.listdir(os.path.join(ROOT, "templates", "overlays"))):
        page = read("templates", "overlays", name)
        assert "sound.ambience" not in page, name
        if re.search(r"SFX\.(mood|bed)\(", page):
            assert "SFX.hear(next.sound, audible)" in page, name
    assert read("templates", "dashboard", "arcade.html").count('sound.levels("arcade"') == 1 and read("templates", "dashboard", "worlds.html").count('sound.levels("worlds"') == 1      # in the macro that every game's panel is made of


@pytest.mark.parametrize("game", GAMES)
@pytest.mark.parametrize("before, now", [(100, 70), (50, 35), (0, 0), (70, 70)])
def test_the_music_became_louder_and_a_chosen_volume_stays_as_loud(api, game, before, now):
    """70 is what 100 was up to version 2.3.1. Who had left it at 70 hears it louder; it is turned over once, not with every look."""
    with app.app_context():
        cfg_set(game, {"volume": 70, "ambience": True, "music_volume": before, "autopilot": False})
    assert [api.get(f"/api/{game}")["state"]["sound"]["music_volume"] for _ in range(3)] == [now] * 3
    answer = api.post(f"/api/{game}/config", {"music_volume": 100})
    assert answer["state"]["sound"]["music_volume"] == 100 and "music_scale" not in answer["config"]
    assert api.get(f"/api/{game}")["state"]["sound"]["music_volume"] == 100


def test_a_profile_brings_the_volume_back_as_it_was(api):
    """The mark that says that a volume was turned over belongs to it: without it every profile that is loaded made the music quieter."""
    api.post("/api/home/config", {"music_volume": 100})
    api.post("/api/titan/config", {"music_volume": 50})
    for _ in range(3):
        api.post("/api/profiles", {"name": "Evening", "replace": True})
        assert api.post("/api/profiles/load", {"name": "Evening"})["success"]
        assert [api.get(f"/api/{game}")["state"]["sound"]["music_volume"] for game in ("home", "titan", "lamp")] == [100, 50, 70]
    with app.app_context():                                                                                # a profile of version 2.3.1 has no mark: turned over once
        stored = cfg_get("profiles")
        del stored["Evening"]["settings"]["home"]["music_scale"]
        cfg_set("profiles", stored)
    api.post("/api/profiles/load", {"name": "Evening"})
    assert [api.get("/api/home")["state"]["sound"]["music_volume"] for _ in range(2)] == [70, 70] and api.get("/api/titan")["state"]["sound"]["music_volume"] == 50


def test_after_an_update_all_games_are_turned_over_at_the_start_and_not_with_the_first_gift(api, monkeypatch):
    """Nineteen games wrote their settings one after the other while the first gift waited for its alert."""
    with app.app_context():
        cfg_set("clash", {"volume": 40, "sound": False})                       # as version 2.2.6 stored it
        cfg_set("home", {"music_volume": 100, "ambience": True})               # and 2.3.1
        arcade.prepare()
        assert {key: cfg_get("clash")[key] for key in ("volume", "sound", "ambience", "music_volume")} == {"volume": 40, "sound": False, "ambience": False, "music_volume": 28}
        assert cfg_get("home")["music_volume"] == 70 and all(cfg_get(key)["music_scale"] == arcade.MUSIC_SCALE for key in arcade._GAMES)
        monkeypatch.setattr(arcade, "cfg_update", lambda *_: pytest.fail("a look at the settings wrote them again"))
        arcade.prepare()
    api.sim(type="gift", username="luna", gift="Rose", count=1, diamonds=1)
    assert api.get("/api/home")["state"]["sound"]["music_volume"] == 70
