"""The preview of the Live page and the switch to LIVE Studio or OBS: what the page is told, what the program on Windows is told, and pictures of OBS.

The program itself (windows/PreviewWindow.cs) only runs on Windows; tests/made_up_preview.py speaks its lines here, tests/real_preview.py tries
the real one on GitHub."""
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import types
from pathlib import Path

import pytest
from pretend_obs import PretendObs

from tiknova import companion, matches, obs, paths, preview, previewwindow, tiktok
from tiknova.core import OVERLAY_HOST, app, cfg_get, cfg_set

ROOT = Path(__file__).resolve().parent.parent
PLACE = [.1, .2, .3, .5]
NONE = {"fps": 0, "others": 0, "refused": 0, "sure": True}                      # what is said of a picture beside its state, when there is nothing to say
ONE, TWO = "https://www.tiktok.com/@tester/live", "https://www.tiktok.com/@other_one/live"


def until(what, seconds=10):
    end = time.monotonic() + seconds
    while not what():
        assert time.monotonic() < end, "it did not happen"
        time.sleep(.01)


def tick():
    with app.app_context():
        preview.tick()


@pytest.fixture()
def clock(monkeypatch):
    """A clock that a test puts forward."""
    now = types.SimpleNamespace(plus=0.0)
    made_up = types.SimpleNamespace(monotonic=lambda: time.monotonic() + now.plus, sleep=time.sleep)
    monkeypatch.setattr(preview, "time", made_up)
    monkeypatch.setattr(previewwindow, "time", made_up)
    return now


@pytest.fixture()
def windows(monkeypatch, tmp_path, api):
    """As in the app window on Windows, with the made-up program. ``heard()`` is what it was told, ``tell`` makes it say a line."""
    kind, notes = types.SimpleNamespace(how="good", started=0, let=[], at=0), tmp_path / "notes.txt"

    def start(command, **options):
        assert command[0] == str(tmp_path / "TikNovaPreview.exe") and command[2] == os.path.join(paths.DATA_DIR, "webview-TikNovaPreview")
        if kind.how == "refused":
            raise PermissionError("a virus scanner has something against it")
        kind.started += 1
        return subprocess.Popen([sys.executable, str(ROOT / "tests" / "made_up_preview.py"), kind.how, str(notes), *command[1:]], **options)
    monkeypatch.setattr(previewwindow, "possible", lambda: "")
    monkeypatch.setattr(previewwindow, "owner", lambda: 4711)
    monkeypatch.setattr(previewwindow, "installed", lambda: str(tmp_path / "TikNovaPreview.exe"))
    monkeypatch.setattr(previewwindow, "subprocess", types.SimpleNamespace(Popen=start, PIPE=subprocess.PIPE, DEVNULL=subprocess.DEVNULL, TimeoutExpired=subprocess.TimeoutExpired))
    monkeypatch.setattr(previewwindow, "_let_through", lambda process: kind.let.append(process) or ("given" if len(kind.let) < 3 else "refused by Windows (5)"))

    def state():
        tick()
        return api.get("/api/preview")["preview"]

    def place(where):
        kind.at += 1
        answer = api.post("/api/preview/place", {"at": kind.at, "place": where})
        tick()
        return answer

    def tell(line, **shown):
        preview._now.helper.say("tell " + line)
        until(lambda: all(state()[key] == value for key, value in shown.items()))
        return state()

    def picture(name, kind="tall"):
        until(lambda: state()["pictures"][kind]["state"] == name)
        return state()

    def begin():
        assert api.get("/api/preview")["preview"]["native"] == "starting" and not kind.started      # looking starts nothing
        place(None)
        until(lambda: state()["native"] == "yes")
    kind.heard = lambda word="": [line for line in (notes.read_text(encoding="utf-8").splitlines() if notes.exists() else []) if line.startswith(word)]
    kind.state, kind.place, kind.tell, kind.picture, kind.begin = state, place, tell, picture, begin
    yield kind
    preview.forget()


@pytest.fixture()
def air(monkeypatch):
    """How the connection to the LIVE is, without one."""
    how = types.SimpleNamespace(state="disconnected")
    monkeypatch.setattr(tiktok, "connect", lambda _name: None)
    monkeypatch.setattr(tiktok, "status", lambda: {"state": how.state, "error": ""})
    return how


@pytest.fixture()
def live(api, air):
    """The streamer is on air."""
    api.post("/api/settings", {"tiktok_username": "https://www.tiktok.com/@Tester"})
    air.state = "connected"


# ── What is there before anybody does anything ───────────────────────────────

def test_after_an_update_the_card_is_closed_and_nothing_runs(api, monkeypatch):
    monkeypatch.setattr(previewwindow, "subprocess", None)                   # whoever starts something here fails
    now = api.get("/api/preview")["preview"]
    assert now == {"open": False, "source": "viewers", "form": "tall", "out": False, "native": "system", "program": "obs", "offers": ["viewers", "obs"],
                   "switch": {"can": False, "key": "", "away": False, "minimized": False}, "live": False, "match": False,
                   "pictures": {"tall": {"state": "nouser", **NONE}, "wide": {"state": "single", **NONE}}}
    assert api.post("/api/preview/place", {"at": 1, "place": PLACE})["success"] and api.post("/api/preview/place", {"at": 2, "place": None})["success"]
    tick()
    assert preview._now.helper is None and preview._now.place is None and api.get("/api/preview")["preview"] == now
    for sent, where in (({"to": ""}, "switch"), ({"out": True}, "out")):
        assert "only in TikNova's own window" in api.post("/api/preview/" + where, sent)["error"]
    assert api.post("/api/preview/window", {"right": False})["preview"] == api.post("/api/preview/again")["preview"] == now


def test_the_program_is_only_looked_for_where_it_can_work(monkeypatch, tmp_path):
    window = types.SimpleNamespace(events=types.SimpleNamespace(shown=threading.Event()))
    monkeypatch.setitem(sys.modules, "webview", types.SimpleNamespace(windows=[window]))
    monkeypatch.setattr(paths, "resource", lambda *parts: str(tmp_path.joinpath(*parts)))
    assert previewwindow.possible() == "system"                               # made, but never shown
    window.events.shown.set()
    monkeypatch.setattr(sys, "platform", "linux")
    assert previewwindow.possible() == "system"
    monkeypatch.setattr(sys, "platform", "win32")
    assert previewwindow.possible() == "missing"
    (tmp_path / "libs" / "games").mkdir(parents=True)
    (tmp_path / "libs" / "games" / "TikNovaPreview.exe").write_text("")
    assert previewwindow.possible() == ""


def test_what_makes_no_sense_is_refused_and_nothing_stored(api):
    for sent in ({"open": "yes"}, {"open": 1}, {"source": "camera"}, {"source": ["obs"]}, {"form": "round"}, {"form": "wide", "source": ""}, {"obs_tall": "Gameplay"}, {"obs_tall": "scene:"}, {"obs_wide": 5},
                 {"obs_wide": "scene:" + "x" * 400}, {"open": True, "obs_tall": None}):
        assert not api.post("/api/preview", sent)["success"], sent
    with app.app_context():
        assert cfg_get("preview") == {}
    for at, place in ((None, None), ("1", None), (True, None), (1, "here"), (1, [0, 0, 1]), (1, [0, 0, 0, 1]), (1, [0, 0, 1, -1]), (1, [.6, 0, .6, 1]), (1, [0, 0, 1, "1"]), (1, [0, 0, True, 1]), (1, [0, 0, 2, 1]),
                      (10 ** 400, None), (float("inf"), None), (float("nan"), None), (-1, None), (1, [10 ** 400, 0, 1, 1]), (1, [float("nan"), 0, 1, 1])):
        assert not api.post("/api/preview/place", {"at": at, "place": place})["success"], (at, place)
    for where, sent in (("switch", {}), ("switch", {"to": "studio"}), ("out", {}), ("out", {"out": 1}), ("picture", {}), ("picture", {"kind": "round"}), ("window", {}), ("window", {"right": 1})):
        assert not api.post("/api/preview/" + where, sent)["success"], where
    kept = {"open": True, "source": "obs", "form": "both", "obs_tall": "scene:Tall one", "obs_wide": "canvas:0a1b2c3d-1111:Wide: one"}
    assert {key: api.post("/api/preview", kept)["preview"][key] for key in ("open", "source", "form")} == {"open": True, "source": "obs", "form": "both"}
    with app.app_context():
        assert cfg_get("preview") == kept


def test_the_page_hears_of_a_change_once_and_nobody_else_does(api, sockets, client):
    page, overlay = sockets("dashboard"), sockets("alerts")
    api.post("/api/preview", {"open": True})
    api.post("/api/preview", {"open": True})
    api.get("/api/preview")
    tick()
    heard = [data for name, data in page.events() if name == "preview"]
    assert [data["open"] for data in heard] == [True] and heard[0] == api.get("/api/preview")["preview"]
    assert not [name for name, _data in overlay.events() if name == "preview"]
    assert "preview" not in companion.EVENTS and not [way for way in companion.WAYS if way.path.fullmatch("/api/preview") or way.path.fullmatch("/api/preview/switch")]


def test_the_addresses_are_shut_for_everybody_but_the_dashboard(client):
    ours = [rule for rule in app.url_map.iter_rules() if rule.rule.startswith("/api/preview")]
    assert len(ours) == 9 and [rule.rule for rule in ours if "GET" in rule.methods] == ["/api/preview"]
    for rule in ours:
        assert client.post(rule.rule, json={}, headers={"Host": OVERLAY_HOST + ":5000"}).status_code == 403
        assert client.post(rule.rule, json={}, headers={"Origin": "https://example.com"}).status_code == 403


# ── Viewers: TikTok's page ───────────────────────────────────────────────────

def test_the_picture_of_the_viewers_from_beginning_to_end(api, windows, live, sockets):
    page = sockets("dashboard")
    api.post("/api/preview", {"open": True})
    windows.begin()
    assert windows.heard("start") == ["start 4711 https://www.tiktok.com"]
    now = windows.state()
    assert now["source"] == "viewers" and now["offers"] == ["viewers", "studio"] and now["switch"] == {"can": False, "key": "F9", "away": False, "minimized": False}
    assert now["pictures"]["tall"]["state"] == "loading" and windows.heard("show page") == []       # not before the page says where
    windows.place(PLACE)
    until(lambda: windows.heard("show page") == ["show page " + ONE])
    until(lambda: windows.heard("place") == ["place 0.100000 0.200000 0.300000 0.500000"])
    assert windows.tell("page on")["pictures"]["tall"]["state"] == "loading" or windows.picture("on")
    windows.picture("on")
    windows.tell("seen still"), windows.picture("still")
    windows.tell("seen moving"), windows.picture("on")
    windows.tell("page failed 404"), windows.picture("failed")
    api.post("/api/preview/again")
    until(lambda: len(windows.heard("show page")) == 2)
    windows.picture("loading")
    states = [data["pictures"]["tall"]["state"] for name, data in page.events() if name == "preview"]
    assert [state for state, before in zip(states, [None, *states]) if state != before] == ["starting", "loading", "on", "still", "on", "failed", "loading"]      # every change, in the right order


def test_only_while_live_and_with_a_name(api, windows, air):
    windows.begin()
    windows.place(PLACE)
    assert windows.state()["pictures"]["tall"]["state"] == "nouser" and windows.heard("show page") == []
    api.post("/api/settings", {"tiktok_username": "tester"})
    windows.picture("waiting")
    air.state = "offline"
    windows.picture("offline")
    assert windows.heard("show page") == []
    air.state = "paused"
    windows.picture("loading")
    until(lambda: windows.heard("show page") == ["show page " + ONE])
    air.state = "offline"
    windows.picture("offline")
    until(lambda: windows.heard("show")[-1] == "show none")


@pytest.mark.parametrize("over, state", [("offline", "offline"), ("idle", "waiting")])
def test_the_picture_stays_when_only_tiknova_loses_its_connection(api, windows, live, air, over, state):
    """In the middle of a LIVE the connection for the chat breaks now and then. TikTok's page goes on by itself, so nobody closes it."""
    windows.begin(), windows.place(PLACE)
    windows.tell("page on"), windows.picture("on")
    for air.state in ("connecting", "error", "connecting", "connected", "error"):
        now = windows.state()
        assert now["pictures"]["tall"]["state"] == "on" and now["live"] is True, air.state
    assert windows.heard("show") == ["show none", "show page " + ONE]
    air.state = over                                                            # TikTok says that it is over, or somebody has ended the connection
    windows.picture(state)
    until(lambda: windows.heard("show")[-1] == "show none")
    for air.state in ("connecting", "error"):                                   # nobody knows now whether the streamer is live, so nobody says that he is not
        assert windows.state()["pictures"]["tall"]["state"] == "waiting"
    air.state = "connected"
    windows.picture("loading")
    api.post("/api/settings", {"tiktok_username": "other_one"})
    air.state = "connecting"
    windows.picture("waiting")                                                  # another name: that LIVE is not known yet


def test_another_name_is_another_page(api, windows, live):
    windows.begin(), windows.place(PLACE)
    until(lambda: windows.heard("show page"))
    api.post("/api/settings", {"tiktok_username": "@Other_One"})
    windows.state()
    until(lambda: windows.heard("show page")[-1] == "show page " + TWO)


def test_the_live_is_noticed_without_being_asked_and_never_waits(api, windows, monkeypatch):
    """Whoever says that a match began holds the lock of the match: the preview only makes a note then."""
    tick()
    assert not preview._wake.is_set()
    preview._listen_in("comment", {}, None)
    assert not preview._wake.is_set()
    with preview._telling, preview._lock:
        done = threading.Thread(target=preview._listen_in, args=("match", {}, None))
        done.start(), done.join(5)
        assert not done.is_alive() and preview._wake.is_set()
    monkeypatch.setattr(matches, "state", lambda: {"over": False})
    assert windows.state()["match"] is True
    monkeypatch.setattr(matches, "state", lambda: {"over": True})
    assert windows.state()["match"] is False


# ── The place in the page ────────────────────────────────────────────────────

def test_an_answer_that_was_overtaken_does_not_count(api, windows, live):
    windows.begin()
    windows.place(PLACE)
    until(lambda: windows.heard("place"))
    say = lambda at, place: api.post("/api/preview/place", {"at": at, "place": place})      # noqa: E731
    say(50_000, [0, 0, 1, 1]), say(49_900, None)
    until(lambda: windows.heard("place")[-1] == "place 0.000000 0.000000 1.000000 1.000000")
    assert "hide" not in windows.heard()[windows.heard().index("show page " + ONE):]
    say(60_000, None)
    until(lambda: windows.heard()[-1] == "hide")
    say(59_000, PLACE)
    assert preview._now.place is None
    say(20_000, PLACE)                                                         # the clock of the computer was set back
    assert preview._now.place == PLACE


def test_a_page_that_falls_silent_shows_nothing_and_later_costs_nothing(windows, live, clock):
    windows.begin(), windows.place(PLACE)
    until(lambda: windows.heard("place"))
    clock.plus += 7
    tick()
    assert preview._now.place == PLACE
    clock.plus += 2
    tick()
    until(lambda: windows.heard()[-1] == "hide")
    clock.plus += 100
    tick()
    assert windows.heard("show")[-1] == "show page " + ONE                      # it may come back at any moment
    clock.plus += 30
    tick()
    until(lambda: windows.heard("show")[-1] == "show none")
    assert windows.state()["pictures"]["tall"]["state"] == "loading"           # so the page says again where, and it is loaded anew
    windows.place(PLACE)
    until(lambda: windows.heard("show")[-1] == "show page " + ONE)


def test_a_dialog_hides_it_at_once_and_a_move_goes_straight_through(api, windows, live, monkeypatch):
    windows.begin(), windows.place(PLACE)
    until(lambda: windows.heard("place"))
    monkeypatch.setattr(preview, "refresh", lambda: pytest.fail("nobody asks the database for that"))
    api.post("/api/preview/place", {"at": 100, "place": [.1, .2, .3, .4]})
    api.post("/api/preview/place", {"at": 101, "place": None})
    until(lambda: windows.heard()[-2:] == ["place 0.100000 0.200000 0.300000 0.400000", "hide"])
    monkeypatch.undo()


def test_a_picture_that_stands_still_does_so_after_a_moment_behind_a_dialog(api, windows, live):
    """The program goes on knowing it, so the page is not told that all is well for a blink of an eye."""
    windows.begin(), windows.place(PLACE)
    windows.tell("page on"), windows.tell("seen still"), windows.picture("still")
    for where in (None, PLACE, None, [.1, .2, .3, .4]):
        windows.place(where)
        assert windows.state()["pictures"]["tall"]["state"] == "still", where
    windows.tell("seen anew"), windows.picture("on")                            # the page was loaded again
    windows.tell("seen still"), windows.picture("still")
    windows.tell("seen moving"), windows.picture("on")


# ── LIVE Studio ──────────────────────────────────────────────────────────────

def test_everything_the_program_finds_out_about_live_studio(api, windows):
    api.post("/api/preview", {"open": True, "source": "studio"})
    windows.begin()
    until(lambda: windows.heard("show studio"))
    windows.picture("closed")
    windows.tell("program studio 1")
    now = windows.picture("missing")
    assert now["offers"] == ["viewers", "studio"] and now["program"] == "studio"
    windows.tell("source on 1 0")                                              # one window alone may be the chat as well, so it says that nobody is sure
    assert windows.picture("on")["pictures"]["tall"] == {"state": "on", **NONE, "sure": False}
    windows.tell("source on 3 0")
    until(lambda: windows.state()["pictures"]["tall"]["others"] == 2)
    assert windows.state()["pictures"] == {"tall": {"state": "on", **NONE, "others": 2, "sure": False}, "wide": {"state": "single", **NONE}}
    api.post("/api/preview/window", {"right": False})
    until(lambda: windows.heard("next") and not windows.heard("keep"))
    windows.tell("source missing 3")
    assert windows.picture("missing")["pictures"]["tall"] == {"state": "missing", **NONE, "refused": 3}
    windows.tell("source on 3 0"), windows.picture("on")
    api.post("/api/preview/window", {"right": True})
    until(lambda: windows.heard("keep"))
    windows.tell("source on 3 1")
    until(lambda: windows.state()["pictures"]["tall"] == {"state": "on", **NONE, "others": 2})
    windows.tell("seen black"), windows.picture("black")
    windows.tell("seen still"), windows.picture("still")
    windows.tell("source minimized"), windows.picture("minimized")
    windows.tell("source failed 0x80070057"), windows.picture("failed")
    windows.tell("source nonsense"), windows.tell("something else"), windows.tell("program studio")      # a mistake there must not end it here
    windows.tell("program studio 2")
    until(lambda: windows.state()["switch"]["minimized"])
    windows.tell("program studio 0"), windows.picture("closed")
    api.post("/api/preview", {"form": "wide"})
    assert (windows.state()["pictures"]["wide"]["state"], windows.state()["pictures"]["tall"]["state"]) == ("closed", "single")
    api.post("/api/preview", {"open": False})
    until(lambda: windows.heard("show")[-1] == "show none")


@pytest.mark.parametrize("studio, there, worked, last, offers, program", [
    (1, 0, False, "", ["viewers", "studio"], "studio"),
    (0, 1, False, "", ["viewers", "obs"], "obs"),
    (0, 0, True, "", ["viewers", "obs"], "obs"),
    (2, 1, True, "obs", ["viewers", "studio", "obs"], "obs"),
    (1, 1, True, "", ["viewers", "studio", "obs"], "studio"),
    (1, 0, True, "obs", ["viewers", "studio", "obs"], "studio"),
    (0, 0, False, "obs", ["viewers", "obs"], "obs"),
    (0, 0, False, "", ["viewers", "studio"], "studio"),
])
def test_what_is_offered_follows_what_runs(windows, studio, there, worked, last, offers, program):
    with app.app_context():
        cfg_set("obs", {"worked": True} if worked else {})
        cfg_set("preview", {"program": last})
    windows.begin()
    for line in (f"program studio {studio}", f"program obs {there}"):
        preview._now.helper.say("tell " + line)
    until(lambda: preview._now.programs == {"studio": studio, "obs": there})
    now = windows.state()
    assert (now["offers"], now["program"]) == (offers, program)
    with app.app_context():
        assert cfg_get("preview")["program"] == ("studio" if studio and not there else "obs" if there and not studio else last or (program if studio else ""))      # remembered for the next time
    assert now["switch"]["can"] is bool(studio or there or worked or last)      # nobody needs a button to a program that was never seen here


def test_the_button_stays_once_a_program_was_seen(windows):
    windows.begin()
    assert windows.state()["switch"]["can"] is False
    windows.tell("program studio 1")
    until(lambda: windows.state()["switch"]["can"])
    windows.tell("program studio 0")
    until(lambda: windows.state()["pictures"] and not preview._now.programs["studio"])
    assert windows.state()["switch"]["can"] is True and cfg("preview")["program"] == "studio"


def test_what_is_open_decides_which_of_two_the_button_means(api, windows):
    windows.begin()
    windows.tell("program studio 1"), windows.tell("program obs 1")
    until(lambda: preview._now.programs["obs"])
    for source in ("obs", "studio"):
        api.post("/api/preview", {"source": source})
        assert windows.state()["program"] == source


# ── The switch ───────────────────────────────────────────────────────────────

def test_there_and_back(api, windows):
    windows.begin()
    windows.tell("program studio 1")
    until(lambda: preview._now.programs["studio"])
    answer = api.post("/api/preview/switch", {"to": ""})
    assert answer["went"] == "front" and answer["preview"]["switch"]["away"] is True and windows.heard("go") == ["go studio"]
    answer = api.post("/api/preview/switch", {"to": ""})
    assert answer["went"] == "back" and answer["preview"]["switch"]["away"] is False and windows.heard("back")
    assert windows.let == [preview._now.helper._process.pid] * 2                 # Windows was asked to let it through, each time
    for word in ("behind", "refused", "gone", "minimized"):
        preview._now.helper.say("answer " + word)
        answer = api.post("/api/preview/switch", {"to": "program"})
        assert (answer["went"], answer["preview"]["switch"]["away"]) == (word, True)      # "behind" counts as there, and nothing after it changes that
    preview._now.helper.say("answer stayed")
    answer = api.post("/api/preview/switch", {"to": "tiknova"})                 # Windows did not let TikNova come to the front: F9 and the sign still lead back
    assert (answer["went"], answer["preview"]["switch"]["away"]) == ("stayed", True)
    windows.tell("went back")                                                   # the streamer has clicked TikNova himself
    until(lambda: not windows.state()["switch"]["away"])


def test_whether_windows_gave_leave_is_in_the_log_once(api, windows, caplog):
    caplog.set_level("INFO")
    windows.begin()
    for _ in range(4):
        api.post("/api/preview/switch", {"to": "program"})
    assert [line.split("front: ")[1] for line in caplog.messages if "leave to bring a window" in line] == ["given", "refused by Windows (5)"]


def test_f9_in_the_picture_goes_the_same_way(windows):
    windows.begin()
    windows.tell("pressed")
    until(lambda: windows.heard("go"))
    until(lambda: windows.state()["switch"]["away"])
    windows.tell("pressed")
    until(lambda: windows.heard("back"))


def test_a_program_that_says_nothing_does_not_hold_up_the_page(api, windows, monkeypatch):
    windows.begin()
    monkeypatch.setattr(preview, "SWITCH_SECONDS", .2)
    preview._now.helper.say("answer nothing")
    assert api.post("/api/preview/switch", {"to": "program"})["went"] == "refused" and preview._now.waiting is None


def test_f9_belongs_to_a_rule_of_the_streamer_or_to_another_program(api, windows, monkeypatch):
    windows.begin()
    until(lambda: windows.heard("key") == ["key 1"])
    windows.tell("key 0 1409")
    until(lambda: windows.state()["switch"]["key"] == "")
    windows.tell("key 1")
    until(lambda: windows.state()["switch"]["key"] == "F9")
    with app.app_context():
        cfg_set("hotkeys", {"list": [{"keys": "ctrl+f9", "rule_id": 1}]})
    assert windows.state()["switch"]["key"] == "F9"
    with app.app_context():
        cfg_set("hotkeys", {"list": [{"keys": "f9", "rule_id": 1}]})
    assert windows.state()["switch"] == {"can": False, "key": "", "away": False, "minimized": False}
    until(lambda: windows.heard("key") == ["key 1", "key 0"])


# ── A window of its own ──────────────────────────────────────────────────────

def test_out_of_the_card_and_back(api, windows, live):
    windows.begin(), windows.place(PLACE)
    until(lambda: windows.heard("place"))
    answer = api.post("/api/preview/out", {"out": True})["preview"]
    assert answer["out"] is True and answer["pictures"]["tall"]["state"] == "out"
    until(lambda: windows.heard()[-2:] == ["out", "hide"])
    windows.place(None)
    windows.tell("box 2000 -40 500 900"), windows.tell("zoomed 0.8")
    until(lambda: tick() or cfg("preview").get("box") == [2000, -40, 500, 900] and cfg("preview").get("zoom") == .8)
    assert windows.heard("zoom") == []                                          # it has said that itself
    windows.tell("closed")
    until(lambda: windows.state()["out"] is False)
    assert windows.heard("in") == [] and windows.state()["pictures"]["tall"]["state"] == "loading"
    api.post("/api/preview/out", {"out": True})
    until(lambda: windows.heard("out")[-1] == "out 2000 -40 500 900")
    api.post("/api/preview/out", {"out": False})
    until(lambda: windows.heard("in") == ["in"])


def cfg(key):
    with app.app_context():
        return cfg_get(key)


def test_a_window_without_a_picture_says_why(api, windows):
    api.post("/api/preview", {"source": "studio"})
    windows.begin()
    api.post("/api/preview/out", {"out": True})
    until(lambda: windows.heard("word note") == ["word note LIVE Studio is not running."])
    windows.tell("program studio 1")
    until(lambda: windows.state() and windows.heard("word note")[-1] == "word note The phone preview of LIVE Studio is not open.")
    windows.tell("source on 1 0")
    until(lambda: windows.state() and windows.heard("word note")[-1] == "word note")
    assert api.post("/api/preview", {"source": "obs"})["preview"]["out"] is False      # OBS has a window of its own for that
    until(lambda: windows.heard("in"))


# ── When something goes wrong ────────────────────────────────────────────────

@pytest.mark.parametrize("how", ["gone", "failed", "refused"])
def test_a_program_that_does_not_work_is_left_alone_after_three_times(api, windows, how, caplog):
    windows.how = how
    windows.place(None)
    until(lambda: windows.state()["native"] == "stopped")
    assert windows.started == (0 if how == "refused" else 3) and len(preview._now.starts) == 3
    assert api.get("/api/preview")["preview"]["pictures"]["tall"]["state"] == "stopped"
    why = {"gone": "its program ended (1)", "failed": "DllNotFoundException: there is none", "refused": "virus scanner"}[how]
    assert len([line for line in caplog.messages if why in line]) == 3
    windows.place(None)
    assert windows.state()["native"] == "stopped"                               # not again by itself
    windows.how = "good"
    api.post("/api/preview/again")
    until(lambda: windows.state()["native"] == "yes")


def test_a_program_that_hangs_is_ended_and_another_takes_over(api, windows, live, clock, caplog):
    windows.how = "deaf"
    windows.begin(), windows.place(PLACE)
    until(lambda: windows.heard("show page"))
    preview._now.helper.say("tell page on")
    windows.picture("on")
    first, windows.how = preview._now.helper, "good"
    clock.plus += 3600                                                          # the computer was asleep: that alone is no reason
    windows.place(PLACE)
    assert first.open
    for _ in range(4):
        clock.plus += 1
        assert api.get("/api/preview")["success"]                               # the dashboard answers all the while
        tick()
    until(lambda: not first.open)
    until(lambda: windows.state()["native"] == "yes" and windows.started == 2)
    assert "does not answer any more" in caplog.text
    windows.place(PLACE)
    until(lambda: len(windows.heard("show page")) == 2 and len(windows.heard("place")) == 2)      # and it is told everything again


def test_a_program_that_never_gets_ready(windows, clock):
    windows.how = "silent"
    windows.place(None)
    until(lambda: windows.started == 1 and preview._now.helper and preview._now.helper._listener)
    assert windows.state()["native"] == "starting"
    windows.how = "good"
    clock.plus += 26
    until(lambda: windows.state()["native"] == "yes")
    assert windows.started == 2


def test_it_ends_with_tiknova(windows):
    windows.begin()
    process = preview._now.helper._process
    preview.close()
    assert process.poll() == 0 and windows.heard()[-1] == "close" and preview._now.helper is None
    windows.place(None)
    assert windows.started == 1                                                 # and is not started again while the app closes


def test_the_log_says_what_the_program_found_but_not_without_end(windows, caplog):
    caplog.set_level("INFO")
    windows.begin()
    preview._now.helper.say("tell log Mobile preview found: class A")
    preview._now.helper.say("tell fault DwmRegisterThumbnail: 0x80070057")
    until(lambda: "Preview: DwmRegisterThumbnail: 0x80070057" in caplog.text)
    assert "Preview: Mobile preview found: class A" in caplog.messages
    helper = preview._now.helper
    for number in range(previewwindow.MOST_NOTES + 5):
        helper.say(f"tell log again {number}")
    helper.say("tell program obs 1")
    until(lambda: preview._now.programs["obs"])
    assert len([line for line in caplog.messages if "Preview: again" in line]) < previewwindow.MOST_NOTES and "the rest is left out" in caplog.text


# ── OBS ──────────────────────────────────────────────────────────────────────

@pytest.fixture()
def studio(api):
    """A pretend OBS, connected."""
    there = PretendObs()
    api.post("/api/integrations/obs", {"host": "127.0.0.1", "port": there.port, "password": ""})
    there.wishes.clear()
    yield there
    obs.disconnect()
    there.stop()


def look(client, kind="wide", width=480):
    answer = client.post("/api/preview/picture", json={"kind": kind, "width": width})
    if answer.mimetype == "image/jpeg":
        return answer.data.split(b" ", 1)[1].decode(), int(answer.headers["X-Wait"])
    said = answer.get_json()
    assert said["success"] is False and answer.status_code == 200
    return said["state"], said["wait"]


def test_what_is_on_stream_has_one_of_the_two_forms(api, client, studio):
    api.post("/api/preview", {"open": True, "source": "obs", "form": "both"})
    assert api.get("/api/preview")["preview"]["pictures"]["wide"]["state"] == "starting"
    name, wait = look(client)
    assert name == "Gameplay" and 100 <= wait <= 1000
    wish = [asked for kind, asked in studio.wishes if kind == "GetSourceScreenshot"][0]
    assert wish == {"sourceName": "Gameplay", "imageFormat": "jpg", "imageWidth": 480, "imageHeight": 270, "imageCompressionQuality": 60}
    assert look(client, "tall") == ("choose", 2000)
    tick()
    pictures = api.get("/api/preview")["preview"]["pictures"]
    assert pictures["wide"]["state"] == "on" and 1 <= pictures["wide"]["fps"] <= 10 and pictures["tall"] == {"state": "choose", **NONE}
    api.post("/api/preview", {"obs_tall": "scene:Just Chatting"})
    assert api.get("/api/preview")["preview"]["pictures"]["tall"]["state"] == "starting"
    assert look(client, "tall")[0] == "Just Chatting"
    api.post("/api/preview", {"obs_tall": "source:Camera"})
    assert look(client, "tall")[0] == "Camera" and "imageHeight" not in studio.wishes[-1][1]       # nobody knows how high that is, so OBS decides
    api.post("/api/preview", {"obs_tall": "scene:Gone"})
    assert look(client, "tall") == ("gone", 2000)


def test_the_form_follows_obs_until_somebody_chooses_one(api, client, studio):
    api.post("/api/preview", {"open": True, "source": "obs"})
    assert look(client, "tall")[0] == "choose"
    tick()
    assert api.get("/api/preview")["preview"]["form"] == "wide"
    api.post("/api/preview", {"form": "tall"})
    assert look(client, "tall")[0] == "choose" and api.get("/api/preview")["preview"]["form"] == "tall"
    studio.size = (1080, 1920)
    api.post("/api/preview", {"source": "viewers"}), api.post("/api/preview", {"source": "obs", "form": "both"})
    obs.eye.forget()
    assert look(client, "tall", 300)[0] == "Gameplay" and look(client)[0] == "choose"
    assert {"imageWidth": 300, "imageHeight": 533}.items() <= [asked for kind, asked in studio.wishes if kind == "GetSourceScreenshot"][-1].items()


def test_a_source_that_was_never_chosen_is_the_one_that_works(api, client, studio):
    """On a Mac with OBS set up the card shows OBS, in the form OBS has."""
    now = api.get("/api/preview")["preview"]
    assert (now["source"], now["form"], now["offers"]) == ("obs", "tall", ["viewers", "obs"])
    assert look(client, "tall")[0] == "choose" and api.get("/api/preview")["preview"]["form"] == "wide"
    api.post("/api/preview", {"form": "tall"})
    look(client, "tall")
    assert api.get("/api/preview")["preview"]["form"] == "tall" and cfg("preview")["source"] == "obs"


def test_a_picture_that_takes_long_holds_nobody_up(api, client, studio):
    look(client)
    studio.slow = 1.5
    time.sleep(.15)
    began, asking = time.monotonic(), threading.Thread(target=lambda: app.test_client().post("/api/preview/picture", json={"kind": "wide", "width": 480}))
    asking.start()
    until(lambda: [kind for kind, _asked in studio.wishes].count("GetSourceScreenshot") == 2)
    with app.app_context():
        obs.set_scene("Just Chatting")
    assert time.monotonic() - began < 1.2 and studio.program == "Just Chatting"
    assert api.get("/api/preview")["success"] and time.monotonic() - began < 1.4
    asking.join()
    assert studio.visits == 2                                                   # one connection for what is done, one for pictures


def test_it_looks_less_often_when_obs_has_no_time(client, studio, monkeypatch):
    now = types.SimpleNamespace(plus=0.0)
    monkeypatch.setattr(obs, "time", types.SimpleNamespace(monotonic=lambda: time.monotonic() + now.plus))

    def wait():
        now.plus += 6
        return look(client)[1]
    assert wait() < 200 and wait() < 200
    studio.skipped += 5
    first = wait()
    studio.skipped += 5
    second = wait()
    for _ in range(4):
        studio.skipped += 5
        worst = wait()
    assert 200 <= first < 400 <= second < 800 and worst >= 400
    for _ in range(12):
        calm = wait()
    assert calm < 200
    studio.slow = .3
    assert wait() == 1000


def test_two_pages_share_one_picture_and_the_connection_ends_when_nobody_looks(client, studio, monkeypatch):
    now = types.SimpleNamespace(plus=0.0)
    monkeypatch.setattr(obs, "time", types.SimpleNamespace(monotonic=lambda: time.monotonic() + now.plus))
    assert look(client)[0] == look(client, width=300)[0] == "Gameplay"
    assert [kind for kind, _asked in studio.wishes].count("GetSourceScreenshot") == 1
    look(client, width=900)
    assert studio.wishes[-1][1]["imageWidth"] == 900
    look(client, "wide", 5000), look(client, "wide", 0)
    assert {asked["imageWidth"] for kind, asked in studio.wishes if kind == "GetSourceScreenshot"} <= {480, 900, 960}
    now.plus += 9
    tick()
    assert obs.eye._client
    now.plus += 2
    tick()
    assert obs.eye._client is None


def test_the_scene_on_stream_is_followed(api, client, studio, monkeypatch):
    now = types.SimpleNamespace(plus=0.0)
    monkeypatch.setattr(obs, "time", types.SimpleNamespace(monotonic=lambda: time.monotonic() + now.plus))
    assert look(client)[0] == "Gameplay"
    studio.program, now.plus = "Just Chatting", 1.1
    assert look(client)[0] == "Just Chatting"
    studio.scenes = ["Break"]                                                   # both have another name now
    studio.program, now.plus = "Break", 1.9
    assert look(client)[0] == "off"
    now.plus += 2
    assert look(client)[0] == "Break"


def test_an_obs_that_is_gone_refuses_or_is_just_starting(api, client, studio, sockets):
    api.post("/api/preview", {"open": True, "source": "obs", "form": "wide"})
    studio.starting = True
    assert look(client) == ("off", 2000)
    studio.starting = False
    assert look(client)[0] == "Gameplay"
    studio.drop()                                                               # started again: the connection is made anew without a word
    time.sleep(.2)
    assert look(client)[0] == "Gameplay"
    studio.password = "secret"
    studio.drop()
    time.sleep(.3)
    assert look(client) == ("password", 5000)                                   # OBS runs and says no: to start it would not help
    visits = studio.visits
    assert look(client) == ("password", 5000) and studio.visits == visits       # left alone for a moment, and for the same reason
    tick()
    assert api.get("/api/preview")["preview"]["pictures"]["wide"] == {"state": "password", **NONE}
    api.post("/api/integrations/obs", {"host": "127.0.0.1", "port": studio.port, "password": "secret"})
    assert look(client)[0] == "Gameplay"                                        # the right password counts at once


def test_everything_obs_has_can_be_chosen(api, client, studio):
    uuid = "0a1b2c3d-1111-2222-3333-444455556666"
    answer = api.post("/api/preview/choices")
    assert answer["natural"] == "wide" and [(one["group"], one["name"]) for one in answer["choices"]] == [("scenes", "Gameplay"), ("scenes", "Just Chatting"), ("sources", "Camera"), ("sources", "Mic")]
    studio.canvases = {uuid: ("Vertical", (1080, 1920), ["Tall: one"])}
    choices = api.post("/api/preview/choices")["choices"]
    tall = next(one for one in choices if one["group"] == "canvas")
    assert tall == {"id": f"canvas:{uuid}:Tall: one", "name": "Tall: one", "group": "canvas", "canvas": "Vertical"}
    for one in choices:                                                         # each goes back unchanged
        assert api.post("/api/preview", {"obs_tall": one["id"]})["success"]
        obs.eye._pictures.clear()
        assert look(client, "tall")[0] == one["name"]
    api.post("/api/preview", {"obs_tall": tall["id"]})
    look(client, "tall")
    assert studio.wishes[-1] == ("GetSourceScreenshot", {"canvasUuid": uuid, "sourceName": "Tall: one", "imageFormat": "jpg", "imageWidth": 480, "imageHeight": 853, "imageCompressionQuality": 60})
    studio.canvases = {}
    obs.eye._known.clear(), obs.eye._pictures.clear()
    assert look(client, "tall")[0] == "gone"
    studio.stop()
    obs.disconnect()
    answer = api.post("/api/preview/choices")
    assert answer["success"] is False and "not reachable" in answer["error"] and answer["choices"] == []


def test_a_window_of_its_own_is_one_of_obs(api, studio):
    api.post("/api/preview", {"open": True, "source": "obs"})
    assert api.post("/api/preview/out", {"out": True, "kind": "wide"})["preview"]["out"] is False
    assert studio.wishes[-1] == ("OpenVideoMixProjector", {"videoMixType": "OBS_WEBSOCKET_VIDEO_MIX_TYPE_PROGRAM", "monitorIndex": -1})
    assert "Choose a scene" in api.post("/api/preview/out", {"out": True, "kind": "tall"})["error"]
    api.post("/api/preview", {"obs_tall": "scene:Just Chatting"})
    assert api.post("/api/preview/out", {"out": True, "kind": "tall"})["success"]
    assert studio.wishes[-1] == ("OpenSourceProjector", {"sourceName": "Just Chatting", "monitorIndex": -1})
    assert not api.post("/api/preview/out", {"out": True})["success"] and api.post("/api/preview/out", {"out": False})["success"]


# ── The program on Windows ───────────────────────────────────────────────────

SOURCE = "\n".join(line.split("//")[0] for line in (ROOT / "windows" / "PreviewWindow.cs").read_text(encoding="utf-8").splitlines())


def test_the_program_and_tiknova_speak_the_same_words(api, windows, live, monkeypatch):
    """Everything TikNova can say is said once here, and the source of the program knows exactly these words."""
    windows.begin()
    api.post("/api/preview", {"open": True, "source": "studio"})
    api.post("/api/preview/window", {"right": True}), api.post("/api/preview/window", {"right": False})
    with app.app_context():
        preview.switch("program", home=815)                                    # F9 in a game (cockpit.py)
    api.post("/api/preview/switch", {"to": "tiknova"})
    windows.place(PLACE), windows.place(None)
    assert preview.veil(True)                                                    # and the control panel beside that game
    preview.beside(815, PLACE, "Automatic mode is driving", "Continue playing", "F8"), preview.beside(), preview.veil(False)
    for out in (True, False):
        api.post("/api/preview/out", {"out": out})
    with app.app_context():
        cfg_set("preview", {**cfg_get("preview"), "source": "viewers", "zoom": .8})
    windows.place(PLACE)
    said = []
    monkeypatch.setattr(previewwindow.Helper, "say", lambda _helper, line: said.append(line))
    preview._now.looked = 0.0
    until(lambda: tick() or said)                                               # ping
    monkeypatch.undo()
    until(lambda: windows.heard("show page"))
    said += windows.heard()[1:]
    preview.close()
    said += windows.heard()[-1:]
    assert {line.split()[0] for line in said} == set(re.findall(r'words\[0\] == "(\w+)"', SOURCE))
    assert {tuple(line.split()[:2]) for line in said if line.split()[0] in ("word", "show", "go")} == {("word", "back"), ("word", "note"), ("word", "drives"), ("word", "play"), ("word", "panel"), ("show", "none"), ("show", "studio"), ("show", "page"), ("go", "studio")}
    assert all(f'"{word}"' in SOURCE for word in ("back", "note", "none", "studio", "page", "obs"))


def test_tiknova_understands_everything_the_program_says(windows, caplog):
    ours = (ROOT / "tiknova" / "preview.py").read_text(encoding="utf-8") + (ROOT / "tiknova" / "previewwindow.py").read_text(encoding="utf-8")
    told = set(re.findall(r'(?:Say|State)\((?:[^;"]*?\? )?"([a-z]+)', SOURCE))
    assert told == set(re.findall(r'word == "(\w+)"', ours)) | {"log"}
    windows.begin()
    caplog.clear()
    states = {word: set(re.findall(rf'"{word} ([a-z]+)', SOURCE)) for word in ("source", "page", "went", "game")}
    assert states == {"source": {"missing", "minimized", "on", "failed"}, "page": {"loading", "on", "failed"}, "went": {"front", "behind", "refused", "gone", "minimized", "back", "stayed"}, "game": {"on", "missing", "failed"}}
    assert set(re.findall(r'Said = "(\w+)"', SOURCE)) == {"moving", "still", "black"} and 'Say("seen " + state)' in SOURCE and 'Say("seen anew")' in SOURCE
    for word, ends in states.items():
        for end in ends:
            preview._now.helper.say(f"tell {word} {end}" + {("source", "on"): " 2 1", ("source", "missing"): " 1"}.get((word, end), ""))
    for line in ("seen moving", "seen still", "seen black", "seen anew", "key 1", "key 0 1409", "box 1 2 3 4", "closed", "zoomed 0.5", "pressed", "pressed F8", "veiled 1", "veiled 0", "program obs 2", "program studio 1"):
        preview._now.helper.say("tell " + line)
    until(lambda: preview._now.programs == {"studio": 1, "obs": 2})
    assert not [line for line in caplog.messages if "makes no sense" in line]


def size_of(name: str) -> int:
    """How many bytes a structure of the source has in 64 bit, by the rules by which .NET lays it out."""
    how, inside = re.search(rf"\[StructLayout\(([^]]*)\)\]\s+public struct {name}\s*{{(.*?)}}", SOURCE, re.S).groups()
    plain, pack = {"byte": 1, "ushort": 2, "int": 4, "uint": 4, "IntPtr": 8, "string": 8, "Procedure": 8}, 1 if "Pack = 1" in how else 8
    at, widest = 0, 1
    for many, letters, kind, names in re.findall(r"(?:\[MarshalAs\(UnmanagedType\.ByVal\w+, SizeConst = (\d+)(\))\] )?public ([\w\[\]]+) ([\w, ]+);", inside):
        size, step = (int(many) * (2 if kind == "string" else 1), 2 if kind == "string" else 1) if letters else (8, 4) if kind == "Point" else (plain[kind],) * 2 if kind in plain else (size_of(kind), 4)
        step = min(step, pack)
        for _name in names.split(","):
            at, widest = -(-at // step) * step + size, max(widest, step)
    return -(-at // widest) * widest


def test_the_structures_are_as_large_as_windows_wants_them():
    """The sizes of Microsoft's own headers for 64 bit: nothing here can compile the program, and a wrong size is refused or overwrites something."""
    assert {name: size_of(name) for name in ("Kind", "Message", "Placement", "Screen", "Painting", "Look", "Blend", "Sheet", "Edition", "Extent", "Box")} == {
        "Kind": 80, "Message": 48, "Placement": 44, "Screen": 40, "Painting": 72, "Look": 45, "Blend": 4, "Sheet": 44, "Edition": 276, "Extent": 8, "Box": 16}


def test_the_program_does_what_was_promised_and_nothing_else():
    """What must never be in there, whoever changes it."""
    for never in ("SendInput", "keybd_event", "mouse_event", "ExecuteScript", "AddScriptToExecute", "AddHostObject", "CookieManager", "WebMessageReceived", "SetWindowsHookEx", "WriteProcessMemory", "ReadProcessMemory", ".Save("):
        assert never not in SOURCE, never
    assert not re.search(r"ShowWindow(?:Async)?\([^)]*, (?:2|6|7|11)\)", SOURCE)                    # SW_SHOWMINIMIZED, SW_MINIMIZE, SW_SHOWMINNOACTIVE, SW_FORCEMINIMIZE
    assert SOURCE.index("page.IsMuted = true;") < SOURCE.index("static void Navigate()") and "how.IsInPrivateModeEnabled = true;" in SOURCE
    assert re.search(r"Prepare\(\);.*?if \(wanted != \"\"\) Navigate\(\);", SOURCE, re.S)                   # silent before anything is loaded
    posted = set(re.findall(r"PostMessageW\((.+?), Native\.(\w+)", SOURCE))
    assert posted == {("Surface.Now", "Closing"), ("TikNova", "Closing"), ("Surface.Card", "Turn")}          # to our own windows, and Alt and F4 to TikNova's


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_what_the_program_decides_by_numbers_alone():
    """Which window is the phone preview, where a window can be seen, and whether a picture moves: tests/judge_check.mjs tries the lines of the
    program themselves, on every system."""
    done = subprocess.run(["node", str(ROOT / "tests" / "judge_check.mjs")], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert done.returncode == 0 and "all right" in done.stdout, done.stdout + done.stderr


def test_the_program_asks_the_judge_and_nobody_else():
    """What is tried there must be what is used: every place that looks at a window for being seen, and the picture for moving."""
    code = SOURCE[:SOURCE.index("static class Judge")] + SOURCE[SOURCE.index("static class Eyes"):]
    assert {name: len(re.findall(rf"Judge\.{name}\(", code)) for name in ("Visible", "Points", "MainOf", "Cut")} == {"Visible": 1, "Points": 1, "MainOf": 1, "Cut": 1}
    assert len(re.findall(r"new Judge\.Verdict\(\)", code)) == 1 and "verdict.Look(" in code and "choice.Take(" in code
    assert [area for area in re.findall(r"Seen\(\w+, (\w+), 5\)", code)] == ["area", "area"] and len(re.findall(r"area = (?:Eyes\.)?AreaOf\(", code)) == 2
    back = code[code.index("public static void Back()"):]
    assert re.search(r"if \(front\) Later\(delegate { Return\(\); }, null\);\s+else Say\(\"went stayed\"\);", back)      # F9 and the sign go only when TikNova is there


def test_the_real_program_shows_what_it_should():
    """On a real Windows; GitHub does it as a step by itself (build.yml)."""
    if sys.platform != "win32" or os.environ.get("CI"):
        pytest.skip("only on Windows there is such a program, and on GitHub this is a step by itself (build.yml)")
    pytest.importorskip("webview")
    if not (ROOT / "libs" / "games" / "TikNovaPreview.exe").exists():
        pytest.skip("needs the programs: python scripts/build_game_windows.py")
    done = subprocess.run([sys.executable, str(ROOT / "tests" / "real_preview.py")], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=540)
    if done.returncode == 3:
        pytest.skip("no window can be opened here: " + done.stdout.strip()[-300:])
    assert done.returncode == 0, done.stdout + done.stderr
    print(done.stdout)


# ── Beside it ────────────────────────────────────────────────────────────────

def test_the_own_live_opens_in_the_browser(api, air, monkeypatch):
    opened = []
    monkeypatch.setattr(preview.webbrowser, "open", opened.append)
    assert "username" in api.post("/api/preview/browser", {"name": "somebody"})["error"] and opened == []
    api.post("/api/settings", {"tiktok_username": "Tester"})
    assert api.post("/api/preview/browser", {"name": "somebody"})["success"] and opened == [ONE]


def test_nothing_about_viewers_reaches_the_log():
    """What the program writes there is a title, a size, a code. A title in full only if it is one of those it looks for."""
    for name in ("preview.py", "previewwindow.py"):
        source = (ROOT / "tiknova" / name).read_text(encoding="utf-8")
        assert not re.search(r"logger\.\w+\([^)]*(?:nickname|username|facts\[.name|comment)", source), name


def test_the_words_in_the_window_are_those_of_the_card():
    """They are said to a person, so they are whole sentences that can be translated."""
    for text in preview.NOTES.values():
        assert text[0].isupper() and "{" not in text and "\n" not in text
    json.dumps(preview.NOTES)
