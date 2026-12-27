"""The windows of the games the streamer plays, on Windows: every game is a program of its own.

TikTok LIVE Studio, OBS and Streamlabs capture one window of one program. When it closes they look for another one, by the program, by the
kind of window or by its title. While a game was a window of TikNova.exe they found the dashboard then, showed it on the stream and stayed
with it when the game was opened again. OBS can be told what counts, LIVE Studio cannot. Now nothing else on the computer has the program,
the kind of window or the title of a game: VacuumAdventure.exe opens it, and as long as it is closed there is nothing to jump to.

The programs are made from windows/GameWindow.cs (scripts/build_game_windows.py), which also says what they are told and what they answer.
Where they are missing, for example when TikNova runs from its source, a game opens as a window of TikNova, like on a Mac and on Linux.
"""
import filecmp
import os
import shutil
import subprocess
import sys
import threading
import time

from . import paths, window as desktop
from .core import logger

FOLDER = "games"
BROWSER = ("Microsoft.Web.WebView2.Core.dll", "WebView2Loader.dll")      # the part of the browser engine that a program brings along; pywebview has both
START_SECONDS = 25                                   # the engine sets up a folder of its own the first time


def program(name: str) -> str:
    """What the program of a game is called: "Station Shine" is StationShine.exe."""
    return name.replace(" ", "")


def installed(name: str) -> str | None:
    """The program with the window of a game, None where there is none. It is kept in the data folder and not started from where the app
    unpacks itself, which is another place at every start: a program that captures the window, or Windows with its graphics settings,
    may know it by its place."""
    source = paths.resource("libs", FOLDER)
    files = (program(name) + ".exe", *BROWSER)
    if sys.platform != "win32" or not all(os.path.isfile(os.path.join(source, file)) for file in files):
        return None
    target = os.path.join(paths.DATA_DIR, FOLDER)
    try:
        os.makedirs(target, exist_ok=True)
        for file in files:
            new, old = os.path.join(source, file), os.path.join(target, file)
            if not os.path.isfile(old) or not filecmp.cmp(new, old, shallow=False):
                shutil.copyfile(new, old + ".new")
                _replace(old + ".new", old)
    except OSError as error:                         # in use by another copy of TikNova, or no space
        logger.warning("The program for the window of %s could not be put in place: %s", name, error)
        if not all(os.path.isfile(os.path.join(target, file)) for file in files):
            return None                              # else the one of the version before does it, too
    return os.path.join(target, files[0])


def _replace(new: str, old: str) -> None:
    for attempt in range(12):
        try:
            os.replace(new, old)
            return
        except PermissionError:                      # a virus scanner may hold a file for a moment longer that has just been written
            if attempt == 11:
                raise
            time.sleep(.25)


def _number(value: float) -> str:
    return f"{value:.3f}".rstrip("0").rstrip(".")


def _let_through(process: int) -> None:
    """Allow a program to come to the front. Windows leaves that to the one that is there, and the click was in the dashboard."""
    import ctypes
    ctypes.windll.user32.AllowSetForegroundWindow(process)


class GameWindow:
    """One of these programs while it runs. For play.py it is a window like one of pywebview."""

    def __init__(self, path: str, address: str, place: dict, moved, closed, picture_moved=lambda _kind, _place: None, heard=lambda _window, _what, _more="": None):
        """``place`` as create_window() takes it. In a thread of its own ``moved`` is called with this object when the game is shown and
        whenever its window has another place or size, and ``closed`` when it closes; ``picture_moved`` with the kind and the place of
        another picture of the game (pictures.py), whose window belongs to the same program. ``heard`` with this object and what concerns
        the stream bar and the control panel (cockpit.py): a key, that the game is in front again, and what became of the bar."""
        self.address, self.open, self.place, self.error, self.handle = address, True, None, "", 0      # handle: the number Windows gives the window; 0 with a program from before there was a bar
        self._moved, self._closed, self._picture_moved, self._heard, self._answered, self._line = moved, closed, picture_moved, heard, threading.Event(), threading.Lock()
        at = [place["x"], place["y"]] if place.get("x") is not None and place.get("y") is not None else []
        browser = os.path.join(paths.DATA_DIR, "webview-" + os.path.splitext(os.path.basename(path))[0])      # not shared with the dashboard: so the sound of a game can be captured by itself
        self._process = subprocess.Popen([path, address, browser, *map(_number, (place["width"], place["height"], *at))], cwd=os.path.dirname(path), env=desktop.clean_environment(),
                                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace")
        self._listener = threading.Thread(target=self._listen, name="tiknova-game-window", daemon=True)
        self._listener.start()

    def appeared(self) -> bool:
        """Wait until the game is shown. False: it cannot be shown like this."""
        if not self._answered.wait(START_SECONDS):
            self.error = "it did not answer"
        if self.error:
            logger.warning("The game has no window of its own: %s", self.error)
            self.destroy()
        return not self.error

    def _listen(self) -> None:
        try:
            for line in self._process.stdout:
                word, _, rest = line.strip().partition(" ")
                if word == "place":
                    self.place = dict(zip(("x", "y", "width", "height"), map(float, rest.split())))
                    if self._answered.is_set():
                        self._moved(self)
                elif word == "picture":              # picture <kind> <x> <y> <width> <height>
                    kind, *numbers = rest.split()
                    self._picture_moved(kind, dict(zip(("x", "y", "width", "height"), map(float, numbers))))
                elif word == "window":
                    self.handle = int(rest)
                elif word == "ready":
                    self._answered.set()
                    self._moved(self)
                elif word == "key":                  # key F8 | key F9
                    self._heard(self, "key", rest)
                elif word == "active":
                    self._heard(self, "active")
                elif word == "bar":                  # bar on | bar refused <why>
                    self._heard(self, "bar", rest)
                elif word == "failed":
                    self.error = rest or "it says no reason"
                elif word == "closed":               # its program ends a moment later
                    self._end()
        except (OSError, ValueError) as error:
            logger.warning("The window of a game cannot be heard any more: %s", error)
        if self.open and not self._answered.is_set() and not self.error:
            self.error = "its program ended"
        self._end()
        self._process.wait()

    def _end(self) -> None:
        if self.open:
            self.open = False
            self._answered.set()
            self._closed(self)

    def _say(self, *words) -> None:
        try:
            with self._line:                         # the page asks, and cockpit.py says something of its own accord
                self._process.stdin.write(" ".join(map(str, words)) + "\n")
                self._process.stdin.flush()
        except (OSError, ValueError):                # it has just been closed
            pass

    def show(self) -> None:
        _let_through(self._process.pid)
        self._say("front")

    def resize(self, width: int, height: int) -> None:
        self._say("size", int(width), int(height))

    def toggle_fullscreen(self) -> None:
        self._say("fill")

    def picture(self, kind: str, place: dict, dots: tuple | None) -> None:
        """Where another picture of the game belongs, and how big it is without the window around it: the one its page opens in a moment, or the
        one that is there. ``dots``: exactly so many dots of the screen instead, also over its edge."""
        at = [_number(place["x"]), _number(place["y"])] if place.get("x") is not None and place.get("y") is not None else []
        self._say("picture", kind, "dots" if dots else "inner", *(dots or (_number(place["width"]), _number(place["height"]))), *at)

    def bar(self, above: str, chat: str) -> None:
        """What lies over the game for the streamer alone: the address of the strip and the one of the chat, "" for none."""
        self._say("bar", *((above, chat or "-") if above else ("none",)))

    def keys(self, panel: bool, there: bool, button: bool) -> None:
        """Which keys TikNova wants to hear of while the game has the keyboard, F8 and F9, and whether the page shows its button for the panel."""
        self._say("keys", int(panel), int(there), int(button))

    def drive(self, lent: bool) -> None:
        """The automatic mode has the wheel for as long as the control panel is open. What the streamer has switched on stays as it is."""
        self._say("drive", int(lent))

    def give(self, window: int) -> None:
        """The program of the game brings that window to the front: it is the one that is there, and Windows lets no other do it."""
        self._say("give", int(window))

    def levels(self) -> None:
        """The page opens its list of levels."""
        self._say("levels")

    def destroy(self) -> None:
        """Close it, and see to it that it is gone."""
        self._say("close")
        try:
            self._process.wait(4)
        except subprocess.TimeoutExpired:
            self._process.kill()
        self._listener.join(2)                       # until its last place is kept
