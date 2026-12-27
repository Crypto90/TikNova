"""The program that shows the preview of the Live page on Windows: windows/PreviewWindow.cs, led over lines like the windows of the games.

It lays a small window over the picture's place in TikNova's own window and shows TikTok's page of the LIVE in it, or the phone preview of
LIVE Studio through Windows' own thumbnails. It also looks which of LIVE Studio and OBS is running and brings their windows to the front and
back. All of that stays out of TikNova itself: whatever goes wrong there ends a small program and not the app in the middle of a LIVE.

What is told and what is answered is written at the top of windows/PreviewWindow.cs. tiknova/preview.py decides, this module only leads.
"""
import os
import queue
import subprocess
import sys
import threading
import time

from . import gamewindow, paths, window as desktop
from .core import logger

NAME = "TikNova Preview"
ORIGIN = "https://www.tiktok.com"                    # the only place its browser may go to
START_SECONDS = 25                                   # as for the games: the engine sets up a folder of its own the first time
PATIENCE, PATIENCE_WHILE_LOADING = 3, 10             # so many times a second without an answer, and it hangs
MOST_NOTES = 600                                     # lines for the log from one run: a fault that repeats must not push everything else out of there


def installed() -> str | None:
    return gamewindow.installed(NAME)


def possible() -> str:
    """"" where this can work, else why not: "system" (no Windows, or no window of the app) or "missing" (the program was not built)."""
    if sys.platform != "win32" or not _main_window():
        return "system"
    source = paths.resource("libs", gamewindow.FOLDER)
    return "" if os.path.isfile(os.path.join(source, gamewindow.program(NAME) + ".exe")) else "missing"


def _main_window():
    """The window with the dashboard, None while there is none that is shown: the toolkit makes one even where it cannot show it."""
    toolkit = sys.modules.get("webview")
    main = toolkit.windows[0] if toolkit and toolkit.windows else None
    return main if main and main.events.shown.is_set() else None


def owner() -> int | None:
    """The number Windows knows TikNova's window by."""
    import ctypes
    from ctypes import wintypes
    try:
        handle = int(_main_window().native.Handle.ToInt64())
        ask, process = ctypes.windll.user32.GetWindowThreadProcessId, wintypes.DWORD()
        ask.argtypes, ask.restype = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD)), wintypes.DWORD
        ask(handle, ctypes.byref(process))
    except Exception as error:  # noqa: BLE001 - it is just closing, or another version of the toolkit
        logger.warning("Preview: TikNova's own window was not found: %s", error)
        return None
    return handle if process.value == os.getpid() else None


def _let_through(process: int) -> str:
    """For the log: Windows says no when TikNova is not in front itself."""
    import ctypes
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    return "given" if user32.AllowSetForegroundWindow(process) else f"refused by Windows ({ctypes.get_last_error()})"


class Helper:
    """This program while it runs."""

    def __init__(self, path: str, owner_window: int, heard, ended):
        """In a thread of its own ``heard`` is called with this object, the word and the rest of every line, and ``ended`` once with why it is
        over. It runs after ``start``, so whoever made it knows it before the first line comes."""
        self.ready, self.open, self.started = False, True, time.monotonic()
        self._command = [path, str(owner_window), os.path.join(paths.DATA_DIR, "webview-" + gamewindow.program(NAME)), ORIGIN]
        self._heard, self._ended, self._why = heard, ended, ""
        self._pings, self._answered, self._missed, self._notes, self._let = 0, 0, 0, 0, ""
        self._lines: queue.SimpleQueue = queue.SimpleQueue()
        self._process: subprocess.Popen | None = None
        self._listener: threading.Thread | None = None

    def start(self) -> None:
        """OSError: Windows does not start it, for example because a virus scanner has something against it."""
        self._process = subprocess.Popen(self._command, cwd=os.path.dirname(self._command[0]), env=desktop.clean_environment(),
                                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace")
        self.started = time.monotonic()
        threading.Thread(target=self._write, name="tiknova-preview-says", daemon=True).start()
        self._listener = threading.Thread(target=self._listen, name="tiknova-preview-hears", daemon=True)
        self._listener.start()

    def say(self, line: str) -> None:
        """Never waits: whoever says something may be holding up the page."""
        self._lines.put(" ".join(line.split()))

    def _write(self) -> None:
        while (line := self._lines.get()) is not None:
            try:
                self._process.stdin.write(line + "\n")
                self._process.stdin.flush()
            except (OSError, ValueError):            # it has just ended
                return

    def let_through(self) -> None:
        """Allow it to bring a window to the front: Windows leaves that to the program the click was in."""
        if self._process:
            said = _let_through(self._process.pid)
            if said != self._let:                    # only when it is another answer than the last time
                self._let = said
                self._note(logger.info, "TikNova's leave to bring a window to the front: " + said)

    def _listen(self) -> None:
        try:
            for line in self._process.stdout:
                word, _, rest = line.strip().partition(" ")
                if word == "pong":
                    self._answered = int(rest or 0)
                elif word in ("log", "fault"):
                    self._note(logger.warning if word == "fault" else logger.info, rest)
                elif word == "failed":
                    self._why = self._why or rest or "it says no reason"
                elif word:
                    if word == "ready":
                        self.ready = True
                    self._heard(self, word, rest)
        except (OSError, ValueError) as error:
            logger.warning("Preview: its program cannot be heard any more: %s", error)
        self.open = False
        self._lines.put(None)
        try:
            code = self._process.wait(4)
        except subprocess.TimeoutExpired:            # it shut its mouth but goes on
            self._process.kill()
            code = self._process.wait()
        self._ended(self, self._why or f"its program ended ({code})")

    def _note(self, log, text: str) -> None:
        self._notes += 1
        if self._notes <= MOST_NOTES:
            log("Preview: %s", text[:600])
        elif self._notes == MOST_NOTES + 1:
            logger.warning("Preview: it writes too much into the log, the rest is left out")

    def look(self, loading: bool) -> None:
        """Once a second: does it still answer? A program that hangs could hold up TikNova's own window, because the two belong together. It
        counts questions and not seconds, so a computer that was asleep does not look like one that hangs."""
        if not self.open or not self._listener:
            return
        if not self.ready:
            if time.monotonic() - self.started > START_SECONDS:
                self.kill("it did not answer")
        elif self._answered == self._pings:
            self._missed, self._pings = 0, self._pings + 1
            self.say(f"ping {self._pings}")
        else:
            self._missed += 1
            if self._missed >= (PATIENCE_WHILE_LOADING if loading else PATIENCE):
                self.kill("it does not answer any more")

    def kill(self, why: str) -> None:
        self._why = self._why or why
        if self._process:
            try:
                self._process.kill()
            except OSError:                          # it has just ended
                pass

    def gone(self, seconds: float) -> bool:
        """After ``kill``: whether it has really ended. Its windows go with it."""
        try:
            self._process.wait(seconds)
        except subprocess.TimeoutExpired:
            return False
        return True

    def close(self, seconds: float = 2) -> None:
        """End it in order, and see to it that it is gone."""
        self._why = self._why or "TikNova has ended it"
        self.say("close")
        if self._listener:
            try:
                self._process.wait(seconds)
            except subprocess.TimeoutExpired:
                self.kill("it did not end")
            self._listener.join(1)
