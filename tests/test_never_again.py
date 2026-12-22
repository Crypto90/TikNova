"""Faults that reached somebody's stream once. Each test here failed on the version that had the fault."""
import json
import re
import socket
import sys
import threading
import time
import types
from pathlib import Path

import pytest

import app as launcher
from tiknova import hotkeys, server, songs
from tiknova.core import ChatMessage, GoalConfig, app, cfg_get, cfg_set, db, get_settings

ROOT = Path(__file__).resolve().parent.parent


def test_no_script_hides_one_of_its_own_functions():
    """Station Shine stood still for good after a gift for one coin: its drawing loop called free(), and further down the same
    loop had a `const free` of its own. In such a block the name is unusable from the first line on."""
    known = {"static/js/dashboard/core.js": {"raw", "marked"},          # in functions that do not call the hidden one
             "static/js/games/shine.js": {"lift"}}
    for path in sorted((ROOT / "static" / "js").rglob("*.js")):
        if path.name.endswith(".min.js"):
            continue
        source, name = path.read_text(encoding="utf-8"), path.relative_to(ROOT).as_posix()
        functions = set(re.findall(r"\bfunction ([A-Za-z_]\w*)\s*\(", source))
        hidden = {found for found in re.findall(r"\b(?:const|let|var)\s+([A-Za-z_]\w*)\s*=", source) if found in functions} - known.get(name, set())
        assert not hidden, f"{name} declares a value with the name of one of its functions: {sorted(hidden)}. Give the value another name."


def test_reading_a_setting_never_waits_for_somebody_who_saves_one():
    """A game saving itself and a chat message being stored waited for each other for 15 seconds, and the whole app with them."""
    with app.app_context():
        cfg_set("economy_probe", {"a": 1})
    stored, waited, problems = threading.Event(), [], []

    def message():
        with app.app_context():
            db.session.add(ChatMessage(username="mia", message="hello"))
            db.session.flush()                      # from here on this thread holds the database
            stored.set()
            time.sleep(0.3)                         # long enough for the other one to stand in cfg_set
            started = time.monotonic()
            cfg_get("economy_probe")
            waited.append(time.monotonic() - started)
            db.session.commit()

    def save():
        stored.wait(5)
        with app.app_context():
            try:
                cfg_set("game_probe", {"b": 2})
            except Exception as error:  # noqa: BLE001 - "database is locked" is what this looks for
                problems.append(error)

    threads = [threading.Thread(target=message), threading.Thread(target=save)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(30)
    assert waited and waited[0] < 1 and not problems


@pytest.mark.skipif(sys.platform == "win32", reason="Windows does not hold a port that was just closed")
def test_the_port_stays_the_same_after_a_quick_restart():
    """Every link in OBS holds the port. It changed for good when TikNova was started again within a minute."""
    listener = server.listen(0)
    port = listener.getsockname()[1]
    page = socket.create_connection(("127.0.0.1", port))
    answered, _address = listener.accept()
    answered.close()                                # the server hangs up first, as it does when the app ends
    page.close()
    listener.close()
    with app.app_context():
        cfg_set("server", {"port": port})
        assert server.choose_port() == port
    busy = server.listen(port)                      # but a port another program really uses is still not taken
    try:
        assert not server._is_free(port)
    finally:
        busy.close()


@pytest.mark.parametrize("link", ["http://192.168.0.1/reboot?youtube.com", "http://youtube.com.example.org/watch?v=1", "https://example.org/youtu.be/1",
                                  "http://youtube.com@example.org/", "HTTP://127.0.0.1:5000/api/stream/token/web?youtube.com"])
def test_a_song_request_opens_no_page_but_youtube(api, run_now, monkeypatch, link):
    asked = []
    monkeypatch.setattr(songs, "_extract", lambda target: asked.append(target))
    api.sim(type="chat", username="troll", message="!sr " + link)
    assert not asked


def test_youtube_links_of_every_form_still_work(monkeypatch):
    monkeypatch.setattr(songs, "_extract", lambda target: {"id": "abc", "title": target})
    for link in ("https://www.youtube.com/watch?v=abc", "https://youtu.be/abc", "http://m.youtube.com/shorts/abc", "https://music.youtube.com/watch?v=abc", "HTTPS://YouTube.com/live/abc"):
        assert songs.resolve(link)[0]["video_id"] == "abc"


def test_the_look_up_itself_is_limited_to_youtube(monkeypatch):
    seen = {}

    class Downloader:
        def __init__(self, options):
            seen.update(options)

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def extract_info(self, *_args, **_kwargs):
            return None
    monkeypatch.setitem(sys.modules, "yt_dlp", types.SimpleNamespace(YoutubeDL=Downloader))
    songs._extract("https://youtu.be/abc")
    assert seen["allowed_extractors"] == ["youtube.*"] and seen["socket_timeout"] <= 10


def test_a_full_queue_is_refused_before_anything_is_looked_up(api, run_now, monkeypatch):
    asked = []
    monkeypatch.setattr(songs, "resolve", lambda text: asked.append(text) or [{"video_id": text, "title": text}])
    api.post("/api/songs/config", {"max_per_user": 1})
    for title in ("one", "two", "three"):
        api.sim(type="chat", username="mia", message="!sr " + title)
    assert asked == ["one"] and len(api.get("/api/queue")["queue"]) == 1


def test_two_alert_rules_for_one_gift_are_one_event(api, sockets, run_now):
    """Five roses were shown as ten when an "any gift" alert and one for roses both fitted."""
    for trigger in ({}, {"gift_name": "Rose"}):
        assert api.post("/api/actions", {"name": "Alert", "trigger_type": "gift", "trigger": trigger, "action_type": "overlay", "action": {"text": "Hi"}})["success"]
    page = sockets("alerts")
    page.events()
    for _ in range(2):
        api.sim(type="gift", username="mia", gift="Rose", diamonds=1, count=5)
    numbers = [data["event_number"] for name, data in page.events() if name == "show_alert"]
    assert len(numbers) == 4 and numbers[0] == numbers[1] != numbers[2] == numbers[3] and all(numbers)
    markup = (ROOT / "templates" / "overlays" / "alerts.html").read_text(encoding="utf-8")
    assert markup.count("data.event_number") >= 3          # the page counts by it: small cards and shows that wait


def test_a_rule_started_by_hand_shows_no_made_up_viewer(api, sockets, run_now):
    """The buttons in the OBS dock ran rules as a test: "Test Viewer sent Rose x5" on the real stream."""
    with app.app_context():
        get_settings().tiktok_username = "mystream"
        db.session.commit()
    rule = api.post("/api/actions", {"name": "Break", "trigger_type": "gift", "trigger": {}, "action_type": "overlay", "action": {"text": "{user}: be right back {gift}{message}"}})["rule"]
    page = sockets("alerts")
    page.events()
    assert api.post(f"/api/actions/{rule['id']}/run")["success"]
    with app.app_context():
        hotkeys._run(rule["id"])
    key = api.get("/api/remote")["key"]
    assert api.get(f"/remote/{key}/rule/{rule['id']}")["success"]
    shown = [data for name, data in page.events() if name == "show_alert"]
    assert len(shown) == 3
    for alert in shown:
        assert alert["text"] == "mystream: be right back " and alert["gift"] == "" and "Test" not in json.dumps(alert)
    coins = api.post("/api/actions", {"name": "Coins", "trigger_type": "follow", "trigger": {}, "action_type": "coins", "action": {"amount": 5}})
    if coins["success"]:                            # no viewer, so nobody can be given coins
        assert not api.post(f"/api/actions/{coins['rule']['id']}/run")["success"]
    assert "/run\"" in (ROOT / "templates" / "dock.html").read_text(encoding="utf-8")


def test_viewers_never_read_the_gaps_of_a_template(api):
    """A fresh installation showed "{user}, you have {coins} {currency}." on stream."""
    items = api.get("/api/interactions")["interactions"]
    assert len(items) >= 4 and not [item for item in items if "{" in json.dumps([item["title"], item["detail"]])]
    assert next(item for item in items if item["title"] == "Type !coins")["detail"]
    api.post("/api/commands", {"command": "discord", "response_template": "discord.gg/example"})
    api.post("/api/commands", {"command": "hug", "response_template": "{user} hugs everybody"})
    details = {item["title"]: item["detail"] for item in api.get("/api/interactions")["interactions"]}
    assert details["Type !discord"] == "discord.gg/example" and details["Type !hug"] == ""


def test_a_goal_that_starts_again_survives_a_gift_worth_several_rounds(api, sockets):
    goal = api.post("/api/goals", {"name": "Coins", "goal_type": "gift", "target_value": 100, "on_complete": "repeat"})["goal"]
    page = sockets("overlay")

    def value():
        return next(g for g in api.get("/api/goals")["goals"] if g["id"] == goal["id"])["current_value"]

    def reached():
        return sum(name == "goal_reached" for name, _data in page.events())
    api.sim(type="gift", username="mia", gift="Lion", diamonds=1050, count=1)
    assert value() == 50 and reached() == 1
    api.sim(type="gift", username="mia", gift="GG", diamonds=50, count=1)
    assert value() == 0 and reached() == 1
    api.post(f"/api/goals/{goal['id']}/change", {"mode": "set", "amount": 0})
    with app.app_context():                         # one that an older version left far above its target goes on by itself
        db.session.get(GoalConfig, goal["id"]).current_value = 1130
        db.session.commit()
    reached()
    api.sim(type="gift", username="mia", gift="Rose", diamonds=5, count=1)
    assert value() == 35 and reached() == 0
    api.sim(type="gift", username="mia", gift="Rose", diamonds=65, count=1)
    assert value() == 0 and reached() == 1


class Window:
    """A stand-in for pywebview: it opens nothing and remembers what it was asked."""
    def __init__(self, screens, closes_at):
        self.settings, self.screens, self.closes_at, self.asked = {}, screens, closes_at, None

    def create_window(self, _title, _url, **asked):
        self.asked = asked
        self.window = types.SimpleNamespace(events=types.SimpleNamespace(shown=_Hook(), closing=_Hook()))
        return self.window

    def start(self, *_args, **_kwargs):
        self.window.width, self.window.height, self.window.x, self.window.y = self.closes_at
        for call in self.window.events.shown.calls + self.window.events.closing.calls:
            call()


class _Hook:
    def __init__(self):
        self.calls = []

    def __iadd__(self, call):
        self.calls.append(call)
        return self


def test_the_window_never_opens_where_nobody_can_see_it(monkeypatch):
    """Closed from the taskbar while minimised, it was stored at -32000 and opened there from then on."""
    monkeypatch.setattr(launcher.time, "sleep", lambda _seconds: None)
    screen = types.SimpleNamespace(x=0, y=0, width=1920, height=1080)

    def session(closes_at, screens=(screen,)):
        toolkit = Window(list(screens), closes_at)
        monkeypatch.setitem(sys.modules, "webview", toolkit)
        assert launcher._open_window("http://127.0.0.1/", launcher._NoSplash())
        return toolkit.asked
    session((1200, 700, 300, 120))
    asked = session((160, 28, -32000, -32000))      # closed while minimised
    assert (asked["x"], asked["y"], asked["width"]) == (300, 120, 1200)
    asked = session((1000, 700, 2500, 100))         # what was stored before is still there; now it moves to a second screen
    assert (asked["x"], asked["y"]) == (300, 120)
    asked = session((1000, 700, 50, 50))            # that screen is gone
    assert asked["x"] is None and asked["y"] is None and asked["width"] == 1000


def test_the_four_audiences_have_four_names_in_every_language():
    """In French and Russian, followers and subscribers were the same word, so a giveaway could go to the wrong ones."""
    for path in sorted((ROOT / "static" / "i18n").glob("[a-z]*.json")):
        words = json.loads(path.read_text(encoding="utf-8"))
        for pair in (("Followers", "Subscribers"), ("Followers only", "Subscribers only"), ("New followers", "New subscribers")):
            assert words[pair[0]] != words[pair[1]], f"{path.stem}: {pair}"


def test_the_first_alerts_speak_the_language_of_the_app():
    source = (ROOT / "static" / "js" / "dashboard" / "actions.js").read_text(encoding="utf-8")
    pack = re.search(r"TN\.starterRules = .*?\n  \};", source, re.S).group(0)
    texts = re.findall(r'\btext: "([^"]+)"', pack)
    assert len(texts) == 5 and "TN.t(rule.action.text)" in pack
    for path in sorted((ROOT / "static" / "i18n").glob("[a-z]*.json")):
        words = json.loads(path.read_text(encoding="utf-8"))
        for text in texts:
            assert words.get(text, text) != text, f"{path.stem} has no words for {text!r}"
            assert set(re.findall(r"\{\w+\}", words[text])) == set(re.findall(r"\{\w+\}", text))
