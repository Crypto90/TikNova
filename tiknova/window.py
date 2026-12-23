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
import os
import shlex
import shutil
import subprocess
import sys
import time
import webbrowser

from . import paths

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
        return subprocess.run([*command, "--window-probe"], env=environment, stdin=subprocess.DEVNULL, capture_output=True, timeout=40).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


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
    return {"gui": "qt", "icon": paths.resource("static", "icon.png")} if IS_LINUX else {}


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
