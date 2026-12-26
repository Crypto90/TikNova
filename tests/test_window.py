"""The window of its own on Linux, and a fresh installation without somebody else's files."""
import json
import os
import subprocess
import sys

import pytest

import app as launcher
from tiknova import paths, play, window


@pytest.fixture()
def linux(monkeypatch):
    """This computer plays a Linux with a screen, on which Qt is installed."""
    monkeypatch.setattr(window, "IS_LINUX", True)
    monkeypatch.setattr(window.importlib.util, "find_spec", lambda name: object())
    monkeypatch.setattr(window, "_program", "")
    monkeypatch.setenv("DISPLAY", ":0")
    monkeypatch.setenv("QT_API", "pyside6")
    monkeypatch.setenv(window.NO_SANDBOX, "")
    yield window
    if os.path.exists(window._note_file()):
        os.remove(window._note_file())


def answers(monkeypatch, with_sandbox, without):
    """What the trial in a process of its own finds out. Returns the list of what was tried."""
    tried = []

    def run(command, env, **_more):
        assert command[-1] == "--window-probe"
        sandbox = window.NO_SANDBOX not in env
        tried.append(sandbox)
        return subprocess.CompletedProcess(command, 0 if (with_sandbox if sandbox else without) else -6)
    monkeypatch.setattr(window.subprocess, "run", run)
    return tried


def test_a_window_that_works_is_tried_out_once_for_every_version(linux, monkeypatch):
    tried = answers(monkeypatch, True, True)
    assert linux.ready("3.0.0") and tried == [True] and window.NO_SANDBOX not in os.environ
    linux.worked("3.0.0")
    assert linux.ready("3.0.0") and tried == [True]
    linux.worked("3.0.0")
    assert linux.ready("3.0.1") and tried == [True, True]


def test_a_start_that_died_before_its_window_came_is_looked_into(linux, monkeypatch):
    tried = answers(monkeypatch, True, True)
    linux.ready("3.0.0")
    linux.worked("3.0.0")
    linux.ready("3.0.0")                           # Qt ends the program here, so worked() is never reached
    assert linux.ready("3.0.0") and tried == [True, True]


def test_the_engine_runs_without_its_sandbox_only_where_the_system_refuses_one(linux, monkeypatch):
    tried = answers(monkeypatch, False, True)
    assert linux.ready("3.0.0") and tried == [True, False] and os.environ[window.NO_SANDBOX] == "1"
    linux.worked("3.0.0")
    monkeypatch.setenv(window.NO_SANDBOX, "")
    assert linux.ready("3.0.0") and tried == [True, False] and os.environ[window.NO_SANDBOX] == "1"


def test_without_a_working_qt_or_without_a_screen_there_is_no_window_of_qt(linux, monkeypatch):
    tried = answers(monkeypatch, False, False)
    assert not linux.ready("3.0.0") and tried == [True, False]
    monkeypatch.delenv("DISPLAY")
    monkeypatch.delenv("WAYLAND_DISPLAY", raising=False)
    assert not linux.ready("3.0.0") and len(tried) == 2
    assert not linux.show_in_browser_window("http://127.0.0.1:5000", 1280, 800)


def test_an_installed_browser_shows_the_dashboard_and_the_games_without_tabs(linux, monkeypatch):
    started, clock = [], [100.0]

    class Program:
        def wait(self):
            clock[0] += 60
            assert play.desktop.open_beside("http://127.0.0.1:5000/overlay/shine", 540, 960)      # a game, while the dashboard is open

    def popen(command, env, **_more):
        started.append(command)
        assert "QTWEBENGINE_DISABLE_SANDBOX" not in env
        return Program()
    monkeypatch.setattr(window.time, "time", lambda: clock[0])
    monkeypatch.setattr(window.subprocess, "Popen", popen)
    monkeypatch.setattr(window.shutil, "which", lambda name: "/snap/bin/chromium" if name == "chromium" else None)
    assert linux.show_in_browser_window("http://127.0.0.1:5000", 1280, 800)
    assert [c[0] for c in started] == ["/snap/bin/chromium"] * 2
    assert "--app=http://127.0.0.1:5000" in started[0] and "--window-size=1280,800" in started[0]
    assert "--app=http://127.0.0.1:5000/overlay/shine" in started[1] and "--window-size=540,960" in started[1]
    profile = next(part for part in started[0] if part.startswith("--user-data-dir="))
    assert "/." not in profile and profile in started[1]                                          # a snap may not look into hidden folders


def test_a_browser_that_ends_at_once_does_not_count_as_a_window(linux, monkeypatch):
    class Program:
        def wait(self):
            pass
    monkeypatch.setattr(window.subprocess, "Popen", lambda *_a, **_k: Program())
    monkeypatch.setattr(window.shutil, "which", lambda name: "/usr/bin/" + name)
    assert not linux.show_in_browser_window("http://127.0.0.1:5000", 1280, 800)
    assert not linux.open_beside("http://127.0.0.1:5000/overlay/shine", 540, 960)


def test_other_programs_do_not_get_what_belongs_to_the_packaged_app(linux, monkeypatch):
    monkeypatch.setattr(paths, "IS_FROZEN", True)
    for name, value in {"LD_LIBRARY_PATH": "/usr/local/lib", "QT_PLUGIN_PATH": "/opt/TikNova/_internal/PySide6", "_PYI_ARCHIVE_FILE": "x", "LANG": "de_DE.UTF-8"}.items():
        monkeypatch.setenv(name, value)
    environment = window.clean_environment()
    assert environment["LD_LIBRARY_PATH"] == "/usr/local/lib" and environment["LANG"] == "de_DE.UTF-8"
    assert not {"QT_PLUGIN_PATH", "_PYI_ARCHIVE_FILE", "QT_API"} & set(environment)


@pytest.mark.skipif(sys.platform == "win32", reason="starts a shell script, which the app only writes on Linux")
def test_the_engine_of_the_packaged_app_gets_the_libraries_that_came_with_it(linux, monkeypatch, tmp_path):
    """The app gives the folder of its libraries back as soon as it runs (app.py), but Qt starts programs of its own that need it."""
    helper = tmp_path / "it's here" / "PySide6" / "Qt" / "libexec" / "QtWebEngineProcess"
    helper.parent.mkdir(parents=True)
    helper.write_text('#!/bin/sh\necho "$LD_LIBRARY_PATH" "$@"\n')
    helper.chmod(0o700)
    monkeypatch.setattr(paths, "IS_FROZEN", True)
    monkeypatch.setattr(paths, "RESOURCE_DIR", str(tmp_path / "it's here"))
    monkeypatch.setenv("LD_LIBRARY_PATH", "/usr/local/lib")
    monkeypatch.setenv("QTWEBENGINEPROCESS_PATH", "")
    probed = []
    monkeypatch.setattr(window, "_probe_works", lambda sandbox: probed.append(sandbox) or True)
    assert linux.ready("3.0.0") and probed == [True]
    script = os.environ["QTWEBENGINEPROCESS_PATH"]
    said = subprocess.run([script, "--type=zygote", "two words"], capture_output=True, text=True, check=True).stdout
    assert said == f"{tmp_path}/it's here:/usr/local/lib --type=zygote two words\n"
    assert os.environ["LD_LIBRARY_PATH"] == "/usr/local/lib"                 # nobody else gets it
    os.remove(script)


def test_the_trial_of_the_packaged_app_starts_with_its_libraries(linux, monkeypatch):
    given = []
    monkeypatch.setattr(paths, "IS_FROZEN", True)
    monkeypatch.setattr(paths, "RESOURCE_DIR", "/opt/TikNova/_internal")
    monkeypatch.delenv("LD_LIBRARY_PATH", raising=False)
    monkeypatch.setattr(window.subprocess, "run", lambda command, env, **_more: given.append(env["LD_LIBRARY_PATH"]) or subprocess.CompletedProcess(command, 0))
    assert linux.ready("3.0.0") and given == ["/opt/TikNova/_internal"]


def test_the_log_says_why_no_window_opens(linux, monkeypatch, caplog):
    said = b"qt.qpa.plugin: From 6.5.0, xcb-cursor0 or libxcb-cursor0 is needed to load the Qt xcb platform plugin.\n\nThis application failed to start\n"
    monkeypatch.setattr(window.subprocess, "run", lambda command, **_more: subprocess.CompletedProcess(command, -6, b"", said))
    with caplog.at_level("INFO", logger="tiknova"):
        assert not linux.ready("3.0.0")
    assert "in its sandbox and ended with -6: qt.qpa.plugin: From 6.5.0, xcb-cursor0" in caplog.text and "without its sandbox" in caplog.text


def test_the_other_systems_are_left_alone(monkeypatch):
    monkeypatch.setattr(window, "IS_LINUX", False)
    monkeypatch.setattr(window.subprocess, "run", lambda *_a, **_k: pytest.fail("nothing has to be tried out here"))
    assert window.ready("3.0.0") and window.start_options() == {}
    window.worked("3.0.0")
    assert not os.path.exists(window._note_file()) and not window.show_in_browser_window("http://127.0.0.1:5000", 1280, 800)


@pytest.mark.parametrize("comes_up", [True, False])
def test_the_launcher_passes_the_options_on_and_takes_back_a_window_that_never_came(linux, monkeypatch, comes_up):
    """The whole way of _open_window(), with a pretended pywebview."""
    import types

    class Event(list):
        def __iadd__(self, handler):
            self.append(handler)
            return self
    events = types.SimpleNamespace(shown=Event(), closing=Event(), closed=Event())
    fake, told = types.ModuleType("webview"), {}
    fake.settings, fake.windows, fake.screens = {}, [], []

    def create_window(title, url, **_more):
        fake.windows.append(types.SimpleNamespace(events=events, localization={}, width=1280, height=800, x=0, y=0))
        return fake.windows[-1]

    def start(**options):
        told.update(options)
        if not comes_up:
            raise RuntimeError("You must have either QT or GTK")
        [handler() for handler in events.shown]
    fake.create_window, fake.start = create_window, start
    monkeypatch.setitem(sys.modules, "webview", fake)
    monkeypatch.setattr(launcher.time, "sleep", lambda _s: None)
    answers(monkeypatch, True, True)
    assert launcher._open_window("http://127.0.0.1:5000", launcher._NoSplash()) is comes_up
    assert told["gui"] == "qt" and os.path.isfile(told["icon"])
    assert told["private_mode"] is False and told["storage_path"].startswith(paths.DATA_DIR)      # the dashboard remembers its last tab
    assert bool(fake.windows) is comes_up and os.path.exists(window._note_file()) is comes_up
    if comes_up:
        assert json.load(open(window._note_file(), encoding="utf-8"))["sandbox"] is True


def test_a_fresh_installation_comes_without_sounds_and_pictures_for_alerts(client):
    assert client.get("/api/media").get_json()["files"] == [] and client.get("/api/sounds").get_json()["sounds"] == []
    assert not os.path.exists(paths.resource("static", "overlays"))
    assert not [name for name in os.listdir(paths.resource("static", "sounds")) if os.path.isfile(paths.resource("static", "sounds", name))]
