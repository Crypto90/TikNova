"""VacuumAdventure in a made-up window, for the checks of how its window comes back:

    python tests/made_up_frame.py <steps> <args of vacuumadventure.py>

Starts the program with a stand-in for pywebview. The steps (JSON) are done with the window once it is there; what it was opened with is
printed. ["put", x, y, width, height] moves it, ["system"] presses the full screen button of the system, ["game"] the one of the game,
["rest"] leaves it alone for a moment, ["minimise"], ["picture", kind] opens another picture of the game for a stream, ["drag", kind, x, y,
width, height] moves that, and one of these ends it: ["close"], ["quit"] in the menu, ["crash"].

With ["program", how, file] as the first step it is as on Windows: a program shows the window (tests/made_up_window.py stands in for it,
which says what ``how`` can be), and what that is told is written into the file."""
import json
import os
import runpy
import subprocess
import sys
import threading
import time
import types
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
WHOLE = (0, 0, 1920, 1080)


class Event(list):
    def __iadd__(self, run):
        self.append(run)
        return self

    def set(self, *said):
        for run in self:
            run(*said)


class Window:
    """Says how it stands the way the windows of all three systems do."""

    def __init__(self, url, x=None, y=None, width=0, height=0, fullscreen=False, **_more):
        self.url, self.full, self.small, self.over = url, fullscreen, (x or 0, y or 0, width, height), threading.Event()
        self.x, self.y, self.width, self.height = WHOLE if fullscreen else self.small
        self.events = types.SimpleNamespace(**{name: Event() for name in ("shown", "closing", "closed", "moved", "resized", "maximized", "restored")})
        window = self

        class Native:
            is_fullscreen = property(lambda _: window.full)

            def styleMask(self):  # noqa: N802 - its name on a Mac
                return 1 << 14 if window.full else 0
        self.native = Native()

    def put(self, *place):
        self.x, self.y, self.width, self.height = place
        self.events.resized.set(self.width, self.height)
        self.events.moved.set(self.x, self.y)

    def toggle_fullscreen(self):
        if not self.full:
            self.small = (self.x, self.y, self.width, self.height)
        self.full = not self.full
        self.put(*(WHOLE if self.full else self.small))
        (self.events.maximized if self.full else self.events.restored).set()

    def destroy(self):
        if self.full:
            self.toggle_fullscreen()                # a Mac takes the window out of full screen while it closes
        self.events.closed.set()
        self.over.set()


def _ask(window, address, **said):
    urlopen(Request(window.url.split("?")[0].rstrip("/") + address, json.dumps(said).encode(), {"Content-Type": "application/json"}), timeout=10).read()


def _program(how, notes):
    """The way of Windows, on any system."""
    from tiknova import alone, gamewindow
    here = types.SimpleNamespace(url="")

    def start(command, **options):
        here.url = command[1]
        return subprocess.Popen([sys.executable, str(ROOT / "tests" / "made_up_window.py"), how, notes, *command[1:]], **options)

    def steps():
        while alone.frame is None:
            time.sleep(.02)
        window = alone.frame.window
        if not isinstance(window, gamewindow.GameWindow):
            return                                  # it was no use: the toolkit has a window, and does the steps
        window._answered.wait(10)
        if window.error or not window.open:
            return
        time.sleep(.3)                              # it fills the screen first, if it did so the last time
        for step, *more in STEPS:
            if step in ("put", "drag"):
                window._say("drag", *more)
            elif step == "game":
                _ask(here, "/api/play/fullscreen")
            elif step == "picture":
                _ask(here, "/api/play/picture", game="home", kind=more[0])
            elif step == "close":
                window._say("close")
            elif step == "quit":
                _ask(here, "/api/alone/quit")
            time.sleep(1 if step in ("rest", "picture") else .3)
            if step == "crash":
                sys.stdout.flush()
                os._exit(3)
    gamewindow.installed = lambda name: str(ROOT / (name + ".exe"))
    gamewindow.subprocess = types.SimpleNamespace(Popen=start, PIPE=subprocess.PIPE, DEVNULL=subprocess.DEVNULL, TimeoutExpired=subprocess.TimeoutExpired)
    gamewindow._let_through = lambda _process: None
    threading.Thread(target=steps, daemon=True).start()


def _start(**_options):
    window = toolkit.windows[0]
    window.events.shown.set()
    for step, *more in STEPS:
        if step == "put":
            window.put(*more)
        elif step == "system":
            window.toggle_fullscreen()
        elif step == "game":
            _ask(window, "/api/play/fullscreen")
        elif step == "rest":
            time.sleep(1.5)
        elif step == "minimise":
            window.put(-32000, -32000, 160, 28)
        elif step == "close":
            window.events.closing.set()
            window.destroy()
        elif step == "quit":
            _ask(window, "/api/alone/quit")
        elif step == "crash":
            sys.stdout.flush()
            os._exit(3)
    assert window.over.wait(10), "nobody closed the window"


def _create(_title, url, **how):
    print(json.dumps({name: how[name] for name in ("x", "y", "width", "height", "fullscreen") if name in how}), flush=True)
    toolkit.windows.append(Window(url, **how))
    return toolkit.windows[0]


toolkit = types.ModuleType("webview")
toolkit.windows, toolkit.create_window, toolkit.start = [], _create, _start
toolkit.screens = [types.SimpleNamespace(x=0, y=0, width=1920, height=1080)]

if __name__ == "__main__":
    STEPS = json.loads(sys.argv[1])
    sys.modules["webview"] = toolkit
    from tiknova import program
    program.choose("vacuumadventure")
    os.environ[program.THIS.folder_variable] = sys.argv[sys.argv.index("--data-dir") + 1]        # before tiknova.window is loaded, which settles the folder; without one nothing starts here
    from tiknova import window as desktop
    desktop.ready = lambda _version: True           # no Qt is tried out on Linux
    from tiknova import gamewindow
    gamewindow.installed = lambda _name: None       # on Windows the real one may have been built already, and it would open instead
    if STEPS[0][0] == "program":
        _program(*STEPS.pop(0)[1:])
    sys.argv = [str(ROOT / "vacuumadventure.py"), *sys.argv[2:]]
    runpy.run_path(sys.argv[0], run_name="__main__")
