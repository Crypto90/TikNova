"""The stream bar over a game and the control panel beside it (tiknova/cockpit.py, tiknova/panelwindow.py).

What lies over a game is only on Windows. Here tests/made_up_window.py speaks for the program of the game and tests/made_up_preview.py for the one with
the pictures; both are really started. ``Desk`` stands in for the windows of Windows. tests/real_cockpit.py tries the real ones before every release."""
import ctypes
import os
import re
import subprocess
import sys
import threading
import time
import types
from pathlib import Path

import pytest
from pretend_obs import PretendObs

import app as launcher
from tiknova import cockpit, core, gamewindow, hotkeys, lamp, obs, panelwindow, play, preview, previewwindow, tiktok
from tiknova.core import OVERLAY_HOST, app, cfg_get, cfg_set, get_settings, logger, role_counts, socketio

PANEL, GAME, OTHER, SECOND = 4711, 815, 99, 816      # the windows of TikNova, of the game (made_up_window.py), of some other program and of a second game
PLACE = [.02, .1, .4, .6]
FRAMED, FLAGS = 0x14CF0000, 0x10000000               # an ordinary window that can be seen; and one bit of it that is nobody's business


ROOT = Path(__file__).resolve().parent.parent


def read(*parts) -> str:
    return ROOT.joinpath(*parts).read_text(encoding="utf-8")


def until(what, seconds=10):
    end = time.monotonic() + seconds
    while not what():
        assert time.monotonic() < end, "it did not happen"
        time.sleep(.02)


def tick():
    with app.app_context():
        preview.tick()
        cockpit.tick()


class Desk:
    """Two screens with windows on them, and the functions of Windows that panelwindow.py uses. ``done`` is what happened, in its order."""

    def __init__(self):
        self.screens = {1: ((0, 0, 1920, 1080), (0, 0, 1920, 1040)), 2: ((1920, 0, 4480, 1440), (1920, 0, 4480, 1400))}
        self.boxes = {GAME: (100, 100, 1380, 860), OTHER: (0, 0, 1920, 1040), PANEL: (300, 200, 1500, 900)}
        self.styles, self.marks, self.order, self.owners = {PANEL: FRAMED}, {}, [GAME, OTHER, PANEL], {}
        self.small, self.maximised, self.keyboard, self.marking, self.comes, self.done, self.scale = False, False, GAME, True, True, [], 96
        self.ghosts, self.page, self.holds = True, "", 0                    # holds: how often a mark is not taken off

    def DisableProcessWindowsGhosting(self):
        self.ghosts = False

    def GetForegroundWindow(self):
        return self.keyboard

    def GetWindowThreadProcessId(self, window, process):
        process._obj.value = panelwindow.os.getpid() if window == PANEL else 5
        return 1

    def GetWindow(self, window, which):
        if which == 4:
            return self.owners.get(window)
        if window not in self.order:                                         # it is gone: Windows knows nothing beside it
            return None
        at = self.order.index(window) + (1 if which == 2 else -1)
        return self.order[at] if 0 <= at < len(self.order) else None

    def IsWindow(self, window):
        return window in self.order

    def IsIconic(self, _window):
        return self.small

    def SetWindowDisplayAffinity(self, window, mark):
        self.done.append(f"mark {mark}")
        if self.holds and not mark:
            self.holds -= 1
            return False
        if self.marking or not mark:
            self.marks[window] = mark
        return True

    def GetWindowDisplayAffinity(self, window, mark):
        mark._obj.value = self.marks.get(window, 0)
        return True

    def GetWindowLongPtrW(self, window, _which):
        return self.styles[window]

    def SetWindowLongPtrW(self, window, _which, style):
        assert -(1 << 31) <= style < 1 << 31
        self.done.append("style")
        self.styles[window] = style & 0xFFFFFFFF

    def GetWindowPlacement(self, window, placement):
        placement._obj.show, placement._obj.normal = 2 if self.small else 3 if self.maximised else 1, panelwindow.Rect(300, 200, 1500, 900)

    def SetWindowPlacement(self, window, placement):
        self.done.append(f"placed {placement._obj.show}")
        self.small, self.maximised = placement._obj.show == 7, bool(placement._obj.flags & 2)      # what it is once it is opened again
        self.boxes[window] = (-32000, -32000, -31840, -31972) if self.small else placement._obj.normal.all()

    def GetWindowRect(self, window, box):
        box._obj.left, box._obj.top, box._obj.right, box._obj.bottom = self.boxes[window]

    def MonitorFromRect(self, box, _how):
        there = box._obj.all()
        return next((number for number, (all_of_it, _free) in self.screens.items() if there[0] < all_of_it[2] and there[2] > all_of_it[0] and there[1] < all_of_it[3] and there[3] > all_of_it[1]), None)

    def MonitorFromWindow(self, window, _how):
        return self.MonitorFromRect(ctypes.byref(panelwindow.Rect(*self.boxes[window])), 0) or 1

    def GetMonitorInfoW(self, monitor, screen):
        screen._obj.all, screen._obj.free = (panelwindow.Rect(*part) for part in self.screens[monitor])

    def GetDpiForWindow(self, _window):
        return self.scale

    def ShowWindow(self, _window, how):
        self.done.append(f"shown {how}")
        self.small, self.boxes[PANEL] = False, (300, 200, 1500, 900)

    def SetWindowPos(self, window, behind, left, top, wide, high, how):
        assert how & panelwindow.ASLEEP                                      # nothing here ever takes the keyboard
        if not how & panelwindow.SAME_SIZE:
            self.boxes[window] = (left, top, left + wide, top + high)
            self.done.append("laid")
        if not how & panelwindow.SAME_ORDER:
            self.order.remove(window)
            self.order.insert(self.order.index(behind) + 1 if behind else 0, window)


@pytest.fixture()
def log(monkeypatch):
    """What is written into the app log during a test."""
    lines = []
    monkeypatch.setattr(logger, "handle", lambda record: lines.append(record.getMessage()))
    return lines


@pytest.fixture()
def clock(monkeypatch):
    now = types.SimpleNamespace(plus=0.0)
    made_up = types.SimpleNamespace(monotonic=lambda: time.monotonic() + now.plus, sleep=time.sleep)
    monkeypatch.setattr(cockpit, "time", made_up)
    return now


@pytest.fixture()
def desk(monkeypatch, tmp_path, api):
    """As in TikNova's own window on Windows, with everything made up. Everything that is told to the two programs is in ``desk.done`` as well."""
    system, programs = Desk(), tmp_path / "libs" / "games"
    programs.mkdir(parents=True)
    for name in play.PLAYABLE.values():
        (programs / (gamewindow.program(name) + ".exe")).touch()
    kind = types.SimpleNamespace(game="good", preview="good")

    def starts(script, how, folder):
        def start(command, **options):
            return subprocess.Popen([sys.executable, str(ROOT / "tests" / script), getattr(kind, how), str(tmp_path / (how + ".txt")), *command[1:]], **options)
        return types.SimpleNamespace(Popen=start, PIPE=subprocess.PIPE, DEVNULL=subprocess.DEVNULL, TimeoutExpired=subprocess.TimeoutExpired)
    main = types.SimpleNamespace(events=types.SimpleNamespace(shown=threading.Event()), url="http://127.0.0.1/")
    main.events.shown.set()
    monkeypatch.setitem(sys.modules, "webview", types.SimpleNamespace(windows=[main], screens=[], settings={}))
    monkeypatch.setattr(play, "_windows", {}), monkeypatch.setattr(play, "_closed", {})
    monkeypatch.setattr(gamewindow, "installed", lambda _name: str(tmp_path / "Game.exe"))
    monkeypatch.setattr(gamewindow, "subprocess", starts("made_up_window.py", "game", tmp_path))
    monkeypatch.setattr(gamewindow, "_let_through", lambda _process: None)
    monkeypatch.setattr(previewwindow, "possible", lambda: "")
    monkeypatch.setattr(previewwindow, "owner", lambda: PANEL)
    monkeypatch.setattr(previewwindow, "installed", lambda: str(tmp_path / "TikNovaPreview.exe"))
    monkeypatch.setattr(previewwindow, "subprocess", starts("made_up_preview.py", "preview", tmp_path))
    monkeypatch.setattr(previewwindow, "_let_through", lambda _process: "given")
    monkeypatch.setattr(cockpit, "paths", types.SimpleNamespace(resource=lambda *parts: str(tmp_path.joinpath(*parts))))
    monkeypatch.setattr(cockpit, "_build", lambda: 22631)
    monkeypatch.setattr(panelwindow, "_system", lambda: system)

    say, tell, sends = gamewindow.GameWindow._say, previewwindow.Helper.say, cockpit.emit

    def game_told(window, *words):
        if words[0] not in ("tell", "answer"):
            system.done.append("game: " + " ".join(map(str, words)))
        if words[0] == "give" and system.comes:
            system.keyboard = int(words[1])
        elif words[0] == "front":
            system.keyboard = window.handle
        say(window, *words)

    def page_told(event, data, to=None):
        if event == "cockpit" and data["panel"] != system.page:
            system.page = data["panel"]
            system.done.append("page: " + (system.page or "as before"))
        sends(event, data, to=to)

    def preview_told(helper, line):
        if line.split()[0] not in ("ping", "tell", "answer", "busy"):
            system.done.append("preview: " + line)
        tell(helper, line)
    monkeypatch.setattr(gamewindow.GameWindow, "_say", game_told)
    monkeypatch.setattr(previewwindow.Helper, "say", preview_told)
    monkeypatch.setattr(cockpit, "emit", page_told)

    def begin(game="home", on=True, **more):
        """The preview runs, LIVE Studio is there, the feature is on and a game is open."""
        api.post("/api/preview/place", {"at": 1, "place": None})
        until(lambda: api.get("/api/preview")["preview"]["native"] == "yes" or tick())
        preview._now.helper.say("tell program studio 1")
        until(lambda: preview._now.programs["studio"] == 1)
        assert api.post(f"/api/{game}/config", {"enabled": True})["success"]
        system.done.clear()
        if on:
            assert api.post("/api/cockpit", {"on": True, **more})["success"]
        assert api.post("/api/play/open", {"game": game, "shape": "last"})["window"] == "app"
        tick()
        system.window = play._windows[game]
        return system.window

    def opened():
        """F8 in the game, and the page says where the picture belongs."""
        system.window._say("tell", "key F8")
        until(lambda: state()["panel"] == "opening" or state()["panel"] == "open")
        api.post("/api/cockpit/place", {"at": 1000, "place": PLACE})
        until(lambda: state()["panel"] == "open")
        system.done_opening, system.done = system.done, []

    def closed():
        until(lambda: not state()["panel"] and not cockpit._now.moving)

    def state():
        return api.get("/api/cockpit")["cockpit"]

    def bar():
        return api.get("/api/cockpit/bar")["bar"]
    system.kind, system.begin, system.opened, system.closed, system.state, system.bar = kind, begin, opened, closed, state, bar
    yield system
    play.close_all()
    cockpit.forget()
    preview.forget()


def looks(desk):
    """Everything of TikNova's window that must be the same afterwards."""
    return desk.boxes[PANEL], desk.styles[PANEL], desk.order[:], desk.small, desk.marks.get(PANEL, 0)


# ── Off, on, and what there is ───────────────────────────────────────────────

def test_off_until_the_streamer_wants_it(desk):
    desk.begin(on=False)
    assert [line for line in desk.done if line.startswith("game")] == ["game: keys 0 0 0"]      # the program is told that there is nothing, and that is all
    assert desk.state() == {"can": "yes", "on": False, "bar": True, "chat": True, "gift_from": 1000, "key": "F8", "game": "home", "name": play.PLAYABLE["home"], "refused": "", "panel": "",
                            "drives": "yes", "picture": ""}
    desk.window._say("tell", "key F8")
    time.sleep(.3)
    assert desk.state()["panel"] == "" and desk.keyboard == GAME and "mark 17" not in desk.done


def test_switched_on_the_bar_comes_and_goes_with_its_switches(api, desk):
    window = desk.begin()
    top, chat = "http://localhost/streambar/top", "http://localhost/streambar/chat"
    assert f"game: bar {top} {chat}" in desk.done and "game: keys 1 1 1" in desk.done
    until(lambda: cockpit._now.shown == {window})
    desk.done.clear()
    api.post("/api/cockpit", {"chat": False}), api.post("/api/cockpit", {"bar": False}), api.post("/api/cockpit", {"bar": True}), api.post("/api/cockpit", {"gift_from": 1}), api.post("/api/cockpit", {"on": False})
    assert desk.done == [f"game: bar {top} -", "game: bar none", f"game: bar {top} -", "game: bar none", "game: keys 0 0 0"] and cockpit._now.shown == set()


@pytest.mark.parametrize("value", [{}, {"on": 1}, {"on": "yes"}, {"gift_from": True}, {"gift_from": 0}, {"gift_from": 1_000_001}, {"gift_from": 5.5}, {"panel": "open"}, {"on": True, "more": 1}, {"chat": None}])
def test_what_is_not_allowed_changes_nothing(api, value):
    before = api.get("/api/cockpit")["cockpit"]
    assert api.post("/api/cockpit", value) == {"success": False, "error": "Unknown action."} and api.get("/api/cockpit")["cockpit"] == before


@pytest.mark.parametrize("value", [{"at": "now", "place": PLACE}, {"at": 1, "place": [0, 0, 2, 1]}, {"at": 1, "place": [0, 0, 1]}, {"at": -1, "place": None}, {"at": True, "place": None}, {"place": None}])
def test_a_place_that_is_none_is_refused(api, value):
    assert not api.post("/api/cockpit/place", value)["success"]


def test_where_it_cannot_be_it_says_why(api, desk, monkeypatch):
    assert desk.state()["can"] == "yes"
    monkeypatch.setattr(cockpit, "_build", lambda: 18363)
    assert desk.state()["can"] == "old"
    monkeypatch.setattr(cockpit, "_build", lambda: 22631)
    monkeypatch.setattr(cockpit, "paths", types.SimpleNamespace(resource=lambda *_parts: "/nowhere"))
    assert desk.state()["can"] == "missing"
    monkeypatch.setattr(previewwindow, "possible", lambda: "system")
    assert desk.state()["can"] == "system"


def test_a_program_from_before_the_bar_goes_on_without_it(desk, log):
    desk.kind.game = "old"
    window = desk.begin()
    assert window.handle == 0 and not [line for line in desk.done if line.startswith("game")] and any("from an older version" in line for line in log)


def test_f8_that_belongs_to_a_hotkey_of_hers_stays_there(desk, monkeypatch):
    window = desk.begin()
    monkeypatch.setattr(hotkeys, "entries", lambda: [{"keys": "f8", "rule_id": 1}])
    assert desk.state()["key"] == "" and "game: keys 0 1 1" in desk.done
    window._say("tell", "key F8")                                              # the round button in the game says the same
    until(lambda: desk.state()["panel"])


# ── The panel opens and closes ───────────────────────────────────────────────

def test_f8_opens_the_panel_and_f8_closes_it_and_nothing_else_has_changed(api, desk, sockets):
    window, page = desk.begin(), sockets("dashboard")
    with app.app_context():
        before, settings, place = looks(desk), cfg_get("home"), cfg_get(play.PLACES)
    desk.done.clear()
    desk.opened()
    seen = [line for line in desk.done_opening if not line.startswith("preview: word")]
    assert seen[:9] == ["mark 17", "game: drive 1", "page: opening", "preview: veil 1", "style", "laid", "mark 17", "game: give 4711", "preview: game 815 0.020000 0.100000 0.400000 0.600000"]      # out of the recordings before the page is anything else
    assert seen[9:] in ([], ["page: open"]) and not desk.ghosts
    assert [line for line in desk.done_opening if line.startswith("preview: word")][-1] == "preview: word panel F8"
    assert desk.boxes[PANEL] == (0, 0, 1920, 1040) and desk.order == [GAME, PANEL, OTHER] and desk.keyboard == PANEL and desk.marks[PANEL] == 0x11      # behind the game, without the taskbar
    assert desk.styles[PANEL] == FRAMED & ~0x00CF0000 | 0x80000000
    until(lambda: desk.state()["picture"] == "on")
    window._say("tell", "key F8")
    desk.closed()
    assert desk.done == ["game: front", "game: drive 0", "page: as before", "style", "laid", "mark 0", "preview: game none", "preview: veil 0"]
    assert looks(desk) == before and desk.keyboard == GAME
    told = [data["panel"] for name, data in page.events() if name == "cockpit"]
    assert [now for now, last in zip(told, ["", *told]) if now != last] == ["opening", "open", ""]
    with app.app_context():
        assert cfg_get("home") == settings and cfg_get(play.PLACES) == place and "panel" not in cfg_get("cockpit")


def test_over_a_game_that_fills_the_screen_it_covers_the_taskbar(desk):
    desk.boxes[GAME] = (1920, 0, 4480, 1440)
    desk.begin()
    desk.opened()
    assert desk.boxes[PANEL] == (1920, 0, 4480, 1440)


def test_nobody_sees_the_panel_in_the_page_before_or_after(api, desk, sockets, monkeypatch):
    """TikNova's window is back in the recordings only when the page has its old shape again, or does not say so for a moment."""
    monkeypatch.setattr(cockpit, "LAST_LOOK", 5)
    window, _page = desk.begin(), sockets("dashboard")
    desk.opened()
    window._say("tell", "key F8")
    until(lambda: "page: as before" in desk.done)
    time.sleep(.2)
    assert "mark 0" not in desk.done and "laid" not in desk.done and desk.keyboard == GAME
    api.post("/api/cockpit/place", {"at": 2000, "place": None})
    until(lambda: "preview: veil 0" in desk.done, 2)
    desk.closed()


@pytest.mark.parametrize("before", ["shown", "maximised"])
def test_minimised_while_it_was_the_panel_it_stays_so_and_has_its_old_place(desk, before):
    """Win+D, or a click on TikNova in the taskbar: Windows says 32000 dots outside of every screen then, and the panel was no place of hers."""
    desk.maximised = before == "maximised"
    desk.begin()
    desk.opened()
    desk.small, desk.boxes[PANEL] = True, (-32000, -32000, -31840, -31972)
    desk.window._say("tell", "active")
    desk.closed()
    assert desk.done.index("placed 7") < desk.done.index("mark 0") and desk.small and "laid" not in desk.done and desk.styles[PANEL] == FRAMED
    assert desk.maximised is (before == "maximised")                             # what it is when she opens it again


def test_f8_in_a_second_game_opens_the_panel_beside_that_one(desk, api):
    first = desk.begin()
    before = looks(desk)
    desk.opened()
    desk.kind.game = "second"
    assert api.post("/api/play/open", {"game": "lamp", "shape": "last"})["window"] == "app"
    second = play._windows["lamp"]
    until(lambda: second.handle == SECOND)
    tick()
    desk.boxes[SECOND], desk.keyboard = (2000, 100, 3280, 860), SECOND
    desk.order.insert(0, SECOND)
    desk.done.clear()
    second._say("tell", "key F8")
    until(lambda: desk.state()["game"] == "lamp" and desk.state()["panel"] == "opening")
    api.post("/api/cockpit/place", {"at": 2000, "place": PLACE})
    until(lambda: desk.state()["panel"] == "open")
    lines = [line for line in desk.done if line.startswith("game: ") and "bar" not in line and "keys" not in line]
    assert lines == ["game: drive 0", "game: drive 1", "game: give 4711"]        # the first one is not brought before the one she plays
    assert desk.boxes[PANEL] == (1920, 0, 4480, 1400) and desk.order[:2] == [SECOND, PANEL] and first.open
    second._say("tell", "key F8")
    desk.closed()
    assert desk.keyboard == SECOND and (desk.boxes[PANEL], desk.styles[PANEL]) == before[:2] and desk.marks[PANEL] == 0


@pytest.mark.parametrize("how", ["small", "maximised", "behind the other", "over the game", "screen gone"])
def test_tiknovas_window_is_put_back_however_it_was(api, desk, how):
    desk.begin()
    if how == "small":
        desk.small, desk.boxes[PANEL] = True, (-32000, -32000, -31840, -31972)
    elif how == "maximised":
        desk.maximised, desk.boxes[PANEL], desk.styles[PANEL] = True, (-8, -8, 1928, 1048), FRAMED | 0x01000000
    elif how == "over the game":
        desk.order = [PANEL, GAME, OTHER]                                       # a click into the game does not always bring it up
    elif how == "screen gone":
        desk.boxes[PANEL] = (2000, 100, 3000, 900)
    before = looks(desk)
    desk.opened()
    if how == "screen gone":
        del desk.screens[2]
    api.post("/api/cockpit/close", {"then": ""})
    desk.closed()
    if how == "screen gone":
        assert desk.boxes[PANEL] == (460, 120, 1460, 920) and desk.styles[PANEL] == FRAMED
    elif how == "over the game":
        assert desk.order[0] == GAME and desk.boxes[PANEL] == before[0]
    else:
        assert looks(desk) == before


@pytest.mark.parametrize("why", ["mark", "front"])
def test_where_it_cannot_open_she_keeps_her_game(api, desk, log, clock, why):
    window = desk.begin()
    page_before = looks(desk)
    desk.marking, desk.comes = why != "mark", why != "front"
    desk.done.clear()
    window._say("tell", "key F8")
    until(lambda: cockpit._now.note)
    desk.closed()
    lines = [line for line in desk.done if line.startswith(("game: d", "page")) or line in ("laid", "game: front")]
    assert lines == ([] if why == "mark" else ["game: drive 1", "page: opening", "laid", "game: drive 0", "game: front", "page: as before", "laid"])      # nothing at all, or the wheel first: she is still in the game
    assert looks(desk) == page_before and any("stays closed" in line for line in log)
    note = desk.bar()["note"]
    assert note == cockpit.NOTES[why] and desk.state()["refused"] == ("mark" if why == "mark" else "")
    clock.plus = 7
    tick()
    assert desk.bar()["note"] == ""
    if why == "mark":                                                             # what Windows does not hide is not there at all, until TikNova starts again
        assert desk.done[-2:] == ["game: bar none", "game: keys 0 0 0"] or {"game: bar none", "game: keys 0 0 0"} <= set(desk.done)


def test_whatever_goes_wrong_tiknova_can_be_closed_afterwards(desk, monkeypatch):
    """As long as windows are being laid TikNova refuses to close. One fault on the way kept that for ever: neither its cross nor Alt and F4 did anything."""
    window, desk.comes = desk.begin(), False
    monkeypatch.setattr(cockpit, "_say_note", lambda _what: 1 / 0)
    desk.done.clear()
    window._say("tell", "key F8")
    until(lambda: "mark 0" in desk.done)
    until(lambda: not cockpit._moving.locked())
    assert cockpit.leave() is False and desk.keyboard == GAME


def test_whoever_goes_elsewhere_while_the_panel_is_coming_stays_there(desk, monkeypatch):
    """F8, and F9 or Alt+Tab at once after it: the game must not come back over LIVE Studio, and Windows is not to blame for anything."""
    window, lay = desk.begin(), panelwindow.lay
    before, desk.comes = looks(desk), False

    def laid(whole):
        why, desk.keyboard = lay(whole), OTHER
        return why
    monkeypatch.setattr(panelwindow, "lay", laid)
    desk.done.clear()
    window._say("tell", "key F8")
    until(lambda: "mark 0" in desk.done)
    desk.closed()
    assert "laid" in desk.done and "game: front" not in desk.done and desk.keyboard == OTHER and "game: drive 0" in desk.done and looks(desk) == before
    assert desk.bar()["note"] == ""


def test_whoever_presses_twice_means_it_once(desk, monkeypatch):
    window = desk.begin()
    monkeypatch.setattr(cockpit, "FIRST_PLACE", .6)
    window._say("tell", "key F8"), window._say("tell", "key F8"), window._say("tell", "active")
    until(lambda: desk.state()["panel"] == "open")
    time.sleep(.3)
    assert desk.state()["panel"] == "open" and desk.done.count("game: give 4711") == 1


def test_coming_back_to_the_game_by_the_taskbar_closes_the_panel(desk):
    window = desk.begin()
    desk.opened()
    window._say("tell", "active")
    desk.closed()
    window._say("tell", "active")                                                # said at every closing
    time.sleep(.2)
    assert desk.done.count("game: drive 0") == 1 and desk.done.count("game: front") == 1


@pytest.mark.parametrize("then", ["", "levels"])
def test_the_page_can_close_it_and_go_to_the_levels(api, desk, then):
    desk.begin()
    assert api.post("/api/cockpit/close", {"then": then})["error"] == "Unknown action." and not api.post("/api/cockpit/close", {"then": "shop"})["success"]
    desk.opened()
    assert api.post("/api/cockpit/close", {"then": then})["cockpit"]["panel"] == ""
    assert ("game: levels" in desk.done) is bool(then) and (not then or desk.done.index("game: levels") > desk.done.index("mark 0"))


@pytest.mark.parametrize("how", ["closed", "crashed"])
def test_when_the_game_is_gone_tiknova_stays_in_front_and_unseen(desk, how):
    """What stood there a moment ago was hers alone, and she did not ask for anything else to be shown: the mark stays until she goes somewhere else."""
    window = desk.begin("lamp")
    desk.opened()
    assert lamp._lent
    if how == "closed":
        window._say("tell", "closed")
    else:
        window._process.kill()
    desk.order.remove(GAME)
    desk.closed()
    assert "game: front" not in desk.done and desk.boxes[PANEL] == (300, 200, 1500, 900) and desk.styles[PANEL] == FRAMED and desk.order == [PANEL, OTHER] and not lamp._lent
    assert desk.state()["game"] == "" and desk.keyboard == PANEL
    for keyboard in (PANEL, 0):                                                   # 0: between two windows there is a moment without any
        desk.keyboard = keyboard
        tick()
        assert desk.marks[PANEL] == 0x11 and "preview: veil 0" not in desk.done
    desk.keyboard = OTHER
    tick(), tick()
    assert desk.marks[PANEL] == 0 and desk.done[-2:] == ["mark 0", "preview: veil 0"]


@pytest.mark.parametrize("small", [False, True])
def test_when_the_game_is_gone_and_she_is_somewhere_else_nothing_comes_up(desk, small):
    desk.begin()
    if small:
        desk.small, desk.boxes[PANEL] = True, (-32000, -32000, -31840, -31972)
    desk.opened()
    desk.keyboard, desk.order = OTHER, [OTHER, GAME, PANEL]                       # she has clicked LIVE Studio in the taskbar
    desk.window._process.kill()
    desk.order.remove(GAME)
    desk.closed()
    assert desk.order == [OTHER, PANEL] and desk.small is small and desk.marks[PANEL] == 0 and desk.done[-1] == "preview: veil 0"


def test_the_panel_opens_again_out_of_a_window_that_still_has_its_mark(desk, api):
    desk.begin()
    desk.opened()
    desk.window._process.kill()
    desk.order.remove(GAME)
    desk.closed()
    desk.order.insert(0, GAME)
    assert api.post("/api/play/open", {"game": "home", "shape": "last"})["window"] == "app"
    desk.window, desk.keyboard = play._windows["home"], GAME
    until(lambda: desk.window.handle == GAME)
    tick()
    desk.opened()
    desk.window._say("tell", "key F8")
    desk.closed()
    assert desk.marks[PANEL] == 0 and desk.boxes[PANEL] == (300, 200, 1500, 900) and desk.styles[PANEL] == FRAMED


def test_a_page_that_hangs_gives_the_game_back_but_one_behind_live_studio_may_sleep(desk, clock):
    desk.begin()
    desk.opened()
    clock.plus = 8
    tick()
    assert desk.state()["panel"] == "open"
    desk.keyboard = OTHER                                                         # LIVE Studio is in front for a long time
    clock.plus = 60
    tick()
    desk.keyboard = PANEL
    clock.plus = 66
    tick()
    assert desk.state()["panel"] == "open"                                       # and has a moment again before it has to answer
    clock.plus = 72
    tick()
    desk.closed()
    assert desk.keyboard == GAME


def test_a_computer_that_was_asleep_does_not_look_like_a_page_that_hangs(desk, clock):
    desk.begin()
    desk.opened()
    tick()
    clock.plus = 3600                                                             # the thread of the bar wakes up before the page has said anything
    tick()
    time.sleep(.2)
    assert desk.state()["panel"] == "open" and desk.keyboard == PANEL
    for seconds in (5, 11):
        clock.plus = 3600 + seconds
        tick()
    desk.closed()                                                                 # but one that goes on saying nothing does hang
    assert desk.keyboard == GAME


def test_a_mark_that_windows_does_not_take_off_is_tried_again(desk, log):
    """Else TikNova would be missing in every recording from then on, and nobody would know."""
    window = desk.begin()
    before = looks(desk)
    desk.opened()
    desk.holds = 3
    window._say("tell", "key F8")
    desk.closed()
    assert desk.marks[PANEL] == 0x11
    for _ in range(3):
        tick()
    assert looks(desk) == before and len([line for line in log if "The mark against recordings stays" in line]) == 1
    desk.done.clear()
    tick()
    assert not desk.done


def test_a_dialog_over_the_picture_hides_it_and_an_old_answer_does_not_bring_it_back(api, desk):
    desk.begin()
    desk.opened()
    api.post("/api/cockpit/place", {"at": 1200, "place": None})
    assert desk.done == ["preview: game none"]
    cockpit._now.spoken = 0
    api.post("/api/cockpit/place", {"at": 1100, "place": PLACE})                # overtaken on the way
    assert desk.done == ["preview: game none"] and cockpit._now.spoken          # but it is a sign of life: so it is for some seconds after the clock of the computer was set back
    api.post("/api/cockpit/place", {"at": 1300, "place": PLACE})
    assert desk.done[-1] == "preview: game 815 0.020000 0.100000 0.400000 0.600000"


def test_the_programs_with_the_pictures_say_f8_too(desk):
    desk.begin()
    desk.opened()
    preview._now.helper.say("tell pressed F8")
    desk.closed()


def test_a_preview_that_starts_again_hears_first_that_nothing_of_it_may_be_seen(desk):
    desk.begin()
    desk.opened()
    desk.done.clear()
    preview._now.helper._process.kill()
    until(lambda: any(line.startswith("preview: game 815") for line in desk.done) or tick())
    lines = [line for line in desk.done if line.startswith("preview")]
    assert lines[0] == "preview: veil 1" and desk.state()["panel"] == "open"


def test_a_preview_that_does_not_hide_is_ended_before_the_panel_comes(api, desk, monkeypatch):
    """Its window belongs to TikNova's and comes to the front with it, and one that hangs does not hear that it should go. Only its end takes it away."""
    desk.kind.preview = "slow"
    desk.begin()
    api.post("/api/preview/place", {"at": 2, "place": PLACE})                    # a page of LIVE Studio lies in the dashboard
    old, there = preview._now.helper, []
    lay = panelwindow.lay
    monkeypatch.setattr(panelwindow, "lay", lambda *given: there.append(old._process.poll() is None) or lay(*given))
    desk.kind.preview = "good"                                                   # the next one works
    desk.opened()
    assert there == [False] and desk.state()["panel"] == "open"
    until(lambda: any(line.startswith("preview: game 815") for line in desk.done_opening + desk.done) or tick())
    lines = [line for line in desk.done_opening + desk.done if line.startswith("preview: ") and not line.startswith("preview: word")]
    assert lines[:2] == ["preview: veil 1", "preview: veil 1"] and preview._now.helper is not old      # the first one never answered, and the second one heard it before anything else


def test_an_answer_to_an_older_line_proves_nothing(desk):
    """F8 twice, while the program is busy: it still has to show its windows and hide them again, and only what it says last counts."""
    desk.begin()
    with app.app_context():
        assert preview.veil(True)
        preview._now.helper.say("busy .7")
        assert not preview.veil(False)
        lines = Path(preview._now.helper._command[0]).with_name("preview.txt")
        assert preview.veil(True) and [line for line in lines.read_text(encoding="utf-8").splitlines() if line.startswith("veil")] == ["veil 1", "veil 0", "veil 1"]
    assert preview._now.covered and not preview._now.unanswered


def test_a_slow_preview_that_tiknova_ends_is_not_left_alone(desk):
    """Three crashes in ten minutes and it is not started again. Every F8 with a program that needs too long was counted as one of them."""
    desk.kind.preview = "slow"
    desk.begin()
    for _ in range(preview.STARTS + 1):
        old = preview._now.helper
        assert preview.veil(True)
        until(lambda: preview._now.helper not in (old, None) and preview._now.native == "yes" or tick())      # noqa: B023 - asked at once
    assert desk.state()["panel"] == "" and preview.beside_state() != "missing"


def test_a_preview_that_cannot_be_ended_keeps_the_panel_closed(desk, monkeypatch, log):
    desk.kind.preview = "slow"
    window = desk.begin()
    before = looks(desk)
    monkeypatch.setattr(previewwindow.Helper, "gone", lambda _helper, _seconds: False)
    desk.done.clear()
    window._say("tell", "key F8")
    until(lambda: cockpit._now.note)
    desk.closed()
    assert "laid" not in desk.done and "game: give 4711" not in desk.done and looks(desk) == before
    assert desk.bar()["note"] == cockpit.NOTES["front"] and any("hangs" in line for line in log)


def test_a_preview_that_is_missing_says_so_and_the_panel_works(desk, monkeypatch, api):
    monkeypatch.setattr(previewwindow, "possible", lambda: "missing")
    assert api.post("/api/cockpit", {"on": True})["success"] and api.post("/api/play/open", {"game": "home", "shape": "last"})["window"] == "app"
    desk.window = play._windows["home"]
    tick()
    desk.opened()
    assert desk.state()["picture"] == "missing"


# ── TikNova is closed ────────────────────────────────────────────────────────

def test_closing_tiknova_beside_a_game_closes_only_the_panel(api, desk):
    desk.begin()
    assert cockpit.leave() is False
    desk.opened()
    assert panelwindow.before() == {"x": 300, "y": 200, "width": 1200, "height": 700}      # never the size of the panel
    desk.scale = 144
    assert panelwindow.before() == {"x": 200, "y": 133, "width": 800, "height": 467}
    assert cockpit.leave() is True
    desk.closed()
    assert cockpit.leave() is False and panelwindow.before() is None


def test_alt_f4_in_the_panel_is_refused_and_nobody_is_asked(monkeypatch):
    from test_round2_app import Toolkit
    fake = Toolkit()
    monkeypatch.setitem(sys.modules, "webview", fake)
    monkeypatch.setattr(launcher.time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(launcher, "_stream_would_notice", lambda: True)
    monkeypatch.setattr(cockpit, "leave", lambda: True)
    answers, size = [], []

    def while_open():
        with app.app_context():
            size.append((get_settings().window_width, get_settings().window_x))
        fake.windows[0].width = 1920
        answers.extend(call() for call in fake.windows[0].events.closing.calls)
        answers.append(fake.windows[0].confirm_close)
        with app.app_context():
            size.append((get_settings().window_width, get_settings().window_x))
    fake.while_open = while_open
    assert launcher._open_window("http://127.0.0.1/", launcher._NoSplash())
    assert answers == [False, False] and size[0] == size[1]
    assert cockpit._now.closing                                                   # it was closed after all


def test_a_bar_over_a_game_is_no_page_on_stream(sockets):
    page = sockets("bar")
    assert role_counts().get("bar") == 1 and not launcher._stream_would_notice()
    page.disconnect()


# ── F9 in the game ───────────────────────────────────────────────────────────

def test_f9_goes_to_live_studio_and_the_way_back_leads_to_the_game(desk):
    window = desk.begin()
    desk.done.clear()
    window._say("tell", "key F9")
    until(lambda: "preview: go studio" in desk.done)
    assert desk.done.index("preview: home 815") < desk.done.index("preview: go studio") and "game: drive 1" not in desk.done and desk.state()["panel"] == ""
    until(lambda: not preview._now.waiting)
    preview._now.helper.say("tell went back")
    until(lambda: not preview._now.away)
    with app.app_context():
        preview.switch("program")                                                # and from the dashboard it leads to the dashboard again
    assert desk.done.index("preview: home 0") > desk.done.index("preview: home 815")


@pytest.mark.parametrize("became, words", [("gone", "LIVE Studio is not running."), ("refused", "Windows does not let TikNova bring LIVE Studio to the front. Click it in the taskbar.")])
def test_what_became_of_f9_stands_in_the_bar_for_a_moment(desk, clock, sockets, became, words):
    window, page = desk.begin(), sockets("bar")
    preview._now.helper.say("answer " + became)
    window._say("tell", "key F9")
    until(lambda: (cockpit._now.bar or {}).get("note") == words)                  # the page has been told, not only that there is something to tell
    clock.plus = 7
    tick()
    assert [data["note"] for name, data in page.events() if name == "bar"][-2:] == [words, ""]


def test_f9_is_only_heard_where_it_leads_somewhere(desk):
    desk.begin()
    assert "game: keys 1 1 1" in desk.done
    preview._now.helper.say("tell key 0 1409")                                   # another program has F9
    until(lambda: "game: keys 1 0 1" in desk.done or tick())


# ── The wheel is lent ────────────────────────────────────────────────────────

def test_the_ship_of_lamplighter_drives_whatever_was_pressed_before(api, monkeypatch):
    now = types.SimpleNamespace(at=1000.0)
    monkeypatch.setattr(lamp, "clock", lambda: now.at)
    api.post("/api/lamp/config", {"enabled": True, "autopilot": False})
    api.post("/api/lamp/reset")
    with app.app_context():
        stored = cfg_get("lamp")

    def run(seconds):
        with app.app_context():
            for _ in range(seconds * 10):
                now.at += .1
                lamp.tick()
    run(1)
    assert lamp._ship["mode"] == "hand"
    api.post("/api/lamp/steer", {"x": 1, "y": 0})
    lamp.lend(True)
    api.post("/api/lamp/steer", {"x": 1, "y": 0}), api.post("/api/lamp/goto", {"x": 1, "y": 1})      # a key that is still held
    at = lamp._ship["x"], lamp._ship["y"]
    run(2)
    assert lamp._ship["mode"] == "auto" and (lamp._ship["x"], lamp._ship["y"]) != at
    lamp.lend(False)
    run(4)
    assert lamp._ship["mode"] == "hand" and lamp._ship["goto"] is None
    with app.app_context():
        assert cfg_get("lamp") == stored


def test_a_game_that_is_switched_off_does_not_say_that_it_drives(api, desk):
    desk.begin("lamp")
    assert desk.state()["drives"] == "yes"
    api.post("/api/lamp/config", {"enabled": False})
    desk.opened()
    assert desk.state()["drives"] == "off" and "preview: word drives The game is switched off." in desk.done_opening
    desk.done.clear()
    api.post("/api/lamp/config", {"enabled": True})
    cockpit._wake.set()
    tick()
    assert desk.state()["drives"] == "yes" and "preview: word drives Automatic mode is driving" in desk.done


# ── The bar ──────────────────────────────────────────────────────────────────

def test_the_bar_says_how_the_live_is(api, monkeypatch):
    how = types.SimpleNamespace(state="disconnected")
    monkeypatch.setattr(tiktok, "status", lambda: {"state": how.state, "error": ""})
    monkeypatch.setattr(tiktok, "connect", lambda _name: None)
    api.post("/api/settings", {"tiktok_username": "Tester"})

    def live():
        api.get("/api/preview")
        return api.get("/api/cockpit/bar")["bar"]["live"]
    assert live() == "off"
    for state, words in (("connected", "on"), ("paused", "paused"), ("connecting", "on"), ("connected", "on"), ("offline", "off")):      # a break in the connection is no end
        how.state = state
        assert live() == words, state


def test_a_page_of_the_bar_starts_with_what_was_said(api, sockets):
    for number in range(7):
        api.sim(type="chat", username="pete", nickname="Pixel Pete", message=f"word {number}")
    answer = api.get("/api/cockpit/bar")
    assert [row["message"] for row in answer["chat"]] == [f"word {number}" for number in (6, 5, 4, 3, 2)] and answer["chat"] == api.get("/api/chat?limit=5")["messages"]
    assert answer["stats"]["messages"] == 7 and set(answer["bar"]) == {"live", "mic", "key", "chat", "gift_from", "program", "match", "note"}


def test_a_bar_that_has_failed_comes_back(api, desk, clock):
    """Its page may end once in a long stream. It is asked for again after a moment, but not for ever."""
    window = desk.begin()
    asks = "game: bar http://localhost/streambar/top http://localhost/streambar/chat"

    def fails():
        until(lambda: window in cockpit._now.shown)
        desk.done.clear()
        window._say("tell", "bar refused its page has ended")
        until(lambda: window not in cockpit._now.shown)
        tick()

    def later(seconds):
        clock.plus += seconds
        tick()
    for _ in range(2):
        fails()
        assert asks not in desk.done                                              # not at once
        later(11)
        assert desk.done.count(asks) == 1
    fails()
    for _ in range(5):
        later(60)
    assert asks not in desk.done                                                  # three times within ten minutes: it does not work here
    later(600)
    assert desk.done.count(asks) == 1
    fails()
    api.post("/api/cockpit", {"bar": False}), api.post("/api/cockpit", {"bar": True})
    assert desk.done.count(asks) == 1                                             # whoever switches it on again wants to see it now


def test_the_bar_is_told_only_what_is_new(api, desk, sockets):
    page = sockets("bar")
    desk.begin()
    page.events()
    tick(), tick(), desk.state()
    assert [name for name, _data in page.events() if name in ("bar", "cockpit")] == []
    api.post("/api/cockpit", {"gift_from": 5})
    assert [(name, data["gift_from"]) for name, data in page.events() if name in ("bar", "cockpit")] == [("bar", 5)]      # and never what is for the dashboard


def test_a_gift_for_a_guest_can_be_told_from_one_for_her(api, sockets):
    """What the bar hears says for whom a gift was. ``gift_drop`` does not, so it must not be used."""
    page = sockets("bar")
    api.sim(type="gift", username="max", gift="Lion", coins=29999)
    found = [data for name, data in page.events() if name == "live_event" and data["type"] == "gift"]
    assert found and not found[0].get("to_guest") and "to_guest" in read("tiknova", "engine.py")
    assert "gift_drop" not in read("templates", "streambar.html") and "to_guest" in read("templates", "streambar.html")


# ── Whether her microphone is open ───────────────────────────────────────────

@pytest.fixture()
def studio(api):
    there = PretendObs()
    api.post("/api/integrations/obs", {"host": "127.0.0.1", "port": there.port, "password": ""})
    there.wishes.clear(), there.asked.clear()
    yield there
    obs.disconnect()
    there.stop()


@pytest.mark.parametrize("muted, words", [({}, ""), ({"Mic": False}, "on"), ({"Mic": True}, "off"), ({"Mic": True, "Headset": False}, "on"), ({"Mic": True, "Headset": True}, "off"), ({"Gone": None}, ""), ({"Gone": None, "Mic": True}, "off")])
def test_obs_says_whether_the_microphone_is_open(studio, muted, words):
    studio.muted = muted
    with app.app_context():
        assert obs.eye.microphones() == words
    assert ("GetInputList", {"inputKind": "wasapi_input_capture"}) in studio.wishes      # a capture card and the sound of a game have other names


def test_the_line_to_obs_stays_open_while_the_bar_asks(studio, monkeypatch):
    now = types.SimpleNamespace(plus=0.0)
    monkeypatch.setattr(obs, "time", types.SimpleNamespace(monotonic=lambda: time.monotonic() + now.plus, sleep=time.sleep, time=time.time))
    studio.muted, before = {"Mic": False}, studio.visits
    with app.app_context():
        for _ in range(8):
            assert obs.eye.microphones() == "on"
            now.plus += 3
            obs.eye.tidy()
    assert studio.visits == before + 1 and studio.asked.count("GetInputList") == 8
    studio.stop()
    now.plus += 3
    with app.app_context():
        assert obs.eye.microphones() == ""


def test_obs_is_only_asked_where_it_has_answered_before(api, desk, monkeypatch, clock):
    asked = []
    monkeypatch.setattr(obs.eye, "microphones", lambda: asked.append(1) or "off")
    window = desk.begin()
    until(lambda: cockpit._now.shown == {window})
    clock.plus = 5
    tick()
    assert not asked and desk.bar()["mic"] == ""                                 # nobody has ever set OBS up
    with app.app_context():
        cfg_set("obs", {"worked": True})
    clock.plus = 10
    tick()
    until(lambda: desk.bar()["mic"] == "off")
    assert len(asked) == 1
    api.post("/api/cockpit", {"bar": False})
    clock.plus = 15
    tick()
    assert len(asked) == 1 and desk.bar()["mic"] == ""


def test_an_obs_that_does_not_answer_holds_nobody_up(desk, monkeypatch, clock):
    """Where OBS is closed Windows takes seconds to say so. For so long nothing would have reached the bar, not even the points of a match."""
    asked, over = [], threading.Event()
    monkeypatch.setattr(obs.eye, "microphones", lambda: asked.append(1) or over.wait(5) and "off")
    window = desk.begin()
    with app.app_context():
        cfg_set("obs", {"worked": True})
    until(lambda: cockpit._now.shown == {window})
    for seconds in (5, 10):
        clock.plus, began = seconds, time.monotonic()
        tick()
        assert time.monotonic() - began < 2
    until(lambda: asked)
    assert len(asked) == 1 and desk.bar()["mic"] == ""                            # one question at a time
    over.set()
    until(lambda: desk.bar()["mic"] == "off")


# ── Nobody else reaches it ───────────────────────────────────────────────────

def test_neither_an_overlay_nor_a_foreign_page_nor_the_phone_reaches_it(client):
    named = {"Host": OVERLAY_HOST + ":5000"}
    for address in ("/api/cockpit", "/api/cockpit/bar", "/streambar/top", "/streambar/chat"):
        assert client.get(address).status_code == 200 and client.get(address, headers=named).status_code == 403, address
    for address in ("/api/cockpit", "/api/cockpit/place", "/api/cockpit/close"):
        assert client.post(address, json={}, headers={"Origin": "https://evil.example"}).status_code == 403, address
        assert client.post(address, json={}, headers=named).status_code == 403, address
    framed = client.get("/streambar/top").headers
    assert {key: framed.get(key) for key in ("X-Frame-Options", "Content-Security-Policy")} == {key: client.get("/dock/chat").headers.get(key) for key in ("X-Frame-Options", "Content-Security-Policy")}
    assert framed.get("X-Frame-Options") or "frame-ancestors" in framed.get("Content-Security-Policy", "")
    assert client.get("/streambar/other").status_code == 404
    assert "cockpit" not in read("tiknova", "companion.py") and "cockpit" not in str(core.OVERLAY_READS)
    page = socketio.test_client(app, query_string="role=bar", headers={**named, "Origin": f"http://{OVERLAY_HOST}:5000"}, flask_test_client=client)
    assert not page.is_connected()


def test_there_is_no_address_that_opens_the_panel():
    ways = {str(rule) for rule in app.url_map.iter_rules() if "cockpit" in str(rule)}
    assert ways == {"/api/cockpit", "/api/cockpit/place", "/api/cockpit/close", "/api/cockpit/bar"}
    calls = re.findall(r"\b_open\(|_later\(_pressed", read("tiknova", "cockpit.py"))
    assert len(calls) == 3                                                        # it is made, called by the key, and the key comes from the game


# ── The programs, read from their source: they only run on Windows ───────────

def program(name: str) -> str:
    """As people get it: without comments, and without what only the trial can do (tests/real_cockpit.py)."""
    lines, trial = [], False
    for line in read("windows", name).splitlines():
        if line.startswith("#"):
            trial = line.startswith("#if")
        elif not trial:
            lines.append(line.split("//")[0].rstrip())
    return "\n".join(lines)


def test_a_window_that_hangs_gets_no_copy_that_everybody_sees():
    """Windows lays one over it after a few seconds, and that has no mark. Only where there is a bar or a panel it is told not to."""
    bar, picture, call = program("GameWindow.cs"), program("PreviewWindow.cs"), "Native.DisableProcessWindowsGhosting();"
    opens, sets = bar[bar.index("async void Open()"):], picture[picture.index("public static void Set(bool on)"):]
    assert bar.count(call) == picture.count(call) == 1 and opens.index(call) < opens.index("Make()") and sets.index(f"if (on) {call}") < sets.index("Surface.Veiled();")


def test_clicks_always_go_through_the_bar_to_the_game():
    """A window that is only switched off would swallow them. Where Windows does not hide the kind they go through, there is no bar."""
    bar = program("GameWindow.cs")
    assert re.findall(r"int more = [^;]*;", bar) == ["int more = Tool | NeverActive | Through | Layered, style = Popup | ClipChildren;"]
    assert not re.search(r"\bstill\b|SwitchedOff|0x08000000(?!, Through)", bar[bar.index("sealed class Bar"):bar.index("static void Listen()")])


def test_a_bar_that_was_switched_off_while_it_was_made_takes_nothing_with_it():
    """The engine complains that its window is gone. That is no fault of the bar: with the chat switched off just then, the strip went away as well."""
    bar = program("GameWindow.cs")
    opens = bar[bar.index("async void Open()"):bar.index("IntPtr Make()", bar.index("async void Open()"))]
    assert opens.index("IntPtr mine = IntPtr.Zero;") < opens.index("try") < opens.index("mine = window = Make();")
    assert "if (window == mine) turns.Post(Refuse, Why(error));" in opens[opens.index("catch (Exception error)"):] and opens.count("Refuse, Why(error)") == 1


# ── On a real Windows ────────────────────────────────────────────────────────

def test_the_real_windows_do_what_they_should():
    """GitHub does it as a step by itself (build.yml)."""
    if sys.platform != "win32" or os.environ.get("CI"):
        pytest.skip("only on Windows there are such windows, and on GitHub this is a step by itself (build.yml)")
    pytest.importorskip("webview")
    if not (ROOT / "libs" / "games" / "Lamplighter.exe").exists():
        pytest.skip("needs the programs: python scripts/build_game_windows.py")
    done = subprocess.run([sys.executable, str(ROOT / "tests" / "real_cockpit.py")], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900)
    if done.returncode == 3:
        pytest.skip("no window can be opened here: " + done.stdout.strip()[-300:])
    assert done.returncode == 0, done.stdout + done.stderr
    print(done.stdout)
