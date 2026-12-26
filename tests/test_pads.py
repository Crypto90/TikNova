"""Controllers between the process that speaks with them and the pages (tiknova/pads.py), how the games feel (tests/pad_check.mjs; tests/home_feel_check.mjs
measures it on a drive through a level), and that no sound of a game is forgotten in the hands."""
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import made_up_pad
import pytest

from tiknova import gamepad, pads

ROOT = Path(__file__).resolve().parent.parent
PAD = {"id": 3, "name": "DualSense Wireless Controller", "kind": "ps5", "labels": ["cross", "circle", "square", "triangle"], "link": "cable", "battery": 90, "shakes": True, "trigger_shakes": False, "heavy": True, "shines": True}


class Stand:
    """In place of the process: what it is told, and a way to let it say something."""
    made: list = []

    def __init__(self, command, hear, environment=None):
        self.hear, self.told, self.on = hear, [], False
        Stand.made.append(self)

    def start(self):
        self.on = True

    def stop(self):
        self.on = False

    def running(self):
        return self.on

    def say(self, what):
        self.told.append(what)


@pytest.fixture()
def stand(monkeypatch):
    Stand.made = []
    monkeypatch.setattr(gamepad, "Helper", Stand)
    return Stand.made


def last(page, name):
    return [data for event, data in page.events() if event == name][-1]


def test_the_process_only_runs_while_a_page_needs_it(api, sockets, stand, monkeypatch):
    assert api.get("/api/controller")["pads"] == [] and not stand      # asking about it starts nothing
    page, other = sockets("home"), sockets("alerts")
    page.emit("pad_here", {})
    page.emit("pad_here", {})
    assert len(stand) == 1 and stand[0].on
    said = last(page, "pad_state")
    assert said["library"] == "" and said["config"] == pads.DEFAULTS and said["pads"] == []
    stand[0].hear({"library": "3.4.22"})
    stand[0].hear({"pads": [PAD], "used": 3, "refused": 0})
    said = last(page, "pad_state")
    assert (said["library"], said["used"], said["pads"][0]["name"]) == ("3.4.22", 3, PAD["name"])
    stand[0].hear({"now": [[0.5, 0, 0, 0, 0, 1], ["south"]]})
    assert last(page, "pad_now") == {"axes": [0.5, 0, 0, 0, 0, 1], "down": ["south"]}
    assert not [name for name, _data in other.events() if name == "pad_now"]      # many a second: only for the pages that asked
    monkeypatch.setattr(pads, "HERE_SECONDS", -1.0)                # the page was closed and says nothing any more
    until = time.monotonic() + 5
    while stand[0].on and time.monotonic() < until:
        time.sleep(0.05)
    assert not stand[0].on and api.get("/api/controller")["pads"] == []


def test_a_process_that_falls_over_leaves_nothing_held(sockets, stand):
    page = sockets("home")
    page.emit("pad_here", {})
    stand[0].hear({"library": "3.4.22"})
    stand[0].hear({"pads": [PAD], "used": 3, "refused": 1})
    stand[0].hear({"now": [[0, 0, 0, 0, 0, 1], []]})
    stand[0].hear({"library": "3.4.22"})                           # the next one has come up and has not found a controller yet
    said = last(page, "pad_state")
    assert (said["library"], said["pads"], said["used"], said["refused"]) == ("3.4.22", [], None, 0)      # the page lets go of the trigger with that


def test_only_what_is_new_and_from_a_page_that_asked_is_felt(sockets, stand):
    page, other = sockets("home"), sockets("home")
    page.emit("pad_here", {})
    for number in (1, 3, 2, 3, 4):
        page.emit("pad_feel", {"n": number, "feel": [number / 10, 0, 0, 0], "weights": [None, None], "light": None})
    other.emit("pad_feel", {"n": 99, "feel": [1, 1, 1, 1]})
    for nonsense in (None, [], "x", {}, {"n": "5"}, {"n": None}):
        page.emit("pad_feel", nonsense)
    assert [told["feel"][0] for told in stand[0].told] == [0.1, 0.3, 0.4]


def test_switched_off_nothing_runs_at_all(api, sockets, stand):
    page = sockets("home")
    page.emit("pad_here", {})
    stand[0].hear({"library": "3.4.22"})
    stand[0].hear({"pads": [PAD], "used": 3, "refused": 0})
    assert api.post("/api/controller/config", {"on": False})["config"]["on"] is False
    assert not stand[0].on and last(page, "pad_state")["pads"] == []
    page.emit("pad_here", {})
    page.emit("pad_feel", {"n": 1, "feel": [1, 1, 0, 0]})
    assert len(stand) == 1 and not stand[0].told                   # a page that asks does not switch it on again
    api.post("/api/controller/config", {"on": True})
    assert len(stand) == 2 and stand[1].on


def test_the_settings(api):
    assert api.get("/api/controller")["config"] == {"on": True, "feel": "soft", "triggers": True, "flip": False}
    changed = api.post("/api/controller/config", {"feel": "strong", "triggers": False, "flip": True, "nonsense": 1})
    assert changed["config"] == {"on": True, "feel": "strong", "triggers": False, "flip": True} == api.get("/api/controller")["config"]
    refused = api.post("/api/controller/config", {"feel": "brutal", "on": False})
    assert refused["error"] == "There is no such strength." and api.get("/api/controller")["config"]["on"] is True
    assert [api.post("/api/controller/config", {"feel": feel})["config"]["feel"] for feel in pads.FEELS] == ["off", "soft", "medium", "strong"]


def test_where_it_does_not_run_the_browser_takes_over(api, sockets, stand, monkeypatch):
    page = sockets("home")
    page.emit("pad_here", {})
    stand[0].hear({"library": None, "why": "no such file"})
    said = last(page, "pad_state")
    assert said["library"] is None and said["why"] == "no such file"      # with that the page looks at the browser's own controllers
    stand[0].on = False
    page.emit("pad_here", {})
    assert len(stand) == 1, "without the library it is not started every two seconds"
    stand[0].hear({"gone": True})                                  # it ends after that; it is no fall
    assert api.get("/api/controller")["why"] == "no such file"
    with monkeypatch.context() as later:
        later.setattr(pads, "AGAIN_SECONDS", 0.0)
        page.emit("pad_here", {})
    assert len(stand) == 1, "nor every minute"
    api.post("/api/controller/config", {"on": True})
    assert len(stand) == 2                                         # by hand it is tried again
    stand[1].hear({"gone": True})
    stand[1].on = False
    assert last(page, "pad_state")["library"] is None
    page.emit("pad_here", {})
    assert len(stand) == 2
    monkeypatch.setattr(pads, "AGAIN_SECONDS", 0.0)
    page.emit("pad_here", {})
    assert len(stand) == 3 and stand[2].on                         # and after a while by itself


@pytest.mark.skipif(not gamepad.library_file(), reason="needs SDL: python scripts/fetch_sdl.py")
def test_from_the_controller_to_the_page_and_back(sockets, tmp_path, monkeypatch):
    does, felt = tmp_path / "does", tmp_path / "felt"
    monkeypatch.setattr(pads, "_command", lambda: [sys.executable, made_up_pad.__file__])
    monkeypatch.setenv("TIKNOVA_MADE_UP_DOES", str(does))
    monkeypatch.setenv("TIKNOVA_MADE_UP_FELT", str(felt))
    page, heard = sockets("home"), []

    def wait(found):
        until = time.monotonic() + 20
        while time.monotonic() < until:
            page.emit("pad_here", {})
            heard.extend(page.events())
            if any(found(name, data) for name, data in heard):
                return
            time.sleep(0.02)
        raise AssertionError(f"never came: {heard[-3:]}")
    wait(lambda name, data: name == "pad_state" and data["pads"] and data["pads"][0]["kind"] == "ps5" and data["pads"][0]["heavy"])
    does.write_text(json.dumps({"axes": [0, 0, 0, 0, 0, 1], "down": ["south"]}) + "\n")
    wait(lambda name, data: name == "pad_now" and data["axes"][5] == 1 and data["down"] == ["south"])
    for number in range(1, 6):
        page.emit("pad_feel", {"n": number, "feel": [1, 0, 0, 0], "weights": [None, ["weight", 0.5]], "light": [0, 0, 255]})
        time.sleep(0.02)
    pads.stop()
    packets = [json.loads(line)["packets"] for line in felt.read_text().splitlines() if json.loads(line).get("packets")]
    assert any(packet[3] == 255 and packet[10] == 0x21 for packet in packets) and packets[-1][3] == 0 and packets[-1][10] == 0x05


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_page_side():
    result = subprocess.run(["node", str(ROOT / "tests" / "pad_check.mjs")], capture_output=True, text=True, timeout=900)      # seconds, unless the computer is very busy
    assert result.returncode == 0, result.stdout[-3000:] + result.stderr[-2000:]


@pytest.mark.skipif(not shutil.which("node") or not (ROOT / "node_modules" / "three").is_dir(), reason="needs Node and npm install")
def test_the_levels_the_owner_tuned_still_feel_like_that():
    """The living room and the garden, driven through dirty and clean: the measure every other level is held against. A new level is checked by its name."""
    result = subprocess.run(["node", str(ROOT / "tests" / "home_feel_check.mjs"), "living", "garden"], capture_output=True, text=True, timeout=900)
    assert result.returncode == 0 and result.stdout.count("ok ") == 8, result.stdout[-3000:] + result.stderr[-2000:]


def test_every_sound_of_the_game_has_its_place_in_the_hands():
    """A new sound has to be felt, or be named among those that are only heard. Neither happens by itself."""
    source = (ROOT / "static" / "js" / "games" / "home_feel.js").read_text(encoding="utf-8")
    runs, hits, near, heard = (set(re.findall(r'"((?:home|bump|pop)-[a-z0-9]+)"', part)) for part in _parts(source))
    recordings = {re.sub(r"-\d+$", "", path.stem) for path in (ROOT / "static" / "sounds" / "play").glob("home-*")}
    assert len(recordings) > 80
    assert not recordings - runs - hits - near - heard, "sounds nobody decided about (static/js/games/home_feel.js)"
    named = {name for name in runs | hits | near | heard if name.startswith("home-")}
    assert not named - recordings, "sounds that do not exist"
    assert not heard & (runs | hits | near), "only heard, and felt all the same"


def _parts(source):
    table = source[source.index("HOME.FEEL = {"):source.index("HOME.feel = ")]
    hits, near, heard = table.index("hits: {"), table.index("near: {"), table.index("heard: [")
    return table[:hits], table[hits:near], table[near:heard], table[heard:table.index("]", heard)]


def test_every_page_that_plays_with_a_controller_loads_what_it_takes(client):
    for page, game in (("/overlay/home", "home"), ("/overlay/shine", "shine"), ("/", "home")):
        scripts = re.findall(r'<script src="/static/js/([^"?]+)', client.get(page).get_data(as_text=True))
        assert "pad.js" in scripts and f"games/{game}_feel.js" in scripts, page
