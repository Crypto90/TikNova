"""VacuumAdventure: what is its own. What the server does for every 3D game is tested in test_shine.py."""
import json
import re
from pathlib import Path

import pytest

from tiknova import home, levels, levels_info, play

ROOT = Path(__file__).resolve().parent.parent
GAME = home.game


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has every level, has switched the game on and opened it: the window "one" has the seat."""
    monkeypatch.setattr(GAME, "playable", lambda: home.DECKS)
    api.post("/api/home/config", {"enabled": True, "coins": 40})
    api.post("/api/home/reset")
    assert api.post("/api/home/seat", {"page": "one"})["granted"]


def effects(page):
    return [data for name, data in page.events() if name == "home_event"]


def gift(api, user, name, coins=1, count=1):
    return api.sim(type="gift", username=user, nickname=user.title(), gift=name, diamonds=coins, count=count)


def read(*parts):
    return ROOT.joinpath(*parts).read_text(encoding="utf-8")


def scripts():
    """All scripts of the game that are here: the app's own, and on the owner's computer those of the levels that are sold."""
    return "".join(path.read_text(encoding="utf-8") for folder in (ROOT / "static" / "js" / "games", levels.WORKSHOP / "js") if folder.is_dir() for path in sorted(folder.glob("home*.js")))


def test_every_gift_does_what_the_list_says(api, sockets):
    page = sockets("overlay")
    api.post("/api/home/config", {"escalate": False})
    for effect in home.HELP + home.TROUBLE:
        gift(api, "mia", home.GIFTS[effect])
        assert [e["effect"] for e in effects(page)] == [effect]
    gift(api, "mia", home.GIFTS["helper"], count=99)
    assert effects(page)[0]["times"] == home.MOST["helper"]
    gift(api, "max", "Paper Crane", coins=30)                              # a gift that is not in the list helps by its worth
    gift(api, "max", "Corgi", coins=600)
    assert [(e["effect"], e["times"]) for e in effects(page)] == [("crew", 1), ("crew", 2)]      # the wave costs a Galaxy


def test_the_hand_heart_works_by_tiktoks_name_and_by_the_one_a_streamer_has_set_before(api, sockets):
    """TikTok's list says "Hand Heart"; the games waited for "Hand Hearts", so this gift never did what the stream promised."""
    page = sockets("overlay")
    api.post("/api/home/config", {"escalate": False})
    for called in (home.GIFTS["pillows"], "Hand Hearts"):
        api.post("/api/home/config", {"gift_pillows": called})
        for sent in ("Hand Heart", "hand hearts"):
            gift(api, "mia", sent, coins=100)
            assert [e["effect"] for e in effects(page)] == ["pillows"]
        assert "Hand Heart" in [row["gift"] for row in api.get("/api/home")["state"]["legend"]]      # viewers look for the name TikTok shows


def test_two_big_gifts_in_a_quiet_chat_bring_the_tornado(api, sockets):
    page = sockets("overlay")
    gift(api, "max", "Paper Crane", coins=99)
    gift(api, "yuki", "Corgi", coins=299)
    assert [e["effect"] for e in effects(page)] == ["crew", "crew", "tornado"]


def test_a_tour_goes_through_all_places_and_the_streamer_can_stay_in_one(api):
    open_ = [one["deck"] for one in api.get("/api/home/places")["places"]]
    seen = []
    for _ in range(len(open_) + 1):
        seen.append(api.get("/api/home")["state"]["deck"])
        api.post("/api/home/new")
    assert seen[0] == "living" and sorted(seen[:-1]) == sorted(open_) and set(home.DECKS) <= set(open_)      # by chance, and none twice until all of them have had their turn
    api.post("/api/home/config", {"deck": "garden"})
    for _ in range(3):
        api.post("/api/home/new")
        assert api.get("/api/home")["state"]["deck"] == "garden"


def test_a_place_that_is_chosen_before_anybody_played_is_the_first_one(api):
    api.post("/api/home/config", {"enabled": True, "deck": "garden"})
    first = api.post("/api/home/seat", {"page": "one"})["state"]
    assert (first["deck"], first["round"]) == ("garden", 1)                 # not the living room first, and still round one
    api.post("/api/home/report", {"page": "one", "total": 1000, "dirt": 900, "elapsed": 12, "credits": []})
    api.post("/api/home/leave", {"page": "one"})
    api.post("/api/home/config", {"deck": "living"})
    assert api.post("/api/home/seat", {"page": "two"})["state"]["deck"] == "garden"      # a round that has begun is played to its end
    assert api.post("/api/home/new")["state"]["deck"] == "living"


def test_the_page_the_dashboard_and_the_scripts_know_the_same_places_and_effects(client):
    order = re.search(r"HOME\.ORDER = (\[[^\]]*\])", read("static", "js", "games", "home_site.js")).group(1)
    assert tuple(json.loads(order)) == home.DECKS
    page, tab, script = read("templates", "overlays", "home.html"), read("templates", "dashboard", "worlds.html"), read("static", "js", "games", "home.js")
    built, here, tunes = scripts(), home.DECKS if levels.WORKSHOP.is_dir() else levels_info.FREE, read("static", "js", "games", "home_tunes.js")
    names = dict(re.findall(r'(\w+): say\("([^"]+)"\)', re.search(r"places: \{ (.*?) \}", page).group(1)))
    for place in home.DECKS:
        assert f'("{place}", "{names[place]}", ' in tab and re.search(rf"^    {place}: ", tunes, re.M), place
    assert set(names) == set(home.DECKS) and set(re.findall(r"HOME\.PLACES\.(\w+) = function\*", built)) == set(here) | {card.stem for card in (levels.WORKSHOP / "cards").rglob("*.json")}      # a level that is newer than the app has a card instead
    for effect in home.HELP + home.TROUBLE + (GAME.peak,):
        assert re.search(rf"\b{effect}: \[say\(", page) and f'("{effect}", ' in tab and re.search(rf"\b{effect}: \"", script)
    trouble = re.search(r"const TROUBLE = (\[[^\]]*\])", script).group(1)
    assert tuple(json.loads(trouble)) == home.TROUBLE
    shown = client.get("/overlay/home").get_data(as_text=True)
    for part in re.findall(r"/static/js/games/[\w]+\.js", shown):
        assert (ROOT / part.lstrip("/")).is_file()
    assert "home_garden.js" in shown and shown.index("home_site.js") < shown.index("home_living.js") < shown.index("/home.js")


def test_what_the_places_are_furnished_with_is_there():
    """Nothing lies in the app that no place asks for, and the app stays small enough to download. What a place asks for and does
    not find, tests/home_places_check.mjs finds."""
    source, folder = scripts(), ROOT / "static" / "models" / "home"
    for path in [*(folder / "things").glob("*.glb"), *(path for path in (folder / "look").iterdir() if path.is_dir())]:
        assert re.search(rf'["/]{re.escape(path.stem)}["/]', source), path.name
    assert sum(path.stat().st_size for path in folder.rglob("*") if path.is_file()) < 20_000_000


def test_it_opens_in_a_window_like_the_other_games_the_streamer_plays(api, monkeypatch):
    opened = []
    monkeypatch.setattr(play, "_toolkit", lambda: None)
    monkeypatch.setattr(play.webbrowser, "open_new", opened.append)
    assert api.post("/api/play/open", {"game": "home", "shape": "portrait"})["window"] == "browser"
    assert opened == ["http://localhost/overlay/home"]
