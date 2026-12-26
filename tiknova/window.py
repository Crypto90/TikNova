"""A window of its own on Linux.

Windows and macOS have a web view of their own that pywebview can use. Linux has none one can rely on, so TikNova
brings Qt WebEngine along there (requirements.txt): the same browser engine that OBS uses, which also has what the
3D games need. Two things can still go wrong on somebody's computer, and Qt then ends the whole program instead of
reporting it. So it is tried out first, in a process of its own (``--window-probe``), once for every version and
again whenever the last start did not get as far as its window:

* Qt cannot open a window at all, for example because a library is missing. Then a Chrome, Chromium, Edge or Brave
  that is installed shows TikNova in a window without tabs and address bar, with a profile of its own. Only if there
  is none of them either does the dashboard open in the browser, as a tab like any other.
* The system does not let programs build their own sandbox (Ubuntu since 23.10). Then, and only then, the engine
  runs without it. What it shows are TikNova's own pages, from this computer.
"""
import importlib.util
import json
import logging
import os
import shlex
import shutil
import subprocess
import sys
import time
import webbrowser

from . import paths
from .program import THIS

logger = logging.getLogger("tiknova")
IS_LINUX = sys.platform.startswith("linux")
ENGINE = "PySide6"
NO_SANDBOX = "QTWEBENGINE_DISABLE_SANDBOX"
CHROMIUMS = ("google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge-stable", "microsoft-edge", "brave-browser", "brave", "vivaldi-stable", "vivaldi")
_sandbox = True                                    # whether the engine runs in one, once ready() has found it out
_program = ""                                      # the browser whose window shows TikNova, if it is one


def _note_file() -> str:
    return os.path.join(paths.DATA_DIR, "window.json")


def clean_environment() -> dict:
    """The environment for programs that do not belong to TikNova. The packaged app points Linux to its own Qt; another
    program that is started with that may not come up. (Its own libraries: _give_libraries_back in app.py.)"""
    environment = {k: v for k, v in os.environ.items() if not k.startswith(("_PYI_", "QTWEBENGINE_")) and k not in ("QT_API", "QT_STYLE_OVERRIDE")}
    if paths.IS_FROZEN:
        for name in ("QT_PLUGIN_PATH", "QML2_IMPORT_PATH"):
            environment.pop(name, None)
    return environment


def _start(command: list[str]) -> subprocess.Popen:
    return subprocess.Popen(command, env=clean_environment(), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


class _SystemBrowser(webbrowser.BaseBrowser):
    """Links go to the browser the streamer has chosen, started with an environment that is good for it."""

    def open(self, url, new=0, autoraise=True):
        opener = shutil.which("xdg-open")
        if not opener:
            return False                           # the next one that Python knows
        _start([opener, url])
        return True


def use_system_browser() -> None:
    if IS_LINUX and paths.IS_FROZEN and not os.environ.get("BROWSER"):
        webbrowser.register("tiknova", None, _SystemBrowser(), preferred=True)


# ── Qt ───────────────────────────────────────────────────────────────────────


def _libraries() -> str:
    """Where the packaged app has its copies of what Qt needs, and behind it what the system was told to look at anyway."""
    return ":".join(part for part in (paths.RESOURCE_DIR, os.environ.get("LD_LIBRARY_PATH")) if part)


def _lead_the_engine() -> None:
    """Qt shows its pages in programs of their own (QtWebEngineProcess). In the packaged app they need TikNova's libraries, which
    every other program must not get. So Qt is given a small script that starts them with the right folder."""
    if not paths.IS_FROZEN:
        return
    engine = os.path.join(paths.RESOURCE_DIR, ENGINE, "Qt", "libexec", "QtWebEngineProcess")
    script = os.path.join(paths.DATA_DIR, "engine.sh")
    if not os.path.isfile(engine):
        return
    try:
        with open(script, "w", encoding="utf-8") as handle:
            handle.write(f'#!/bin/sh\nLD_LIBRARY_PATH={shlex.quote(_libraries())} exec {shlex.quote(engine)} "$@"\n')
        os.chmod(script, 0o700)
    except OSError:
        return                                     # then the system's own libraries have to do
    os.environ["QTWEBENGINEPROCESS_PATH"] = script


def probe() -> None:
    """Bring up a page out of sight and end with 0 if that worked. Runs in a process of its own."""
    _lead_the_engine()
    from qtpy.QtCore import Qt, QTimer
    from qtpy.QtWebEngineWidgets import QWebEngineView
    from qtpy.QtWidgets import QApplication
    application = QApplication([paths.APP_NAME])
    view = QWebEngineView()
    view.setAttribute(Qt.WidgetAttribute.WA_DontShowOnScreen)
    view.loadFinished.connect(lambda good: application.exit(0 if good else 3))
    view.page().renderProcessTerminated.connect(lambda *_: application.exit(4))
    QTimer.singleShot(25000, lambda: application.exit(5))
    view.resize(320, 240)
    view.show()
    view.setHtml("<p>TikNova</p>")
    code = application.exec()
    sys.stdout.flush()
    os._exit(code)                                 # the engine need not be taken down tidily here


def _probe_works(sandbox: bool) -> bool:
    command = [sys.executable] if paths.IS_FROZEN else [sys.executable, os.path.join(paths.RESOURCE_DIR, "app.py")]
    environment = {k: v for k, v in os.environ.items() if k != NO_SANDBOX}
    if not sandbox:
        environment[NO_SANDBOX] = "1"
    if paths.IS_FROZEN:
        environment["LD_LIBRARY_PATH"] = _libraries()
    try:
        done = subprocess.run([*command, "--window-probe"], env=environment, stdin=subprocess.DEVNULL, capture_output=True, timeout=40)
    except (OSError, subprocess.SubprocessError) as error:
        logger.info("Qt was tried out and gave no answer: %s", error)
        return False
    if done.returncode:                            # the only place that says which library is missing, or what else is wrong
        said = [line.strip() for line in (done.stderr or b"").decode("utf-8", "replace").splitlines() if line.strip()]
        logger.info("Qt was tried out %s and ended with %s: %s", "in its sandbox" if sandbox else "without its sandbox", done.returncode, " | ".join(said[-6:])[-1500:] or "no reason given")
    return not done.returncode


def _use(sandbox: bool) -> None:
    global _sandbox
    _sandbox = sandbox
    if sandbox:
        os.environ.pop(NO_SANDBOX, None)
    else:
        os.environ[NO_SANDBOX] = "1"


def ready(version: str) -> bool:
    """Whether pywebview may open its window here. Without a ``version`` it is tried out in any case."""
    if not IS_LINUX:
        return True
    if not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        return False
    if importlib.util.find_spec(ENGINE) is None:
        return True                                # from source, with the system's GTK or another Qt: pywebview says so itself if there is none
    os.environ.setdefault("QT_API", ENGINE.lower())
    _lead_the_engine()
    try:
        with open(_note_file(), "r", encoding="utf-8") as handle:
            note = json.load(handle)
        os.remove(_note_file())                    # worked() writes it again; a start that dies before that is looked into
        if version and note.get("version") == version:
            _use(bool(note.get("sandbox")))
            return True
    except (OSError, ValueError, AttributeError):
        pass
    for sandbox in (True, False):
        if _probe_works(sandbox):
            _use(sandbox)
            return True
    return False


def worked(version: str) -> None:
    """The window is there: the next start of this version need not try it out."""
    if not IS_LINUX or importlib.util.find_spec(ENGINE) is None:
        return
    try:
        with open(_note_file(), "w", encoding="utf-8") as handle:
            json.dump({"version": version, "sandbox": _sandbox}, handle)
    except OSError:
        pass


def start_options() -> dict:
    """What webview.start() is told: on Linux Qt before GTK, and the icon, which the other systems take from the program."""
    return {"gui": "qt", "icon": paths.resource(*THIS.icon)} if IS_LINUX else {}


# ── Where a window was ───────────────────────────────────────────────────────


def _screens(webview) -> list[tuple]:
    """x, y, width and height of every screen, in the numbers of a window's own place: from the top left corner of the first screen."""
    screens = list(webview.screens)
    if sys.platform == "darwin":                                    # a Mac counts upwards
        return [(s.x, screens[0].height - s.y - s.height, s.width, s.height) for s in screens]
    if sys.platform == "win32":                                     # real pixels, while a window counts in enlarged ones (at 150 % a screen of 1920 has 1280)
        scale = next((getattr(w.native, "_scale", 1) for w in getattr(webview, "windows", ()) if getattr(w, "native", None)), 0) or _enlarged()
        return [(s.x / scale, s.y / scale, s.width / scale, s.height / scale) for s in screens]
    return [(s.x, s.y, s.width, s.height) for s in screens]


def _enlarged() -> float:
    """How much Windows enlarges a window, where the toolkit has none that could be asked: 1.5 at 150 %."""
    try:
        import ctypes
        return max(96, ctypes.windll.user32.GetDpiForSystem()) / 96
    except (AttributeError, OSError):              # before Windows 10 1607, or in a test on another system
        return 1


def on_a_screen(webview, x, y, width) -> bool:
    """Whether the title bar of a window at this place can be reached on one of the screens there are now."""
    if x is None or y is None:
        return False
    try:
        return any(left - width + 120 <= x <= left + wide - 120 and top - 10 <= y <= top + high - 60 for left, top, wide, high in _screens(webview))
    except Exception:  # noqa: BLE001 - no toolkit: there will be no window either
        return False


def fills_the_screen(native) -> bool:
    """Asked instead of measured: next to the camera of a MacBook a window that fills the screen is lower than the screen."""
    if sys.platform == "darwin":
        return bool(hasattr(native, "styleMask") and native.styleMask() & (1 << 14))           # NSWindowStyleMaskFullScreen
    return bool(native.isFullScreen() if hasattr(native, "isFullScreen") else getattr(native, "is_fullscreen", False))


def place_of(webview, window) -> dict | None:
    """Where a window is and how big, in the numbers create_window() takes back. None while it is minimised or fills the screen."""
    width, height, x, y = window.width, window.height, window.x, window.y
    native = getattr(window, "native", None)
    if sys.platform == "darwin" and hasattr(native, "frame"):       # pywebview counts from the screen that was in front when the window was made
        frame = native.frame()
        x, y = frame.origin.x, webview.screens[0].height - frame.origin.y - frame.size.height
    elif IS_LINUX and hasattr(native, "frameGeometry"):             # and here without the title bar: the window would sink a little every time
        x, y = native.x(), native.y()
    if min(width, height) < 300 or x <= -10000 or fills_the_screen(native):       # minimised: Windows says -32000 and 160 by 28
        return None
    return {"x": int(x), "y": int(y), "width": int(width), "height": int(height)}


def as_it_was(webview, place: dict) -> dict:
    """What create_window() needs to put a window back. On a screen that is gone it comes up in the middle, and never bigger than the screen."""
    size = {"width": place["width"], "height": place["height"]}
    if on_a_screen(webview, place["x"], place["y"], place["width"]):
        return {**size, "x": place["x"], "y": place["y"], **({"screen": webview.screens[0]} if sys.platform == "darwin" else {})}      # the screen place_of() counts from
    first = next(iter(_screens(webview)), None)
    return {"width": min(size["width"], int(first[2])), "height": min(size["height"], int(first[3]))} if first else size


# ── The window of an installed browser ───────────────────────────────────────


def _profile_of(program: str) -> str:
    if program.startswith("/snap/"):               # a snap may not look into hidden folders
        return os.path.join(os.path.expanduser("~"), "snap", os.path.basename(program), "common", "tiknova")
    return os.path.join(paths.DATA_DIR, "window")


def _open_with(program: str, url: str, width: int, height: int) -> subprocess.Popen:
    return _start([program, f"--app={url}", f"--user-data-dir={_profile_of(program)}", f"--window-size={int(width)},{int(height)}", f"--class={paths.APP_NAME}", "--no-first-run", "--no-default-browser-check"])


def show_in_browser_window(url: str, width: int, height: int) -> bool:
    """Show TikNova in a window without tabs and address bar, and come back when it is closed. False if no browser here can do that."""
    global _program
    if not IS_LINUX or not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        return False
    for name in CHROMIUMS:
        program = shutil.which(name)
        if not program:
            continue
        try:
            started, window = time.time(), _open_with(program, url, width, height)
        except OSError:
            continue
        _program = program
        window.wait()
        if time.time() - started > 4:
            return True
        _program = ""                              # it ended at once, so there was no window
    return False


def open_beside(url: str, width: int, height: int) -> bool:
    """A second window, for a game, where the dashboard is shown by an installed browser."""
    if not _program:
        return False
    try:
        _open_with(_program, url, width, height)
    except OSError:
        return False
    return True
