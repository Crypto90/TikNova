"""What the second round of audit fixes changed around the app itself: starting and closing it, updating it, its log, its local
pages, the database, and the files it is built from."""
import json
import os
import re
import stat
import subprocess
import sys
import threading
import time
import types
from pathlib import Path

import pytest

import app as launcher
from tiknova import gamewindow, hosted, install, misc, paths, play, updater
from tiknova.core import app, cfg_get, cfg_set, logger

ROOT = Path(__file__).resolve().parent.parent
posix = pytest.mark.skipif(sys.platform == "win32", reason="Windows has one program file and no shell scripts")


def read(*parts) -> str:
    return ROOT.joinpath(*parts).read_text(encoding="utf-8")


@pytest.fixture()
def log(monkeypatch):
    """What is written into the app log during a test."""
    lines = []
    monkeypatch.setattr(logger, "handle", lambda record: lines.append(record.getMessage()))
    return lines


# ── The window ───────────────────────────────────────────────────────────────

class Hook:
    def __init__(self):
        self.calls, self.done = [], False

    def __iadd__(self, call):
        self.calls.append(call)
        return self

    def set(self):
        self.done = True
        for call in self.calls:
            call()

    def is_set(self):
        return self.done


class Toolkit(types.SimpleNamespace):
    """Stands in for pywebview: opens a window and closes it again, or fails like a Linux without GTK and Qt."""
    def __init__(self, works=True):
        super().__init__(settings={}, screens=[], windows=[], closed=[], left=None, works=works, started=None, while_open=lambda: None)

    def create_window(self, _title, url, **_asked):
        window = types.SimpleNamespace(url=url, width=1000, height=700, x=10, y=10, confirm_close=False, localization={"global.quitConfirmation": "Do you really want to quit?"},
                                       events=types.SimpleNamespace(shown=Hook(), closing=Hook(), closed=Hook()))
        window.destroy = lambda: self.windows.remove(window)
        self.windows.append(window)
        return window

    def start(self, **options):
        self.started = options
        if not self.works:
            raise RuntimeError("You must have either QT or GTK with Python extensions installed")
        main = self.windows[0]
        main.events.shown.set()
        self.while_open()
        main.events.closing.set()
        self.closed.append(main)
        self.windows.remove(main)
        main.events.closed.set()
        self.left = list(self.windows)              # the real one goes on until these are closed too


@pytest.fixture(autouse=True)
def windows_of_games(monkeypatch):
    """None at the beginning, and none in a program of its own, wherever this runs: a test that wants one says so."""
    monkeypatch.setattr(play, "_windows", {})
    monkeypatch.setattr(play, "_closed", {})
    monkeypatch.setattr(gamewindow, "installed", lambda _name: None)


@pytest.fixture()
def toolkit(monkeypatch):
    def use(**options):
        fake = Toolkit(**options)
        monkeypatch.setitem(sys.modules, "webview", fake)
        return fake
    monkeypatch.setattr(launcher.time, "sleep", lambda _seconds: None)
    return use


def test_a_game_opens_in_the_browser_where_the_app_has_no_window(api, toolkit, monkeypatch):
    """The window that failed to appear at the start was taken for a real one, so the first press on "Open the game" did nothing."""
    opened = []
    monkeypatch.setattr(play.webbrowser, "open_new", opened.append)
    fake = toolkit(works=False)
    assert launcher._open_window("http://127.0.0.1/", launcher._NoSplash()) is False
    assert fake.windows == []
    fake.create_window("TikNova", "http://127.0.0.1/")                      # made, but never shown
    assert api.post("/api/play/open", {"game": "lamp"})["window"] == "browser" and len(opened) == 1
    fake.windows[0].events.shown.set()
    assert api.post("/api/play/open", {"game": "lamp"})["window"] == "app" and len(opened) == 1


def test_closing_the_window_asks_only_while_a_stream_would_notice(toolkit, sockets, monkeypatch):
    from tiknova import tiktok

    def close():
        fake = toolkit()
        assert launcher._open_window("http://127.0.0.1/", launcher._NoSplash())
        return fake.closed[0]
    sockets("dashboard"), sockets("preview")
    assert close().confirm_close is False
    overlay = sockets("alerts")
    window = close()
    assert window.confirm_close is True and window.localization["global.quitConfirmation"].startswith("Quit TikNova?\n")
    words = json.loads(read("static", "i18n", "de.json"))                   # app.py is not searched for new texts, so it uses words that are there
    assert all(text in words for text in re.findall(r'i18n\.t\("([^"]+)"\)', read("app.py")))
    overlay.disconnect()
    assert close().confirm_close is False
    monkeypatch.setitem(tiktok._status, "state", "connected")
    assert close().confirm_close is True


def test_closing_the_window_ends_a_game_in_a_window_of_its_own_too(api, toolkit):
    """The window toolkit goes on until the last window is closed. TikNova would run without a dashboard to stop it from, although it
    has just said that everything stops."""
    fake = toolkit()
    fake.while_open = lambda: api.post("/api/play/open", {"game": "lamp"})
    assert launcher._open_window("http://127.0.0.1/", launcher._NoSplash()) and fake.left == []
    assert api.get("/api/play")["remembered"] == [] and play.cfg_get(play.PLACES)["lamp"] == {"x": 10, "y": 10, "width": 1000, "height": 700}      # and it is known where the game was


class Screens(Toolkit):
    """Two screens, and windows that say like pywebview where they are and how big. The second one is lower and stands on the right."""
    def __init__(self, system):
        super().__init__()
        self.system, self.made, self.filled, self.scale = system, [], False, 1
        first, second = (0, 0, 1920, 1080), (1920, 280, 1280, 800)
        if system == "darwin":                          # counted from the lower left corner of the first one
            second = (1920, 0, 1280, 800)
        self.screens = [types.SimpleNamespace(x=x, y=y, width=w, height=h) for x, y, w, h in (first, second)]
        main = super().create_window("TikNova", "http://127.0.0.1/")
        main.events.shown.set()

    def create_window(self, title, url, width=0, height=0, x=None, y=None, **more):
        window = super().create_window(title, url)
        window.resize = lambda w, h: vars(window).update(width=w, height=h)
        window.show = lambda: None
        self.made.append({"width": width, "height": height, "x": x, "y": y})
        self.put(window, 300 if x is None else x, 200 if y is None else y, width, height)
        return window

    def put(self, window, x, y, width, height):
        vars(window).update(x=x, y=y, width=width, height=height)
        if self.system == "darwin":
            window.y = y - 40                           # counted from the screen that was in front, which need not be the first one
            frame = types.SimpleNamespace(origin=types.SimpleNamespace(x=x, y=1080 - y - height), size=types.SimpleNamespace(width=width, height=height))
            window.native = types.SimpleNamespace(frame=lambda: frame, styleMask=lambda: 15 | self.filled << 14)
        elif self.system == "linux":
            window.y = y + 30                           # below its title bar
            window.native = types.SimpleNamespace(frameGeometry=None, x=lambda: x, y=lambda: y, isFullScreen=lambda: self.filled)
        else:
            window.native = types.SimpleNamespace(_scale=self.scale, is_fullscreen=self.filled)

    def close(self, window):
        window.events.closing.set()
        self.windows.remove(window)


@pytest.fixture()
def screens(monkeypatch, request):
    from tiknova import window
    monkeypatch.setattr(sys, "platform", request.param)
    monkeypatch.setattr(window, "IS_LINUX", request.param == "linux")
    fake = Screens(request.param)
    monkeypatch.setitem(sys.modules, "webview", fake)
    return fake


every_system = pytest.mark.parametrize("screens", ["win32", "darwin", "linux"], indirect=True)


@every_system
def test_a_game_opens_where_its_window_was_and_as_big(api, screens, sockets):
    page = sockets("dashboard")
    assert api.get("/api/play")["remembered"] == []
    assert api.post("/api/play/open", {"game": "home", "shape": "last"})["window"] == "app"
    assert screens.made[-1] == {"width": 1280, "height": 720, "x": None, "y": None}      # nothing is known yet
    page.events()
    screens.put(screens.windows[-1], 2000, 340, 1000, 640)                             # dragged to the second screen
    screens.close(screens.windows[-1])
    assert ("play_windows", {"remembered": ["home"]}) in [(name, data) for name, data in page.events()] and api.get("/api/play")["remembered"] == ["home"]
    for _ in range(3):                                                                  # and it neither wanders nor grows
        api.post("/api/play/open", {"game": "home", "shape": "last"})
        assert screens.made[-1] == {"width": 1000, "height": 640, "x": 2000, "y": 340}
        screens.close(screens.windows[-1])
    api.post("/api/play/open", {"game": "home", "shape": "portrait"})
    assert screens.made[-1] == {"width": 540, "height": 960, "x": None, "y": None}
    api.post("/api/play/open", {"game": "shine", "shape": "last"})
    assert screens.made[-1]["width"] == 1280                                            # every game has its own


@every_system
def test_a_window_in_front_again_stays_as_it_is(api, screens):
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    screens.put(screens.windows[-1], 40, 50, 900, 700)
    api.post("/api/play/open", {"game": "home", "shape": "last"})
    assert len(screens.made) == 1 and (screens.windows[-1].width, screens.windows[-1].height) == (900, 700)
    assert api.post("/api/play/open", {"game": "home", "shape": "front"})["window"] == "app"             # the button of a game that is open already
    assert len(screens.made) == 1 and (screens.windows[-1].width, screens.windows[-1].height) == (900, 700)
    assert api.post("/api/play/open", {"game": "shine", "shape": "front"})["window"] == "elsewhere" and len(screens.made) == 1      # it runs in OBS: no second one is opened
    api.post("/api/play/open", {"game": "home", "shape": "portrait"})
    assert (screens.windows[-1].width, screens.windows[-1].height) == (540, 960)


@every_system
def test_a_window_closed_a_moment_ago_comes_back_as_it_was(api, screens, monkeypatch):
    """For some seconds the game still counts as open, so the dashboard only asks for its window to come to the front."""
    now = [100.0]
    monkeypatch.setattr(play, "time", types.SimpleNamespace(monotonic=lambda: now[0]))
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    screens.put(screens.windows[-1], 40, 50, 900, 700)
    screens.close(screens.windows[-1])
    now[0] += 5
    assert api.post("/api/play/open", {"game": "home", "shape": "front"})["window"] == "app"
    assert len(screens.made) == 2 and screens.made[-1] == {"width": 900, "height": 700, "x": 40, "y": 50}
    screens.close(screens.windows[-1])
    now[0] += play.JUST_CLOSED
    assert api.post("/api/play/open", {"game": "home", "shape": "front"})["window"] == "elsewhere" and len(screens.made) == 2      # by now it is another window that plays: in OBS or in a browser
    assert play.JUST_CLOSED > hosted.Played.SEAT_SECONDS


@every_system
@pytest.mark.parametrize("filled", [(0, 0, 1920, 1080), (0, 32, 1920, 1048), (-32000, -32000, 160, 28)])           # the second one is a MacBook with a camera in its screen
def test_a_window_that_fills_the_screen_or_is_minimised_keeps_its_last_place(api, screens, filled):
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    window = screens.windows[-1]
    screens.put(window, 100, 120, 1100, 800)

    def toggle():
        screens.filled = filled[0] == 0
        screens.put(window, *filled)
    window.toggle_fullscreen = toggle
    assert api.post("/api/play/fullscreen", {"game": "home"})["success"]
    screens.close(window)
    api.post("/api/play/open", {"game": "home", "shape": "last"})
    assert screens.made[-1] == {"width": 1100, "height": 800, "x": 100, "y": 120}


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_a_screen_that_windows_enlarges_counts_in_other_numbers_than_a_window(api, screens):
    """At 150 % the first screen reaches to 1280, and what lies right of it is the second one."""
    screens.scale = 1.5
    screens.put(screens.windows[0], 10, 10, 900, 600)
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    screens.put(screens.windows[-1], 1500, 300, 640, 480)
    screens.close(screens.windows[-1])
    api.post("/api/play/open", {"game": "home", "shape": "last"})
    assert screens.made[-1] == {"width": 640, "height": 480, "x": 1500, "y": 300}
    screens.close(screens.windows[-1])
    del screens.screens[1]
    api.post("/api/play/open", {"game": "home", "shape": "last"})
    assert screens.made[-1] == {"width": 640, "height": 480, "x": None, "y": None}


@every_system
def test_a_window_of_a_screen_that_is_gone_comes_up_in_the_middle(api, screens):
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    screens.put(screens.windows[-1], 2100, 300, 1000, 640)
    screens.close(screens.windows[-1])
    del screens.screens[1]
    screens.screens[0].width, screens.screens[0].height = 900, 1080
    api.post("/api/play/open", {"game": "home", "shape": "last"})
    assert screens.made[-1] == {"width": 900, "height": 640, "x": None, "y": None}


def test_a_place_that_cannot_be_kept_does_not_stop_the_closing(api, toolkit, monkeypatch):
    fake = toolkit()
    fake.while_open = lambda: api.post("/api/play/open", {"game": "lamp"})
    monkeypatch.setattr(play, "_window", lambda _game: 1 / 0)
    from tiknova.core import get_settings, app as flask_app
    assert launcher._open_window("http://127.0.0.1/", launcher._NoSplash())
    with flask_app.app_context():
        assert (get_settings().window_width, get_settings().window_x) == (1000, 10)          # and the main window still keeps its own


# On Windows the window of a game belongs to a program with the name of the game: who captures it for a stream must not find the dashboard.

@pytest.fixture()
def programs(monkeypatch, tmp_path, request):
    """A stand-in for that program, really started. ``notes()`` is what it was told."""
    kind, notes = types.SimpleNamespace(how="good"), tmp_path / "notes.txt"

    def start(command, **options):
        assert command[0] == str(tmp_path / "Game.exe") and command[2] == os.path.join(paths.DATA_DIR, "webview-Game")
        return subprocess.Popen([sys.executable, str(ROOT / "tests" / "made_up_window.py"), kind.how, str(notes), *command[1:]], **options)
    monkeypatch.setattr(gamewindow, "installed", lambda _name: str(tmp_path / "Game.exe"))
    monkeypatch.setattr(gamewindow, "subprocess", types.SimpleNamespace(Popen=start, PIPE=subprocess.PIPE, DEVNULL=subprocess.DEVNULL, TimeoutExpired=subprocess.TimeoutExpired))
    monkeypatch.setattr(gamewindow, "_let_through", lambda _process: None)
    kind.notes = lambda: notes.read_text().splitlines() if notes.exists() else []
    yield kind
    play.close_all()


def cfg_place(game):
    with app.app_context():
        return cfg_get(play.PLACES).get(game)


def until(what, seconds=10):
    end = time.monotonic() + seconds
    while not what():
        assert time.monotonic() < end, "it did not happen"
        time.sleep(.02)


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_a_game_with_a_program_of_its_own_comes_back_as_it_was(api, screens, programs, sockets):
    page = sockets("dashboard")
    assert api.post("/api/play/open", {"game": "home", "shape": "landscape"})["window"] == "app"
    window = play._window("home")
    assert screens.made == [] and programs.notes() == ["start http://localhost/overlay/home?app=1 1280 720"]
    assert api.post("/api/play/open", {"game": "home", "shape": "last"})["window"] == "app" and api.post("/api/play/open", {"game": "home", "shape": "front"})["window"] == "app"
    api.post("/api/play/open", {"game": "home", "shape": "portrait"})
    assert api.post("/api/play/fullscreen", {"game": "home"})["success"] and play._window("home") is window
    until(lambda: programs.notes()[1:] == ["front", "front", "size 540 960", "front", "fill"])
    window._say("drag", 2000, 340, 1000, 640)                                            # to the second screen
    until(lambda: window.place == {"x": 2000, "y": 340, "width": 1000, "height": 640})
    until(lambda: cfg_place("home") == window.place)                                      # known at once, however TikNova ends
    window._say("drag", 1999.2, 340.8, 1000, 640.8)                                       # at 125 % a pixel is no whole number
    window._say("close")                                                                  # the cross of the window
    until(lambda: "home" in play._closed)
    assert play._window("home") is None and ("play_windows", {"remembered": ["home"]}) in [(name, data) for name, data in page.events()]
    assert cfg_place("home") == {"x": 1999.2, "y": 340.8, "width": 1000, "height": 640.8}
    assert not api.post("/api/play/fullscreen", {"game": "home"})["success"]
    api.post("/api/play/open", {"game": "home", "shape": "front"})                       # for some seconds it still counts as open
    assert programs.notes()[-1] == "start http://localhost/overlay/home?app=1 1000 640.8 1999.2 340.8" and play._window("home") is not window


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
@pytest.mark.parametrize("how", ["failed", "silent", "gone"])
def test_a_game_whose_program_does_not_work_opens_in_the_app(api, screens, programs, log, monkeypatch, how):
    programs.how = how
    monkeypatch.setattr(gamewindow, "START_SECONDS", 1 if how == "silent" else 20)
    assert api.post("/api/play/open", {"game": "home", "shape": "landscape"})["window"] == "app"
    assert len(screens.made) == 1 and screens.windows[-1] is play._window("home") and any("no window of its own" in line for line in log)
    assert play._closed == {} and api.get("/api/play")["remembered"] == []               # what never showed the game has no place either


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_a_program_that_must_not_start_is_not_the_end(api, screens, programs, monkeypatch):
    def refused(*_, **__):
        raise PermissionError("blocked by the antivirus program")
    monkeypatch.setattr(gamewindow.subprocess, "Popen", refused)
    assert api.post("/api/play/open", {"game": "home", "shape": "landscape"})["window"] == "app" and len(screens.made) == 1


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_two_clicks_open_one_window(api, client, screens, programs):
    answers = []

    def click():
        with app.test_client() as other:
            answers.append(other.post("/api/play/open", json={"game": "home", "shape": "last"}).get_json()["window"])
    clicks = [threading.Thread(target=click) for _ in range(3)]
    [each.start() for each in clicks], [each.join(20) for each in clicks]
    assert answers == ["app"] * 3 and [line.split()[0] for line in programs.notes()].count("start") == 1


def test_the_programs_of_the_games_end_with_the_dashboard(api, toolkit, programs):
    fake = toolkit()
    fake.while_open = lambda: api.post("/api/play/open", {"game": "lamp"})
    assert launcher._open_window("http://127.0.0.1/", launcher._NoSplash()) and fake.left == []
    window = play._windows["lamp"]
    assert not window.open and window._process.poll() is not None and programs.notes()[-1] == "close"
    assert cfg_place("lamp") == {"x": 300, "y": 200, "width": 1280, "height": 720}


@every_system
@pytest.mark.parametrize("way", [misc._quit_now, updater._quit])
def test_quitting_with_a_game_open_keeps_its_place(api, screens, monkeypatch, way):
    """By the button in the settings or by an update: nobody is asked by a closing window then."""
    known = []
    monkeypatch.setattr((misc if way is misc._quit_now else updater).os, "_exit", lambda _code: known.append(cfg_place("home")))
    api.post("/api/play/open", {"game": "home", "shape": "landscape"})
    screens.put(screens.windows[-1], 40, 50, 900, 700)
    way()
    assert known[0] == {"x": 40, "y": 50, "width": 900, "height": 700}


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_who_captured_the_old_window_is_told_once(api, screens, programs, sockets):
    page = sockets("dashboard")

    def told():
        return [data["message"] for name, data in page.events() if name == "toast"]
    api.post("/api/play/open", {"game": "shine", "shape": "last"})
    assert told() == []                                                                    # never played before: there is no old source
    play._windows["shine"].destroy()
    with app.app_context():
        cfg_set(play.PLACES, {"home": {"x": 40, "y": 50, "width": 900, "height": 700}})
    api.post("/api/play/open", {"game": "home", "shape": "last"})
    assert len(said := told()) == 1 and "Game.exe" in said[0]
    play._windows["home"].destroy()
    api.post("/api/play/open", {"game": "home", "shape": "last"})
    assert told() == []


@pytest.mark.parametrize("screens", ["win32"], indirect=True)
def test_a_game_ends_when_tiknova_is_gone(api, screens, programs):
    """However it ends: the program hears that nobody speaks to it any more."""
    api.post("/api/play/open", {"game": "home", "shape": "last"})
    play._window("home")._process.stdin.close()
    until(lambda: programs.notes()[-1] == "TikNova has ended" and play._windows["home"]._process.poll() is not None)


def test_the_programs_are_put_where_they_stay(tmp_path, monkeypatch):
    monkeypatch.undo()                                                                    # the real installed()
    files = ("StationShine.exe", *gamewindow.BROWSER)
    shipped = tmp_path / "app" / "libs" / "games"
    shipped.mkdir(parents=True)
    monkeypatch.setattr(paths, "RESOURCE_DIR", str(tmp_path / "app"))
    monkeypatch.setattr(paths, "DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setattr(sys, "platform", "win32")
    [(shipped / file).write_bytes(b"one") for file in files[:2]]
    assert gamewindow.installed("Station Shine") is None                                 # not complete
    (shipped / files[2]).write_bytes(b"one")
    there = tmp_path / "data" / "games"
    assert gamewindow.installed("Station Shine") == str(there / "StationShine.exe") and sorted(os.listdir(there)) == sorted(files)
    before = [(there / file).stat().st_ino for file in files]
    (shipped / files[0]).write_bytes(b"two")                                             # an update brings another one
    gamewindow.installed("Station Shine")
    assert (there / files[0]).read_bytes() == b"two" and [(there / file).stat().st_ino for file in files[1:]] == before[1:]
    (shipped / files[0]).write_bytes(b"three")
    refused, replace = [], os.replace

    def scanned(new, old):                                                                # a virus scanner holds the new file for a moment
        refused.append(new)
        if len(refused) < patience:
            raise PermissionError("in use")
        replace(new, old)
    monkeypatch.setattr(gamewindow, "time", types.SimpleNamespace(sleep=lambda _seconds: None))
    monkeypatch.setattr(gamewindow.os, "replace", scanned)
    patience = 100
    assert gamewindow.installed("Station Shine") == str(there / files[0]) and (there / files[0]).read_bytes() == b"two"      # it stays locked: the one before does it, too
    refused.clear()
    patience = 4
    assert gamewindow.installed("Station Shine") == str(there / files[0]) and (there / files[0]).read_bytes() == b"three"
    refused.clear()
    patience = 100
    (there / files[1]).unlink()
    assert gamewindow.installed("Station Shine") is None
    monkeypatch.setattr(sys, "platform", "darwin")
    assert gamewindow.installed("Station Shine") is None


def test_every_game_has_a_program_a_kind_of_window_and_a_title_of_its_own():
    """What a program that captures windows can look for must fit nothing else, above all not the dashboard."""
    sys.path.insert(0, str(ROOT / "scripts"))
    import build_game_windows as build
    known = [gamewindow.program(name) for name in play.PLAYABLE.values()]
    assert known == ["Lamplighter", "StationShine", "VacuumAdventure"] and launcher.WINDOW_TITLE not in play.PLAYABLE.values()
    said = build.names("Station Shine")
    assert 'Name = "Station Shine"' in said and 'Program = "StationShine"' in said and re.search(r'Version = "\d+\.\d+\.\d+\.0"', said)
    source = read("windows", "GameWindow.cs")
    assert "kind.Name = Game.Program;" in source and "CreateWindowExW(0, Game.Program, Game.Name," in source
    command = build.command("csc.exe", "VacuumAdventure", "Game.cs", "out")
    assert command[-1].endswith("GameWindow.cs") and "/out:" + os.path.join("out", "VacuumAdventure.exe") in command and any(part.endswith("VacuumAdventure.ico") for part in command)
    assert all(os.path.isfile(part.split(":", 1)[1]) for name in build.ALL for part in build.command("csc.exe", name, "Game.cs", "out") if part.startswith("/win32icon:"))


def test_the_preview_is_a_program_of_its_own_too():
    """A stream capture must take it neither for a game nor for the dashboard, and it has the sign of TikNova."""
    sys.path.insert(0, str(ROOT / "scripts"))
    import build_game_windows as build

    from tiknova import previewwindow
    assert [*build.ALL] == [*play.PLAYABLE.values(), "TikNova Preview", "TikNova Reader"] and gamewindow.program(previewwindow.NAME) == "TikNovaPreview"
    command = build.command("csc.exe", previewwindow.NAME, "Game.cs", "out")
    assert command[-1].endswith("PreviewWindow.cs") and "/out:" + os.path.join("out", "TikNovaPreview.exe") in command and any(part.endswith("icon.ico") and "static" in part for part in command)
    assert 'Name = "TikNova Preview"' in build.names(previewwindow.NAME)
    source = read("windows", "PreviewWindow.cs")
    assert "kind.Name = Game.Program;" in source and "CreateWindowExW(more, Game.Program, Game.Name," in source


def test_the_program_that_opens_tiktoks_page_has_no_window():
    """windows/LivePage.cs, led by tiknova/livepage.py: nothing of it may be offered to a stream program, and it is named for whoever finds it in the task manager."""
    sys.path.insert(0, str(ROOT / "scripts"))
    import build_game_windows as build

    from tiknova import livepage
    assert gamewindow.program(livepage.NAME) == "TikNovaReader"
    command = build.command("csc.exe", livepage.NAME, "Game.cs", "out")
    assert command[-1].endswith("LivePage.cs") and "/out:" + os.path.join("out", "TikNovaReader.exe") in command and any(part.endswith("icon.ico") and "static" in part for part in command)
    assert all(os.path.isfile(part.split(":", 1)[1]) for part in command if part.startswith("/win32icon:"))
    source = read("windows", "LivePage.cs")
    assert "new IntPtr(-3)" in source and "IsMuted = true" in source and "IsInPrivateModeEnabled = true" in source and livepage.ORIGIN not in source.split("class")[1]


def test_the_window_of_the_app_knows_that_it_is_one(toolkit):
    """Only there the dashboard shows what a browser cannot; and the preview goes with the window."""
    from tiknova import preview
    for given, opened in (("http://127.0.0.1:5000", "http://127.0.0.1:5000/?app=1"), ("http://127.0.0.1:5000/", "http://127.0.0.1:5000/?app=1"), ("http://127.0.0.1:5000/overlay/chat", "http://127.0.0.1:5000/overlay/chat")):
        fake = toolkit()
        assert launcher._open_window(given, launcher._NoSplash()) and fake.closed[0].url == opened
    assert preview._now.closing


def test_the_window_and_tiknova_speak_the_same_words():
    source, other = read("windows", "GameWindow.cs"), read("tiknova", "gamewindow.py")
    assert {"front", "size", "fill", "picture", "close", "bar", "keys", "drive", "give", "levels"} == set(re.findall(r'words\[0\] == "(\w+)"', source)) == set(re.findall(r'_say\("(\w+)"', other))
    assert {"place", "ready", "failed", "picture", "closed", "window", "key", "active", "bar"} == set(re.findall(r'word == "(\w+)"', other)) == set(re.findall(r'(?:Say\(|Join\(" ", )"(\w+)', source))


def test_a_capture_finds_the_game_again():
    """On a real Windows, with the rules by which OBS looks for a window: GitHub does it before a release."""
    if sys.platform != "win32" or os.environ.get("CI"):
        pytest.skip("only on Windows a game has a program of its own, and on GitHub this is a step by itself (build.yml)")
    pytest.importorskip("webview")
    if not (ROOT / "libs" / "games" / "VacuumAdventure.exe").exists():
        pytest.skip("needs the programs: python scripts/build_game_windows.py")
    done = subprocess.run([sys.executable, str(ROOT / "tests" / "real_capture.py")], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=280)
    if done.returncode == 3:
        pytest.skip("no window can be opened here: " + done.stdout.strip()[-300:])
    assert done.returncode == 0, done.stdout + done.stderr
    print(done.stdout)


def test_real_windows_come_back_where_they_were():
    """With the real toolkit, on whatever system this runs: GitHub does it on all four before a release."""
    pytest.importorskip("webview")
    done = subprocess.run([sys.executable, str(ROOT / "tests" / "real_windows.py")], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
    if done.returncode == 3:
        pytest.skip("no window can be opened here: " + done.stdout.strip()[-300:])
    assert done.returncode == 0, done.stdout + done.stderr
    print(done.stdout)


def test_the_window_keeps_what_the_dashboard_remembers(toolkit):
    """The last tab, the translator's language and volume and the chosen game are in the browser storage of the window."""
    from tiknova import paths
    fake = toolkit()
    launcher._open_window("http://127.0.0.1/", launcher._NoSplash())
    assert fake.started["private_mode"] is False and fake.started["storage_path"] == os.path.join(paths.DATA_DIR, "webview")


# ── Starting ─────────────────────────────────────────────────────────────────

@posix
def test_a_second_start_opens_the_copy_that_runs(monkeypatch, capsys):
    opened = []
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(launcher.webbrowser, "open", opened.append)

    def leave(code):
        raise SystemExit(code)
    monkeypatch.setattr(launcher.os, "_exit", leave)
    first = launcher._single_instance()
    launcher._remember_port(first, 5007)
    with pytest.raises(SystemExit):
        launcher._single_instance()
    assert opened == ["http://127.0.0.1:5007"] and "already running" in capsys.readouterr().out
    with pytest.raises(SystemExit):
        launcher._single_instance(show=False)                              # started with --no-window
    assert len(opened) == 1
    first.close()
    second = launcher._single_instance()
    second.seek(0)
    assert second.read() == ""                                             # not the port of the copy before
    second.close()


def test_programs_the_app_starts_do_not_get_its_own_libraries(monkeypatch):
    """A packed copy on Linux handed its library folder to the browser, which may not start with it."""
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setenv("LD_LIBRARY_PATH", "/opt/TikNova/_internal")
    monkeypatch.setenv("LD_LIBRARY_PATH_ORIG", "/usr/local/lib")
    launcher._give_libraries_back()
    assert os.environ["LD_LIBRARY_PATH"] == "/opt/TikNova/_internal"        # started from source: not ours to touch
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    launcher._give_libraries_back()
    assert os.environ["LD_LIBRARY_PATH"] == "/usr/local/lib" and "LD_LIBRARY_PATH_ORIG" not in os.environ
    monkeypatch.setattr(sys, "_MEIPASS", "/opt/TikNova/_internal", raising=False)
    monkeypatch.setenv("LD_LIBRARY_PATH", "/opt/TikNova/_internal:/home/me/lib")
    launcher._give_libraries_back()
    assert os.environ["LD_LIBRARY_PATH"] == "/home/me/lib"                  # what the streamer has set stays
    monkeypatch.setenv("LD_LIBRARY_PATH", "/opt/TikNova/_internal")
    launcher._give_libraries_back()
    assert "LD_LIBRARY_PATH" not in os.environ


def test_a_start_that_fails_is_in_the_log_and_is_said(monkeypatch, log):
    said = []
    monkeypatch.setattr(launcher, "_tell", said.append)
    monkeypatch.setattr(launcher, "_single_instance", lambda **_options: None)
    monkeypatch.setattr(launcher, "_splash", lambda _enabled: launcher._NoSplash())
    monkeypatch.setattr(launcher.sys, "argv", ["TikNova"])

    def broken(*_args):
        raise RuntimeError("the database is damaged")
    monkeypatch.setattr(launcher, "_run", broken)
    with pytest.raises(SystemExit) as end:
        launcher.main()
    assert end.value.code == 1
    assert any("could not start" in line and "the database is damaged" in line for line in log)
    assert len(said) == 1 and "the database is damaged" in said[0] and "tiknova.log" in said[0]


def test_a_data_folder_that_cannot_be_used_is_said_and_not_only_thrown(tmp_path):
    """There is no log then either: a full disk, a drive that is not there. The message has to come all the same."""
    (tmp_path / "data").write_text("a file where the folder should be")
    result = subprocess.run([sys.executable, str(ROOT / "app.py"), "--no-window", "--data-dir", str(tmp_path / "data")], cwd=ROOT, capture_output=True, text=True, timeout=60,
                            env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8"), check=False)
    assert result.returncode == 1 and "TikNova could not start.\n" in result.stdout and "keeps its data in a folder it cannot use" in result.stdout
    assert "Traceback" not in result.stderr, result.stderr


def test_the_message_of_a_failed_start_has_the_words_of_the_database_and_no_link(monkeypatch, log):
    import sqlite3

    from sqlalchemy.exc import DatabaseError
    said = []
    monkeypatch.setattr(launcher, "_tell", said.append)
    launcher._start_failed(DatabaseError("SELECT 1", {}, sqlite3.DatabaseError("file is not a database")), show=True)
    assert "\nfile is not a database\n" in said[0] and "http" not in said[0]


def test_the_log_says_which_copy_on_which_system(api):
    from tiknova import misc
    line = misc.about_this_copy()
    assert line.startswith("TikNova ") and misc.SYSTEM in line and "TikTokLive " in line and "yt-dlp " in line
    assert "misc.about_this_copy()" in read("app.py")
    assert api.get("/api/app")["system"] == misc.SYSTEM


# ── A copy that tests itself ─────────────────────────────────────────────────

def self_test(tmp_path, before="pass") -> tuple[int, str, list]:
    report, temp = tmp_path / "report.txt", tmp_path / "temp"
    temp.mkdir()
    code = f"import sys; {before}; sys.argv = ['app.py', '--self-test', {str(report)!r}]; import app; app.main()"
    result = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, timeout=120,
                            env=dict(os.environ, TIKNOVA_DATA_DIR=str(tmp_path / "mine"), TMPDIR=str(temp), TEMP=str(temp), TMP=str(temp), PYTHONDONTWRITEBYTECODE="1"))
    return result.returncode, report.read_text(encoding="utf-8"), [p.name for p in temp.iterdir()]


def test_a_copy_can_say_whether_it_runs_here(tmp_path):
    code, said, left = self_test(tmp_path)
    assert code == 0, said
    for part in ("server", "TikTok", "songs", "speech", "OBS", "programs", "pictures"):
        assert f"ok {part}\n" in said
    assert not (tmp_path / "mine").exists()                                 # the data of the streamer is not touched
    assert not [name for name in left if name.startswith("tiknova-self-test")] or sys.platform == "win32"


@pytest.mark.skipif(not os.path.isdir("/proc/self/fd"), reason="asks Linux which files are open")
def test_the_trial_leaves_no_file_open(tmp_path):
    """Windows would keep the folder of the trial with the open database in it, one more after every update."""
    look = ("import os, shutil; real = shutil.rmtree; "
            "links = lambda: [os.readlink('/proc/self/fd/' + fd) for fd in os.listdir('/proc/self/fd') if os.path.lexists('/proc/self/fd/' + fd)]; "
            f"shutil.rmtree = lambda folder, **how: (open({str(tmp_path / 'open.txt')!r}, 'w').write(chr(10).join(link for link in links() if str(folder) in link)), real(folder, **how))")
    code, said, _left = self_test(tmp_path, look)
    assert code == 0, said
    assert (tmp_path / "open.txt").read_text() == ""


def test_the_trial_loads_everything_the_app_loads_only_when_it_is_needed():
    """A library that is missing from a build shows only when somebody uses what it is for. So the trial has to know them all."""
    import ast
    later, at_once = {}, set()
    for path in (ROOT / "tiknova").glob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for function in [tree, *(node for node in ast.walk(tree) if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)))]:
            for node in (function.body if function is tree else ast.walk(function)):
                names = [alias.name for alias in node.names] if isinstance(node, ast.Import) else [node.module] if isinstance(node, ast.ImportFrom) and not node.level else []
                for name in {name.split(".")[0] for name in names} - set(sys.stdlib_module_names) - {"tiknova"}:
                    at_once.add(name) if function is tree else later.setdefault(name, path.name)
    trial = read("app.py").split("def _self_test(")[1].split("\ndef ")[0]
    assert {"TikTokLive", "yt_dlp", "winrt"} <= set(later)
    missing = {name: where for name, where in later.items() if name not in at_once and not re.search(rf'(?:import |")(?:{name})\b', trial.replace("tiktok._build_client", "import TikTokLive, import httpx, import EulerApiSdk"))}
    assert not missing, f"_self_test in app.py does not load these: {missing}"


def test_a_copy_without_the_tiktok_library_says_no(tmp_path):
    code, said, _left = self_test(tmp_path, "sys.modules['TikTokLive'] = None")
    assert code == 1 and "failed TikTok:" in said and "ok server" in said


# ── Updating ─────────────────────────────────────────────────────────────────

@pytest.fixture()
def copies(tmp_path, monkeypatch):
    """An installed copy with things of the streamer's in its folder, and a new one unpacked next to it."""
    home, stage = tmp_path / "Tools" / "TikNova", tmp_path / "Tools" / ".TikNova-update" / "TikNova"
    for folder, word in ((home, "old"), (stage, "new")):
        (folder / "_internal").mkdir(parents=True)
        (folder / "TikNova").write_text(word)
    (home / "recordings" / "monday").mkdir(parents=True)
    (home / "recordings" / "monday" / "best.mp4").write_text("mine")
    (home / "notes.txt").write_text("mine too")
    target = {"kind": "folder", "path": str(home), "reason": ""}
    monkeypatch.setattr(updater, "install_target", lambda: dict(target))
    return home, stage, target


def test_an_update_keeps_what_the_streamer_has_in_the_folder(copies):
    home, stage, target = copies
    previous = updater._swap(target, str(stage))
    assert (home / "TikNova").read_text() == "new"
    assert (home / "recordings" / "monday" / "best.mp4").read_text() == "mine" and (home / "notes.txt").read_text() == "mine too"
    with app.app_context():
        cfg_set("last_update", {"from": "1", "to": "2", "previous": previous})
    updater._clean_up_previous()
    assert not os.path.exists(previous) and (home / "notes.txt").exists()


def test_an_update_that_is_taken_back_brings_the_things_back_too(copies):
    home, stage, target = copies
    updater._undo_swap(target, updater._swap(target, str(stage)))
    assert (home / "TikNova").read_text() == "old" and (home / "notes.txt").exists() and (home / "recordings" / "monday" / "best.mp4").exists()


def test_what_the_version_before_left_behind_is_fetched_or_kept(copies, log, monkeypatch):
    """The version that makes an update is the old one. Up to 2.2.6 it left the streamer's things in the folder that was moved aside."""
    home, stage, target = copies
    previous = Path(updater.previous_path(str(home)))
    home.rename(previous)
    stage.rename(home)
    (home / "notes.txt").write_text("written since")                         # one name in both folders: neither may be lost
    with app.app_context():
        cfg_set("last_update", {"from": "1", "to": "2", "previous": str(previous)})
    updater._clean_up_previous()
    assert (home / "recordings" / "monday" / "best.mp4").exists() and (home / "notes.txt").read_text() == "written since"
    assert (previous / "notes.txt").read_text() == "mine too"
    assert any("notes.txt" in line for line in log)
    # and the next update does not throw that folder away either
    new = home.parent / ".TikNova-update" / "TikNova"
    (new / "_internal").mkdir(parents=True)
    (new / "TikNova").write_text("newer")
    updater._swap(target, str(new))
    assert [p for p in home.parent.glob("TikNova.previous-*/notes.txt") if p.read_text() == "mine too"]


def test_the_data_folder_is_back_before_anything_asks_for_it(tmp_path, monkeypatch):
    """Somebody who keeps the data in the program's folder would otherwise start with an empty TikNova after an update."""
    home = tmp_path / "TikNova"
    (home / "data" / "updates").mkdir(parents=True)                         # the old copy may still have made this one
    (tmp_path / "TikNova.previous" / "data" / "sounds").mkdir(parents=True)
    (tmp_path / "TikNova.previous" / "data" / "tiknova.db").write_text("everything")
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setattr(sys, "executable", str(home / "TikNova"))
    launcher._bring_belongings_along()
    assert (home / "data" / "tiknova.db").read_text() == "everything" and (home / "data" / "sounds").is_dir()
    assert not {"flask", "tiknova.paths", "tiknova.core"} & set(re.findall(r"^\s*(?:import|from) (\S+)", read("tiknova", "install.py"), re.M))
    assert install.take_along(str(tmp_path / "nowhere"), str(home)) == [str(tmp_path / "nowhere")]


@posix
@pytest.mark.parametrize("script, runs", [("echo ok server > $2; exit 0", True), ("echo failed TikTok > $2; exit 1", False), ("exit 0", False), ("kill -SEGV $$", False)])
def test_a_new_version_that_does_not_run_here_changes_nothing(copies, script, runs, log, monkeypatch):
    home, stage, target = copies
    monkeypatch.setattr(updater, "_program_in", lambda _kind, copy: os.path.join(copy, "TikNova"))
    program = stage / "TikNova"
    program.write_text("#!/bin/sh\n" + script + "\n")
    program.chmod(program.stat().st_mode | stat.S_IXUSR)
    steps = []
    monkeypatch.setattr(updater, "_download", lambda _d: "archive")
    monkeypatch.setattr(updater, "_verify", lambda *_a: None)
    monkeypatch.setattr(updater, "_unpack", lambda *_a: str(stage))
    monkeypatch.setattr(updater, "_relaunch", lambda _t: steps.append("relaunch"))
    monkeypatch.setattr(updater, "_quit", lambda: steps.append("quit"))
    monkeypatch.setattr(updater.time, "sleep", lambda _s: None)
    updater._install_job({"name": "TikNova-Linux.tar.gz"}, target, "9.9.9")
    if runs:
        assert steps == ["relaunch", "quit"] and (home / "TikNova").read_text() != "old"
    else:
        assert steps == [] and (home / "TikNova").read_text() == "old" and (home / "notes.txt").exists()
        assert updater._state["stage"] == "failed" and "does not run on this computer" in updater._state["error"]
        assert any("does not run on this computer" in line for line in log) and not stage.exists()


@pytest.mark.parametrize("given", [["--data-dir", "mine", "--port", "5005"], ["--data-dir=mine"], ["--port", "5005"]])
def test_the_new_copy_gets_the_same_data_folder_wherever_it_starts(given, monkeypatch, tmp_path):
    """It starts in its own folder, where "--data-dir mine" would mean another place: an empty TikNova after the update."""
    from tiknova import paths
    started = []
    monkeypatch.setattr(updater.subprocess, "Popen", lambda command, **options: started.append((command, options["env"])))
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setenv("TIKNOVA_DATA_DIR", "mine")
    monkeypatch.setattr(sys, "argv", ["TikNova", *given])
    updater._relaunch({"kind": "folder", "path": str(tmp_path)})
    folder = ["--data-dir", paths.DATA_DIR] if "--data-dir" in given[0] else []
    assert started[0][0][1:] == [*given, "--after-update", *folder] and started[0][1]["TIKNOVA_DATA_DIR"] == paths.DATA_DIR
    monkeypatch.setattr(sys, "argv", started[0][0])                         # and an update of that one adds nothing more
    updater._relaunch({"kind": "folder", "path": str(tmp_path)})
    assert sorted(started[1][0]) == sorted(started[0][0])


def test_a_virus_scanner_that_still_reads_the_new_file_is_waited_for(copies, monkeypatch):
    home, stage, target = copies
    real, refusals = os.rename, [PermissionError("in use")] * 3

    def rename(source, place):
        if source == str(stage) and refusals:
            raise refusals.pop()
        real(source, place)
    monkeypatch.setattr(updater.os, "rename", rename)
    monkeypatch.setattr(updater.time, "sleep", lambda _seconds: None)
    updater._swap(target, str(stage))
    assert refusals == [] and (home / "TikNova").read_text() == "new" and (home / "notes.txt").exists()


def test_the_dashboard_has_a_word_for_every_step_of_an_update():
    stages = set(re.findall(r'_stage\("([a-z]+)"', read("tiknova", "updater.py"))) - {"failed"}
    shown = re.search(r"const STAGES = \{([^}]*)\}", read("static", "js", "dashboard", "settings.js")).group(1)
    assert stages == set(re.findall(r"(\w+):", shown))


# ── Who is sent what, and who may listen at all ──────────────────────────────

def test_a_page_gets_only_the_events_it_listens_for(sockets):
    from tiknova.core import emit
    goals, old = sockets("goals"), sockets("chat")
    emit("stats", {"likes": 1})
    assert ("stats", {"likes": 1}) in goals.events()                        # until it says what it wants, it gets everything
    goals.emit("listen", ["goals_updated"])
    old.events()
    emit("stats", {"likes": 2})
    emit("goals_updated", {"goals": []})
    assert goals.events() == [("goals_updated", {"goals": []})]
    assert old.events() == [("stats", {"likes": 2}), ("goals_updated", {"goals": []})]      # a page that never says anything
    goals.emit("listen", ["goals_updated", "stats"])                         # a listener that was added later
    emit("stats", {"likes": 3})
    assert goals.events() == [("stats", {"likes": 3})]
    emit("anything", {}, to="goals")                                        # what is sent to a role still arrives
    assert goals.events() == [("anything", {})]


OVERLAY_PAGE = r"""
const said = [], handlers = {};
const socket = { connected: false, on(event, run) { (handlers[event] = handlers[event] || []).push(run); return socket; }, emit(...what) { said.push(what); } };
global.window = global; window.location = { search: "" }; window.addEventListener = () => {};
global.document = { documentElement: { dataset: { role: "goals" }, classList: { add() {} } }, addEventListener() {}, hidden: false };
global.io = function () { return socket; };
require(process.argv[1]);
const fire = (event, data) => (handlers[event] || []).forEach(run => run(data));
let got = 0;
TN.on("goals_updated", () => { got += 1; });
TN.socket.on("connect", () => {});
TN.sync(() => { said.push(["loads"]); });
socket.connected = true; fire("connect");
setTimeout(() => {
  TN.socket.on("stats", () => {});                       // while it runs
  TN.on("stats", () => {});
  fire("goals_updated"); fire("connect");                // the app was restarted
  setTimeout(() => console.log(JSON.stringify({ said, got })), 5);
}, 5);
"""


@pytest.mark.skipif(not __import__("shutil").which("node"), reason="needs Node")
def test_an_overlay_says_what_it_listens_for_again_after_every_reconnect():
    result = subprocess.run(["node", "-e", OVERLAY_PAGE, str(ROOT / "static" / "js" / "overlay.js")], capture_output=True, encoding="utf-8", timeout=30)
    assert result.returncode == 0, result.stderr
    page = json.loads(result.stdout)
    assert page["got"] == 1
    own = ["app_version", "language_changed"]                               # what overlay.js itself listens for
    assert page["said"] == [["listen", own + ["goals_updated"]], ["loads"], ["listen", own + ["goals_updated", "stats"]], ["listen", own + ["goals_updated", "stats"]], ["loads"]]


OVERLAYS_TAB = r"""
let tab, failing = true, watched = 0, watching = 0;
const node = { classList: { toggle() {} }, dataset: { overlay: "goals" }, closest() { return node; }, querySelector() { return null; } };
const nothing = new Proxy(function () {}, { get: (_t, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : nothing), set: () => true, apply: () => nothing });
global.window = global;
let cards = [];
global.IntersectionObserver = class { constructor() { watching += 1; } observe() { watched += 1; } disconnect() { watching -= 1; } };
global.TN = { $: (what) => (what === "#section-overlays" ? { classList: { contains: () => false } } : nothing), $$: (what) => (what === "[data-overlay]" ? cards : []), html: () => "", raw: String, gameName: String, post: async () => ({}), overlayUrl: String, linkUrl: String, linksFor() {}, debounce: (run) => run,
  setHTML(where) { if (where === "#overlay-gallery") cards = [node]; }, t: String, count: String, on() {}, tab(_id, what) { tab = what; }, socket: { on() {} }, form: { read: () => ({}), fill() {} }, esc: String, copy() {}, toast() {}, gifts: { tile() {} },
  api: async (path) => { await new Promise(done => setTimeout(done, 5)); if (path === "/api/overlays" && failing) throw new Error("no answer");
    return { overlays: [{ id: "goals", path: "/overlay/goals", options: [], tests: [], chosen: {} }], socials: { items: [], seconds: 6 }, docks: [], rules: [], clients: {} }; } };
require(process.argv[1]);
const visit = async () => { const work = [tab.init && tab.init(), tab.show()]; const ends = await Promise.allSettled(work); return (ends.find(end => end.status === "rejected") || { reason: "shown" }).reason.toString(); };
(async () => {
  const first = await visit(); tab.init = null; tab.hide(); failing = false;
  const second = await visit(), seen = watched; await visit();
  console.log(JSON.stringify({ first, second, seen, watching }));
})();
"""


@pytest.mark.skipif(not __import__("shutil").which("node"), reason="needs Node")
def test_the_overlays_tab_waits_for_its_cards_and_tries_again_after_a_failure():
    """The first visit looked for the previews before the cards were there; and after one failed answer the tab stayed empty for good."""
    result = subprocess.run(["node", "-e", OVERLAYS_TAB, str(ROOT / "static" / "js" / "dashboard" / "overlays.js")], capture_output=True, encoding="utf-8", timeout=30)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == {"first": "Error: no answer", "second": "shown", "seen": 1, "watching": 1}


def test_every_page_gets_its_events_through_the_two_ways_the_runtime_knows():
    """A page that listened in any other way would not be sent what it waits for."""
    pages = {path: path.read_text(encoding="utf-8") for folder in ("templates", "static/js") for path in (ROOT / folder).rglob("*") if path.suffix in (".html", ".js")}
    makes = {path.name for path, text in pages.items() if re.search(r"(?<![\w.])io\(\{", text)}
    assert makes == {"overlay.js", "core.js"}
    for path, text in pages.items():
        assert not re.search(r"\.(?:onAny|prependAny|addEventListener\(\"\w+_\w+\")|\b[sS]ocket\.(?:once|addListener|addEventListener|io\.on)\(", text), path


def test_the_events_are_only_for_this_computer(client, sockets):
    """The pages refuse a request that names another computer; so does the live connection."""
    from tiknova.core import socketio
    assert sockets("dashboard").is_connected()
    for host, accepted in (("127.0.0.1:5000", True), ("localhost:5000", True), ("streamer.example.com:5000", False)):
        page = socketio.test_client(app, query_string="role=chat", headers={"Host": host, "Origin": "http://" + host}, flask_test_client=client)
        assert page.is_connected() is accepted, host
        if accepted:
            page.disconnect()


# ── What a release is built from ─────────────────────────────────────────────

def pinned(name: str) -> dict:
    """package -> its lines "==version ; where" in a file scripts/pin_packages.py wrote."""
    found: dict = {}
    for package, pin in re.findall(r"^([a-z0-9._-]+)(==[^\\\n]+?) \\$", read(name), re.M):
        found.setdefault(package, []).append(pin)
    return found


def wanted(name: str) -> dict:
    lines = [line.split("#")[0].split(";")[0].strip() for line in read(name).splitlines()]
    return {re.sub(r"[._-]+", "-", match.group(1)).lower(): match.group(2) for match in (re.match(r"([A-Za-z0-9][A-Za-z0-9._-]*)(.*)", line) for line in lines) if match}


def test_every_package_has_one_version_with_a_checksum():
    """What is installed for a release may not depend on the day it is built, and the list by hand and the pinned one may not drift apart."""
    from packaging.specifiers import SpecifierSet
    app_pins, all_pins = pinned("requirements.txt"), pinned("requirements-dev.txt")
    for hand, pins in (("requirements.in", app_pins), ("requirements-dev.in", all_pins)):
        for package, versions in wanted(hand).items():
            assert package in pins, f"{package} is in {hand} but not pinned: run scripts/pin_packages.py"
            newest = pins[package][-1].split(";")[0].strip()[2:]
            assert SpecifierSet(versions).contains(newest, prereleases=True), f"{package}{versions} does not allow {newest}: run scripts/pin_packages.py"
    versions_of = lambda pins, package: {pin.split(";")[0].strip() for pin in pins.get(package, ())}
    assert not [package for package in app_pins if versions_of(app_pins, package) != versions_of(all_pins, package)], "the two pinned files do not name the same versions"
    for name in ("requirements.txt", "requirements-dev.txt"):
        for block in re.split(r"^(?=[a-z0-9])", read(name), flags=re.M)[1:]:
            assert "--hash=sha256:" in block, block[:60]
    assert "sys_platform == 'win32'" in "".join(app_pins["pythonnet"]) and "darwin" in "".join(app_pins["pyobjc-core"])       # for all systems, not only for the one it was made on


def test_the_workflow_runs_only_what_is_named_exactly_and_one_job_may_write():
    workflow = read(".github", "workflows", "build.yml")
    head, _, jobs = workflow.partition("\njobs:\n")
    assert re.search(r"^permissions:\n  contents: read\b", head, re.M)
    parts = dict(zip(*[iter(re.split(r"^  ([a-z]+):\n", jobs, flags=re.M)[1:])] * 2))
    assert [name for name, text in parts.items() if "contents: write" in text] == ["release"]
    assert "pip install" not in parts["release"] and "npm " not in parts["release"] and "needs: [pages, build, fedora]" in parts["release"]
    used = re.findall(r"uses: (\S+)(.*)", workflow)
    assert len(used) >= 8
    for action, comment in used:
        assert re.search(r"@[0-9a-f]{40}$", action) and re.match(r" # v\d", comment), action
    assert workflow.count("actions/checkout@") == workflow.count("persist-credentials: false")
    assert "test_browser.py" in parts["pages"] and "test_play3d.py" in parts["pages"] and "TIKNOVA_BROWSER_TESTS: required" in parts["pages"]
    assert "test_livepage.py" in parts["pages"] and "test_tiktok_page.py" in parts["pages"]
    assert re.search(r"if: runner.os != 'Linux'.*?run: python tests/real_livepage.py", parts["build"], re.S), "on Windows and on macOS"
    assert 'os.environ.get("TIKNOVA_BROWSER_TESTS") != "required"' in read("tests", "test_browser.py")


def test_all_three_ways_to_build_pack_the_same_things():
    ways = [read("build.sh"), read("build.bat"), read(".github", "workflows", "build.yml")]
    for option in ("--collect-submodules tiknova", "--copy-metadata TikTokLive", "--copy-metadata yt-dlp", "--copy-metadata edge-tts", "--copy-metadata pywebview", "LICENSE", "NOTICE.md", "requirements-dev.txt",
                   "--add-binary", "libs/*SDL3*"):
        assert all(option in way for way in ways), option
    assert all("fetch_sdl.py" in way for way in ways) and "/libs/" in read(".gitignore")
    assert all("build_game_windows.py" in way and '--add-data "libs/games;libs/games"' in way for way in ways[1:])      # Windows only
    assert ways[2].index("python scripts/build_game_windows.py") < ways[2].index("python tests/real_capture.py") < ways[2].index("python tests/real_preview.py") < ways[2].index("python tests/real_cockpit.py") < ways[2].index("python tests/real_livepage.py") < ways[2].index("python -m PyInstaller")


@posix
def test_running_from_source_installs_what_is_missing_and_only_then(tmp_path):
    """A first installation that broke off, or an update of TikNova that needs another package, left an app that did not start."""
    tools, home = tmp_path / "bin", tmp_path / "TikNova"
    tools.mkdir(), home.mkdir()
    (home / "run.sh").write_text(read("run.sh"))
    (home / "requirements.txt").write_text("one==1\n")
    inner = tmp_path / "inner"
    inner.write_text(f'#!/bin/sh\necho "$@" >> {tmp_path}/said\n[ "$2" = pip ] && [ -e {tmp_path}/offline ] && exit 1\nexit 0\n')
    python = tools / "python3"
    python.write_text(f'#!/bin/sh\nmkdir -p venv/bin && cp {inner} venv/bin/python && chmod +x venv/bin/python\n')
    python.chmod(0o755)

    def start() -> list:
        (tmp_path / "said").write_text("")
        subprocess.run(["sh", str(home / "run.sh"), "--no-window"], env=dict(os.environ, PATH=f"{tools}:{os.environ['PATH']}"), capture_output=True, timeout=30, check=False)
        return (tmp_path / "said").read_text().splitlines()
    install_line, run_line = "-m pip install -r requirements.txt", "app.py --no-window"
    (tmp_path / "offline").touch()
    assert start() == [install_line]                                        # no internet: it does not start with half of it
    (tmp_path / "offline").unlink()
    assert start() == [install_line, run_line]
    assert start() == [run_line]
    (home / "requirements.txt").write_text("one==1\ntwo==2\n")
    assert start() == [install_line, run_line]
    windows = read("run.bat")
    assert "requirements.txt venv\\installed-requirements.txt" in windows and "goto" not in windows


def test_the_first_start_is_explained_where_people_look(api, monkeypatch):
    """The README sent new users to the notes of a release, and only those of 2.0.0 said how to get past the warning."""
    steps, readme = read("docs", "first-start.md"), read("README.md")
    assert steps.startswith(updater.FIRST_START + "\n") and "Run anyway" in steps and "Open Anyway" in steps
    for line in steps.splitlines()[1:]:
        assert line in readme, line
    assert "cat docs/first-start.md >> notes.md" in read(".github", "workflows", "build.yml")
    # the page of a release ends with these steps; somebody who only updates does not need them
    answer = types.SimpleNamespace(status_code=200, raise_for_status=lambda: None, json=lambda: {"tag_name": "v99.0.0", "body": "- Faster alerts\n\n" + steps, "assets": []})
    monkeypatch.setattr(updater.requests, "get", lambda *_args, **_options: answer)
    assert api.post("/api/update/check")["update"]["notes"] == "- Faster alerts"


def test_a_link_cannot_start_the_streamlabs_login_or_change_the_saved_one(client, monkeypatch):
    from tiknova import stream
    asked = []
    monkeypatch.setattr(stream.stream_mgr, "get_web_token", lambda: asked.append("web") or "token-web")
    monkeypatch.setattr(stream.stream_mgr, "get_local_token", lambda: asked.append("local") or "token-local")
    for kind in ("web", "local"):
        assert client.get("/api/stream/token/" + kind).status_code == 405
    assert asked == [] and client.get("/api/stream/token/saved").get_json()["token"] == ""
    assert client.post("/api/stream/token/web", json={}).get_json()["token"] == "token-web"
    assert client.post("/api/stream/token/local", json={}, headers={"Origin": "https://example.com"}).status_code == 403
    assert 'api(url, { method: "POST"' in read("static", "js", "dashboard", "stream.js")


def test_no_other_website_can_put_the_dashboard_into_its_page(client):
    for path, closed in (("/", True), ("/dock/controls", True), ("/overlay/alerts", False), ("/widget", False)):
        headers = client.get(path).headers
        assert (headers.get("X-Frame-Options") == "SAMEORIGIN") is closed, path
        assert ("frame-ancestors 'self'" in headers.get("Content-Security-Policy", "")) is closed, path


# ── The database ─────────────────────────────────────────────────────────────

def test_an_older_database_gets_the_indexes_and_they_are_used(api):
    from tiknova.core import ChatMessage, db, ensure_schema
    from tiknova.translate import language_of
    with app.app_context():
        for name in ("ix_chat_message_viewer", "ix_chat_message_commands", "ix_viewer_username"):
            db.session.execute(db.text(f"DROP INDEX {name}"))
        db.session.commit()
        ensure_schema()
        plan = lambda query: " ".join(str(row) for row in db.session.execute(db.text("EXPLAIN QUERY PLAN " + str(query.statement.compile(db.engine, compile_kwargs={"literal_binds": True})))).all())
        last = ChatMessage.query.filter_by(username="luna").order_by(ChatMessage.id.desc()).limit(1)
        commands = ChatMessage.query.filter_by(is_command=True).order_by(ChatMessage.id.desc()).limit(50)
        assert "ix_chat_message_viewer" in plan(last) and "TEMP B-TREE" not in plan(last)
        assert "ix_chat_message_commands" in plan(commands) and "TEMP B-TREE" not in plan(commands)
        assert db.session.execute(db.text("SELECT count(*) FROM sqlite_master WHERE name = 'ix_viewer_username'")).scalar() == 1
        ensure_schema()                                                     # and a second start changes nothing
        assert language_of("luna") == ""


def test_an_index_that_cannot_be_made_does_not_stop_the_start(api, log, monkeypatch):
    """Making one reads the whole table. With a damaged page in an old chat log the app started and only the search in it failed."""
    from sqlalchemy import text

    from tiknova import core
    with app.app_context():
        monkeypatch.setattr(core, "CreateIndex", lambda index, if_not_exists: text(f"CREATE INDEX IF NOT EXISTS {index.name} ON nothing_like_it (id)" if "chat" in index.name else "SELECT 1"))
        core.db.session.execute(text("DROP INDEX ix_chat_message_viewer"))
        core.db.session.commit()
        core.ensure_schema()
    assert any("ix_chat_message_viewer could not be made" in line for line in log)
    assert api.sim(type="chat", message="it works all the same")["success"]


def test_the_logs_do_not_repeat_the_picture_of_a_viewer(api, monkeypatch):
    from tiknova import state
    from tiknova.core import ChatMessage, LiveEvent, Viewer, db
    from tiknova.engine import dispatch, make_event
    monkeypatch.setattr(state, "run_async", lambda *_args: None)          # nothing is downloaded in a test
    picture = "https://p16.example/" + "x" * 200 + ".jpeg"
    dispatch(make_event("chat", "luna", "Luna", picture, message="hello"))
    dispatch(make_event("gift", "luna", "Luna", picture, gift="Rose", diamonds=1, count=1))
    with app.app_context():
        assert ChatMessage.query.one().avatar_url is None and LiveEvent.query.one().avatar_url is None
        db.session.add(ChatMessage(username="old_friend", nickname="Old Friend", avatar_url="https://p16.example/old.jpeg", message="from an earlier version"))
        db.session.add(LiveEvent(event_type="follow", username="old_friend", avatar_url="https://p16.example/old.jpeg"))
        db.session.commit()
        assert Viewer.query.filter_by(username="old_friend").first() is None
    assert [m["avatar_url"] for m in api.get("/api/chat")["messages"]] == ["https://p16.example/old.jpeg", picture]
    assert [e["avatar_url"] for e in api.get("/api/events")["events"]] == ["https://p16.example/old.jpeg", picture]


def test_the_streamer_says_how_long_the_logs_are_kept(api, monkeypatch):
    from datetime import timedelta

    from tiknova import logbook
    from tiknova.core import ChatMessage, LiveEvent, db, now
    monkeypatch.setattr(logbook, "BATCH", 3)
    gaps = []
    monkeypatch.setattr(logbook.time, "sleep", gaps.append)
    with app.app_context():
        for days in (400, 200, 100, 40, 40, 40, 40, 5, 0):
            db.session.add(ChatMessage(username="luna", message=str(days), created_at=now() - timedelta(days=days)))
        for days in (50, 60):
            db.session.add(LiveEvent(event_type="follow", username="luna", created_at=now() - timedelta(days=days)))
        db.session.commit()
        assert logbook.prune() == 0                                         # everything stays until somebody asks for less
        assert api.get("/api/logbook")["days"] == 0 and api.get("/api/logbook")["megabytes"] > 0
        assert api.post("/api/logbook", {"days": 12})["success"] is False
        assert api.post("/api/logbook", {"days": 30})["days"] == 30
        assert logbook.prune() == 8 and len(gaps) == 4                      # after every batch whoever waits may store something
        assert [m.message for m in ChatMessage.query.order_by(ChatMessage.id)] == ["5", "0"]
        assert LiveEvent.query.count() == 1                                 # the newest stays, so the numbers of the rows go on


def test_clearing_a_log_gives_the_disk_space_back_but_not_during_a_live(api, monkeypatch):
    from tiknova import logbook, paths
    from tiknova.core import ChatMessage, db
    from tiknova.tiktok import _status
    monkeypatch.setattr(logbook, "_cleared", threading.Event())             # another test may have cleared something
    with app.app_context():
        db.session.add_all([ChatMessage(username="luna", message="x" * 500) for _ in range(3000)])
        db.session.commit()
        db.session.execute(db.text("PRAGMA wal_checkpoint(TRUNCATE)"))
        db.session.commit()
        full = os.path.getsize(paths.DB_FILE)
        assert logbook.shrink() is False                                    # nothing was cleared
        assert api.post("/api/chat/clear")["success"]
        monkeypatch.setitem(_status, "state", "connected")
        assert logbook.shrink() is False and os.path.getsize(paths.DB_FILE) == full
        monkeypatch.setitem(_status, "state", "offline")
        assert logbook.shrink() is True and os.path.getsize(paths.DB_FILE) < full / 3
        assert logbook.shrink() is False
        api.sim(type="chat", message="and it goes on")
        assert ChatMessage.query.count() == 1
        api.post("/api/events/clear")
        assert logbook.shrink() is True


def test_a_limit_for_the_logs_works_at_once_and_makes_the_file_smaller(api, monkeypatch):
    """Otherwise somebody chooses 30 days, looks at the size next to it, and nothing has changed."""
    from tiknova import logbook
    monkeypatch.setattr(logbook, "_cleared", threading.Event())
    api.post("/api/logbook", {"days": 0})
    assert not logbook._cleared.is_set()
    api.post("/api/logbook", {"days": 90})
    assert logbook._cleared.is_set()                                        # wakes the thread that deletes, and gives the space back
    with app.app_context():
        assert logbook.shrink() is True


def test_a_full_disk_does_not_make_the_app_write_the_database_again_and_again(api, monkeypatch, log):
    from tiknova import logbook
    monkeypatch.setattr(logbook, "_cleared", threading.Event())
    api.post("/api/chat/clear")

    def full(_words):
        raise OSError("database or disk is full")
    monkeypatch.setattr(logbook, "text", full)
    with app.app_context(), pytest.raises(OSError):
        logbook.shrink()
    assert logbook._cleared.is_set()                                        # not forgotten
    pauses = []

    def sleep(seconds):
        pauses.append(seconds)
        if len(pauses) == 2:
            raise KeyboardInterrupt
    monkeypatch.setattr(logbook.time, "sleep", sleep)
    with pytest.raises(KeyboardInterrupt):
        logbook._watch()
    assert pauses[0] == logbook.CHECK_EVERY and sum("could not be tidied up" in line for line in log) == 1


# ── The pipeline next to everything that saves by itself ─────────────────────

def test_events_settings_and_pages_never_wait_for_each_other(client, log):
    """Every game has a thread that stores its state, the dashboard stores settings, and the events come through all of it. Two locks
    taken in different orders (a lock of the app and the database) stand still for fifteen seconds and then lose an event."""
    from tiknova.engine import ARCADE, dispatch, make_event
    problems, until = [], time.monotonic() + 3

    def busy(work):
        def run():
            turn = 0
            try:
                while time.monotonic() < until:
                    work(turn)
                    turn += 1
            except Exception as error:  # noqa: BLE001
                problems.append(repr(error))
        return threading.Thread(target=run, daemon=True)

    def events(turn):
        name = "viewer%d" % (turn % 7)
        dispatch(make_event("chat", name, message=str(turn % 4 + 1)))
        dispatch(make_event("gift", name, gift="Rose", diamonds=1, count=3))
        dispatch(make_event("like", name, count=10))

    def settings(turn):
        with app.app_context():
            cfg_set("probe%d" % (turn % 3), {"turn": turn})
            cfg_get("economy", {"a": 1})
        time.sleep(0.01)                                                    # SQLite lets one writer in at a time and is not fair

    games = [getattr(game, "key", None) or game.__name__.rsplit(".", 1)[1] for game in ARCADE]
    mine, theirs = app.test_client(), app.test_client()

    def dashboard(turn):
        game = games[turn % len(games)]
        assert mine.post(f"/api/{game}/config", json={"enabled": True, "volume": turn % 100}).status_code == 200, game
        time.sleep(0.01)

    def pages(turn):
        for path in ("/api/" + games[turn % len(games)], "/api/stats", "/api/chat", "/api/events"):
            assert theirs.get(path).status_code == 200, path

    threads = [busy(work) for work in (events, settings, dashboard, pages)]
    started = time.monotonic()
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(40)
    assert not [thread for thread in threads if thread.is_alive()], "something stands still"
    assert not problems, problems
    assert not [line for line in log if "could not be processed" in line or "locked" in line], log
    assert time.monotonic() - started < 14, "somebody waited until the database gave up"


@pytest.mark.parametrize("work", ["reads a setting for the first time", "stores a setting", "changes a setting"])
def test_whoever_writes_to_the_database_never_waits_for_the_lock_of_the_settings(work):
    """The other side may hold that lock and wait for the database: then both stand still until SQLite gives up after fifteen seconds."""
    from tiknova.core import ChatMessage, cfg_update, db
    writing, problems, waited = threading.Event(), [], []

    def message():
        with app.app_context():
            db.session.add(ChatMessage(username="luna", message="hello"))
            db.session.flush()                                              # from here on this thread holds the database
            writing.set()
            time.sleep(0.4)                                                 # time for the other one to take the lock and to want the database
            begun = time.monotonic()
            {"reads a setting for the first time": lambda: cfg_get("probe"), "stores a setting": lambda: cfg_set("probe", {"a": 1}),
             "changes a setting": lambda: cfg_update("probe", {"a": 1})}[work]()
            db.session.commit()
            waited.append(time.monotonic() - begun)

    def save():
        writing.wait(5)
        try:
            with app.app_context():
                cfg_set("another", {"b": 1})
        except Exception as error:  # noqa: BLE001
            problems.append(repr(error))
    threads = [threading.Thread(target=message), threading.Thread(target=save)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(40)
    assert not problems and waited and waited[0] < 5, (problems, waited)
    with app.app_context():
        assert ChatMessage.query.count() == 1 and cfg_get("another") == {"b": 1}


def test_an_event_costs_a_few_commits_and_no_more(api, run_now, request):
    """What an event costs is counted in commits, which is the same on every computer, and not in milliseconds."""
    from sqlalchemy import event as sa_event

    from tiknova.core import db
    commits = []

    def count(_connection):
        commits.append(1)
    with app.app_context():
        engine = db.engine
    sa_event.listen(engine, "commit", count)
    request.addfinalizer(lambda: sa_event.remove(engine, "commit", count))
    api.sim(type="join", username="luna")
    for kind, most in (("chat", 3), ("gift", 3), ("like", 2), ("follow", 3), ("join", 1)):
        api.sim(type=kind, username="luna")
        commits.clear()
        api.sim(type=kind, username="luna")
        assert len(commits) <= most, f"{kind}: {len(commits)} commits"


# ── What the pages and the documents say ─────────────────────────────────────

def test_a_problem_can_be_reported_from_the_app(client, monkeypatch):
    from urllib.parse import parse_qs, urlsplit

    from tiknova import misc
    opened = []
    monkeypatch.setattr(misc.webbrowser, "open_new_tab", opened.append)
    assert client.post("/api/app/report", json={}).get_json()["success"]
    link = urlsplit(opened[0])
    assert link.netloc + link.path == "github.com/Crypto90/TikNova/issues/new"
    form = parse_qs(link.query)["body"][0]
    assert misc.about_this_copy() in form and "What happened?" in form
    page = client.get("/").get_data(as_text=True)
    assert page.count('data-action="settings.report"') == 2                 # Settings and App Logs


def test_the_documents_count_the_overlays_as_the_app_does():
    from tiknova import pages
    count = sum(1 for overlay in pages.OVERLAYS if overlay["group"] not in ("Full-page games", "3D games"))
    readme = read("README.md")
    assert f"\n## {count} overlays\n" in readme and f"(#{count}-overlays)" in readme and f">{count} overlays<" in read("docs", "banner.svg")


def test_every_placeholder_of_a_chat_command_is_named_in_its_dialog():
    known = re.search(r"\n    values = \{(.*?)\n    \}", read("tiknova", "chatbot.py"), re.S).group(1)
    dialog = read("templates", "dashboard", "_modals.html")
    names = re.findall(r'^        "([a-z]+)":', known, re.M)
    assert len(names) >= 12 and not [name for name in names if f">{{{name}}}</code>" not in dialog]


def test_the_event_feed_is_documented_field_by_field(api, monkeypatch, run_now):
    from tiknova import eventfeed
    guide, got = read("docs", "event-api.md"), {}
    monkeypatch.setattr(eventfeed, "publish", lambda kind, data: got.setdefault(kind, set(data)))
    for kind in ("chat", "gift", "follow", "like", "share", "join", "subscribe", "emote", "viewer_count"):
        api.sim(type=kind, username="luna")
    always = set(re.findall(r"`([a-z_]+)`", re.search(r"^Every event about a viewer has (.*?)\. Up to", guide, re.M).group(1)))
    assert len(got) == 9
    for kind, fields in got.items():
        row = next(line for line in guide.splitlines() if line.startswith("|") and f"`{kind}`" in line)
        assert fields - (always if kind != "viewers" else set()) <= set(re.findall(r"`([a-z_]+)`", row)), kind


def test_small_places_get_a_small_picture():
    """The logo of 40 pixels and the chatbot's face loaded a picture of more than a megabyte."""
    small = ROOT / "static" / "icon-96.png"
    assert small.stat().st_size < 40_000 and (ROOT / "static" / "icon.png").exists()       # rows of older chat logs still name the big one
    for path in [*(ROOT / "templates").rglob("*.html"), *(ROOT / "static" / "js").rglob("*.js"), *(ROOT / "tiknova").glob("*.py")]:
        assert "/static/icon.png" not in path.read_text(encoding="utf-8"), path


def test_the_house_rules_are_found_by_the_tools_that_look_for_them():
    """Most of them look for AGENTS.md in the main folder and nowhere else."""
    assert ".agents/AGENTS.md" in read("AGENTS.md") and "## Rules that must hold" in read(".agents/AGENTS.md")


# ── Signed updates: ready, and switched on by a key ──────────────────────────

def sign_tool():
    import importlib.util
    spec = importlib.util.spec_from_file_location("sign_release", ROOT / "scripts" / "sign_release.py")
    tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tool)
    return tool


@pytest.mark.parametrize("secret, public, message, signature", [      # RFC 8032, 7.1, tests 1 to 3
    ("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60", "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
     "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
    ("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb", "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
     "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
    ("c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7", "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025", "af82",
     "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a")])
def test_signatures_follow_the_standard(secret, public, message, signature):
    from tiknova.signature import ORDER, is_signed
    tool, message, signature = sign_tool(), bytes.fromhex(message), bytes.fromhex(signature)
    assert tool.public_of(bytes.fromhex(secret)).hex() == public and tool.sign(bytes.fromhex(secret), message) == signature
    assert is_signed(public, message, signature)
    assert not is_signed(public, message + b"x", signature) and not is_signed(public, message, signature[:-1] + b"\x01")
    assert not is_signed("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c" if public[0] != "3" else "d7" + public[2:], message, signature)
    again = signature[:32] + (int.from_bytes(signature[32:], "little") + ORDER).to_bytes(32, "little")
    assert not is_signed(public, message, again) and not is_signed(public, message, b"") and not is_signed("ff" * 32, message, signature)


def test_with_a_key_only_signed_updates_are_installed(tmp_path, monkeypatch):
    import hashlib
    tool, secret = sign_tool(), b"\x07" * 32
    name, archive = "TikNova-Linux.tar.gz", tmp_path / "TikNova-Linux.tar.gz"
    download = {"name": name, "version": "9.9.9", "signature_url": updater.DOWNLOAD_PREFIX + "v9.9.9/" + name + ".sig", "sha256": ""}
    served = {}

    def get(url, **_options):
        return types.SimpleNamespace(text=served[url], raise_for_status=lambda: None)
    monkeypatch.setattr(updater.requests, "get", get)
    monkeypatch.delenv("TIKNOVA_UPDATE_FEED", raising=False)

    def verify(content=b"the program", signed=None, version="9.9.9", **changes):
        archive.write_bytes(content)
        checksum = hashlib.sha256(content).hexdigest()
        message = updater.statement(name, version, hashlib.sha256(signed if signed is not None else content).hexdigest())
        served[download["signature_url"]] = tool.sign(secret, message).hex() + "\n"
        updater._verify(str(archive), {**download, "sha256": checksum, **changes})

    verify(signature_url="")                                                # no key in the app: as before
    monkeypatch.setattr(updater, "PUBLIC_KEY", tool.public_of(secret).hex())
    verify()
    for wrong in ({"signed": b"another program"}, {"version": "9.9.8"}, {"signature_url": ""}, {"signature_url": "https://example.com/x.sig"}):
        with pytest.raises(updater.UpdateError, match="not signed"):
            verify(**wrong)
        assert not archive.exists()


def test_the_signing_tool_keeps_the_key_to_its_owner(tmp_path):
    key, file = tmp_path / "key", tmp_path / "TikNova-Windows.zip"
    file.write_bytes(b"program")
    run = lambda *words: subprocess.run([sys.executable, str(ROOT / "scripts" / "sign_release.py"), *words], env=dict(os.environ, TIKNOVA_RELEASE_KEY=str(key), PYTHONDONTWRITEBYTECODE="1"),
                                        capture_output=True, text=True, timeout=60, check=True).stdout
    said = run("key")
    assert key.read_text().strip() not in said and re.search(r'PUBLIC_KEY = "[0-9a-f]{64}"', said)
    assert sys.platform == "win32" or stat.S_IMODE(key.stat().st_mode) == 0o600
    assert run("key").splitlines()[-1] == said.splitlines()[-1]             # a second call does not make a new one
    assert run("v2.3.0", str(file)).strip() == "TikNova-Windows.zip.sig" and len((tmp_path / "TikNova-Windows.zip.sig").read_text().strip()) == 128
