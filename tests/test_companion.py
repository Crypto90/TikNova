"""The Companion (tiknova/companion.py): a phone gets what is named for it, and nothing else. What leaves the computer here is
the point of most of these tests, so they ask over the real listener wherever that is where a mistake would show."""
import contextlib
import errno
import json
import logging
import re
import socket
import sys
import threading
import time
from pathlib import Path

import pytest
import requests
import simple_websocket

from tiknova import companion, core, matches, obs, play, qr, tts
from tiknova.core import app, cfg_get, cfg_set, db, emit

ROOT = Path(__file__).resolve().parent.parent
PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


@pytest.fixture
def api(client):
    """The dashboard: post(path, field=value) and get(path), with the status looked at as well."""
    class Dashboard:
        @staticmethod
        def post(path, expect=200, **fields):
            answer = client.post(path, json=fields)
            assert answer.status_code == expect, (path, answer.status_code, answer.get_data(as_text=True)[:300])
            return answer.get_json()

        @staticmethod
        def get(path):
            answer = client.get(path)
            assert answer.status_code == 200, (path, answer.status_code)
            return answer.get_json()

        def sim(self, **event):
            return self.post("/api/simulate", **event)
    return Dashboard()


@pytest.fixture
def door(api, monkeypatch):
    """The Companion, switched on. In these tests the network is this computer alone."""
    monkeypatch.setattr(companion, "addresses", lambda: [{"address": "127.0.0.1", "card": "en0", "virtual": False}])
    monkeypatch.setattr(companion, "FIRST_PORT", _free_port())
    for name in ("_send_packet", "_send_eio_packet"):        # an earlier test's made-up page keeps the server from sending to real ones
        monkeypatch.setattr(core.socketio.server, name, getattr(type(core.socketio.server), name).__get__(core.socketio.server))
    state = api.post("/api/companion/config", on=True)
    assert state["address"] == "127.0.0.1" and state["port"] and not state["problem"], state
    yield f"http://127.0.0.1:{state['port']}"
    companion.forget()


class Line(simple_websocket.Client):
    def handshake(self):
        self.host = f"{self.host}:{self.port}"               # as every browser names it
        super().handshake()
        self.connected = self._handle_events()               # the first message may have come in one piece with the handshake, and would be passed over


class Phone:
    """A device as the server sees it: its cookies, its browser's name, and the Origin a browser always sends along."""

    def __init__(self, address: str, agent: str = PHONE):
        self.address, self.browser = address, requests.Session()
        self.browser.headers.update({"User-Agent": agent})
        self.browser.trust_env = False

    def get(self, path, **more):
        return self.browser.get(self.address + path, timeout=10, allow_redirects=False, **more)

    def post(self, path, origin=None, **fields):
        return self.browser.post(self.address + path, json=fields, headers={"Origin": origin or self.address}, timeout=10, allow_redirects=False)

    def key(self):
        return self.browser.cookies.get(companion.COOKIE)

    def live(self):
        """The live connection of the page, up to where it hears its first event."""
        line = Line(self.address.replace("http", "ws") + "/socket.io/?EIO=4&transport=websocket",
                                       headers={"Cookie": f"{companion.COOKIE}={self.key()}", "Origin": self.address})
        assert line.receive(timeout=5).startswith("0")
        return line


def enter(api, address, **more) -> Phone:
    phone = Phone(address, **more)
    answer = phone.post("/companion/pair", code=api.post("/api/companion/code")["code"], touch=True)
    assert answer.status_code == 200, answer.text
    return phone


def heard(line, seconds=5.0) -> list:
    """What came over a live connection until it was quiet for a moment or was closed."""
    found = []
    try:
        while (text := line.receive(timeout=seconds)) is not None:
            found.append(text)
            seconds = 0.5
    except simple_websocket.ConnectionClosed:
        found.append("closed")
    return found


# ── Shut, open, and the code ─────────────────────────────────────────────────

def test_the_door_is_shut_until_the_streamer_opens_it(api):
    state = api.get("/api/companion")
    assert state["on"] is False and state["port"] == 0 and state["devices"] == [] and companion._door is None
    assert "Switch the Companion on first" in api.post("/api/companion/code", expect=400)["error"]


def test_a_code_lets_one_device_in_and_works_once(api, door):
    shown = api.post("/api/companion/code")
    assert re.fullmatch(r"[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}", shown["code"]) and shown["address"] == door and shown["seconds"] == 300
    first, second = Phone(door), Phone(door)
    assert first.get("/api/status").status_code == 401
    answer = first.post("/companion/pair", code=shown["code"], touch=True)
    assert answer.json() == {"success": True, "name": "iPhone"}
    cookie = answer.headers["Set-Cookie"]
    assert "HttpOnly" in cookie and "SameSite=Strict" in cookie and "Path=/" in cookie
    assert first.get("/api/status").status_code == 200
    assert second.post("/companion/pair", code=shown["code"]).status_code == 403, "a code works once"
    assert second.get("/api/status").status_code == 401
    # Only the hash of the key is kept, and the dashboard is not told even that.
    with app.app_context():
        kept = json.dumps(cfg_get("companion_devices"))
    assert first.key() not in kept and companion._hash(first.key()) in kept
    listed = api.get("/api/companion")["devices"]
    assert [device["name"] for device in listed] == ["iPhone"] and set(listed[0]) == {"id", "name", "added", "seen", "here"}


def test_a_code_expires_and_a_new_one_ends_the_one_before(api, door, monkeypatch):
    old, phone = api.post("/api/companion/code")["code"], Phone(door)
    new = api.post("/api/companion/code")["code"]
    assert phone.post("/companion/pair", code=old).status_code == 403
    later = time.time() + 301
    monkeypatch.setattr(companion, "clock", lambda: later)
    answer = phone.post("/companion/pair", code=new)
    assert answer.status_code == 403 and "expired" in answer.json()["error"]
    assert api.get("/api/companion")["code"] is False
    assert phone.get("/api/status").status_code == 401


def test_a_code_may_be_typed_as_people_type(api, door):
    code = api.post("/api/companion/code")["code"]
    assert Phone(door).post("/companion/pair", code=" " + code.lower().replace("-", " ") + " ").status_code == 200


def test_wrong_codes_are_counted(api, door, monkeypatch):
    phone, code = Phone(door), api.post("/api/companion/code")["code"]
    for _ in range(5):
        assert "not right" in phone.post("/companion/pair", code="AAAA-AAAA").json()["error"]
    assert "Too many" in phone.post("/companion/pair", code=code).json()["error"], "even the right one has to wait now"
    now = time.time()
    monkeypatch.setattr(companion, "clock", lambda: now + 601)
    assert "expired" in phone.post("/companion/pair", code=code).json()["error"]
    assert phone.post("/companion/pair", code=api.post("/api/companion/code")["code"]).status_code == 200


def test_many_wrong_codes_from_everywhere_end_the_code(api, door):
    code = api.post("/api/companion/code")["code"].replace("-", "")
    for number in range(companion.WRONG_ALL):
        assert companion._use_code("WRONG", f"192.168.1.{number}")
    assert "not right" in Phone(door).post("/companion/pair", code=code).json()["error"]
    assert api.get("/api/companion")["code"] is False


def test_a_device_that_scans_again_is_not_listed_twice(api, door):
    phone = enter(api, door)
    before = phone.key()
    assert phone.post("/companion/pair", code=api.post("/api/companion/code")["code"]).status_code == 200
    assert phone.key() == before and len(api.get("/api/companion")["devices"]) == 1


def test_devices_have_names_one_can_tell_apart(api, door):
    enter(api, door), enter(api, door)
    enter(api, door, agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15")
    enter(api, door, agent="Mozilla/5.0 (Linux; Android 15; SM-X710) AppleWebKit/537.36 Chrome/143.0 Safari/537.36")
    assert sorted(device["name"] for device in api.get("/api/companion")["devices"]) == ["Android tablet", "iPad", "iPhone", "iPhone 2"]


def test_the_longest_absent_device_makes_room_and_who_never_comes_is_forgotten(api, door, monkeypatch):
    with app.app_context():
        for number in range(companion.DEVICES_MOST):
            companion._let(PHONE, True)
        assert len(companion._devices()) == companion.DEVICES_MOST
        first = companion._devices()[0]["id"]
        companion._let(PHONE, True)
        assert len(companion._devices()) == companion.DEVICES_MOST and first not in {device["id"] for device in companion._devices()}
        later = time.time() + companion.FORGET_AFTER + 1
        monkeypatch.setattr(companion, "clock", lambda: later)
        assert companion._devices() == []


# ── What is refused ──────────────────────────────────────────────────────────

# Everything a device may ask for, spelled out a second time on purpose: whoever opens a new way has to write it here as well.
READS = {"/api/status", "/api/timer", "/api/goals", "/api/chat", "/api/events", "/api/music", "/api/actions", "/api/giveaway", "/api/games", "/api/arcade", "/api/play",
         "/api/shine", "/api/home", "/api/shine/places", "/api/home/places", "/api/translate/config", "/api/translate/language", "/api/tts/config", "/api/tts/voices", "/api/worldclock",
         "/api/i18n", "/api/spotify/cover", "/i18n.js", "/api/stats/top", "/api/stats/gifts", "/api/stats/followers", "/api/ignored", "/api/history", "/api/spotify/browse", "/api/wheel", "/api/stats", "/api/gifts/choice"}
FILE_READS = {"/avatars/<path:filename>", "/levels/home/<level>/picture"}
CHANGES = {"/api/tiktok/connect", "/api/timer/start", "/api/timer/pause", "/api/timer/reset", "/api/timer/add", "/api/chat/remove", "/api/ignored", "/api/translate/reply", "/api/translate/config", "/api/translate/voice", "/api/translate",
           "/api/tts/message", "/api/tts/speak", "/api/tts/config", "/api/worldclock/place", "/api/worldclock/config",
           "/api/music/toggle", "/api/music/play", "/api/music/pause", "/api/music/skip", "/api/music/play_now", "/api/songs/config", "/api/action", "/api/search", "/api/add_manual",
           "/api/spotify/play", "/api/spotify/pause", "/api/spotify/next", "/api/spotify/previous", "/api/spotify/volume",
           "/api/actions/7/run", "/api/wheel/spin", "/api/audio/skip", "/api/audio/clear", "/api/giveaway/open", "/api/giveaway/close", "/api/giveaway/draw",
           *(f"/api/games/{game}/{what}" for game in companion.GAME_KEYS.split("|") for what in ("start", "stop")), "/api/games/wingoal/add",
           "/api/rounds/start", "/api/titan/rally", "/api/comet/start", "/api/comet/boost", "/api/treasure/refill", "/api/skyline/storm", "/api/island/wave", "/api/guard/wave",
           "/api/guard/repair", "/api/stardrop/bonus", "/api/pond/frenzy", "/api/pond/weather", "/api/lamp/flare", "/api/lamp/crack", "/api/drift/wheel", "/api/versus/move",
           "/api/play/open", *(f"/api/{game}/{what}" for game in ("shine", "home") for what in ("play", "then", "new", "pulse")),
           "/api/goals/7/change", "/api/chatbot/say", "/api/songs/block", "/api/history/readd", "/api/music/seek", "/api/spotify/seek", "/api/spotify/shuffle", "/api/spotify/repeat", "/api/spotify/search",
           "/api/spotify/start", "/api/spotify/queue", "/api/spotify/jump", "/api/wheel/waiting/clear", "/api/wheel/waiting/spin",
           *(f"/api/giveaway/{what}" for what in ("pause", "clear", "cancel", "more", "redraw", "confirm")),
           "/api/titan/strike", "/api/titan/next", "/api/clash/storm", "/api/clash/finish", "/api/comet/finish", "/api/treasure/new", "/api/treasure/show", "/api/skyline/calm", "/api/skyline/new",
           "/api/vault/extra", "/api/vault/new", "/api/vault/show", "/api/versus/new", "/api/island/start", "/api/island/rescue", "/api/island/stop", "/api/drift/asteroids", "/api/drift/new",
           "/api/stardrop/shuffle", "/api/lamp/night", *(f"/api/{game}/{what}" for game in ("sprint", "quiz", "guess") for what in ("skip", "drop", "stop")), "/api/quiz/ask", "/api/guess/ask", "/api/guess/solve", "/api/gifts/choose"}
FILL = {"level": "living", "action": "nonsense", "game": "battle", "what": "clear", "rule_id": "7", "goal_id": "7", "number": "7", "command_id": "7", "given": "key", "username": "mia",
        "filename": "x.txt", "overlay_id": "alerts", "dock_id": "chat", "name": "x", "part": "top"}


def _addresses_of_the_app():
    """Every address the app knows, with something in its gaps: the one from the lists if there is one, else a word."""
    for rule in app.url_map.iter_rules():
        methods = sorted(rule.methods & {"GET", "POST", "PUT", "DELETE"})
        path = re.sub(r"<(?:[a-z]+:)?([a-z_]+)>", lambda gap: FILL[gap.group(1)], rule.rule)
        for method in methods:
            yield method, rule.rule, path


def test_every_address_of_the_app_is_shut_unless_it_is_named(api, door):
    """The whole map of the app, asked for by a device that is let in: only what stands above goes through."""
    phone, seen = enter(api, door), 0
    # What may pass is not carried out here; what counts is where the gate says no.
    passed = {(way.method, path) for way in companion.WAYS for path in (READS if way.method == "GET" else CHANGES) if way.path.fullmatch(path)}
    assert {path for method, path in passed if method == "GET"} == READS and {path for method, path in passed if method == "POST"} == CHANGES
    for method, rule, path in _addresses_of_the_app():
        way = companion.way_of(method, path)
        allowed = path in (READS if method == "GET" else CHANGES) or rule in FILE_READS or (method == "POST" and re.fullmatch(r"/api/[a-z]+/config", path) and path.split("/")[2] in companion.arcade.names())
        assert bool(way) == bool(allowed), f"{method} {path} is {'open' if way else 'shut'}"
        if not way and path != "/" and rule != "/static/<path:filename>":
            answer = phone.browser.request(method, door + path, headers={"Origin": door}, json={} if method != "GET" else None, timeout=10, allow_redirects=False)
            assert answer.status_code in (403, 405), f"{method} {path} answered {answer.status_code}"
            seen += 1
    assert seen > 150, "the map of the app was not read"


CLOSED = ["/api/settings", "/api/stream/settings", "/api/stream/token/saved", "/api/integrations/keys", "/api/integrations/obs", "/api/integrations/discord", "/api/remote",
          "/api/logs", "/api/backup/export", "/api/profiles", "/api/companion", "/api/economy/users", "/api/app", "/dock/controls", "/overlay/alerts", "/user/sounds/x.mp3",
          "/user/media/x.png", "/events", "/license", "/widget", "/api/sounds", "/static/js/dashboard/core.js", "/static/css/output.css", "/api/home/levels", "/api/tts/log", "/api/tts/users", "/api/worldclock/forget", "/tts/x.mp3",
          "/api//status", "/api/status/", "/API/status", "/static/js/companion/../../../app.py", "/static/js/companion/%2e%2e/core.js", "/remote/key/rule/1", "/%61pi/settings", "http://127.0.0.1/api/settings", "/companion/../api/settings", "/api/status%00", "/api/status%0a", "/api/status;x",
          "/api/gifts", "/api/gifts/presets", "/api/gifts/", "/api/gifts/choose/before", "/api/match", "/api/simulate"]


def test_what_holds_keys_files_or_settings_is_out_of_reach(api, door):
    """With a key and without one, and in the ways a browser would never write an address."""
    phone = enter(api, door)
    for path in CLOSED:
        assert _raw(door, path, phone.key()) in (400, 403), path
        assert _raw(door, path, None) in (400, 401, 403), path


def _raw(door: str, path: str, key: str | None) -> int:
    """Without the tidying a browser or a library does to an address."""
    host = door.removeprefix("http://")
    with socket.create_connection(("127.0.0.1", int(host.split(":")[1])), timeout=10) as line:
        line.sendall(f"GET {path} HTTP/1.1\r\nHost: {host}\r\nCookie: {companion.COOKIE}={key or ''}\r\nConnection: close\r\n\r\n".encode())
        return int(line.recv(100).split()[1])


def test_the_dashboard_does_not_come_through(api, door):
    answer = enter(api, door).get("/")
    assert answer.status_code == 302 and answer.headers["Location"].endswith("/companion")


def test_without_a_key_there_is_only_the_page_that_asks_for_the_code(api, door):
    stranger = Phone(door)
    page = stranger.get("/companion")
    assert page.status_code == 200 and "companion/door.js" in page.text and "companion/app.js" not in page.text
    for path in sorted(READS - {"/i18n.js"}):
        assert stranger.get(path).status_code == 401, path
    for path in sorted(CHANGES):
        assert stranger.post(path).status_code == 401, path
    stranger.browser.cookies.set(companion.COOKIE, "made-up")
    assert stranger.get("/api/status").status_code == 401 and stranger.get("/companion/me").status_code == 401
    assert stranger.get("/socket.io/?EIO=4&transport=polling").status_code == 401


def test_another_name_or_another_website_is_refused(api, door):
    phone = enter(api, door)
    port = door.rsplit(":", 1)[1]
    for host in ("evil.example", f"evil.example:{port}", "localhost:" + port, "127.0.0.1", "tiknova.gamernova.net"):
        assert phone.get("/api/status", headers={"Host": host}).status_code == 403, host
        assert phone.get("/companion", headers={"Host": host}).status_code == 403, host
    for origin in ("http://evil.example", "null", f"http://127.0.0.1:{int(port) + 1}", f"https://127.0.0.1:{port}", "http://127.0.0.1"):
        assert phone.post("/api/timer/start", origin=origin).status_code == 403, origin
        assert phone.get("/api/status", headers={"Origin": origin}).status_code == 403, origin
        with pytest.raises(simple_websocket.ConnectionError):
            Line(door.replace("http", "ws") + "/socket.io/?EIO=4&transport=websocket", headers={"Cookie": f"{companion.COOKIE}={phone.key()}", "Origin": origin})
    assert phone.browser.post(door + "/api/timer/start", json={}, timeout=10).status_code == 403, "a browser always says where a change comes from"
    assert api.get("/api/timer")["timer"]["running"] is False


def test_only_the_same_network_gets_in(api, door):
    with app.test_request_context():
        environ = {"REQUEST_METHOD": "GET", "PATH_INFO": "/companion", "HTTP_HOST": door.removeprefix("http://"), "wsgi.url_scheme": "http", "SERVER_NAME": "x", "SERVER_PORT": "1", "SERVER_PROTOCOL": "HTTP/1.1"}
    said = []
    for address, status in (("8.8.8.8", "403"), ("192.168.1.20", "200"), ("100.101.102.103", "200"), ("nonsense", "403")):
        list(companion.gate({**environ, "REMOTE_ADDR": address}, lambda line, _headers: said.append(line[:3])))
        assert said[-1] == status, address


def test_a_request_may_only_hold_the_fields_that_are_named(api, door):
    phone = enter(api, door)
    for path, fields in (("/api/clash/config", {"enabled": True, "sound": False}), ("/api/clash/config", {"enabled": "yes"}), ("/api/songs/config", {"volume": 5, "blocked_words": []}),
                         ("/api/songs/config", {"cost": 0}), ("/api/songs/config", {"command": "!x"}), ("/api/songs/config", {"here": True}), ("/api/songs/config", {"answer": "no"}), ("/api/songs/config", {"show_next": 1.5}),
                         ("/api/songs/config", {"look": ""}), ("/api/songs/config", {"look": "\" onload=x"}), ("/api/songs/config", {"look": "no-such-look"}), ("/api/songs/config", {"look_next": ["vinyl"]}), ("/api/songs/config", {"look_answers": None}),
                         ("/api/songs/config", {"theme": "vinyl"}),
                         ("/api/action", {"action": "skip"}), ("/api/songs/block", {"video_id": "aaaaaa", "allow": True}), ("/api/spotify/start", {"value": "https://evil.example"}), ("/api/spotify/queue", {"value": "--help"}),
                         ("/api/spotify/repeat", {"value": True}), ("/api/goals/7/change", {"mode": "set", "amount": 1}), ("/api/goals/7/change", {"mode": "add", "amount": 1000}), ("/api/chatbot/say", {"text": "a\x00b"}), ("/api/goals/7/change", {"target_value": 5}), ("/api/giveaway/more", {"minutes": 5}),
                         ("/api/giveaway/redraw", {"username": ["mia"]}), ("/api/quiz/ask", {"text": "a", "answers": ["a"] * 11}), ("/api/quiz/ask", {"text": "a", "answers": [{"a": 1}]}), ("/api/quiz/ask", {"text": "a", "answers": "abcd"}),
                         ("/api/chatbot/say", {"text": "hi", "command": "x"}), ("/api/ignored", {"username": "mia", "remove": "yes"}), ("/api/play/open", {"game": "clash"}), ("/api/play/open", {"game": "home", "shape": "x"}), ("/api/timer/start", {"seconds": 5}),
                         ("/api/translate/config", {"my_language": 5}), ("/api/translate/config", {"autocorrect": False, "voices": {"es": "es_002"}}), ("/api/translate/config", {"per_minute": 600}),
                         ("/api/translate/config", {"reply_speak": "no"}), ("/api/translate", {"text": "hi", "target": "es&dt=x"}), ("/api/translate", {"text": ["hi"], "target": "es"}),
                         ("/api/tts/message", {"id": "1"}), ("/api/tts/message", {"text": "anything"}), ("/api/tts/message", {"id": 1, "voice": "es_002"}),
                         ("/api/tts/config", {"filter_words": []}), ("/api/tts/config", {"enabled": True, "coin_cost": 0}), ("/api/tts/config", {"permissions": "nobody"}), ("/api/tts/config", {"voice": "../x"}),
                         ("/api/tts/speak", {"text": "hi", "on_stream": False}), ("/api/tts/speak", {"text": "hi", "voice": {"a": 1}}), ("/api/translate/voice", {"language": "es", "voice": "<b>"}),
                         ("/api/worldclock/config", {"places": []}), ("/api/worldclock/place", {"zone": "<b>x</b>", "country": "DE"}), ("/api/worldclock/place", {"zone": "Europe/Berlin", "country": "de"}),
                         *(("/api/gifts/choose", fields) for fields in ({"game": "clash", "id": "busy"}, {"game": "home", "id": "a b"}, {"game": "home", "id": "x" * 21}, {"game": "home", "id": ""}, {"game": "home", "id": "busy\n"}, {"game": "home", "id": ["busy"]}, {"game": "home", "id": 7},
                                                                       {"game": ["home"], "id": "busy"}, {"game": "home", "id": "busy", "all": False}, {"game": "home", "id": "busy", "do": "remove"}, {"game": "home", "gift_helper": "Rose"}))):
        assert phone.post(path, **fields).status_code == 403, (path, fields)
    assert phone.browser.post(door + "/api/clash/config", data='{"enabled": true}', headers={"Origin": door, "Content-Type": "text/plain"}, timeout=10).status_code == 403
    assert phone.browser.post(door + "/api/clash/config", data='[]', headers={"Origin": door, "Content-Type": "application/json"}, timeout=10).status_code == 403
    assert phone.browser.post(door + "/api/search", data=b"x" * (companion.BODY_MOST + 1), headers={"Origin": door, "Content-Type": "application/json"}, timeout=10).status_code == 413
    for method in ("PUT", "DELETE", "PATCH", "OPTIONS"):
        assert phone.browser.request(method, door + "/api/timer", headers={"Origin": door}, timeout=10).status_code == 405
    assert api.get("/api/arcade")["running"] is None
    assert phone.post("/api/clash/config", enabled=True).json() == {"success": True, "state": {"enabled": True}}
    assert api.get("/api/arcade")["running"]["key"] == "clash"


def test_a_device_gets_of_these_settings_what_its_pages_show(api, door):
    """Languages, speech and the World Clock. How much is translated, the words that are never read and the prices stay with the computer."""
    api.post("/api/translate/config", my_language="de", voices={"es": "es_002"})
    phone = enter(api, door)
    given = phone.get("/api/translate/config").json()
    assert set(given["config"]) == set(companion.ANSWERS) and given["config"]["my_language"] == "de"
    assert {"code": "es", "name": "Spanish"} in given["languages"]
    assert set(phone.post("/api/translate/config", autocorrect=False, reply_show=False).json()) == {"success", "config"}
    kept = api.get("/api/translate/config")["config"]
    assert (kept["autocorrect"], kept["reply_speak"], kept["reply_show"], kept["my_language"], kept["voices"]) == (False, True, False, "de", {"es": "es_002"})
    api.post("/api/tts/config", filter_words=["never-say-this"], coin_cost=50)
    line = phone.live()
    line.send("40/companion,")
    line.send('42/companion,["listen",["tts_config","translation_config","worldclock_updated"]]')
    heard(line)
    assert set(phone.get("/api/tts/config").json()["config"]) == set(companion.SPEECH)
    assert set(phone.post("/api/tts/config", enabled=True, permissions="moderators", volume=30).json()["config"]) == set(companion.SPEECH)
    speech = api.get("/api/tts/config")["config"]
    assert (speech["enabled"], speech["permissions"], speech["volume"], speech["filter_words"], speech["coin_cost"]) == (True, "moderators", 30, ["never-say-this"], 50)
    assert set(phone.get("/api/tts/voices").json()["voices"][0]) == {"id", "label", "group", "locale"}
    assert phone.post("/api/translate/voice", language="fr", voice="fr_001").json()["config"]["voices"] == {"es": "es_002", "fr": "fr_001"}
    berlin = {"zone": "Europe/Berlin", "country": "DE", "main": False}
    assert phone.post("/api/worldclock/place", **berlin).json()["config"] == {"places": [berlin], "on_live": True}
    assert set(phone.get("/api/worldclock").json()) == {"success", "config", "hours", "languages", "most"}
    said = "".join(heard(line, 2))
    assert all(f'["{name}"' in said for name in ("tts_config", "translation_config", "worldclock_updated")) and "never-say-this" not in said and "coin_cost" not in said, said


def test_a_device_chooses_a_preset_and_nothing_else(api, door):
    """What a gift does is worth money to the viewers. A device puts one of the presets into the games, and hears it when that happens elsewhere."""
    own = api.post("/api/gifts/presets", do="save", preset={"name": "Friday <b>night</b>", "taps": 100, **dict(zip(companion.gifts.STEPS, companion.giftsets.SETS["even"][1]))})["own"][0]["id"]
    phone = enter(api, door)
    line = phone.live()
    line.send("40/companion,")
    line.send('42/companion,["listen",["gift_presets","gift_choice","home_updated","shine_updated","lamp_updated"]]')
    heard(line)
    seen = phone.get("/api/gifts/choice?game=home").json()
    assert set(seen) == {"success", *companion.PRESETS} and set(seen["sets"][0]) == {"id", "name", "least", "most"} and seen["sets"][4]["name"] == "Friday <b>night</b>"
    assert phone.post("/api/gifts/choose", game="home", id=own).json()["preset"] == own
    assert api.get("/api/home")["config"]["gift_helper"] == "Rose" and api.get("/api/lamp")["config"]["gift_boost"] == "Doughnut"
    said = [json.loads(text.split(",", 1)[1]) for text in heard(line, 2)]
    assert ["gift_choice", {}] in said and [name for name, data in said if data.get("event") == "config"] == ["home_updated", "shine_updated", "lamp_updated"]
    assert all(set(data) <= {"state", "event"} for _name, data in said), said
    api.post("/api/gifts/presets", do="rename", id=own, name="Saturday")
    assert [json.loads(text.split(",", 1)[1]) for text in heard(line, 2)] == [["gift_presets", {}]]      # that it happened; what is in it, the page asks for
    for changes in ({"do": "remove", "id": own}, {"do": "rename", "id": own, "name": "x"}, {"do": "save", "preset": {}}, {"do": "before", "game": "home", "preset": {}}):
        assert phone.post("/api/gifts/presets", **changes).status_code == 403
    assert phone.post("/api/gifts/choice", all=False).status_code in (403, 405) and api.get("/api/gifts/choice")["all"] is True      # the switch stays with the computer
    assert phone.post("/api/gifts/choose", game="home", id="gone").json() == {"success": False, "error": "There is no preset with that name."}
    api.post("/api/gifts/choice", all=False)
    assert phone.get("/api/gifts/choice?game=home").json()["all"] is False


def test_a_device_sees_the_match(api, door):
    phone = enter(api, door)
    assert phone.get("/api/stats").json() == {"success": True, "match": None}      # nothing of the other figures
    line = phone.live()
    line.send("40/companion,")
    line.send('42/companion,["listen",["match"]]')
    heard(line)
    api.sim(type="match", username="mia")
    seen = phone.get("/api/stats").json()["match"]
    assert set(seen) == {"sides", "left", "most", "bonus", "over", "result"} and len(seen["sides"]) == 2 and 0 < seen["left"] <= matches.LENGTH
    assert all(set(side) == {"people", "points"} and set(side["people"][0]) == {"name", "avatar_url"} for side in seen["sides"])      # who helps stays on the computer
    emit("match", {**matches.state(), "sides": [{"people": [{"name": "Nova", "avatar_url": "", "user_id": 7}], "points": 5, "helpers": [{"name": "mia", "avatar_url": ""}]}, {"people": [{"name": "<b>Luna</b>", "avatar_url": ""}], "points": None}]}, to="dashboard")
    api.sim(type="match", username="mia")                         # once more ends it, and a moment later nothing is left of it
    ended = phone.get("/api/stats").json()["match"]
    assert (ended["over"], ended["result"], ended["left"]) == (True, "won", None)
    emit("match", {}, to="dashboard")
    said = [json.loads(text.split(",", 1)[1])[1] for text in heard(line, 2)]
    assert said[-1] == {} and [one["over"] for one in said if one][-1] is True
    made = next(one for one in said if one and one["sides"][0]["people"][0]["name"] == "Nova")
    assert made["sides"] == [{"people": [{"name": "Nova", "avatar_url": ""}], "points": 5}, {"people": [{"name": "<b>Luna</b>", "avatar_url": ""}], "points": None}]
    assert not [one for one in said if "helpers" in json.dumps(one) or "user_id" in json.dumps(one)]


def test_an_ignored_opponent_has_no_name_and_no_picture(api, door):
    """Typed into the dashboard the list holds a username and no name, and the name somebody has now may be another one than on the list."""
    phone, face = enter(api, door), "https://p16.tiktokcdn.com/{}.webp"

    def play(number, *others):
        matches.forget()
        hosts = {place: {"username": username, "name": name, "avatar_url": face.format(username) if username else ""} for place, (username, name) in enumerate((("nova", "Nova"), *others), 1)}
        with app.app_context():
            matches.heard(matches._made_up(number, "open", start=time.time(), length=300, hosts=hosts, armies={}, teams={}), "nova")

    def seen():
        return [(who["name"], who["avatar_url"]) for side in phone.get("/api/stats").json()["match"]["sides"] for who in side["people"]]
    nova, bad = ("Nova", face.format("nova")), ("Bad Guy", face.format("bad.guy_77"))
    play(701, ("bad.guy_77", "Bad Guy"))
    assert seen() == [nova, bad]
    api.post("/api/ignored", username="@Bad.Guy_77")
    assert seen() == [nova, ("", "")], "typed by hand"
    line = phone.live()
    line.send("40/companion,")
    line.send('42/companion,["listen",["match"]]')
    heard(line)
    play(702, ("bad.guy_77", "Bad Guy"))
    said = [text for text in heard(line, 2) if '"match"' in text]
    assert said and not any("Bad" in text or "bad.guy" in text for text in said), said
    api.post("/api/ignored", username="bad.guy_77", nickname="An Old Name")
    assert seen() == [nova, ("", "")], "whoever changed their name"
    play(703, ("another", "Bad Guy"), ("third", "An Old Name"))
    assert seen() == [nova, ("Bad Guy", face.format("another")), ("An Old Name", face.format("third"))], "somebody else with that name is not ignored"
    play(704, ("", "An Old Name"))
    assert seen() == [nova, ("", "")], "where TikTok told no username, the name counts"
    api.post("/api/ignored", username="nova")
    assert seen()[0] == nova, "the streamer is always there"
    for username in ("nova", "bad.guy_77"):
        api.post("/api/ignored", username=username, remove=True)
    play(705, ("bad.guy_77", "Bad Guy"))
    assert seen() == [nova, bad]


def test_a_device_chooses_what_the_viewers_see_of_the_songs(api, door):
    """The two overlays, the chatbot and the design. The rules, the price and who is barred are neither told nor changed."""
    api.post("/api/songs/config", blocked_viewers=["never-say-him"], cost=50, command="!secret")
    phone = enter(api, door)
    line = phone.live()
    line.send("40/companion,")
    line.send('42/companion,["listen",["music_settings"]]')
    heard(line)
    assert set(phone.get("/api/music").json()["settings"]) == set(companion.REQUESTS)
    config = phone.post("/api/songs/config", show_next=False, show_answers=False, answer=False, answer_added=True, look="vinyl", look_next="gold", look_answers="").json()["config"]
    assert config == {"enabled": True, "volume": 100, "here": config["here"], "answer": False, "answer_added": True, "show_next": False, "show_answers": False, "look": "vinyl", "look_next": "gold", "look_answers": ""}
    kept = api.get("/api/songs/config")["config"]
    assert (kept["look"], kept["cost"], kept["command"], kept["blocked_viewers"]) == ("vinyl", 50, "!secret", ["never-say-him"])
    said = "".join(heard(line, 2))
    assert '"look_next":"gold"' in said.replace(" ", "") and "never-say-him" not in said and "!secret" not in said and "cost" not in said, said


def test_what_is_said_from_a_device_is_heard_on_the_stream_only(api, door, monkeypatch, sockets):
    """The device gets no address of a sound: it is no loudspeaker, and it needs no way to the files."""
    monkeypatch.setattr(tts, "synthesize", lambda *_a, **_k: "/tts/x.mp3")
    phone, stream = enter(api, door), sockets("dashboard")
    assert phone.post("/api/tts/speak", text="Welcome", voice="en_us_001", volume=40, on_stream=True).json() == {"success": True}
    assert [data for name, data in stream.events() if name == "play_tts"] == [{"url": "/tts/x.mp3", "volume": 0.4, "text": "Welcome"}]


# ── What the answers hold ────────────────────────────────────────────────────

SECRETS = ("hook-secret", "obs-password", "sign-key", "stream-token", "blocked-viewer", "remote-key", "console-password")


def _hide_secrets(api):
    """Something secret wherever TikNova keeps something secret."""
    with app.app_context():
        settings = core.get_settings()
        settings.tiktok_username, settings.obs_ws_password = "nova", "obs-password"
        db.session.commit()
        cfg_set("tiktok", {"sign_api_key": "sign-key"})          # from an older version
        cfg_set("remote", {"key": "remote-key"})
        cfg_set("stream", {"token": "stream-token"})
        cfg_set("discord", {"webhook_url": "https://discord.com/api/webhooks/1/hook-secret"})
        cfg_set("minecraft", {"password": "console-password"})
        cfg_set("songs", {"blocked_viewers": ["blocked-viewer"]})
        cfg_set("giveaway", {"blocked": ["blocked-viewer"]})
    return api.post("/api/actions", name="Horn", trigger_type="gift", trigger={}, action_type="webhook", action={"url": "http://127.0.0.1:9/hook-secret", "method": "POST"})["rule"]["id"]


def test_no_answer_and_no_event_holds_a_secret(api, door):
    rule, phone = _hide_secrets(api), enter(api, door)
    api.sim(type="chat", username="mia", message="hello")
    api.sim(type="gift", username="mia", gift="Rose")
    line = phone.live()
    line.send("40/companion,")
    line.send("42/companion," + json.dumps(["listen", [*companion.EVENTS, "toast", "music_settings", "clients_changed", "companion_updated"]]))
    heard(line)
    for path in sorted(READS):
        answer = phone.get(path)
        assert answer.status_code in (200, 404) or path in ("/api/spotify/browse", "/api/stats/top"), path      # no Spotify here; and that one wants to know which ranking
        assert not [secret for secret in SECRETS if secret in answer.text], path
    assert phone.get("/api/actions").json()["rules"] == [{"id": rule, "name": "Horn", "enabled": True}]
    ran = phone.post(f"/api/actions/{rule}/run")                  # it fails: nobody answers at that address, and the reason would name it
    assert ran.status_code == 400 and "hook-secret" not in ran.text and "9" not in ran.json()["error"]
    api.post("/api/songs/config", volume=40)
    api.post("/api/giveaway/config", prize="A mug")
    said = "".join(heard(line, 2))
    assert '"music_settings",{' in said and '"volume":40' in said.replace(" ", "")
    assert not [secret for secret in SECRETS if secret in said], said


def test_what_the_newer_buttons_need(api, door):
    """Rankings, ignored viewers, a goal, the bot, the history: with the fields the page shows, and no others."""
    phone = enter(api, door)
    api.sim(type="chat", username="mia", message="hello")
    api.sim(type="gift", username="mia", gift="Rose", count=3)
    best = phone.get("/api/stats/top?by=coins&limit=5").json()
    assert best["viewers"][0]["username"] == "mia" and best["viewers"][0]["coins"] == 3 and set(best["viewers"][0]) <= set(companion.VIEWER)
    assert phone.get("/api/stats/top?by=here").json()["known"] == 1
    api.sim(type="gift", username="mia", gift="Galaxy", diamonds=1000)
    api.sim(type="follow", username="leo")
    given = phone.get("/api/stats/gifts").json()
    assert (given["gifts"], given["entries"], given["viewers"]) == (4, 2, 1) and given["by_viewer"][0]["gifts"][0]["gift"] == "Galaxy" and given["by_gift"][0]["from"]["username"] == "mia"
    assert set(given["each"][0]) == {"username", "nickname", "avatar_url", "gift", "image_url", "count", "coins", "counted", "created_at", "to_guest"} and "price" not in given["by_gift"][0]
    followed = phone.get("/api/stats/followers").json()
    assert followed["total"] == 1 and set(followed["viewers"][0]) == {"username", "nickname", "avatar_url", "created_at"}
    assert phone.post("/api/ignored", username="leo", nickname="Leo").json()["viewers"] == [{"username": "leo", "nickname": "Leo"}] == phone.get("/api/ignored").json()["viewers"]
    assert phone.post("/api/ignored", username="leo", remove=True).json()["viewers"] == []
    goal = api.post("/api/goals", name="Likes", target_value=50)["goal"]["id"]
    assert phone.post(f"/api/goals/{goal}/change", mode="add", amount=1).json()["goal"]["current_value"] == 1
    line = phone.live()
    line.send("40/companion,")
    line.send("42/companion," + json.dumps(["listen", ["chatbot_message", "chat_message"]]))
    heard(line)
    assert phone.post("/api/chatbot/say", text="Welcome").json() == {"success": True}
    api.sim(type="chat", username="mod", message="hi", moderator=True)
    said = "".join(heard(line, 2))
    assert '"chatbot_message",{' in said and '"text":"Welcome"' in said.replace(": ", ":") and '"roles"' in said and "follower" not in said
    wheel = phone.get("/api/wheel").json()
    assert set(wheel) == {"success", "spinning", "waiting"} and wheel["waiting"]["count"] == 0, "neither its prizes nor its rules"
    assert phone.get("/api/history").json() == {"success": True, "total": 0, "history": []}


def test_every_field_of_a_request_has_a_kind():
    """A number where a text belongs is a mistake in the app and a line in its log for every request."""
    for way in companion.WAYS:
        for name, allowed in way.takes.items():
            assert allowed in (companion.TEXT, companion.NUMBER, [companion.TEXT]) or isinstance(allowed, (tuple, re.Pattern)), (way.path.pattern, name)
    assert not any(companion.fits(value, companion.NUMBER) for value in (float("nan"), float("inf"), 1e12, True, "5", None, [5]))
    assert companion.fits(-60, companion.NUMBER) and companion.fits("", companion.TEXT) and not companion.fits(5, companion.TEXT)


def test_only_names_the_fields_that_go_through():
    shape = {"a": companion.ALL, "list": [{"b": companion.ALL}], "deep": {"c": companion.ALL}}
    assert companion.only({"a": 1, "x": 2, "list": [{"b": 1, "x": 2}, "odd"], "deep": {"c": [1], "x": 2}}, shape) == {"a": 1, "list": [{"b": 1}, None], "deep": {"c": [1]}}
    assert companion.only({"a": 1, "list": None, "deep": "text"}, shape) == {"a": 1, "list": [], "deep": None}


def test_the_page_gets_what_it_shows(api, door):
    """The fields are there under the names the page reads them by. A name that changes in the app would leave a gap on the phone."""
    phone = enter(api, door)
    api.sim(type="chat", username="mia", message="hello")
    api.sim(type="gift", username="mia", gift="Rose", count=3)
    api.post("/api/goals", name="Likes", target_value=50)
    chat = phone.get("/api/chat?limit=5").json()["messages"][0]
    assert set(chat) == set(companion.MESSAGE) - {"roles"}       # only a message that has just come knows them
    events = phone.get("/api/events?limit=5").json()["events"]
    assert {event["type"] for event in events} >= {"gift"} and events[0]["data"]["gift"] == "Rose" and events[0]["data"]["repeat_count"] == 3
    assert set(phone.get("/api/status").json()["stats"]) == set(companion.STATS)
    assert set(phone.get("/api/goals").json()["goals"][0]) == set(companion.GOALS[0])
    assert {"running", "remaining", "ends_at", "server_time"} <= set(phone.get("/api/timer").json()["timer"])
    music = phone.get("/api/music").json()
    assert set(music) == {"success", "queue", "playback_state", "where", "stuck", "left", "spotify", "position", "settings"} and set(music["spotify"]) == set(companion.SPOTIFY)
    assert set(phone.get("/api/giveaway").json()["state"]) == set(companion.GIVEAWAY)
    home = phone.get("/api/home").json()["state"]
    assert set(home) == set(companion.WORLD) - {"card"}
    assert {"living", "garden"} <= {place["deck"] for place in phone.get("/api/home/places").json()["places"]}
    assert phone.get("/api/games").json()["games"]["wingoal"] == {"wins": 0, "target": 10}
    assert len(phone.get("/api/arcade").json()["games"]) > 15


# ── The live connection ──────────────────────────────────────────────────────

def test_a_device_hears_its_own_selection_and_nothing_of_the_others(api, door):
    phone = enter(api, door)
    line = phone.live()
    line.send("40")                                              # the namespace of the dashboard and the overlays
    assert any(text.startswith("44") for text in heard(line)), "it was let in where the dashboard is"
    line.send("40/pads,")
    assert any(text.startswith("44/pads") for text in heard(line))
    line.send("40/companion,")
    assert any("app_version" in text for text in heard(line))
    line.send('42/companion,["listen",["chat_message","toast","pad_now","companion_updated",7]]')
    line.send('42["listen",["toast"]]')
    line.send('42["stage",6]')
    time.sleep(0.3)
    api.sim(type="chat", username="mia", message="hello")
    api.sim(type="follow", username="mia")
    core.notify("for the dashboard only")
    said = heard(line)
    assert [json.loads(text.split(",", 1)[1])[0] for text in said if text.startswith("42/companion,")] == ["chat_message"], said
    message = json.loads(next(text for text in said if "chat_message" in text).split(",", 1)[1])[1]
    assert message["message"] == "hello" and set(message) <= set(companion.MESSAGE)


def test_the_apps_own_door_does_not_know_the_companion(api, door):
    """Its namespace is only for who came through the gate."""
    client = core.socketio.test_client(app, namespace="/companion")
    assert not client.is_connected("/companion")
    with app.test_client() as page:
        for path in ("/companion", "/companion/me", "/companion/pair"):
            assert page.get(path).status_code == 404


def test_a_mark_in_a_header_opens_nothing(api, door):
    for name in ("tiknova.second_door", "tiknova_second_door", "TIKNOVA.SECOND_DOOR"):
        assert Phone(door).get("/api/status", headers={name: "x"}).status_code == 401
    with app.test_client() as page:
        assert page.get("/api/status", headers={"Host": "192.168.1.5:5050", "tiknova.second_door": "x"}).status_code == 403


def test_a_removed_device_is_cut_off_at_once(api, door):
    phone, other = enter(api, door), enter(api, door)
    lines = [phone.live(), other.live()]
    for line in lines:
        line.send("40/companion,")
        heard(line)
    listed = {device["name"]: device for device in api.get("/api/companion")["devices"]}
    assert listed["iPhone"]["here"] and listed["iPhone 2"]["here"]
    left = api.post("/api/companion/remove", id=listed["iPhone"]["id"])["devices"]
    began = time.time()
    said = heard(lines[0])
    assert said == ["41/companion,", "closed"], "its page is told, and then the line itself is cut"
    assert time.time() - began < 1
    assert [device["name"] for device in left] == ["iPhone 2"]
    assert phone.get("/api/status").status_code == 401 and phone.post("/api/timer/start").status_code == 401
    lines[1].send("42/companion," + json.dumps(["listen", ["chat_message"]]))
    time.sleep(0.2)
    api.sim(type="chat", username="mia", message="still here")
    assert any("still here" in text for text in heard(lines[1])), "the other device was cut off with it"
    assert "not in the list" in api.post("/api/companion/remove", expect=400, id=listed["iPhone"]["id"])["error"]


def test_a_device_can_leave_by_itself(api, door):
    phone = enter(api, door)
    key = phone.key()
    answer = phone.post("/companion/leave")
    assert answer.status_code == 200 and "Max-Age=0" in answer.headers["Set-Cookie"]
    deadline = time.time() + 5
    while api.get("/api/companion")["devices"] and time.time() < deadline:
        time.sleep(0.05)
    phone.browser.cookies.set(companion.COOKIE, key)
    assert phone.get("/api/status").status_code == 401


def test_switching_off_ends_everything(api, door):
    phone = enter(api, door)
    line = phone.live()
    line.send("40/companion,")
    heard(line)
    assert api.post("/api/companion/config", on=False)["port"] == 0
    assert heard(line)[-1] == "closed"
    with pytest.raises(requests.ConnectionError):
        phone.get("/api/status")
    assert api.post("/api/companion/config", on=True)["port"] == int(door.rsplit(":", 1)[1]), "it comes back where the devices know it"
    assert phone.get("/api/status").status_code == 200, "and they stay let in"


def test_lines_that_say_nothing_do_not_fill_the_door(api, door, monkeypatch):
    monkeypatch.setattr(companion, "LINES_EACH", 5)
    port = int(door.rsplit(":", 1)[1])
    lines = [socket.create_connection(("127.0.0.1", port), timeout=5) for _ in range(8)]
    try:
        time.sleep(0.5)
        with companion._lock:
            assert len(companion._lines) <= 5
    finally:
        for line in lines:
            line.close()


# ── Who means harm ───────────────────────────────────────────────────────────

def _open_line(door: str, start: str, *headers: str) -> socket.socket:
    """A line of its own, with what a browser would never send."""
    host = door.removeprefix("http://")
    line = socket.create_connection(("127.0.0.1", int(host.rsplit(":", 1)[1])), timeout=10)
    line.sendall("\r\n".join([f"{start} HTTP/1.1", f"Host: {host}", f"Origin: {door}", *headers, "", ""]).encode())
    return line


def _until(true, seconds=5.0) -> None:
    deadline = time.monotonic() + seconds
    while not true() and time.monotonic() < deadline:
        time.sleep(0.02)
    assert true()


def _raw_post(door: str, path: str, key: str, sent: bytes) -> str:
    """A request whose line may be cut while it waits: what came back until then."""
    line = _open_line(door, "POST " + path, f"Cookie: {companion.COOKIE}={key}", "Content-Type: application/json", f"Content-Length: {len(sent)}")
    line.sendall(sent)
    return _rest(line) or "cut"


def _rest(line: socket.socket) -> str:
    said = b""
    try:
        while part := line.recv(65536):
            said += part
    except ConnectionError:
        pass
    line.close()
    return said.decode(errors="replace")


def test_a_request_that_was_under_way_when_its_device_was_removed_changes_nothing(api, door):
    phone, before = enter(api, door), api.get("/api/timer")["timer"]["remaining"]
    line = _open_line(door, "POST /api/timer/add", f"Cookie: {companion.COOKIE}={phone.key()}", "Content-Type: application/json", "Content-Length: 16")
    time.sleep(0.3)                                              # the server knows the device by now, and waits for the rest
    api.post("/api/companion/remove", id=api.get("/api/companion")["devices"][0]["id"])
    try:
        line.sendall(b'{"seconds": 777}')
    except ConnectionError:
        pass
    assert " 200 " not in _rest(line)[:20]
    assert api.get("/api/timer")["timer"]["remaining"] == before


def test_a_request_that_waited_while_its_device_was_removed_changes_nothing(api, door, monkeypatch):
    """There was no room for it yet when it was let in, and when there was, its device was gone."""
    ran, go = [], threading.Event()
    monkeypatch.setitem(app.view_functions, "api_chat", lambda: go.wait(8) and core.ok(total=0, messages=[]))
    monkeypatch.setitem(app.view_functions, "api_chatbot_say", lambda: ran.append(1) or core.ok())
    monkeypatch.setattr(companion, "WORK_EACH", 1)
    phone, answers = enter(api, door), []
    first = threading.Thread(target=lambda: phone.get("/api/chat"))
    first.start()
    _until(lambda: companion._at_work["looks"])
    second = threading.Thread(target=lambda: answers.append(_raw_post(door, "/api/chatbot/say", phone.key(), b'{"text": "hi"}')))
    second.start()
    time.sleep(0.4)
    api.post("/api/companion/remove", id=api.get("/api/companion")["devices"][0]["id"])
    go.set()
    first.join(10)
    second.join(10)
    assert not ran and answers and " 200 " not in answers[0][:20]


def test_a_live_connection_that_begins_while_its_device_is_removed_does_not_stay(api, door, monkeypatch):
    phone = enter(api, door)
    with monkeypatch.context() as moment:                        # after the gate has looked, before the line is marked
        moment.setattr(companion, "_was_here", lambda device: companion._remove(device))
        with pytest.raises(simple_websocket.ConnectionError):
            phone.live()
    assert not companion._here
    phone, looks = enter(api, door), iter([True, False])         # the same a moment later, before its page is let in
    monkeypatch.setattr(companion, "_still_in", lambda device: next(looks))
    line = phone.live()
    line.send("40/companion,")
    assert any(text.startswith("44/companion") for text in heard(line)) and not companion._here


def test_nobody_fills_the_memory(api, door):
    line, sent = _open_line(door, "GET /nothing", "Content-Length: 30000000"), 0
    with pytest.raises(OSError):                                 # the door stops reading and closes the line
        for _ in range(480):
            line.sendall(b"x" * 65536)
            sent += 65536
    line.close()
    assert sent < 20_000_000
    endless = _open_line(door, "GET /companion", "X-Long: " + "x" * 200_000)
    assert " 200 " not in _rest(endless)[:20]


def test_a_request_has_to_arrive_in_time_as_a_whole(api, door, monkeypatch):
    monkeypatch.setattr(companion, "SLOW_SECONDS", 1)
    line, began = _open_line(door, "POST /companion/pair", "Content-Type: application/json", "Content-Length: 5000"), time.time()
    with pytest.raises(OSError):
        while time.time() - began < 8:                           # a letter now and then does not keep it open
            line.sendall(b"x")
            time.sleep(0.2)
    line.close()
    assert time.time() - began < 5


def test_the_live_connection_is_a_websocket_and_nothing_else(api, door):
    """The other way of Socket.IO opens a session with every request and leaves no line behind that could be counted."""
    phone, before = enter(api, door), set(core.socketio.server.eio.sockets)
    assert phone.get("/socket.io/?EIO=4&transport=polling").status_code == 403
    assert phone.browser.post(door + "/socket.io/?EIO=4&transport=polling&sid=x", data="40", headers={"Origin": door}, timeout=10).status_code == 403
    upgrade = {"Connection": "Upgrade", "Upgrade": "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ=="}
    assert phone.get("/socket.io/?EIO=4&transport=websocket&sid=x", headers=upgrade).status_code == 403, "the session of somebody else"
    for query, headers in (("transport=polling", upgrade), ("", upgrade), ("transport=polling&transport=websocket", upgrade), ("transport=websocket&transport=polling", upgrade),
                           ("transport=websocket", {**upgrade, "Connection": "close"}), ("transport=websocket", {**upgrade, "Upgrade": "h2c"})):
        assert phone.get("/socket.io/?EIO=4&" + query, headers=headers).status_code == 403, (query, headers)
    assert set(core.socketio.server.eio.sockets) <= before, "a session was opened all the same"
    assert "transports: [\"websocket\"]" in (ROOT / "static" / "js" / "overlay.js").read_text(encoding="utf-8")


def test_a_device_does_not_begin_live_connections_without_end(api, door, monkeypatch):
    monkeypatch.setattr(companion, "BEGIN_MOST", 3)
    phone, other = enter(api, door), enter(api, door)
    for _ in range(3):
        phone.live().close()
    with pytest.raises(simple_websocket.ConnectionError):
        phone.live()
    other.live().close()                                         # each device has its own count


def test_a_device_has_a_pace(api, door, monkeypatch):
    """What asks a service, opens a window or is heard on the stream: only so often, each device for itself, and what was refused does nothing."""
    spun = []
    monkeypatch.setitem(app.view_functions, "api_wheel_spin", lambda: spun.append(1) or core.ok(queued=0))
    phone, other = enter(api, door), enter(api, door)
    most = companion.way_of("POST", "/api/wheel/spin").pace[0]
    answers = [phone.post("/api/wheel/spin") for _ in range(most + 3)]
    assert [answer.status_code for answer in answers] == [200] * most + [429] * 3 and len(spun) == most
    assert answers[-1].json()["error"] == companion.TOO_MUCH
    assert other.post("/api/wheel/spin").status_code == 200, "each device has its own count"
    assert phone.post("/api/timer/pause").status_code == 200, "and each thing one of its own"
    for device in api.get("/api/companion")["devices"]:
        api.post("/api/companion/remove", id=device["id"])
    assert not companion._asked, "whoever is gone leaves nothing behind"


def test_all_changes_of_a_device_together_have_an_end(api, door, monkeypatch):
    monkeypatch.setattr(companion, "CHANGES", 5)
    phone = enter(api, door)
    assert [phone.post("/api/timer/pause").status_code for _ in range(7)] == [200] * 5 + [429] * 2
    assert phone.get("/api/timer").status_code == 200, "looking is not changing"


def test_everything_that_costs_something_has_a_pace():
    for path in ("/api/tiktok/connect", "/api/translate", "/api/translate/reply", "/api/tts/message", "/api/tts/speak", "/api/search", "/api/add_manual", "/api/actions/7/run", "/api/wheel/spin", "/api/play/open",
                 "/api/ignored", "/api/giveaway/open", "/api/giveaway/close", "/api/giveaway/draw", "/api/giveaway/redraw", "/api/giveaway/confirm", "/api/giveaway/more", "/api/giveaway/cancel",
                 "/api/chatbot/say", "/api/songs/block", "/api/history/readd", "/api/spotify/search", "/api/spotify/start", "/api/spotify/queue", "/api/spotify/jump", "/api/quiz/ask", "/api/guess/ask", "/api/goals/7/change", "/api/spotify/play", "/api/spotify/next", "/api/spotify/volume", "/api/spotify/seek",
                 "/api/spotify/shuffle", "/api/spotify/repeat", "/api/gifts/choose"):
        assert companion.way_of("POST", path).pace, path
    for path in ("/api/chat", "/api/history", "/api/stats/top", "/api/worldclock"):      # these look through everything that was ever written
        assert companion.way_of("GET", path).pace is companion.LOOKS, path
    for path in ("/api/stats/gifts", "/api/stats/followers"):      # and these through every gift of the stream
        assert companion.way_of("GET", path).pace is companion.LISTS, path


def test_questions_have_an_end_too(api, door, monkeypatch):
    monkeypatch.setattr(companion, "READS", 5)
    phone = enter(api, door)
    assert [phone.get("/api/timer").status_code for _ in range(7)] == [200] * 5 + [429] * 2


def test_slow_requests_of_a_device_leave_room_for_the_stream(api, door, monkeypatch):
    """Forty at once, each holding its line to the database while a service thinks: the dashboard stood still for half a minute."""
    working, most, go, guard = [0], [0], threading.Event(), threading.Lock()

    def slow():
        with guard:
            working[0] += 1
            most[0] = max(most[0], working[0])
        db.session.execute(db.text("select 1"))
        go.wait(8)
        with guard:
            working[0] -= 1
        return core.ok()
    monkeypatch.setitem(app.view_functions, "api_translate", slow)
    monkeypatch.setattr(companion, "WORK_WAIT", 1)
    phones, answers = [enter(api, door) for _ in range(3)], []
    asked = [threading.Thread(target=lambda phone=phone: answers.append(phone.post("/api/translate", text="hi").status_code)) for phone in phones for _ in range(8)]
    for one in asked:
        one.start()
    deadline = time.monotonic() + 5
    while working[0] < companion.WORK_ALL and time.monotonic() < deadline:
        time.sleep(0.02)
    began = time.monotonic()
    api.get("/api/goals")
    assert time.monotonic() - began < 2, "the app itself goes on"
    time.sleep(1.5)
    go.set()
    for one in asked:
        one.join(15)
    assert most[0] == companion.WORK_ALL and sorted(set(answers)) == [200, 429] and answers.count(200) == companion.WORK_ALL
    assert phones[0].post("/api/translate", text="hi").status_code == 200 and not companion._at_work, "and afterwards there is room again"


def test_one_device_that_looks_through_everything_leaves_room_for_another(api, door, monkeypatch):
    go = threading.Event()
    slow = [True]
    monkeypatch.setitem(app.view_functions, "api_chat", lambda: (slow[0] and go.wait(8)) or core.ok(total=0, messages=[]))
    monkeypatch.setattr(companion, "WORK_WAIT", 1)
    busy, other = enter(api, door), enter(api, door, agent="Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X)")
    asked = [threading.Thread(target=lambda: busy.get("/api/chat?search=a")) for _ in range(5)]
    for one in asked:
        one.start()
    _until(lambda: companion._at_work["looks"])
    time.sleep(0.2)
    assert companion._at_work["looks"] == 1
    slow[0] = False
    assert other.get("/api/chat").status_code == 200
    go.set()
    for one in asked:
        one.join(10)


def test_half_a_sign_breaks_nothing(api, door):
    """An emoji cut in two is no text. It was stored, and from then on neither the list nor the backup could be sent."""
    phone = enter(api, door)
    answer = phone.browser.post(door + "/api/ignored", data='{"username": "leo", "nickname": "Leo \\ud83c"}', headers={"Origin": door, "Content-Type": "application/json"}, timeout=10)
    assert answer.status_code == 200 and answer.json()["viewers"] == [{"username": "leo", "nickname": "Leo ?"}]
    whole = phone.browser.post(door + "/api/ignored", data='{"username": "mia", "nickname": "Mia \\ud83c\\udf39"}', headers={"Origin": door, "Content-Type": "application/json"}, timeout=10)
    assert whole.json()["viewers"][1]["nickname"] == "Mia \U0001f339", "a whole one stays"
    core.cfg_set("ignored", {"old": "Old \ud83c"})             # as an older version stored it
    assert phone.get("/api/ignored").json()["viewers"] == [{"username": "old", "nickname": "Old ?"}]
    assert b"Old ?" in app.test_client().get("/api/backup/export").data
    core.cfg_set("ignored", {"old\ud83c": "Old"})
    assert api.post("/api/ignored", username="old\ud83c", remove=True)["viewers"] == [], "and it can be taken off the list"
    for raw in (b'{"username": "bad\xed\xa0\xbd"}', '{"username": "bad\\ud83d"}'.encode("utf-16-le")):      # the same half sign, written in other ways
        phone.browser.post(door + "/api/ignored", data=raw, headers={"Origin": door, "Content-Type": "application/json"}, timeout=10)
        assert all(name.encode("utf-8") for name in core.cfg_get("ignored"))


def test_a_failure_behind_the_gate_is_told_as_one(api, door, monkeypatch):
    phone = enter(api, door)
    monkeypatch.setattr(companion, "only", lambda *_: 1 / 0)
    answer = phone.get("/api/timer")
    assert answer.status_code == 500 and answer.json()["success"] is False and "Traceback" not in answer.text


def test_a_device_does_not_empty_the_list_of_blocked_songs(api, door, monkeypatch):
    from tiknova import songs
    monkeypatch.setattr(songs, "BLOCKED_MOST", 3)
    phone, numbers = enter(api, door), []
    for name in ("aaaaaaaaaa1", "aaaaaaaaaa2", "aaaaaaaaaa3", "aaaaaaaaaa4"):
        numbers.append(phone.post("/api/add_manual", video_id=name, platform="youtube", title=name, duration=100).json()["id"])
    assert [phone.post("/api/songs/block", id=number).status_code for number in numbers[:3]] == [200] * 3
    refused = phone.post("/api/songs/block", id=numbers[3])
    assert refused.status_code == 400 and "Use the computer" in refused.json()["error"]
    assert [entry["video_id"] for entry in songs.config()["blocked_songs"]] == ["aaaaaaaaaa1", "aaaaaaaaaa2", "aaaaaaaaaa3"]
    api.post("/api/songs/block", id=numbers[3])
    assert [entry["video_id"] for entry in songs.config()["blocked_songs"]] == ["aaaaaaaaaa2", "aaaaaaaaaa3", "aaaaaaaaaa4"], "on the computer the oldest one makes room, as before"


def test_a_phone_does_not_fill_the_wheel_for_the_evening(api, door, monkeypatch):
    from tiknova import wheel
    monkeypatch.setattr(wheel, "PHONE_MOST", 2)
    monkeypatch.setattr(wheel, "spin", lambda *_: None)
    phone, state = enter(api, door), {"count": 1, "left_over": 0, "names": []}
    monkeypatch.setattr(wheel, "queue_state", lambda: state)
    assert phone.post("/api/wheel/spin").status_code == 200
    state["count"] = 2
    assert phone.post("/api/wheel/spin").status_code == 400
    api.post("/api/wheel/spin")


def test_words_have_one_count_wherever_they_go(api, door, monkeypatch):
    """Answer, translate, read out: otherwise each address would give a device in the wrong hands another forty."""
    for name in ("api_translate_reply", "api_translate", "api_tts_message", "api_tts_speak"):
        assert name in app.view_functions, name
        monkeypatch.setitem(app.view_functions, name, lambda: core.ok())
    phone, paths_ = enter(api, door), ("/api/translate/reply", "/api/translate", "/api/tts/message", "/api/tts/speak")
    monkeypatch.setattr(companion, "CHANGES", 1000)
    answers = [phone.post(paths_[n % 4]).status_code for n in range(companion.WORDS.most + 8)]
    assert answers == [200] * companion.WORDS.most + [429] * 8


def test_words_from_outside_make_no_entry_of_their_own():
    """Whatever a name, a song or a service's answer brings: only what the app writes begins at the edge of the log."""
    line = core._Entry("%(asctime)s [%(levelname)s] %(message)s")
    for said in ("a\n2026-12-25 12:00:00,000 [ERROR] forged", "a\r2026-12-25 [ERROR] forged", "a\u20282026-12-25 [ERROR] forged", "a\x1b[2K2026-12-25 [ERROR] forged", "a\x9b2K2026-12-25 [ERROR] forged"):
        try:
            raise ValueError(said)
        except ValueError:
            entry = line.format(logging.LogRecord("tiknova", logging.ERROR, "", 0, "It failed: %s", (said,), sys.exc_info()))
        assert "forged" in entry and "\x1b" not in entry and "\x9b" not in entry
        assert all(row.startswith("    ") for row in entry.splitlines()[1:]) and "It failed: a" in entry.splitlines()[0]


def test_a_change_carries_nothing_behind_its_address(api, door):
    phone = enter(api, door)
    assert phone.post("/api/timer/pause?seconds=9").status_code == 403 and phone.get("/api/chat?limit=5").status_code == 200


def test_messages_of_a_live_connection_have_an_end(api, door):
    phone, before = enter(api, door), set(companion._lines)
    for _ in range(6):                                           # whoever waited for the message is not forgotten there: that depends on who is quicker
        line = phone.live()
        line.send("x" * (companion.MESSAGE_MOST + 1))
        assert heard(line)[-1] == "closed"
    _until(lambda: set(companion._lines) <= before)
    line = phone.live()
    line.send("40/companion,")
    heard(line)
    with contextlib.suppress(simple_websocket.ConnectionClosed, OSError):
        for _ in range(companion.MESSAGES + 5):
            line.send('42/companion,["listen",[]]')
    assert heard(line)[-1] == "closed"


def test_a_live_connection_takes_only_what_the_page_says(api, door, caplog, monkeypatch):
    """What fails in there writes a whole report each time, and a hundred messages in ten seconds are allowed."""
    fell = []
    monkeypatch.setattr(threading, "excepthook", lambda failure: fell.append(failure.exc_value))      # app.py writes these into the log
    phone = enter(api, door)
    line = phone.live()
    line.send("40/companion,")
    heard(line)
    caplog.clear()
    for odd in ('["listen"]', '["listen",["match"],["x"]]', '["listen",{}]', '["listen",7]', '[["listen"],[]]', '[{"x":1}]', '["connect",1,2]', '["disconnect",1,2]', '["disconnect"]', "[]", '{"a":["listen",[]]}', '"x"', "{bad", "[" * 3000):
        line.send("42/companion," + odd)
    line.send('451-/companion,[["a"],{"_placeholder":true,"num":0}]')
    line.send(b"\x00\x01")
    for hidden in ("4\uff11/companion,", "\uff141/companion,", '4\uff12/companion,["disconnect"]', "4\u0661/companion,", "bMS9jb21wYW5pb24s"):      # digits of other scripts, which count as numbers in Python
        line.send(hidden)
    line.send('42/companion,["listen",["match",7,["x"]]]')          # and what the page does say still gets through
    time.sleep(0.5)
    emit("match", {}, to="dashboard")
    assert heard(line, 2) == ['42/companion,["match",{}]']
    assert not fell and not [record for record in caplog.records if record.name == "tiknova"], [fell, caplog.records]
    assert len(companion._here) == 1


class Slow:
    """A phone in a weak network: it takes in little at a time, and nothing it does not ask for. It reads the frames by itself, so a broken one shows."""

    def __init__(self, door: str, key: str, *events: str):
        host = door.removeprefix("http://")
        self.line, self.kept = socket.socket(), b""
        self.line.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 32 * 1024)      # counts only when it is said before the line begins
        self.line.settimeout(10)
        self.line.connect(("127.0.0.1", int(host.rsplit(":", 1)[1])))
        self.line.sendall("\r\n".join(["GET /socket.io/?EIO=4&transport=websocket HTTP/1.1", f"Host: {host}", f"Origin: {door}", f"Cookie: {companion.COOKIE}={key}",
                                       "Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "", ""]).encode())
        while b"\r\n\r\n" not in self.kept:
            self.kept += self.line.recv(1)
        assert self.kept.startswith(b"HTTP/1.1 101"), self.kept
        self.kept = b""
        with companion._lock:                                                      # the door's end of this line
            self.end = next(line for line in companion._lines if line.fileno() > 0 and line.getpeername() == self.line.getsockname())
        self.end.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 32 * 1024)        # how much a system keeps for whoever does not read differs a lot
        self.say("40/companion,")
        while not self.frame()[1].startswith(b"40/companion,"):                    # the answer to it, the last thing said at the beginning
            pass
        self.say("42/companion," + json.dumps(["listen", events]))
        _until(lambda: all(core.socketio.server.manager.rooms.get(companion.SPACE, {}).get(event) for event in events))

    def is_kept(self) -> bool:
        return self.end in companion._lines

    def _take(self, number: int) -> bytes:
        while len(self.kept) < number:
            part = self.line.recv(8192)
            if not part:
                raise ConnectionError("the line was cut")
            self.kept += part
            time.sleep(0.002)
        taken, self.kept = self.kept[:number], self.kept[number:]
        return taken

    def frame(self) -> tuple[int, bytes]:
        kind, size = self._take(2)
        if size > 125:
            size = int.from_bytes(self._take(2 if size == 126 else 8), "big")
        return kind, self._take(size)

    def say(self, text: str, kind: int = 0x81) -> None:
        said = text.encode()
        assert len(said) < 126
        self.line.sendall(bytes([kind, 0x80 | len(said), 0, 0, 0, 0]) + said)


TEXT, PING, PONG = 0x81, 0x89, 0x8A
LONG = {"queue": [{"id": number, "title": f"Song {number} " + "la " * 80} for number in range(2000)]}      # some 540 KB


def test_the_line_knows_what_is_asked_of_it():
    """simple_websocket sends with one function up to 1.1 and with another one since 1.2. Without the right one no phone gets a live connection at all."""
    asked = set(re.findall(r"self\.sock\.(\w+)", Path(sys.modules["simple_websocket.ws"].__file__).read_text(encoding="utf-8")))
    with contextlib.closing(socket.socket()) as line:
        assert (asked | {"send", "sendall"}) - set(dir(companion._Whole(line))) == set()


def test_a_line_the_system_has_given_up_is_asked_once():
    """Python calls that a TimeoutError as well, and it comes at once and each time."""
    asked = []

    class Dead(socket.socket):
        def recv(self, size):
            asked.append(size)
            raise OSError(errno.ETIMEDOUT, "the other side does not answer")

        def send(self, data):
            return self.recv(len(data))

    for ask in ("recv", "send", "sendall"):
        with contextlib.closing(Dead()) as line, pytest.raises(TimeoutError):
            getattr(companion._Whole(line), ask)(8 if ask == "recv" else b"some more")
    assert len(asked) == 3


def test_a_long_message_reaches_a_slow_phone_as_a_whole(api, door):
    slow = Slow(door, enter(api, door).key(), "queue_update", "chat_message")
    emit("queue_update", LONG)
    emit("chat_message", {"message": "after it"})
    time.sleep(0.3)                                              # the line is full by now, with the message under way
    slow.say("there?", PING)                                     # what is answered in the meantime does not land in the middle of it
    said = [slow.frame() for _ in range(3)]
    assert sorted(kind for kind, _ in said) == [TEXT, TEXT, PONG], [(kind, text[:80]) for kind, text in said]
    assert [json.loads(text.decode().split(",", 1)[1]) for kind, text in said if kind == TEXT] == [["queue_update", LONG], ["chat_message", {"message": "after it"}]]
    assert (PONG, b"there?") in said


def test_a_phone_that_takes_nothing_is_let_go(api, door, monkeypatch):
    """It goes on asking, so it is not silent. But nothing gets through to it, and whoever waits for that waits for nothing."""
    monkeypatch.setattr(companion, "SILENT_SECONDS", 1)
    slow, began = Slow(door, enter(api, door).key(), "queue_update"), time.monotonic()
    emit("queue_update", LONG)
    while slow.is_kept() and time.monotonic() - began < 8:
        with contextlib.suppress(OSError):
            slow.say("there?", PING)
        time.sleep(0.1)
    assert not slow.is_kept() and not companion._here, "its line and its threads are still kept"


def test_what_waits_for_a_phone_has_an_end(api, door, monkeypatch):
    """Everything it does not take in stays in the memory of the app. That ends long before its silence does, and another phone does not notice."""
    slow, quick = Slow(door, enter(api, door).key(), "queue_update"), enter(api, door).live()
    quick.send("40/companion,")
    heard(quick)
    quick.send('42/companion,["listen",["queue_update"]]')
    _until(lambda: len(core.socketio.server.manager.rooms[companion.SPACE].get("queue_update", ())) == 2)
    lines = [core.socketio.server.eio.sockets[line] for _, line in core.socketio.server.manager.get_participants(companion.SPACE, "queue_update")]
    size, told, ended, end = len(json.dumps(LONG)), 0, [], companion._end
    monkeypatch.setattr(companion, "_end", lambda line: ended.append(line) or end(line))
    while not ended and told < 60:                               # how much a system takes in for a phone that does not read differs a lot
        emit("queue_update", LONG)
        assert json.loads(quick.receive(timeout=5).split(",", 1)[1]) == ["queue_update", LONG]
        told += 1
    assert slow.end in ended, f"{told * size >> 20} MB wait for it"
    _until(lambda: not slow.is_kept(), 2)
    assert told * size > companion.WAITING_MOST, "let go too early"
    _until(lambda: len(companion._here) == 1 and not any(line.queue.qsize() for line in lines))      # and nothing of it is kept
    monkeypatch.setattr(companion, "WAITING_MOST", 1000)         # one message alone is never too much
    emit("queue_update", LONG)
    assert json.loads(quick.receive(timeout=5).split(",", 1)[1]) == ["queue_update", LONG]


@pytest.mark.parametrize("last", ["x", "1", "41/companion,"])
def test_nothing_is_kept_for_a_line_that_is_over(api, door, last):
    """The first word is no packet, and engine.io falls over it without noticing the end. The others are goodbyes, its own and the one of Socket.IO, after
    which nothing new is said to the line and nobody would look how much waits."""
    before = set(threading.enumerate())
    slow = Slow(door, enter(api, door).key(), "queue_update")
    reader, = (thread for thread in set(threading.enumerate()) - before if "Base._thread" in thread.name)
    (_, name), = core.socketio.server.manager.get_participants(companion.SPACE, "queue_update")
    line = core.socketio.server.eio.sockets[name]
    for _ in range(40):                                          # the first ones are in the hands of whoever sends, the others wait
        emit("queue_update", LONG)
        time.sleep(0.01)
        if line.queue.qsize() > 3:
            break
    assert line.queue.qsize() > 3
    slow.say(last)
    _until(lambda: not slow.is_kept() and not reader.is_alive(), 2)
    for _ in range(3):
        emit("queue_update", LONG)
    assert line.queue.qsize() < 2 and not line.queue.size, "it is still told everything"      # the sign that it is over may lie there
    assert line.closed and not companion._here, "it still counts as here"


def _engine_line():
    """The only live connection as engine.io knows it."""
    name, = companion._here
    return core.socketio.server.eio.sockets[core.socketio.server.manager.eio_sid_from_sid(name, companion.SPACE)]


def test_a_sleeping_phone_is_not_here_after_the_end(api, door):
    """It owes an answer to a ping, and engine.io notices only when somebody wants to tell it something: here the goodbye when the Companion is switched off.
    Then the event that takes it off the list does not come."""
    slow = Slow(door, enter(api, door).key())
    line = _engine_line()
    line.last_ping = time.time() - 1000
    companion._cut()
    _until(lambda: not slow.is_kept() and not companion._here, 2)


def test_whoever_gives_no_sign_of_life_is_over_for_good(api, door):
    slow = Slow(door, enter(api, door).key())
    line = _engine_line()
    line.last_ping = time.time() - 1000
    line.check_ping_timeout()                                    # as engine.io does it now and then
    end = time.monotonic() + 2
    with contextlib.suppress(OSError):                           # a sign that nobody asked for, and that kept the line
        while slow.is_kept() and time.monotonic() < end:
            slow.say("later", PONG)
            time.sleep(0.05)
    assert not slow.is_kept()
    assert not companion._here and not core.socketio.server.manager.rooms.get(companion.SPACE)


def test_a_silent_phone_is_let_go(api, door, monkeypatch):
    monkeypatch.setattr(companion, "SILENT_SECONDS", 1)
    slow = Slow(door, enter(api, door).key())
    assert slow.is_kept()
    _until(lambda: not slow.is_kept() and not companion._here)
    with pytest.raises(ConnectionError):
        while True:                                              # what it was told before
            slow.frame()


def _flood(slow: Slow) -> None:
    with contextlib.suppress(OSError):                           # cut while it still talks
        for _ in range(companion.MESSAGES * 20):
            slow.say('42/companion,["listen",[]]')


@pytest.mark.parametrize("what", ["is removed", "is removed after closing its half", "closes its half", "says goodbye", "says goodbye and nonsense", "floods the door"])
def test_nobody_is_kept_in_the_middle_of_a_long_message(api, door, what):
    """The message would take SILENT_SECONDS to be given up. Whoever is out before that is out at once, and all that waited at the line with them."""
    before = set(threading.enumerate())
    slow = Slow(door, enter(api, door).key(), "queue_update")
    reader, = (thread for thread in set(threading.enumerate()) - before if "Base._thread" in thread.name)
    emit("queue_update", LONG)
    time.sleep(0.3)
    began = time.monotonic()
    if "half" in what:
        slow.line.shutdown(socket.SHUT_WR)
    if "removed" in what:
        api.post("/api/companion/remove", id=api.get("/api/companion")["devices"][0]["id"])
    if "goodbye" in what:
        slow.say("", 0x88)
    if "nonsense" in what:
        slow.say("", 0x8F)
    if "flood" in what:
        _flood(slow)
    _until(lambda: not slow.is_kept() and not reader.is_alive())
    assert time.monotonic() - began < 2
    with pytest.raises(ConnectionError):
        while True:                                              # what it was told before
            slow.frame()


def test_a_goodbye_is_answered(api, door, monkeypatch):
    """The answer comes from another thread than the one that ends the line, and it may have to wait for a message that is just being sent."""
    begin, send, ends = companion._Whole.__init__, companion._Whole.send, []
    monkeypatch.setattr(companion._Whole, "__init__", lambda self, line: begin(self, line) or ends.append(self))
    key = enter(api, door).key()
    slow = Slow(door, key)
    with ends[-1].turn:
        slow.say("", 0x88)
        time.sleep(0.1)
    assert slow.frame()[0] == 0x88, "cut, because the line was busy for a moment"
    slow = Slow(door, key)
    monkeypatch.setattr(companion._Whole, "send", lambda self, data: time.sleep(0.1) or send(self, data))
    slow.say("", 0x88)
    assert slow.frame()[0] == 0x88, "cut, before the answer was sent"


def test_words_that_are_no_packet_end_the_line_at_once(api, door, monkeypatch):
    monkeypatch.setattr(companion, "GOODBYE_SECONDS", 10)        # nobody said goodbye, so nobody waits for that, and nobody goes on reading in the meantime
    slow = Slow(door, enter(api, door).key())
    slow.say("x")
    _until(lambda: not slow.is_kept())


def test_nonsense_does_not_fill_the_log(api, door, caplog, monkeypatch):
    api.post("/api/companion/code")
    deep = Phone(door).browser.post(door + "/companion/pair", data="[" * 60000, headers={"Origin": door, "Content-Type": "application/json"}, timeout=10)
    assert deep.status_code == 403
    odd = Phone(door).browser.post(door + "/companion/pair", data='{"code":"\\ud800"}', headers={"Origin": door, "Content-Type": "application/json"}, timeout=10)
    assert odd.status_code == 403 and companion._code["wrong"] == 2, "it counts like every other wrong code"
    assert not [record for record in caplog.records if record.exc_info]
    phone = enter(api, door)
    assert phone.browser.post(door + "/api/timer/add", data='{"seconds":' + "[" * 60000, headers={"Origin": door, "Content-Type": "application/json"}, timeout=10).status_code == 403
    for _ in range(5):
        try:
            raise ValueError("something new")
        except ValueError:
            companion._note_trouble()
    assert len([record for record in caplog.records if record.exc_info]) == 1, "once a minute is enough"
    monkeypatch.setitem(app.view_functions, "api_queue_action", lambda: 1 / 0)       # the same when it goes wrong further inside
    assert [phone.post("/api/action", action="first", id=1).status_code for _ in range(4)] == [500] * 4
    assert len([record for record in caplog.records if record.exc_info]) == 2
    for _ in range(4):
        phone.get("/api/nothing")
    assert len([record for record in caplog.records if "is not open to devices" in record.getMessage()]) == 1
    monkeypatch.setattr(tts, "_run", lambda coroutine: coroutine.close() or 1 / 0)      # a voice of the right form that does not exist, over and over
    for number in range(6):
        assert phone.post("/api/tts/speak", text=f"hi {number}", voice=f"edge:de-DE-Nobody{'abcdef'[number]}Neural", on_stream=True).status_code == 502
    assert len([record for record in caplog.records if "Microsoft voice" in record.getMessage()]) == 1
    monkeypatch.setitem(app.view_functions, "api_queue_action", lambda: core.logger.warning("again") or {"success": True})      # any other line
    assert [phone.post("/api/action", action="first", id=1).status_code for _ in range(4)] == [200] * 4
    assert len([record for record in caplog.records if record.getMessage() == "again"]) == 1


def test_a_song_from_a_device_brings_no_address_of_the_app(api, door):
    phone = enter(api, door)
    song = {"video_id": "dQw4w9WgXcQ", "platform": "youtube", "title": "A song", "channel": "Somebody", "duration": 212, "thumbnail_url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg"}
    for wrong in ({"thumbnail_url": "/api/widget_sync?page=x"}, {"thumbnail_url": "http://127.0.0.1:5000/api/x"}, {"thumbnail_url": "//evil.example/x"}, {"thumbnail_url": "https://x/" + "x" * 300},
                  {"video_id": "x" * 60000}, {"video_id": "../../x"}, {"video_id": ["dQw4w9WgXcQ"]}, {"title": {"a": 1}}, {"title": 5}, {"duration": "x"}, {"duration": True}, {"platform": "file"}):
        assert phone.post("/api/add_manual", **{**song, **wrong}).status_code == 403, wrong
    assert phone.post("/api/add_manual", **song).json()["success"]
    assert api.get("/api/queue")["queue"][0]["thumbnail_url"] == song["thumbnail_url"]


# ── The network ──────────────────────────────────────────────────────────────

def test_the_door_goes_along_when_the_address_changes(api, monkeypatch):
    known = [{"address": "127.0.0.1", "card": "en0", "virtual": False}]
    monkeypatch.setattr(companion, "addresses", lambda: known)
    monkeypatch.setattr(companion, "FIRST_PORT", _free_port())
    api.post("/api/companion/config", on=True, address="127.0.0.1")
    first = companion._door
    with app.app_context():
        companion._open()
        assert companion._door is first, "nothing changed, so nothing was opened again"
        known.clear()
        companion._open()
        assert companion._door is None and "in no network" in companion.public()["problem"]
        known.append({"address": "127.0.0.1", "card": "en1", "virtual": False})
        companion._open()
        assert companion._door is not None and companion.public()["problem"] == ""
    assert "does not have this address" in api.post("/api/companion/config", expect=400, address="10.9.9.9")["error"]


def test_which_address_is_offered():
    home, cable, vpn = ({"address": address, "card": card, "virtual": virtual} for address, card, virtual in
                        (("192.168.178.20", "en0", False), ("10.0.0.4", "en5", False), ("10.8.0.2", "utun4", True)))
    pick = lambda **settings: companion._pick([home, cable, vpn], {"address": "", "card": "", **settings})
    assert pick() is home and pick(address="10.0.0.4", card="en5") is cable
    assert pick(address="10.0.0.9", card="en5") is cable, "the router gave out another address: the same network card"
    assert pick(address="1.2.3.4", card="gone") is home and companion._pick([], {"address": "", "card": ""}) is None
    for name, real in (("en0", True), ("WLAN", True), ("Ethernet 2", True), ("wlp3s0", True), ("Wi-Fi", True), ("utun3", False), ("vEthernet (WSL)", False), ("VirtualBox Host-Only Network", False),
                       ("docker0", False), ("tailscale0", False), ("NordLynx", False), ("wg0", False)):
        assert bool(companion._NOT_REAL.fullmatch(name)) is not real, name
    for one in companion.addresses():
        assert set(one) == {"address", "card", "virtual"} and not one["address"].startswith("127.")


def test_the_app_builds_links_with_its_own_address(api, door, monkeypatch):
    """A game that is started from the phone opens on the computer, so under the address of the computer itself."""
    opened, phone = [], enter(api, door)
    monkeypatch.setattr(play, "_toolkit", lambda: None)
    monkeypatch.setattr(play.desktop, "open_beside", lambda url, *_size: opened.append(url) or True)
    monkeypatch.setitem(companion._main, "port", 5021)
    assert phone.post("/api/play/open", game="home", shape="landscape").json() == {"success": True, "window": "app"}
    assert opened == ["http://127.0.0.1:5021/overlay/home"]


# ── The QR code ──────────────────────────────────────────────────────────────

def _read_qr(rows: list[str]) -> str:
    """A reader of its own, written against the standard and not against qr.py: it checks the correction of every block instead of trusting it."""
    width, size = len(rows), (len(rows) - 17) // 4
    blocks, each, repair = {1: (1, 16, 10), 2: (1, 28, 16), 3: (1, 44, 26), 4: (2, 32, 18), 5: (2, 43, 24), 6: (4, 27, 16)}[size]
    word = int("".join(rows[8][column] for column in (0, 1, 2, 3, 4, 5, 7, 8)) + rows[7][8] + "".join(rows[row][8] for row in (5, 4, 3, 2, 1, 0)), 2) ^ 0x5412
    assert word >> 13 == 0, "level M"
    mask = [lambda i, j: (i + j) % 2, lambda i, j: i % 2, lambda i, j: j % 3, lambda i, j: (i + j) % 3, lambda i, j: (i // 2 + j // 3) % 2, lambda i, j: i * j % 2 + i * j % 3,
            lambda i, j: (i * j % 2 + i * j % 3) % 2, lambda i, j: ((i + j) % 2 + i * j % 3) % 2][word >> 10 & 7]
    middle = width - 7

    def text(i, j):
        eye = (i < 9 and (j < 9 or j >= width - 8)) or (i >= width - 8 and j < 9)
        return not (eye or i == 6 or j == 6 or (size > 1 and abs(i - middle) <= 2 and abs(j - middle) <= 2))
    bits, columns = "", [column for column in range(width - 1, 0, -2)]
    columns = [column if column > 6 else column - 1 for column in columns]
    for turn, column in enumerate(columns):
        for i in (range(width - 1, -1, -1) if turn % 2 == 0 else range(width)):
            for j in (column, column - 1):
                if j >= 0 and text(i, j):
                    bits += str(int(rows[i][j]) ^ int(mask(i, j) == 0))
    laid = [int(bits[at:at + 8], 2) for at in range(0, blocks * (each + repair) * 8, 8)]
    power = [1]
    for _ in range(254):
        power.append(power[-1] << 1 ^ (0x11D if power[-1] & 0x80 else 0))
    data = []
    for block in range(blocks):
        whole = [laid[at * blocks + block] for at in range(each + repair)]
        for step in range(repair):
            rest = 0
            for byte in whole:                            # the block as a polynomial, at a place where it has to be nothing
                rest = byte ^ (power[(power.index(rest) + step) % 255] if rest else 0)
            assert rest == 0, "the correction does not fit the block"
        data += whole[:each]
    stream = "".join(format(byte, "08b") for byte in data)
    assert stream[:4] == "0100"
    return bytes(int(stream[12 + at * 8:20 + at * 8], 2) for at in range(int(stream[4:12], 2))).decode()


@pytest.mark.parametrize("length", [1, 14, 15, 26, 27, 42, 43, 62, 63, 84, 85, 106])
def test_a_qr_code_can_be_read(length):
    text = ("http://192.168.100.123:5050/companion#ABCD2345-" * 3)[:length]
    rows = qr.rows(text)
    assert {len(row) for row in rows} == {len(rows)} and _read_qr(rows) == text


def test_the_code_on_the_screen_leads_to_the_page(api, door):
    shown = api.post("/api/companion/code")
    assert _read_qr(shown["rows"]) == f"{door}/companion#{shown['code'].replace('-', '')}"
    assert len(shown["rows"]) <= 33, "small enough to be read from an arm's length"
    with pytest.raises(ValueError):
        qr.rows("x" * 107)
