"""Shared test setup: a throw-away data folder and a clean database per test."""
import os
import shutil
import sys
import tempfile
import time

import pytest

_DATA = tempfile.mkdtemp(prefix="tiknova-test-")
os.environ["TIKNOVA_DATA_DIR"] = _DATA
os.environ["TIKNOVA_LANGUAGE"] = "en"          # the tests read the app in English, whatever language this computer speaks
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tiknova import actions, chatbot, clash, cockpit, comet, companion, drift, economy, games, gifts, giveaway, guard, guess, home, island, lamp, livepage, matches, moderation, music, pads, paths, pond, preview, quiz, room, server, shine, skyline, songboard, songs, spelling, spotify, sprint, stardrop, tiktok, titan, translate, treasure, tts, updater, vault, versus  # noqa: E402
from tiknova import goals, state, streams, worldclock  # noqa: E402
from tiknova.core import app, db, reset_config_cache, socketio  # noqa: E402
from tiknova.state import session  # noqa: E402

if os.path.realpath(paths.DATA_DIR) != os.path.realpath(_DATA):      # every test empties the tables: never those of somebody's own TikNova
    pytest.exit(f"tiknova was imported before tests/conftest.py and uses {paths.DATA_DIR}. The tests only run in a folder of their own.", returncode=3)

server.init()


def _no_tiktok(*_listener):
    raise ConnectionError("no test reaches TikTok")


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    """Every test starts with empty tables, default settings and fresh counters."""
    with app.app_context():
        for table in reversed(db.metadata.sorted_tables):
            db.session.execute(table.delete())
        db.session.commit()
        reset_config_cache()
        server.init()
    for folder in (paths.SOUNDS_DIR, paths.MEDIA_DIR):  # files uploaded by an earlier test
        for name in os.listdir(folder):
            os.unlink(os.path.join(folder, name))
    session.reset()
    room.forget()
    actions._last_fired.clear(); actions._user_last.clear(); actions._results.clear(); actions._interval_last.clear()
    chatbot._last_used.clear(); tts._user_last.clear(); tts._log.clear()
    games.forget()
    giveaway.forget()
    moderation.forget()
    matches.forget()
    music.forget()
    spotify.forget()
    songboard.forget()
    songs._answered.clear(); songs._confirmed.clear()
    worldclock.forget()
    titan.forget()
    clash.forget()
    comet.forget()
    treasure.forget()
    skyline.forget()
    sprint.forget()
    quiz.forget()
    guess.forget()
    vault.forget()
    versus.forget()
    island.forget()
    drift.forget()
    guard.forget()
    stardrop.forget()
    pond.forget()
    lamp.forget()
    shine.game.forget()
    home.game.forget()
    pads.forget()
    companion.forget()
    cockpit.forget()
    preview.forget()
    updater._state.clear(); updater._state.update(updater._FRESH)
    translate._cache.clear(); translate._languages.clear(); translate._stamps.clear(); translate._pause.update(until=0.0, failures=0)
    while not translate._pending.empty():
        translate._pending.get_nowait()
    economy._board_dirty = False
    economy._made_up = None; economy.unsaved_likes.clear(); economy._like_buckets.clear()
    goals._waiting.clear(); goals._earlier.clear(); goals._steps.clear(); goals._celebrated.clear()
    chatbot._refused.clear()
    state._lastx = None; state._lastx_unsaved.clear(); state._avatar_tried.clear(); state._avatar_jobs.clear()
    gifts._asked_at = gifts._tried_at = 0.0
    tiktok._reading.clear()
    streams._live.update(on=False, open=False)               # a test may have ended in the middle of a stream
    while not tiktok._events.empty():
        tiktok._events.get_nowait(); tiktok._events.task_done()
    monkeypatch.setattr(tiktok, "_build_client", _no_tiktok)   # no test reaches TikTok; tests/fake_tiktok.py stands in for it
    monkeypatch.setattr(tiktok, "_list_client", _no_tiktok)    # nor for its list of gifts
    monkeypatch.setattr(livepage, "possible", lambda: False)   # nor opens its page (tests/test_livepage.py has one that is made up)
    monkeypatch.setattr(spelling, "requests", None)          # nothing typed in a test leaves this computer
    monkeypatch.setattr(pads, "_command", lambda: [sys.executable, "-c", ""])      # nor a controller (tests/made_up_pad.py makes some up)
    monkeypatch.setattr(spotify, "_system", lambda: None)    # and no test touches the Spotify of whoever runs it
    monkeypatch.setattr(spotify, "cli_path", lambda: "")
    monkeypatch.setattr(spotify, "_process_runs", lambda: False)
    yield
    pads.stop()
    companion.forget()
    cockpit.forget()
    preview.forget()
    tiktok.disconnect()
    livepage.forget()
    while not tiktok._events.empty():
        tiktok._events.get_nowait(); tiktok._events.task_done()
    end = time.monotonic() + 20                              # and what is being taken in right now is still this test's: on a slow computer it would count in the next one
    while tiktok._events.unfinished_tasks and time.monotonic() < end:
        time.sleep(0.005)


@pytest.fixture()
def client():
    with app.test_client() as test_client:
        yield test_client


@pytest.fixture()
def api(client):
    """post(url, json) and get(url) returning the decoded JSON."""
    class Api:
        @staticmethod
        def post(url, data=None):
            return client.post(url, json=data or {}).get_json()

        @staticmethod
        def get(url):
            return client.get(url).get_json()

        @staticmethod
        def sim(**event):
            return client.post("/api/simulate", json=event).get_json()
    return Api


@pytest.fixture()
def sockets(client):
    """Connect test pages. sockets("alerts") returns a client whose .events() lists what it received."""
    opened = []

    def connect(role):
        page = socketio.test_client(app, query_string="role=" + role, flask_test_client=client)
        page.events = lambda: [(e["name"], e["args"][0] if e["args"] else None) for e in page.get_received()]
        opened.append(page)
        return page
    yield connect
    for page in opened:
        if page.is_connected():
            page.disconnect()


@pytest.fixture()
def run_now(monkeypatch):
    """Make background jobs run at once, so a test can look at their effect."""
    from tiknova import state

    def immediately(fn, *args, **kwargs):
        with app.app_context():
            return fn(*args, **kwargs)
    for module in (state, actions, tts, chatbot, economy):
        if hasattr(module, "run_async"):
            monkeypatch.setattr(module, "run_async", immediately)
    from tiknova import songs
    monkeypatch.setattr(songs, "run_async", immediately)
    return immediately


def pytest_sessionfinish(session, exitstatus):  # noqa: ARG001
    shutil.rmtree(_DATA, ignore_errors=True)
