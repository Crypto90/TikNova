"""The connection to TikTok, from the page of the stream to the alert, with the real library against a TikTok that exists only here:
the page with the number of the room, the question whether it is live, the signing service and the socket the messages come through.
A version of the library that can no longer do one of these steps fails here and not on somebody's stream."""
import asyncio
import http.server
import json
import threading
import time
import typing
from pathlib import Path
from types import SimpleNamespace

import pytest

from tiknova import engine, logbook, paths, room, tiktok
from tiknova.core import KeyValue, app, cfg_get, cfg_set, db, logger

ROOM = 7300000000000000001
BUILD, LIST = tiktok._build_client, tiktok._list_client          # conftest.py puts something in their place that connects to nothing


class Page(http.server.BaseHTTPRequestHandler):
    """www.tiktok.com, webcast.tiktok.com and the signing service in one."""
    push_server, asked, sent, signed, signing, refusal, silent, hangs_up = "", [], [], [], 200, {}, 0, False

    def do_GET(self):  # noqa: N802
        self.asked.append(self.path.split("?")[0])
        self.sent.append(f"{self.path}\n{self.headers}")
        headers = {}
        if self.path.startswith("/@"):
            state = {"LiveRoom": {"liveRoomUserInfo": {"user": {"uniqueId": "streamer", "roomId": str(ROOM), "status": 2}}}}
            answer = f'<html><script id="SIGI_STATE" type="application/json">{json.dumps(state)}</script></html>'.encode()
        elif "/check_alive/" in self.path:
            answer = json.dumps({"data": [{"alive": True, "room_id": ROOM}]}).encode()
        elif self.path.startswith("/webcast/fetch"):
            from TikTokLive.proto import ProtoMessageFetchResult
            self.signed.append({name.lower() for name in self.headers})
            if self.silent:
                return time.sleep(self.silent)
            if self.signing != 200:
                self.send_response(self.signing)
                for name, value in {**self.refusal, "Content-Length": "2"}.items():
                    self.send_header(name, value)
                self.end_headers()
                return self.wfile.write(b"no")
            answer = bytes(ProtoMessageFetchResult(cursor="start", push_server=self.push_server, route_params={"signed": "yes"}, is_first=True, need_ack=True))
            headers = {"X-Set-TT-Cookie": "ttwid=made-up"}
        else:
            return self.send_error(404)
        self.send_response(200)
        for name, value in headers.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(answer)))
        self.end_headers()
        self.wfile.write(answer)

    def log_message(self, *_args):
        pass


def inside(kind, field: str):
    """The class of the message in one field of another message. The library moves its classes around from version to version."""
    hint = typing.get_type_hints(kind)[field]
    return next(part for part in typing.get_args(hint) or (hint,) if part is not type(None))


def frame(*messages) -> bytes:
    """What TikTok sends through the socket: a frame with a list of messages in it, each with its name."""
    from TikTokLive.proto import ProtoMessageFetchResult, ProtoMessageFetchResultBaseProtoMessage, WebcastPushFrame
    listed = [ProtoMessageFetchResultBaseProtoMessage(method=method, payload=payload if isinstance(payload, bytes) else bytes(payload)) for method, payload in messages]
    return bytes(WebcastPushFrame(log_id=1, payload_type="msg", payload_encoding="pb", payload=bytes(ProtoMessageFetchResult(messages=listed, cursor="next", internal_ext="x", need_ack=True))))


@pytest.fixture()
def fake_tiktok(monkeypatch):
    """Start it, and point the library at it. Gives a function that sends messages to whoever is connected."""
    from TikTokLive.client.web.web_settings import WebDefaults
    from websockets.sync.server import serve
    sockets, heard = [], []

    def stay(socket):
        sockets.append(socket)
        if Page.hangs_up:
            return
        for message in socket:                      # the heartbeats and receipts of the client
            heard.append(message)
    push = serve(stay, "127.0.0.1", 0)
    pages = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
    for server in (push, pages):
        threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{pages.server_address[1]}"
    Page.push_server, Page.asked, Page.sent, Page.signed = f"ws://127.0.0.1:{push.socket.getsockname()[1]}/webcast/im/", [], [], []
    monkeypatch.setattr(tiktok, "_build_client", BUILD)
    monkeypatch.setenv("NO_PROXY", "*")
    monkeypatch.setenv("SIGN_API_URL", address)
    monkeypatch.setattr(WebDefaults, "tiktok_app_url", address)
    monkeypatch.setattr(WebDefaults, "tiktok_webcast_url", address + "/webcast")
    monkeypatch.setattr(WebDefaults, "tiktok_sign_url", address)

    def send(*messages):
        sockets[-1].send(frame(*messages))
    send.heard = heard
    yield send
    tiktok.disconnect()
    push.shutdown()
    pages.shutdown()


def wait_for(test, seconds=15):
    deadline = time.time() + seconds
    while time.time() < deadline:
        found = test()
        if found:
            return found
        time.sleep(0.05)
    raise AssertionError(f"it did not happen within {seconds} seconds; TikTok is {tiktok.status()}, asked for {Page.asked}")


def test_a_stream_is_found_and_its_messages_become_events(fake_tiktok, monkeypatch):
    from TikTokLive.events.proto_events import EVENT_MAPPINGS
    came = []
    monkeypatch.setattr(tiktok._events, "put", lambda entry: came.append(entry[1]))            # in the app a thread takes them from here to engine.dispatch
    tiktok.connect("@Streamer")
    wait_for(lambda: tiktok.status()["state"] == "connected")
    assert tiktok.status()["room_id"] == ROOM and Page.asked[:3] == ["/@streamer/live", "/webcast/room/check_alive/", "/webcast/fetch"]

    chat, gift, likes, viewers = (EVENT_MAPPINGS[name] for name in ("WebcastChatMessage", "WebcastGiftMessage", "WebcastLikeMessage", "WebcastRoomUserSeqMessage"))
    social = EVENT_MAPPINGS["WebcastSocialMessage"]
    plain = {kind: kind.__mro__[2] for kind in (chat, gift, likes, social)}      # as TikTok's own description has it
    User, Gift, Common = inside(plain[likes], "user"), inside(plain[gift], "gift"), inside(plain[social], "common")
    luna = User(display_id="luna", nickname="Luna")
    fake_tiktok(("WebcastChatMessage", chat(user=luna, content="hello there")),
                ("WebcastGiftMessage", gift(user=luna, gift_id=5655, repeat_count=3, repeat_end=1, gift=Gift(id=5655, name="Rose", diamond_count=1, type=1))),
                ("WebcastLikeMessage", likes(user=luna, count=12, total=340)),
                ("WebcastSocialMessage", social(user=luna, common=Common(display_text=inside(Common, "display_text")(key="pm_main_follow_message_viewer_2")))),
                ("WebcastRoomUserSeqMessage", viewers(total=42)))
    wait_for(lambda: len(came) >= 6)                 # the first one says in which stream this is
    assert came.pop(0) == {"type": "room", "room": ROOM, "streamer": "streamer"}
    seen = {event["type"]: event for event in came}
    assert {"chat", "gift", "like", "follow", "viewer_count"} <= set(seen)
    assert (seen["chat"]["username"], seen["chat"]["nickname"], seen["chat"]["message"]) == ("luna", "Luna", "hello there")
    assert (seen["gift"]["gift"], seen["gift"]["count"], seen["gift"]["diamonds"]) == ("Rose", 3, 1)
    assert (seen["like"]["count"], seen["like"]["total"], seen["viewer_count"]["count"]) == (12, 340, 42)
    with app.app_context():
        for event in came:
            engine.dispatch(event)                  # and the app can work with every one of them
    wait_for(lambda: fake_tiktok.heard)             # the client says that it is there, or TikTok would hang up

    tiktok.disconnect()
    assert tiktok.status()["state"] == "idle"


def test_messages_that_cannot_be_read_do_not_fill_the_log(monkeypatch):
    """The reason often names the byte that did not fit, so no two are the same, and the log would hold nothing else after a minute."""
    import logging
    lines = []
    monkeypatch.setattr(logger, "handle", lambda record: lines.append(record.getMessage()))
    library = logging.getLogger("TikTokLive")
    report = next(handler for handler in library.handlers if hasattr(handler, "unreadable"))
    monkeypatch.setattr(report, "_seen", {})
    for number in range(300):
        for kind in ("WebcastGiftMessage", "WebcastBarrageMessage"):
            try:
                (b"gift number %d " % number + bytes([255 - number % 100])).decode()
            except UnicodeDecodeError:
                library.error("Failed to parse %s payload (%d bytes); raw=%s", kind, number, "...", exc_info=True)
    assert len(lines) == 2, lines[:4]


def test_what_the_library_cannot_read_is_in_the_log_and_the_streamer_hears_of_it(fake_tiktok, monkeypatch, sockets):
    """When TikTok changes the form of a message, the library drops it and goes on. The dashboard says "Connected" all the time."""
    import logging
    dashboard = sockets("dashboard")
    lines = []
    monkeypatch.setattr(logger, "handle", lambda record: lines.append(record.getMessage()))
    for handler in logging.getLogger("TikTokLive").handlers:
        if hasattr(handler, "unreadable"):
            handler.unreadable = 0
            handler._seen.clear()
    tiktok.connect("streamer")
    wait_for(lambda: tiktok.status()["state"] == "connected")
    for _ in range(6):
        fake_tiktok(("WebcastGiftMessage", b"\xff\xff\xff\xff this is not a gift"))
    wait_for(lambda: [data for event, data in dashboard.events() if event == "toast" and "cannot read" in data["message"]])
    reports = [line for line in lines if "WebcastGiftMessage" in line]
    assert len(reports) == 1 and reports[0].startswith("TikTokLive: Failed to parse"), reports


# ── The signing service: asked without a key, and never too often ────────────


def test_no_key_is_ever_sent_wherever_one_lies_about(fake_tiktok, monkeypatch):
    """The service has a key for whoever has an account there, and TikNova has none. The library would take one from the environment or from its
    own settings, and older versions of TikNova stored one."""
    from TikTokLive.client.web.routes.fetch_gift_list import FailedFetchGiftListError
    from TikTokLive.client.web.web_settings import WebDefaults
    keys = "key-from-the-environment", "key-of-the-library", "key-typed-long-ago"
    monkeypatch.setenv("SIGN_API_KEY", keys[0])
    monkeypatch.setattr(WebDefaults, "tiktok_sign_api_key", keys[1])
    with app.app_context():
        cfg_set("tiktok", {"sign_api_key": keys[2]})
    tiktok.connect("streamer")
    wait_for(lambda: tiktok.status()["state"] == "connected")
    assert len(Page.signed) == 1 and not Page.signed[0] & {"x-api-key", "x-jwt-key", "x-oauth-token", "authorization", "cookie"}, Page.signed
    monkeypatch.setattr(tiktok, "_list_client", LIST)
    assert LIST().web.signer.sign_api_key is None
    with pytest.raises(FailedFetchGiftListError):            # there is no list here, but the question for it was asked
        asyncio.run(tiktok._gift_list())
    assert "/webcast/gift/list/" in Page.asked and len(Page.sent) == len(Page.asked) >= 4
    assert not [request for request in Page.sent if any(key in request for key in keys)]


def test_a_key_of_an_older_version_is_gone_after_the_start(monkeypatch):
    """Not only out of the setting: in the file of the database the old text stays until something else takes its place."""
    files = [Path(paths.DB_FILE + end) for end in ("", "-wal")]
    kept = lambda: any(b"typed-long-ago" in file.read_bytes() for file in files if file.exists())      # noqa: E731
    with app.app_context():
        db.session.execute(db.text("PRAGMA secure_delete = OFF"))                 # some systems have it on from the start
        for gifts_too in (True, False):                                           # a switch beside the field stores the key once more, in another place
            cfg_set("tiktok", {"sign_api_key": "typed-long-ago " * 4, "guest_gifts": gifts_too})
    assert kept()
    monkeypatch.setattr(tiktok, "threading", SimpleNamespace(Thread=lambda **_how: SimpleNamespace(start=lambda: None)))
    monkeypatch.setattr(room, "load", lambda: None)
    monkeypatch.setattr(tiktok, "connect", lambda _username: None)
    monkeypatch.setattr(logbook, "_cleared", threading.Event())
    for _start in range(2):
        tiktok.start_background("")
        with app.app_context():
            logbook.shrink()                                 # its thread does this right after the start; VacuumAdventure has none, see test_audience.py
        with app.app_context():
            assert cfg_get("tiktok") == {"guest_gifts": False}, "everything else stays"
            assert "typed" not in db.session.get(KeyValue, "tiktok").value
        assert not kept()


@pytest.fixture()
def hours(monkeypatch):
    """The waits between two tries take no time: how many seconds of them are over, and how often the signing service had been asked by when."""
    over = SimpleNamespace(seconds=0.0, asked=[])
    over.until = lambda end: max(times for at, times in over.asked if at < end)

    class Quick:
        def __getattr__(self, name):
            return getattr(asyncio, name)

        @staticmethod
        async def sleep(seconds):
            if seconds == 1:                             # the look at the connection once a second
                return await asyncio.sleep(1)
            over.asked.append((over.seconds, len(Page.signed)))
            over.seconds += seconds
            await asyncio.sleep(0.001)
    monkeypatch.setattr(tiktok, "asyncio", Quick())
    return over


@pytest.mark.parametrize("what", ["it refuses", "it is silent", "no way to TikTok's socket", "TikTok hangs up every time"])
def test_the_signing_service_is_not_hammered(fake_tiktok, hours, monkeypatch, what):
    """It lets everybody connect only so often in an hour, and every one of these tries counts there. An outage of an evening must not use that up,
    or the streamer goes on waiting when it is over."""
    if what == "it refuses":
        monkeypatch.setattr(Page, "signing", 502)
    elif what == "it is silent":
        monkeypatch.setattr(tiktok, "SIGN_TIMEOUT", 0.05)
        monkeypatch.setattr(Page, "silent", 0.2)
    elif what == "TikTok hangs up every time":
        monkeypatch.setattr(Page, "hangs_up", True)
    else:
        monkeypatch.setattr(Page, "push_server", "ws://127.0.0.1:9/nothing")
    tiktok.connect("streamer")
    wait_for(lambda: hours.seconds >= 7200, 240)             # Windows knocks for over two seconds at a door that is shut, each time
    first, both = hours.until(3600), hours.until(7200)
    assert 10 <= first <= 18 and both - first <= 12, (first, both)
    wait_for(lambda: tiktok.status()["state"] == "error")


def test_too_many_connections_and_how_long_to_wait(fake_tiktok, hours, monkeypatch):
    """The service says when it can be asked again. That is what TikNova does, and what the streamer reads."""
    monkeypatch.setattr(Page, "signing", 429)
    monkeypatch.setattr(Page, "refusal", {"Retry-After": "1199"})
    tiktok.connect("streamer")
    wait_for(lambda: tiktok.status()["state"] == "error")
    assert tiktok.status()["error"] == "Too many connections to TikTok in a short time. The next try follows by itself in 20 min."
    wait_for(lambda: hours.seconds >= 7200, 60)
    assert hours.until(7200) == 6, hours.asked
    monkeypatch.setattr(Page, "signing", 200)
    wait_for(lambda: tiktok.status()["state"] == "connected")


def test_a_refusal_without_a_number_is_still_a_refusal(fake_tiktok, monkeypatch):
    monkeypatch.setattr(Page, "signing", 429)
    tiktok.connect("streamer")
    wait_for(lambda: tiktok.status()["state"] == "error")
    assert tiktok.status()["error"] == "Too many connections to TikTok in a short time. The next try follows by itself in 5 min."
