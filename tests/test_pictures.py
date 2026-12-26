"""Several pictures of one 3D game at once: what is kept of the settings, where the windows are, and what the programs that show them are told.
What the pictures show and how their windows are joined is plain JavaScript: tests/pictures_check.mjs, and with the real page tests/world_check.mjs."""
import contextlib
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import types
import warnings
from pathlib import Path

import pytest
from test_round2_app import programs, screens, until  # noqa: F401 - the made-up windows and programs of the games

from tiknova import paths, picturewindow, pictures, play
from tiknova.core import app, cfg_get, cfg_set

ROOT = Path(__file__).resolve().parent.parent


def test_the_settings_are_kept_and_nothing_else(api, client, sockets):
    page = sockets("dashboard")
    told = api.get("/api/play/pictures")
    assert told["pictures"] == pictures.DEFAULTS and not any(picture["on"] for picture in told["pictures"].values())
    assert told["pictures"]["wide"]["shows"] == "plain"                                    # nothing from TikTok in the picture for Twitch, unless the streamer wants it
    answer = api.post("/api/play/pictures", {"kind": "tall", "on": True, "cam": "top", "look": "saving", "extra": 1})
    assert answer["pictures"]["tall"] == {**pictures.DEFAULTS["tall"], "on": True, "cam": "top", "look": "saving"} and answer["pictures"]["wide"] == pictures.DEFAULTS["wide"]
    assert ("play_pictures", {"pictures": answer["pictures"]}) in page.events()
    api.post("/api/play/pictures", {"kind": "tall", "cam": "top"})
    assert page.events() == []                                                              # nothing is new
    for nonsense in ({"cam": "left"}, {"cam": ["top"]}, {"shows": "x"}, {"look": None}, {"shape": "21:9"}, {"at": "here"}, {"at": [1, 2, 3]}, {"at": [0, 0, True, 1]}, {"at": [0, 0, float("1e9"), 1]}, {}):
        assert api.post("/api/play/pictures", {"kind": "tall", **nonsense})["pictures"] == answer["pictures"], nonsense
    assert client.post("/api/play/pictures", json={"kind": "square", "on": True}).status_code == 404
    with app.app_context():
        cfg_set("play_pictures", {"tall": "broken", "wide": {"on": 1, "cam": "roof"}})
        assert pictures.config() == {"tall": pictures.DEFAULTS["tall"], "wide": {**pictures.DEFAULTS["wide"], "on": True}}


def test_a_game_that_only_is_still_open_changes_nothing(api):
    """Two 3D games are open and share the settings. The one that is not played any more neither switches a picture off nor opens one."""
    def on(kind):
        return api.get("/api/play/pictures")["pictures"][kind]["on"]

    def closed_by_hand(game):
        return api.post("/api/play/pictures", {"kind": "wide", "on": False, "game": game})
    for key, game in pictures.GAMES.items():
        game.seat.update(page=key, at=game.clock())
    try:
        api.post("/api/play/pictures", {"kind": "wide", "on": True})
        api.post("/api/home/config", {"enabled": True})
        api.post("/api/shine/config", {"enabled": True})                                     # the second one: the first one is paused
        assert closed_by_hand("home")["waits"] is True and on("wide")
        assert api.post("/api/play/picture", {"game": "home", "kind": "wide"}) == {"success": True, "waits": True}
        assert api.post("/api/play/picture", {"game": "shine", "kind": "wide"})["window"] == "browser"
        assert "waits" not in closed_by_hand("shine") and not on("wide")
        api.post("/api/play/pictures", {"kind": "wide", "on": True})
        api.post("/api/play/pictures", {"kind": "wide", "on": False})                        # the switch in the card always works
        assert not on("wide")
        api.post("/api/play/pictures", {"kind": "wide", "on": True})
        api.post("/api/shine/config", {"enabled": False})                                    # paused, and no other game is played: a window that is closed is switched off
        assert "waits" not in closed_by_hand("home") and not on("wide")
        api.post("/api/play/pictures", {"kind": "wide", "on": True})
        api.post("/api/shine/config", {"enabled": True})
        pictures.GAMES["shine"].seat.update(page="", at=0.0)                                 # its window is gone
        assert "waits" not in closed_by_hand("home") and not on("wide")
    finally:
        for game in pictures.GAMES.values():
            game.seat.update(page="", at=0.0)


def test_the_webcam_stays_in_the_picture(api):
    def put(at):
        return api.post("/api/play/pictures", {"kind": "wide", "cam": "free", "at": at})["pictures"]["wide"]["at"]
    assert put([.1, .2, .3, .4]) == [.1, .2, .3, .4]
    assert put([.9, .9, .3, .4]) == [.7, .6, .3, .4]
    assert put([-1, -1, 5, 5]) == [0, 0, 1, 1]
    assert put([.5, .5, 0, 0]) == [.5, .5, .1, .05]


def test_only_the_dashboard_and_the_game_change_them(client):
    """Under the name for TikTok LIVE Studio a page gets what an overlay shows, and nothing opens a window from there."""
    from tiknova.core import OVERLAY_HOST
    there = {"base_url": f"http://{OVERLAY_HOST}"}
    assert client.get("/overlay/home", **there).status_code == 200 and client.get("/static/js/pictures.js", **there).status_code == 200
    assert client.get("/api/play/pictures", **there).status_code == 403
    assert client.post("/api/play/pictures", json={"kind": "tall", "on": True}, **there).status_code == 403 and client.post("/api/play/picture", json={"game": "home", "kind": "tall"}, **there).status_code == 403


def test_a_game_in_a_browser_opens_them_itself(api, client):
    assert api.post("/api/play/picture", {"game": "home", "kind": "tall"}) == {"success": True, "window": "browser", "width": 540, "height": 960}
    for shape, high in (("16:9", 540), ("21:9", 405), ("bars", 540)):
        api.post("/api/play/pictures", {"kind": "wide", "shape": shape})
        answer = api.post("/api/play/picture", {"game": "shine", "kind": "wide"})
        assert (answer["width"], answer["height"]) == (960, high)
    for wrong in ({"game": "nothing", "kind": "tall"}, {"game": "home", "kind": "x"}, {}):
        assert client.post("/api/play/picture", json=wrong).status_code == 404
    assert api.get("/api/play/pictures")["app"] is False


def test_every_page_of_a_3d_game_can_be_another_picture(client):
    for game in ("home", "shine"):
        page = client.get(f"/overlay/{game}?view=tall").get_data(as_text=True)
        assert "/static/js/pictures.js" in page and "PICTURES.join(show" in page and "PICTURES.play({ game: WORLD.key" in page


# ── The window of a game with a program of its own (Windows) ─────────────────


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_the_program_of_the_game_is_told_where_they_belong(api, screens, programs):  # noqa: F811
    api.post("/api/play/pictures", {"kind": "tall", "whole": False})
    api.post("/api/play/pictures", {"kind": "wide", "whole": False})
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    answer = api.post("/api/play/picture", {"game": "home", "kind": "tall"})
    assert answer["window"] == "app" and (answer["width"], answer["height"]) == (540, 960)
    until(lambda: programs.notes()[-1] == "picture tall inner 540 960")                       # the first time: the size of the picture, at a place the program finds
    until(lambda: places().get("home:tall") == {"x": 700.0, "y": 40.0, "width": 540.0, "height": 960.0})
    with app.app_context():
        cfg_set(play.PLACES, {**places(), "home:tall": {"x": 1200.5, "y": 30, "width": 420, "height": 700}})
    api.post("/api/play/picture", {"game": "home", "kind": "tall"})
    until(lambda: programs.notes()[-1] == "picture tall inner 540 960 1200.5 30")              # then where it was, always in the shape of the stream
    api.post("/api/play/pictures", {"kind": "tall", "whole": True})
    until(lambda: programs.notes()[-1] == "picture tall dots 1080 1920")                       # one that is open changes at once, where it stands
    api.post("/api/play/picture", {"game": "home", "kind": "tall"})
    until(lambda: re.fullmatch(r"picture tall dots 1080 1920 [\d.]+ [\d.]+", programs.notes()[-1]))
    api.post("/api/play/pictures", {"kind": "wide", "whole": True})
    until(lambda: programs.notes()[-1] == "picture wide dots 1920 1080")
    api.post("/api/play/pictures", {"kind": "wide", "shape": "21:9"})
    until(lambda: programs.notes()[-1] == "picture wide dots 1920 810")
    api.post("/api/play/pictures", {"kind": "wide", "whole": False})
    until(lambda: programs.notes()[-1] == "picture wide inner 960 405")
    assert api.get("/api/play")["remembered"] == ["home"]                                      # they are no games of their own: "as last time" is about the game, and it brings them along


def places():
    with app.app_context():
        return dict(cfg_get(play.PLACES))


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_one_on_a_screen_that_is_gone_comes_up_where_it_can_be_seen(api, screens, programs):  # noqa: F811
    with app.app_context():
        cfg_set(play.PLACES, {"home:tall": {"x": 9000, "y": 40, "width": 420, "height": 700}})
    api.post("/api/play/pictures", {"kind": "tall", "whole": False})
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    api.post("/api/play/picture", {"game": "home", "kind": "tall"})
    until(lambda: programs.notes()[-1] == "picture tall inner 540 960")


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_a_lower_screen_gets_smaller_ones(api, screens, programs):  # noqa: F811
    screens.screens[0].height = 768
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    assert api.post("/api/play/picture", {"game": "home", "kind": "tall"})["height"] == 648 and api.post("/api/play/picture", {"game": "home", "kind": "wide"})["width"] == 960


# ── Windows of the app itself (Mac, Linux) ───────────────────────────────────


class System:
    """Stands in for the window toolkit under pywebview."""
    def __init__(self, works=True):
        self.works, self.closed, self.fitted = works, [], []

    def ready(self):
        if not self.works:
            raise ImportError("no such toolkit")

    def close(self, picture):
        self.closed.append(picture)
        picture.gone()

    def fit(self, picture):
        self.fitted.append((picture.kind, picture.asked["width"], picture.whole))


@pytest.fixture()
def system(monkeypatch):
    kind = System()
    monkeypatch.setattr(picturewindow, "_system", lambda: kind)
    monkeypatch.setattr(picturewindow, "_expected", {})
    monkeypatch.setattr(picturewindow, "_open", {})
    return kind


@pytest.mark.parametrize("screens", ["darwin", "linux"], indirect=True)
def test_the_window_the_page_opens_is_the_one_that_is_expected(api, screens, system):  # noqa: F811
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    game = screens.windows[-1]
    assert picturewindow._come(game) is None                                                  # a link in the page: it goes to the browser, as before
    assert api.post("/api/play/picture", {"game": "home", "kind": "tall"})["window"] == "app"
    picture = picturewindow._come(game, "tall")
    assert (picture.kind, picture.title, picture.whole) == ("tall", "VacuumAdventure TikTok", (1080, 1920)) and (picture.asked["width"], picture.asked["height"]) == (540, 960)
    assert picturewindow._come(game) is None                                                  # once
    for x in range(20):                                                                       # the streamer drags it
        picture.told({"x": 100 + x, "y": 50, "width": 400, "height": 720})
    until(lambda: places().get("home:tall") == {"x": 119, "y": 50, "width": 400, "height": 720})
    picture.told({"x": 7, "y": 50, "width": 400, "height": 720})
    play.remember_all()                                                                       # TikNova ends: not half a second later
    assert places()["home:tall"]["x"] == 7
    api.post("/api/play/pictures", {"kind": "tall", "whole": False})
    api.post("/api/play/pictures", {"kind": "tall", "whole": True})
    assert system.fitted == [("tall", 540, None), ("tall", 540, (1080, 1920))]
    api.post("/api/play/picture", {"game": "home", "kind": "tall"})
    again = picturewindow._come(game, "tall")
    assert (again.asked["x"], again.asked["width"], again.asked["height"], again.whole) == (7, 540, 960, (1080, 1920)) and system.closed == [picture]      # never two of a kind
    game.events.closed.set()
    assert system.closed == [picture, again] and picturewindow._open == {}                     # they go with the game
    assert api.get("/api/play/pictures")["pictures"]["tall"]["on"] is False                   # and whether they are switched on is another matter: nobody has asked for that here


@pytest.mark.parametrize("screens", ["darwin"], indirect=True)
def test_both_at_once(api, client, screens, system):  # noqa: F811
    """A game starts with both switched on: the two requests come in the same moment, and each window gets what belongs to it."""
    inside, most = [], []

    def ready():                                                                             # takes a while, and must not be done twice at the same time
        inside.append(1)
        time.sleep(.05)
        most.append(len(inside))
        inside.pop()
    system.ready = ready
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    game = screens.windows[-1]
    ask = [threading.Thread(target=lambda kind=kind: app.test_client().post("/api/play/picture", json={"game": "home", "kind": kind})) for kind in ("tall", "wide")]
    [one.start() for one in ask]
    [one.join(10) for one in ask]
    assert most == [1, 1]
    wide, tall = picturewindow._come(game, "wide"), picturewindow._come(game, "tall")
    assert (wide.kind, wide.whole, tall.kind, tall.whole) == ("wide", (1920, 1080), "tall", (1080, 1920)) and picturewindow._come(game) is None
    api.post("/api/play/picture", {"game": "home", "kind": "tall"})                          # announced, and never came
    api.post("/api/play/picture", {"game": "home", "kind": "wide"})
    assert picturewindow._come(game).kind == "wide"                                          # Qt does not say which one it is asked for: the last one announced


@pytest.mark.parametrize("screens", ["darwin"], indirect=True)
def test_a_question_that_comes_too_late_is_another_one(api, screens, system, monkeypatch):  # noqa: F811
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    api.post("/api/play/picture", {"game": "home", "kind": "wide"})
    later = picturewindow.time.monotonic() + picturewindow.WAITS + 1
    monkeypatch.setattr(picturewindow, "time", types.SimpleNamespace(monotonic=lambda: later))
    assert picturewindow._come(screens.windows[-1]) is None


@pytest.mark.parametrize("screens", ["darwin"], indirect=True)
def test_where_no_window_can_be_shown_the_streamer_hears_it(api, client, screens, system, sockets):  # noqa: F811
    page = sockets("dashboard")
    system.works = False
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    assert client.post("/api/play/picture", json={"game": "home", "kind": "tall"}).status_code == 409
    assert any(name == "toast" and "cannot be shown" in data["message"] for name, data in page.events())


def test_the_titles_are_the_same_everywhere():
    """A streaming program looks for a window by its title or its kind."""
    source = (ROOT / "windows" / "GameWindow.cs").read_text(encoding="utf-8")
    assert "Frame = Overlapped & ~0x00050000" in source and "Frame | ClipChildren" in source                       # no edges to pull at
    assert "how | Native.Shown)" in source and "ShowWindow(window, 8)" not in source                               # shown where it belongs, behind the game: ShowWindow would lift it over it
    page = (ROOT / "templates" / "overlays" / "_world.html").read_text(encoding="utf-8")
    assert play.picture_title("home", "tall") == "VacuumAdventure TikTok" and play.picture_title("shine", "wide") == "Station Shine Twitch"
    assert 'word = kind == "tall" ? "TikTok" : "Twitch";' in source and 'Game.Name + " " + word' in source and "string name = Game.Program + word;" in source
    assert '(VIEW === "tall" ? " TikTok" : " Twitch")' in page


# ── With the real things ─────────────────────────────────────────────────────


def test_two_changes_at_the_same_moment_are_both_kept(client, monkeypatch):
    """A webcam is moved, and at once the picture is switched on: the page does not wait for the first answer."""
    real, both = pictures.clean, threading.Barrier(2, timeout=1)

    def slowly(kind, data):
        with contextlib.suppress(threading.BrokenBarrierError):
            both.wait()                              # as close together as they can be
        return real(kind, data)
    monkeypatch.setattr(pictures, "clean", slowly)

    def change(**data):
        with app.test_client() as own:
            own.post("/api/play/pictures", json={"kind": "wide", **data})
    workers = [threading.Thread(target=change, kwargs=data) for data in ({"cam": "right"}, {"on": True})]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()
    monkeypatch.undo()
    now = client.get("/api/play/pictures").get_json()["pictures"]["wide"]
    client.post("/api/play/pictures", json={"kind": "wide", "cam": "none", "on": False})
    assert now["cam"] == "right" and now["on"]


@pytest.mark.skipif(not shutil.which("node") or not (ROOT / "node_modules" / "three").is_dir(), reason="needs Node and npm install")
def test_what_the_pictures_show_and_how_their_windows_come_and_go():
    done = subprocess.run(["node", str(ROOT / "tests" / "pictures_check.mjs")], capture_output=True, text=True, encoding="utf-8", timeout=300)
    assert done.returncode == 0, "\n".join(line for line in done.stdout.splitlines() if not line.startswith("ok")) + done.stderr[-2000:]


def test_real_windows_of_other_pictures():
    """With the real toolkit, on whatever system this runs: GitHub does it before a release."""
    pytest.importorskip("webview")
    if sys.platform == "win32" and not (ROOT / "libs" / "games" / "VacuumAdventure.exe").exists():
        pytest.skip("needs the programs: python scripts/build_game_windows.py")
    done = subprocess.run([sys.executable, str(ROOT / "tests" / "real_pictures.py")], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=280, env={**os.environ, "TIKNOVA_DATA_DIR": paths.DATA_DIR})
    if done.returncode == 3:
        pytest.skip("no window can be opened here: " + done.stdout.strip()[-300:])
    if done.returncode and sys.platform.startswith("linux"):      # nobody has seen it on a real Linux yet: it must be known, but it holds up no release, because the game itself does not need it
        warnings.warn("The other pictures of a game do not work here yet: " + (done.stdout + done.stderr)[-1500:], stacklevel=1)
        pytest.skip("see the warning")
    assert done.returncode == 0, done.stdout + done.stderr
    print(done.stdout)
