"""Speaking with game controllers (tiknova/gamepad.py), with controllers that do not exist (tests/made_up_pad.py) plugged into the
real SDL. Where SDL is not there (python scripts/fetch_sdl.py), only what needs none of it is tested."""
import ast
import json
import os
import sys
import time
from pathlib import Path

import made_up_pad
import pytest
from made_up_pad import MadeUp

from tiknova import gamepad

ROOT = Path(__file__).resolve().parent.parent
needs_sdl = pytest.mark.skipif(not gamepad.library_file(), reason="needs SDL: python scripts/fetch_sdl.py")
STILL = (0.0, 0.0, 0.0, 0.0)


@pytest.fixture(scope="module")
def sdl():
    ready = gamepad.Sdl()
    yield ready
    ready.quit()


class Clock:
    """Turns of the loop, 10 milliseconds apart, without waiting for them."""

    def __init__(self, sdl):
        self.pads, self.now, self.said = gamepad.Pads(sdl), 100.0, []

    def turn(self, seconds=0.01):
        for _ in range(max(1, round(seconds / 0.01))):
            self.now += 0.01
            self.said += self.pads.step(self.now)
        return self.said[-1] if self.said else None

    def feel(self, *feel, weights=(None, None), light=None):
        self.pads.told_to({"feel": list(feel), "weights": list(weights), "light": light}, self.now)


@pytest.fixture()
def plug(sdl):
    """plug(kind): a controller, already found by the loop. All of them are gone after the test."""
    clock, made = Clock(sdl), []

    def add(kind):
        made.append(MadeUp(sdl, kind))
        clock.turn(0.3)
        return clock, made[-1]
    yield add
    clock.pads.close(clock.now)
    for pad in made:
        pad.unplug()
    sdl.update()


def zones(effect: bytes) -> list[int]:
    """The force of each of the ten zones of a trigger, read back from the bytes the way the controller does: 0 where it is free."""
    active, forces = int.from_bytes(effect[1:3], "little"), int.from_bytes(effect[3:7], "little")
    return [(forces >> 3 * zone & 7) + 1 if active >> zone & 1 else 0 for zone in range(10)]


def test_what_a_trigger_is_told():
    off = bytes([0x05]) + bytes(10)
    assert gamepad.trigger(None) == gamepad.trigger(["weight", 0]) == gamepad.trigger(["weight", 0.05]) == gamepad.trigger(["else", 1]) == off
    half = gamepad.trigger(["weight", 0.5])
    assert len(half) == 11 and half[0] == 0x21 and zones(half) == [0, 0] + [4] * 8 and half[7:] == bytes(4)
    assert zones(gamepad.trigger(["weight", 1])) == zones(gamepad.trigger(["weight", 9])) == [0, 0] + [8] * 8
    late, early = gamepad.trigger(["slope", 0.25, 1]), gamepad.trigger(["slope", 0.5, 0])
    assert late[0] == early[0] == 0x21 and zones(late)[:3] == [0, 0, 2] and zones(late)[-1] == 8 and zones(late) == sorted(zones(late))
    assert zones(early)[2] == 4 and zones(early)[-1] == 0 and zones(early)[2:] == sorted(zones(early)[2:], reverse=True)
    assert zones(gamepad.trigger(["slope", 0.125, 0.1875])) == [0, 0, 1, 1, 1, 1, 1, 1, 1, 2]      # half a step is not lost: it is heavier at the end
    assert zones(gamepad.trigger(["slope", 0.125, 0.125])) == [0, 0] + [1] * 8       # the lightest that is felt: what static/js/pad.js sends for a light trigger
    assert gamepad.trigger(["slope", 0, 0]) == gamepad.trigger(["slope", 0]) == off
    buzz = gamepad.trigger(["buzz", 0.25, 9])
    assert buzz[0] == 0x26 and zones(buzz) == [2] * 10 and buzz[9] == 9 and buzz[7:9] == bytes(2) and buzz[10] == 0
    assert gamepad.trigger(["buzz", 1, 9999])[9] == 200 and gamepad.trigger(["buzz", 1])[9] == 1
    # The simple forms of older notes have no limits of their own: they are never sent.
    assert {gamepad.trigger([kind, step / 8, 30])[0] for kind in ("weight", "buzz") for step in range(9)} == {0x05, 0x21, 0x26}


def test_everything_a_dualsense_does_goes_in_one_packet():
    right, left = gamepad.trigger(["weight", 1]), gamepad.trigger(["buzz", 0.5, 20])
    packet = gamepad.dualsense(0.5, 1, left, right, (1, 2, 3))
    assert len(packet) == 47 and packet[10:21] == right and packet[21:32] == left
    assert packet[0] & 0x0E == 0x0E and not packet[0] & 0x01 and packet[38] == 0x04      # both triggers, shaking, the way of software from 2.24 on
    assert (packet[3], packet[2]) == (128, 255)                    # the slow motor is the left one
    assert packet[1] == 0x04 and packet[44:47] == bytes((1, 2, 3))
    assert gamepad.dualsense(0, 0, left, right)[1] == 0            # no word about the light: it stays as it is
    old = gamepad.dualsense(0.5, 1, left, right, None, old=True)
    assert old[0] & 0x01 and old[38] == 0 and (old[3], old[2]) == (64, 127)      # it shook twice as hard then


@needs_sdl
@pytest.mark.parametrize("kind, labels, can", [
    ("ps5", ["cross", "circle", "square", "triangle"], "shakes heavy shines"), ("ps4", ["cross", "circle", "square", "triangle"], "shakes shines"),
    ("xbox", ["A", "B", "X", "Y"], "shakes trigger_shakes"), ("steam", ["A", "B", "X", "Y"], "shakes"), ("switch", ["B", "A", "Y", "X"], "shakes"), ("plain", ["A", "B", "X", "Y"], "")])
def test_every_controller_is_known_read_and_felt(plug, kind, labels, can):
    clock, pad = plug(kind)
    about = next(said for said in clock.said if "pads" in said)
    assert about["used"] == about["pads"][0]["id"] and len(about["pads"]) == 1
    about = about["pads"][0]
    assert about["kind"] == (kind if kind != "plain" else "other") and about["labels"] == labels and about["name"]
    assert [word for word in ("shakes", "trigger_shakes", "heavy", "shines") if about[word]] == can.split()
    json.dumps(clock.said)

    pad.axis(0, -0.5), pad.axis(5, 1), pad.button("south", True), pad.button("up", True)
    axes, down = clock.turn()["now"]
    assert axes[0] == pytest.approx(-0.5, abs=0.01) and axes[1:5] == [0, 0, 0, 0] and axes[5] == 1 and down == ["south", "up"]

    clock.feel(0.5, 0.25, 0.1, 1, weights=[None, ["weight", 0.5]], light=[10, 20, 30])
    clock.turn()
    if kind == "ps5":
        last = pad.packets[-1]
        assert (last[3], last[2]) == (128, 64) and zones(last[10:21])[2:] == [4] * 8 and last[21] == 0x05 and not pad.shaken      # nothing but packets: the other ways would undo each other
    elif can:
        assert pad.shaken[-1] == (32768, 16384) and pad.triggers[-1:] == ([(6554, 65535)] if kind == "xbox" else [])
    if kind == "ps4":
        assert pad.lights[-1] == (10, 20, 30)


@needs_sdl
def test_nobody_speaks_any_more_and_it_falls_silent(plug):
    clock, pad = plug("ps5")
    clock.feel(1, 1, 0, 0, weights=[["weight", 1], ["weight", 1]])
    clock.turn(0.3)
    assert pad.packets[-1][3] == 255
    clock.turn(0.3)
    assert pad.packets[-1][3] == 0 and zones(pad.packets[-1][10:21])[9] == 8      # it does not shake for ever; the trigger is still heavy
    clock.turn(3)
    assert pad.packets[-1][10] == pad.packets[-1][21] == 0x05
    many = len(pad.packets)
    clock.turn(5)
    assert len(pad.packets) == many                                # and then it is left alone


@needs_sdl
def test_shaking_goes_on_as_long_as_it_is_said(plug):
    clock, pad = plug("ps5")
    for _ in range(30):
        clock.feel(0.5, 0, 0, 0)
        clock.turn(0.1)
    assert 3 <= len(pad.packets) <= 12, "said again now and then, not with every turn"
    assert all(packet[3] == 128 for packet in pad.packets[-3:])
    pad.unplug()
    clock.turn(0.3)
    clock, pad = plug("xbox")                                      # here SDL itself ends it, 0.6 seconds of real time after it was last told
    begun = before = time.monotonic(); stalls = 0
    while before < begun + 0.9:
        time.sleep(0.02)
        now = time.monotonic()
        if now - before > 0.3:                                         # the computer was busy elsewhere, and SDL rightly ended it: once more
            begun, stalls = now, stalls + 1
        clock.feel(0.5, 0, 0, 0.5)
        clock.turn(now - before)                                       # as much time as has really gone by, however slow this computer is
        before = now
    assert (pad.shaken[-1], pad.triggers[-1]) == ((32768, 0), (0, 32768)) and len(pad.shaken) <= 3 + 2 * stalls


@needs_sdl
def test_a_click_that_is_over_at_once_is_still_felt(plug):
    clock, pad = plug("xbox")
    clock.feel(0, 0.75, 0, 0)
    clock.feel(0, 0, 0, 0)                                         # both arrive between two turns
    clock.turn()
    assert pad.shaken[-1] == (0, 49151)
    clock.turn(0.02)
    assert pad.shaken[-1] == (0, 0)


@needs_sdl
def test_the_controller_that_was_touched_last_plays(plug):
    clock, first = plug("ps5")
    clock.feel(0, 0, 0, 0, weights=[None, ["weight", 1]])
    clock.turn()
    clock, second = plug("xbox")
    assert clock.pads.about()["used"] == clock.pads.about()["pads"][0]["id"]      # one that is only plugged in takes nothing over
    second.axis(0, 0.2)
    clock.turn()
    assert [said for said in clock.said if "used" in said][-1]["used"] == clock.pads.about()["pads"][0]["id"]      # nor one that lies on the table
    second.button("east", True)
    clock.turn()
    ids = [one["id"] for one in clock.pads.about()["pads"]]
    assert clock.pads.about()["used"] == ids[1] and clock.said[-1]["now"][1] == ["east"]
    assert first.packets[-1][10] == 0x05                           # the other one is let go of
    clock.feel(1, 0, 0, 0)
    clock.turn()
    assert second.shaken[-1] == (65535, 0) and first.packets[-1][3] == 0
    second.unplug()
    clock.turn(0.3)
    assert clock.pads.about()["used"] == ids[0] and len(clock.pads.about()["pads"]) == 1
    first.unplug()
    clock.turn(0.3)
    assert clock.pads.about() == {"pads": [], "used": None, "refused": 0} and clock.said[-1] in ({"now": None}, clock.pads.about())


@needs_sdl
def test_the_one_that_plays_is_unplugged_with_its_trigger_held(plug):
    clock, first = plug("ps5")
    clock, second = plug("xbox")
    first.axis(5, 1)
    clock.turn()
    assert clock.said[-1]["now"][0][5] == 1
    first.unplug()
    clock.pads.looked = -1e9                                       # they are looked for in the very turn in which it goes
    clock.turn()
    assert len(clock.pads.about()["pads"]) == 1 and clock.said[-1]["now"] == [[0] * 6, []]
    second.button("south", True)
    clock.turn()
    assert clock.said[-1]["now"][1] == ["south"]


@needs_sdl
def test_nonsense_from_a_page_does_no_harm(plug):
    clock, pad = plug("ps5")
    for word in ({}, {"feel": None}, {"feel": [1, 2]}, {"feel": ["a", None, [], {}]}, {"feel": [9, -9, float("nan"), True]}, {"feel": [0, 0, 0, 0], "weights": "x", "light": [1]},
                 {"feel": [0, 0, 0, 0], "weights": [["weight"], ["buzz", "x", None]], "light": [999, -5, "z"]}, {"feel": [0, 0, 0, 0], "weights": [{}, [[], []]]}):
        clock.pads.told_to(word, clock.now)
        clock.turn()
    assert all(len(packet) == 47 for packet in pad.packets)


@needs_sdl
def test_at_the_end_everything_is_let_go(plug):
    clock, pad = plug("ps5")
    clock.now += 20                                                # its light shows it for the first ten seconds after it was found without a cable
    clock.feel(1, 1, 0, 0, weights=[["weight", 1], ["weight", 1]], light=[255, 0, 0])
    clock.turn()
    assert pad.packets[-1][44:47] == bytes((255, 0, 0))
    clock.pads.close(clock.now)
    last = pad.packets[-1]
    assert (last[2], last[3], last[10], last[21]) == (0, 0, 0x05, 0x05) and last[44:47] == bytes(gamepad.BLUE)


# ── The process ──────────────────────────────────────────────────────────────

class Ear:
    """Hears what the process says."""

    def __init__(self, command, **variables):
        self.said, self.helper = [], gamepad.Helper(command, self._hear, {**os.environ, **variables})

    def _hear(self, what):
        self.said.append(what)

    def wait(self, found, seconds=20):
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            if any(found(said) for said in list(self.said)):
                return True
            time.sleep(0.01)
        raise AssertionError(f"never said; only {self.said[-4:]}")


@needs_sdl
def test_the_process_passes_on_what_is_held_and_what_is_felt(tmp_path):
    does, felt = tmp_path / "does", tmp_path / "felt"
    ear = Ear([sys.executable, made_up_pad.__file__], TIKNOVA_MADE_UP_DOES=str(does), TIKNOVA_MADE_UP_FELT=str(felt))
    ear.helper.say({"feel": [1, 1, 1, 1]})                         # nobody is there yet: no harm
    ear.helper.start()
    ear.helper.start()                                             # a second time changes nothing
    try:
        ear.wait(lambda said: said.get("library"))
        ear.wait(lambda said: said.get("pads"))
        does.write_text(json.dumps({"axes": [1, 0, 0, 0, 0, 0.5], "down": ["west"]}) + "\n")
        ear.wait(lambda said: "now" in said and said["now"][1] == ["west"] and said["now"][0][0] == 1 and said["now"][0][5] == pytest.approx(0.5, abs=0.01))
        for _ in range(5):
            ear.helper.say({"feel": [0.5, 0, 0, 0], "weights": [None, ["weight", 1]], "light": None})
            time.sleep(0.02)
        assert ear.helper.running()
    finally:
        ear.helper.stop()
    assert not ear.helper.running() and {"gone": True} not in ear.said
    packets = [json.loads(line).get("packets") for line in felt.read_text().splitlines()]
    assert any(packet[3] == 128 and packet[10] == 0x21 for packet in packets) and (packets[-1][3], packets[-1][10]) == (0, 0x05)      # and it let go when it was stopped


def test_a_process_that_falls_over_is_started_again_and_then_left_alone(tmp_path, monkeypatch):
    monkeypatch.setattr(gamepad.Helper, "TRIES", 2)
    lives = tmp_path / "lives"
    ear = Ear([sys.executable, "-c", f"open({str(lives)!r}, 'a').write('x'); raise SystemExit(3)"])
    ear.helper.start()
    ear.wait(lambda said: said == {"gone": True})
    assert lives.read_text() == "xx" and ear.said == [{"gone": True}]
    ear.helper.stop()


def test_a_process_that_ends_while_a_trigger_is_held(monkeypatch):
    monkeypatch.setattr(gamepad.Helper, "TRIES", 1)
    says = ({"library": "3"}, {"pads": [{"id": 1}], "used": 1, "refused": 0}, {"now": [[0, 0, 0, 0, 0, 1], []]})
    ear = Ear([sys.executable, "-c", f"import json, os, socket; port, _, word = os.environ['{gamepad.VARIABLE}'].partition(':'); s = socket.create_connection(('127.0.0.1', int(port))); s.sendall('\\n'.join([word, *map(json.dumps, {says!r}), '']).encode())"])
    ear.helper.start()
    ear.wait(lambda said: said == {"gone": True})
    assert ear.said == [*says, {"pads": [], "used": None, "refused": 0}, {"gone": True}]


def test_without_sdl_it_says_so_once(tmp_path):
    broken = tmp_path / "broken.dylib"
    broken.write_text("no library")
    ear = Ear([sys.executable, str(ROOT / "app.py"), "--gamepad"], TIKNOVA_SDL=str(broken))
    ear.helper.start()
    ear.wait(lambda said: said == {"gone": True})
    assert ear.said[0]["library"] is None and ear.said[0]["why"] and len(ear.said) == 2


def test_only_the_process_that_was_started_is_believed(monkeypatch):
    monkeypatch.setattr(gamepad.Helper, "TRIES", 1)
    ear = Ear([sys.executable, "-c", f"import os, socket; port = int(os.environ['{gamepad.VARIABLE}'].split(':')[0]); s = socket.create_connection(('127.0.0.1', port)); s.sendall(b'wrong\\n{{\"pads\": [1]}}\\n')"])
    ear.helper.start()
    ear.wait(lambda said: said == {"gone": True})
    assert ear.said == [{"gone": True}]


def test_started_by_hand_it_only_says_what_it_is(monkeypatch, capsys):
    monkeypatch.delenv(gamepad.VARIABLE, raising=False)
    assert gamepad.main() == 2 and "started by TikNova itself" in capsys.readouterr().out


def test_it_can_be_used_without_tiknova():
    """The 3D games become an app of their own one day; this file and static/js/pad.js go with them as they are."""
    tree = ast.parse((ROOT / "tiknova" / "gamepad.py").read_text(encoding="utf-8"))
    names = {alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names} | {node.module for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
    assert names <= set(sys.stdlib_module_names) and not any(isinstance(node, ast.ImportFrom) and node.level for node in ast.walk(tree))
    page = (ROOT / "static" / "js" / "pad.js").read_text(encoding="utf-8")
    assert not any(word in page.split("*/", 1)[1] for word in ("TN.", "HOME.", "SHINE.", "/api/"))
