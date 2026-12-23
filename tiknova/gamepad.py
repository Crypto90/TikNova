"""Game controllers: what the streamer steers with, and what they feel in their hands.

A browser knows too little about controllers: Firefox cannot make them shake, none can make a trigger heavy, and each
does it differently. So they are spoken to through SDL (https://libsdl.org), the library most games use for it. This file
is only that: it knows nothing of TikNova, its server or its dashboard, so any other program can use it as it is.

It runs in a small process of its own (``main``, started with ``--gamepad``). A driver that crashes takes nothing else
with it, and macOS and Windows tell of controllers best on the first thread of a program, which the app's window has.
Both ends speak lines of JSON over a connection on this computer; ``Helper`` is the program's end of it.

What the process says:

    {"library": "3.4.22"}                                   it is there (or null and "why": there is no SDL here)
    {"pads": [what each one is and can do], "used": 7}      which controllers there are; the one touched last is used
    {"now": [axes, buttons]}                                what is held right now, whenever it changes: six axes from
                                                            -1 to 1 (left x and y, right x and y, left and right
                                                            trigger) and the names of the buttons that are down

What it is told (all of it every time, ten times a second at least, or it falls silent by itself):

    {"feel": [low, high, left, right],                      how hard it shakes, 0 to 1: the slow and the quick motor,
                                                            and the ones in the triggers where there are any
     "weights": [left, right],                              what each trigger does where it can be made heavy: null,
                                                            ["weight", force], ["slope", at first, at the end]
                                                            or ["buzz", force, times a second]
     "light": [red, green, blue]}                           0 to 255, for the ones with a coloured light, or null
"""
import ctypes
import ctypes.util
import hmac
import json
import os
import secrets
import select
import socket
import subprocess
import sys
import threading
import time

VERSION = "3.4.22"                 # the SDL the app is delivered with (scripts/fetch_sdl.py)
VARIABLE = "TIKNOVA_GAMEPAD"       # where to answer, and the word that proves it is us: "port:word"
BUTTONS = ("south", "east", "west", "north", "back", "guide", "start", "stick_left", "stick_right", "shoulder_left", "shoulder_right", "up", "down", "left", "right",
           "misc", "paddle_right_1", "paddle_left_1", "paddle_right_2", "paddle_left_2", "touchpad")      # in SDL's order; south is A on an Xbox controller, the cross on a PlayStation one
KINDS = {2: "xbox", 3: "xbox", 4: "ps4", 5: "ps4", 6: "ps5", 7: "switch", 8: "switch", 9: "switch", 10: "switch", 11: "switch", 12: "steam"}
LABELS = {1: "A", 2: "B", 3: "X", 4: "Y", 5: "cross", 6: "circle", 7: "square", 8: "triangle"}
HINTS = {
    "SDL_NO_SIGNAL_HANDLERS": "1",
    "SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS": "1",       # this process has no window, so it is never in front
    "SDL_JOYSTICK_HIDAPI_STEAM": "1",                  # Steam Controllers without Steam
    "SDL_JOYSTICK_THREAD": "1",
}
GAMEPAD, BLUE = 0x2000, (0, 0, 64)
QUIET, FORGOTTEN = 0.4, 3.0        # after how many seconds without a word it stops shaking, and lets go of the triggers


def library_file() -> str | None:
    """The SDL that came with the app, else the one of this computer (when TikNova runs from source)."""
    name = {"win32": "SDL3.dll", "darwin": "libSDL3.dylib"}.get(sys.platform, "libSDL3.so.0")
    here = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for path in (os.environ.get("TIKNOVA_SDL"), os.path.join(here, "libs", name), os.path.join("/opt/homebrew/lib", name), os.path.join("/usr/local/lib", name)):
        if path and os.path.isfile(path):
            return path
    return ctypes.util.find_library("SDL3")


class Sdl:
    """The few functions of SDL that controllers need."""

    def __init__(self, path: str | None = None):
        path = path or library_file()
        if not path:
            raise OSError(2, "no SDL 3 here")
        self.lib = lib = ctypes.CDLL(path)
        text, whole, flag, pad, which, pointer = ctypes.c_char_p, ctypes.c_int, ctypes.c_bool, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p
        for name, answer, takes in (
            ("SDL_GetVersion", whole, []), ("SDL_SetHint", flag, [text, text]), ("SDL_Init", flag, [which]), ("SDL_Quit", None, []), ("SDL_GetError", text, []), ("SDL_free", None, [pointer]),
            ("SDL_SetGamepadEventsEnabled", None, [flag]), ("SDL_SetJoystickEventsEnabled", None, [flag]), ("SDL_FlushEvents", None, [which, which]), ("SDL_UpdateGamepads", None, []),
            ("SDL_GetGamepads", ctypes.POINTER(which), [ctypes.POINTER(whole)]), ("SDL_OpenGamepad", pad, [which]), ("SDL_CloseGamepad", None, [pad]), ("SDL_GamepadConnected", flag, [pad]),
            ("SDL_GetGamepadName", text, [pad]), ("SDL_GetRealGamepadType", whole, [pad]), ("SDL_GetGamepadButtonLabel", whole, [pad, whole]), ("SDL_GetGamepadFirmwareVersion", ctypes.c_uint16, [pad]),
            ("SDL_GetGamepadConnectionState", whole, [pad]), ("SDL_GetGamepadPowerInfo", whole, [pad, ctypes.POINTER(whole)]), ("SDL_GetGamepadProperties", which, [pad]), ("SDL_GetBooleanProperty", flag, [which, text, flag]),
            ("SDL_GetGamepadAxis", ctypes.c_int16, [pad, whole]), ("SDL_GetGamepadButton", flag, [pad, whole]),
            ("SDL_RumbleGamepad", flag, [pad, ctypes.c_uint16, ctypes.c_uint16, which]), ("SDL_RumbleGamepadTriggers", flag, [pad, ctypes.c_uint16, ctypes.c_uint16, which]),
            ("SDL_SetGamepadLED", flag, [pad, ctypes.c_uint8, ctypes.c_uint8, ctypes.c_uint8]), ("SDL_SendGamepadEffect", flag, [pad, pointer, whole]),
        ):
            function = getattr(lib, name)
            function.restype, function.argtypes = answer, takes
        number = lib.SDL_GetVersion()
        self.version = f"{number // 1000000}.{number // 1000 % 1000}.{number % 1000}"
        for name, value in HINTS.items():
            lib.SDL_SetHint(name.encode(), value.encode())
        if not lib.SDL_Init(GAMEPAD):
            raise OSError((lib.SDL_GetError() or b"SDL did not start.").decode("utf-8", "replace"))
        lib.SDL_SetGamepadEventsEnabled(False)          # what is held is asked for, not told: nothing piles up
        lib.SDL_SetJoystickEventsEnabled(False)
        self._loop = self._mode = None
        if sys.platform == "darwin":                    # Apple tells of some controllers through the loop that a window usually runs
            core = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
            core.CFRunLoopRunInMode.argtypes, core.CFRunLoopRunInMode.restype = [pointer, ctypes.c_double, flag], ctypes.c_int32
            self._loop, self._mode = core.CFRunLoopRunInMode, pointer.in_dll(core, "kCFRunLoopDefaultMode")

    def update(self) -> None:
        if self._loop:
            self._loop(self._mode, 0.0, False)
        self.lib.SDL_UpdateGamepads()

    def ids(self) -> list[int]:
        many = ctypes.c_int(0)
        found = self.lib.SDL_GetGamepads(ctypes.byref(many))
        if not found:
            return []
        numbers = [found[index] for index in range(many.value)]
        self.lib.SDL_free(found)
        self.lib.SDL_FlushEvents(0, 0xFFFF)
        return numbers

    def quit(self) -> None:
        self.lib.SDL_Quit()


# ── The triggers of the DualSense ────────────────────────────────────────────
#
# Eleven bytes say what a trigger does. The way of a trigger has ten zones; each can have a force of its own, from 0 to 7
# in three bits. These are the forms the PlayStation itself uses (0x21 and 0x26); the older ones are not limited by the
# controller and are left alone. The packet around them is SDL's DS5EffectsState_t (SDL_hidapi_ps5.c).

OFF = bytes([0x05]) + bytes(10)
STARTS = 2                         # the first two zones do not get heavier: a finger may rest on the trigger. Shaking is felt there, too


def _zones(forces: list, starts: int) -> tuple[bytes, bytes]:
    """Which zones do something, and how hard each does it (0 to 8)."""
    active = [(zone, force) for zone, force in enumerate(forces, starts) if force]
    return sum(1 << zone for zone, _force in active).to_bytes(2, "little"), sum(force - 1 << 3 * zone for zone, force in active).to_bytes(4, "little")


def trigger(what) -> bytes:
    """The eleven bytes for null, ["weight", force], ["slope", force where it begins, force at its end] or
    ["buzz", force, times a second]."""
    kind, force, more = (list(what or [""]) + [0, 0])[:3]
    starts = 0 if kind == "buzz" else STARTS
    first, zones = _share(force), 10 - starts
    last = _share(more) if kind == "slope" else first
    steps = [round(8 * (first + (last - first) * zone / (zones - 1))) for zone in range(zones)]
    if kind not in ("weight", "slope", "buzz") or not any(steps):
        return OFF
    active, forces = _zones(steps, starts)
    if kind != "buzz":
        return bytes([0x21]) + active + forces + bytes(4)
    return bytes([0x26]) + active + forces + bytes(2) + bytes([max(1, min(200, int(_number(more))))]) + bytes(1)


def dualsense(low: float, high: float, left: bytes, right: bytes, light=None, old: bool = False) -> bytes:
    """Everything a DualSense does at once. Shaking and triggers have to go in one packet: one without the bits for shaking
    stops it. ``old``: its own software is from before 2.24, when it shook twice as hard."""
    packet = bytearray(47)
    packet[0] = 0x04 | 0x08 | 0x02 | (0x01 if old else 0)
    packet[2], packet[3] = (round(255 * share) >> (1 if old else 0) for share in (high, low))
    packet[10:21], packet[21:32] = right, left
    packet[38] = 0 if old else 0x04
    if light:
        packet[1] = 0x04
        packet[44:47] = bytes(light)
    return bytes(packet)


def _number(value) -> float:
    return float(value) if isinstance(value, (int, float)) and value == value else 0.0


def _share(value) -> float:
    return max(0.0, min(1.0, _number(value)))


class Pad:
    """One controller that is open."""

    def __init__(self, sdl: Sdl, number: int, now: float):
        self.lib, self.number, self.opened = sdl.lib, number, now
        self.handle = sdl.lib.SDL_OpenGamepad(number)
        if not self.handle:
            raise OSError((sdl.lib.SDL_GetError() or b"").decode("utf-8", "replace"))
        self.axes, self.down = [0.0] * 6, []
        self.written, self.sent, self.at, self.coloured = None, (0.0,) * 4, 0.0, None
        can = sdl.lib.SDL_GetGamepadProperties(self.handle)
        has = lambda what: bool(can and sdl.lib.SDL_GetBooleanProperty(can, b"SDL.joystick.cap." + what, False))  # noqa: E731
        self.kind = KINDS.get(sdl.lib.SDL_GetRealGamepadType(self.handle), "other")
        self.shakes, self.trigger_shakes, self.shines = has(b"rumble"), has(b"trigger_rumble"), has(b"rgb_led")
        self.heavy = False
        if self.kind == "ps5":                          # only SDL's own driver takes the packet; another one says no
            self.old = 0 < self.lib.SDL_GetGamepadFirmwareVersion(self.handle) < 0x0224
            self.heavy = self._packet(dualsense(0, 0, OFF, OFF, None, self.old))
        self.name = (self.lib.SDL_GetGamepadName(self.handle) or b"").decode("utf-8", "replace")
        self.labels = [LABELS.get(self.lib.SDL_GetGamepadButtonLabel(self.handle, button), "") for button in range(4)]

    def about(self) -> dict:
        percent = ctypes.c_int(-1)
        self.lib.SDL_GetGamepadPowerInfo(self.handle, ctypes.byref(percent))
        link = {1: "cable", 2: "wireless"}.get(self.lib.SDL_GetGamepadConnectionState(self.handle), "")
        return {"id": self.number, "name": self.name, "kind": self.kind, "labels": self.labels, "link": link, "battery": percent.value if 0 <= percent.value <= 100 else None,
                "shakes": self.shakes or self.heavy, "trigger_shakes": self.trigger_shakes, "heavy": self.heavy, "shines": self.shines}

    def read(self) -> bool:
        """What is held now. True if somebody has just done something with it: pressed a button, or moved a stick or a trigger."""
        axes = [round(max(-1.0, self.lib.SDL_GetGamepadAxis(self.handle, axis) / 32767), 3) for axis in range(6)]
        down = [name for button, name in enumerate(BUTTONS) if self.lib.SDL_GetGamepadButton(self.handle, button)]
        stirred = any(name not in self.down for name in down) or any(abs(new) > 0.5 >= abs(old) for new, old in zip(axes, self.axes))
        self.axes, self.down = axes, down
        return stirred

    def _packet(self, packet: bytes) -> bool:
        return bool(self.lib.SDL_SendGamepadEffect(self.handle, packet, len(packet)))

    def write(self, feel: tuple, weights: tuple, light, now: float) -> None:
        """Make it feel like that. Only what has changed is sent; shaking is said again now and then, because it ends by itself."""
        low, high, left, right = feel
        if self.heavy:
            if light and now - self.opened < 10.5 and self.lib.SDL_GetGamepadConnectionState(self.handle) != 1:
                light = None                            # without a cable its light starts with a show of its own
            packet = dualsense(low, high, trigger(weights[0]), trigger(weights[1]), light, self.old)
            if packet != self.written or (low or high) and now - self.at > 1:
                self.written, self.at = packet, now
                self._packet(packet)
            return
        again = now - self.at > 0.25
        if self.shakes and ((low, high) != self.sent[:2] or again and (low or high)):
            self.lib.SDL_RumbleGamepad(self.handle, round(65535 * low), round(65535 * high), 600)
        if self.trigger_shakes and ((left, right) != self.sent[2:] or again and (left or right)):
            self.lib.SDL_RumbleGamepadTriggers(self.handle, round(65535 * left), round(65535 * right), 600)
        if feel != self.sent or again:
            self.sent, self.at = feel, now
        if self.shines and light and light != self.coloured:
            self.coloured = light
            self.lib.SDL_SetGamepadLED(self.handle, *light)

    def rest(self, now: float) -> None:
        """Let go of everything: it is still, its triggers are light, and its lamp is blue, as SDL leaves it."""
        self.write((0.0,) * 4, (None, None), BLUE, now)

    def close(self, now: float) -> None:
        if self.lib.SDL_GamepadConnected(self.handle):
            self.rest(now)
        self.lib.SDL_CloseGamepad(self.handle)


class Pads:
    """All controllers. The one somebody touched last is the one that plays."""

    LOOK = 0.25                    # how often new ones are looked for, in seconds
    APART = 0.009                  # the least time between two words to a controller: more than that is only a queue

    def __init__(self, sdl: Sdl):
        self.sdl, self.open, self.used = sdl, {}, None
        self.looked, self.told, self.refused = -1e9, 0.0, set()
        self.feel = self.last = (0.0,) * 4      # what is felt now: the hardest since the last turn; and what was said last
        self.weights, self.light, self.heard, self.wrote, self.waits = (None, None), None, -1e9, -1e9, False      # waits: something was said that no controller has felt yet

    def step(self, now: float) -> list[dict]:
        """One turn. Returns what there is to say."""
        says, used = [], self.used
        self.sdl.update()
        if now - self.looked >= self.LOOK:
            self.looked = now
            if self._look(now) or now - self.told > 20:      # the battery goes down now and then, too
                self.told = now
                says.append(self.about())
        before = self.now() if self.used == used else None       # the one that plays was unplugged: what the next one holds is news, even if it holds nothing
        for number, pad in self.open.items():
            if pad.read() and number != self.used:
                if self.used in self.open:
                    self.open[self.used].rest(now)
                self.used, before = number, None
                says.append(self.about())
        if self.used is not None and self.now() != before:
            says.append({"now": self.now()})
        if now - self.wrote >= self.APART:
            self._write(now)
        return says

    def _look(self, now: float) -> bool:
        there, changed = self.sdl.ids(), False
        for number in [number for number, pad in self.open.items() if number not in there or not pad.lib.SDL_GamepadConnected(pad.handle)]:
            self.open.pop(number).close(now)
            changed = True
        self.refused &= set(there)
        for number in there:
            if number not in self.open and number not in self.refused:
                try:
                    self.open[number] = Pad(self.sdl, number, now)
                    changed = True
                except OSError as error:                # another program holds it, or this one may not touch it
                    self.refused.add(number)
                    print(f"A controller cannot be opened: {error}", file=sys.stderr, flush=True)
        if self.used not in self.open:
            self.used = next(iter(self.open), None)
        return changed

    def about(self) -> dict:
        return {"pads": [pad.about() for pad in self.open.values()], "used": self.used, "refused": len(self.refused)}

    def now(self) -> list | None:
        pad = self.open.get(self.used)
        return [pad.axes, pad.down] if pad else None

    def told_to(self, word: dict, now: float) -> None:
        """What it should feel like from now on. A click may be here and gone between two turns: the hardest of them counts."""
        feel = word.get("feel")
        if not isinstance(feel, list) or len(feel) != 4:
            return
        self.feel = tuple(max(_share(new), old) for new, old in zip(feel, self.feel if self.waits else (0.0,) * 4))
        self.last = tuple(_share(new) for new in feel)
        weights, light = word.get("weights"), word.get("light")
        self.weights = tuple(what if isinstance(what, list) and what else None for what in weights) if isinstance(weights, list) and len(weights) == 2 else (None, None)
        self.light = tuple(max(0, min(255, int(_number(part)))) for part in light) if isinstance(light, list) and len(light) == 3 else None
        self.heard, self.waits = now, True

    def _write(self, now: float) -> None:
        pad = self.open.get(self.used)
        silent = now - self.heard
        if silent > QUIET:
            self.feel = self.last = (0.0,) * 4
        if silent > FORGOTTEN:
            self.weights, self.light = (None, None), BLUE if self.light else None
        if pad:
            pad.write(self.feel, self.weights, self.light, now)
        self.wrote, self.waits = now, False
        self.feel = self.last

    def close(self, now: float) -> None:
        for pad in self.open.values():
            pad.close(now)
        self.open, self.used = {}, None


# ── The process ──────────────────────────────────────────────────────────────


def main(sdl_ready=None) -> int:
    """Speak with the controllers until the program that started this one hangs up. ``sdl_ready`` is called with SDL once it
    runs (the tests plug in a made-up controller there)."""
    port, _, word = os.environ.pop(VARIABLE, "").partition(":")
    if not port.isdigit():
        print("This part of TikNova is started by TikNova itself.")
        return 2
    wire = socket.create_connection(("127.0.0.1", int(port)), 10)
    wire.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)

    def say(what) -> None:
        wire.sendall((what if isinstance(what, str) else json.dumps(what, separators=(",", ":"))).encode() + b"\n")

    say(word)
    try:
        sdl = Sdl()
    except (OSError, AttributeError) as error:          # AttributeError: an SDL of this computer that is too old
        say({"library": None, "why": str(error)})
        return 0
    say({"library": sdl.version})
    if sdl_ready:
        sdl_ready(sdl)
    if sys.platform == "win32":
        ctypes.windll.winmm.timeBeginPeriod(1)          # or Windows would let it sleep for four turns at once
    pads, rest = Pads(sdl), b""
    try:
        while True:
            for what in pads.step(time.monotonic()):
                say(what)
            ready, _, _ = select.select([wire], [], [], 0.004 if pads.open else 0.1)
            if not ready:
                continue
            piece = wire.recv(65536)
            if not piece:
                return 0
            *lines, rest = (rest + piece).split(b"\n")
            for line in lines:
                try:
                    said = json.loads(line)
                except ValueError:
                    continue
                if isinstance(said, dict):
                    pads.told_to(said, time.monotonic())
    except OSError:                                     # the program has ended
        return 0
    finally:
        pads.close(time.monotonic())
        sdl.quit()


class Helper:
    """The program's end: starts the process, starts it again if it falls over, and passes on what it says.

        helper = Helper([sys.executable, "app.py", "--gamepad"], hear)
        helper.start(); helper.say({...}); helper.stop()

    ``hear`` is called with every line, in order, from one thread; {"gone": true} means that it has ended for good. A process
    that ends while there are controllers can no longer say that they are let go: then this end says that there are none."""

    TRIES, WAIT = 4, 15.0

    def __init__(self, command: list[str], hear, environment: dict | None = None):
        self.command, self.hear, self.environment = command, hear, environment
        self._lock, self._saying = threading.Lock(), threading.Lock()
        self._wire = self._process = self._thread = None
        self._stopping = threading.Event()

    def running(self) -> bool:
        return bool(self._thread and self._thread.is_alive() and not self._stopping.is_set())

    def start(self) -> None:
        with self._lock:
            if self.running():
                return
            before, self._stopping = self._thread, threading.Event()
            self._thread = threading.Thread(target=self._run, args=(self._stopping, before), name="gamepad", daemon=True)
            self._thread.start()

    def say(self, what: dict) -> None:
        wire = self._wire
        if wire:
            try:
                with self._saying:
                    wire.sendall(json.dumps(what, separators=(",", ":")).encode() + b"\n")
            except OSError:
                pass                                    # it is ending; the thread notices as well

    def stop(self, seconds: float = 2.0) -> None:
        """Hang up. The process lets go of the controllers and ends by itself; one that does not is ended."""
        with self._lock:
            self._stopping.set()
            thread, wire = self._thread, self._wire
            if wire:
                try:
                    wire.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
        if thread and thread is not threading.current_thread():
            thread.join(seconds)

    def _run(self, stopping: threading.Event, before) -> None:
        if before:
            before.join()
        tries = 0
        while not stopping.is_set() and tries < self.TRIES:
            began = time.monotonic()
            if self._once(stopping):
                break                                   # it has said that there is no SDL here
            tries = 1 if time.monotonic() - began > 60 else tries + 1
            stopping.wait(tries)
        if not stopping.is_set():
            self.hear({"gone": True})

    def _once(self, stopping: threading.Event) -> bool:
        """One life of the process. True if it makes no sense to start another one."""
        word, useless, there = secrets.token_hex(16), False, False
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as door:
            door.bind(("127.0.0.1", 0))
            door.listen(1)
            door.settimeout(0.25)
            environment = {**(self.environment or os.environ), VARIABLE: f"{door.getsockname()[1]}:{word}"}
            try:
                process = subprocess.Popen(self.command, env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x08000000 if sys.platform == "win32" else 0)
            except OSError:
                return False
            wire, until = None, time.monotonic() + self.WAIT
            while wire is None and not stopping.is_set() and time.monotonic() < until:
                try:
                    wire, _ = door.accept()
                except OSError:
                    if process.poll() is not None:
                        break
        try:
            if wire:
                wire.settimeout(self.WAIT)
                lines = wire.makefile("r", encoding="utf-8", errors="replace")
                if hmac.compare_digest(lines.readline().strip(), word):
                    wire.settimeout(None)
                    wire.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                    self._wire = wire
                    if stopping.is_set():               # it was stopped while it came up
                        wire.shutdown(socket.SHUT_RDWR)
                    for line in lines:
                        said = json.loads(line)
                        useless = useless or ("library" in said and not said["library"])
                        there = bool(said["pads"]) if "pads" in said else there
                        self.hear(said)
        except (OSError, ValueError):
            pass
        finally:
            self._wire = None
            if wire:
                wire.close()
            try:
                process.wait(1.5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        if there and not stopping.is_set():
            self.hear({"pads": [], "used": None, "refused": 0})
        return useless


if __name__ == "__main__":
    sys.exit(main())
