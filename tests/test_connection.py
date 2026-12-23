"""The connection to TikTok, from the page of the stream to the alert, with the real library against a TikTok that exists only here:
the page with the number of the room, the question whether it is live, the signing service and the socket the messages come through.
A version of the library that can no longer do one of these steps fails here and not on somebody's stream."""
import http.server
import json
import threading
import time
import typing

import pytest

from tiknova import engine, tiktok
from tiknova.core import app, logger

ROOM = 7300000000000000001
BUILD = tiktok._build_client          # conftest.py puts something in its place that connects to nothing


class Page(http.server.BaseHTTPRequestHandler):
    """www.tiktok.com, webcast.tiktok.com and the signing service in one."""
    push_server, asked = "", []

    def do_GET(self):  # noqa: N802
        self.asked.append(self.path.split("?")[0])
        headers = {}
        if self.path.startswith("/@"):
            state = {"LiveRoom": {"liveRoomUserInfo": {"user": {"uniqueId": "streamer", "roomId": str(ROOM), "status": 2}}}}
            answer = f'<html><script id="SIGI_STATE" type="application/json">{json.dumps(state)}</script></html>'.encode()
        elif "/check_alive/" in self.path:
            answer = json.dumps({"data": [{"alive": True, "room_id": ROOM}]}).encode()
        elif self.path.startswith("/webcast/fetch"):
            from TikTokLive.proto import ProtoMessageFetchResult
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
        for message in socket:                      # the heartbeats and receipts of the client
            heard.append(message)
    push = serve(stay, "127.0.0.1", 0)
    pages = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
    for server in (push, pages):
        threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{pages.server_address[1]}"
    Page.push_server, Page.asked = f"ws://127.0.0.1:{push.socket.getsockname()[1]}/webcast/im/", []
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
