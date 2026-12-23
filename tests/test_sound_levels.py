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
    ({"volume": 30}, {"on": True, "volume": 30, "music": True, "music_volume": 30}),                       # as loud as before, both of them
    ({"sound": False}, {"on": False, "volume": 70, "music": False, "music_volume": 70}),                   # a silent game stays silent
    ({"ambience": False, "volume": 55}, {"on": True, "volume": 55, "music": False, "music_volume": 55}),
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
