"""A stand-in for TikTok, built from the parts of the installed library (TikTokLive, TikTokLiveProto).

The client, its events and the messages are the real ones: messages are put into TikTok's own wire format, sent over a real
connection on this computer and read by the library. Only the four questions the client asks over the web first (which room, is it
live, a signed address, the gift list) are answered here. So a new version of the library that calls something by another name
makes these tests fail.

With ``page=True`` the messages come out of TikTok's own page instead (tiknova/livepage.py): everything in there is real as well, only the program
that opens the page is not. tests/test_livepage.py has the page itself, in a real browser."""
import asyncio
import base64
import itertools
import threading
import time

from TikTokLive.client.errors import UserOfflineError
from TikTokLive.client.web.routes import FetchIsLiveRoute
from TikTokLive.client.web.routes.fetch_gift_list import FetchGifListRoute
from TikTokLive.client.web.routes.fetch_room_id_live_html import FetchRoomIdLiveHTMLRoute
from TikTokLive.client.web.routes.fetch_signed_websocket import FetchSignedWebSocketRoute
from TikTokLive.events.proto_events import EVENT_MAPPINGS
from TikTokLiveProto.v3.webcast import im
from TikTokLiveProto.v3.webcast.model import Gift, UserAttr, base, data, message
from TikTokLiveProto.v3.webcast.model.base import user as people
from TikTokLiveProto.v3.webcast.model.message import common
from TikTokLiveProto.v3.webcast.shared.message import BaseProtoMessage, CommonMessageData, ProtoMessageFetchResult
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

for _kind in EVENT_MAPPINGS.values():       # the library reads a message by the class that was used first, its own or the plain one below it
    _kind._betterproto                      # noqa: B018 - in the app that is always its own

_numbers = itertools.count(7_000_000_000_000_000_000)      # TikTok's numbers are this long


def badge(scene: str, level: str = "") -> people.BadgeStruct:
    return people.BadgeStruct(scene_type=data.BadgeSceneType[scene], privilege_log_extra=people.PrivilegeLogExtra(level=level) if level else None)


def drawn(scene: str, side: str = "LEFT", words: str = "", pattern: str = "", sign: str = "", color: str = "", style: int = 14) -> people.BadgeStruct:
    """A badge the way TikTok really sends it for the chat (read in a LIVE on 26 Dec 2026): sign, words, colour and side."""
    return people.BadgeStruct(scene_type=data.BadgeSceneType[scene], display_type=data.BadgeDisplayType(4), position=data.Position[side], display=True, combine=people.CombineBadgeStruct(
        icon=base.ImageModel(url_list=[sign]) if sign else None, str=words, text=people.BadgeText(default_pattern=pattern) if pattern else None,
        background=people.CombineBadgeBackground(background_color_code=color), public_screen_show_style=style))


def person(name: str, nickname: str = "", admin: bool = False, badges=(), fan_level: int = 0, avatar: str = "", follows: bool = False) -> people.User:
    return people.User(display_id=name, nickname=nickname or name.title(), user_attr=UserAttr(is_admin=True) if admin else None, badge_list=list(badges),
                       fans_club_info=people.FansClubInfo(fans_level=fan_level) if fan_level else None,
                       follow_info=people.FollowInfo(follow_status=1) if follows else None,
                       avatar_thumb=base.ImageModel(url_list=[avatar]) if avatar else None)


def _packed(method: str, content) -> BaseProtoMessage:
    return BaseProtoMessage(method=method, payload=bytes(content), msg_id=content.common.msg_id)


def _common(text: str = "", number: int = 0) -> CommonMessageData:
    return CommonMessageData(msg_id=number or next(_numbers), display_text=common.Text(key=text) if text else None)


def chat(who, text: str, identity: data.UserIdentity | None = None, number: int = 0):
    return _packed("WebcastChatMessage", message.WebcastChatMessage(common=_common(number=number), user=who, content=text, user_identity=identity or data.UserIdentity()))


def gift(who, name: str = "Rose", count: int = 1, end: bool = True, group: int = 0, coins: int = 1, combo: bool = True, to=None, number: int = 0):
    return _packed("WebcastGiftMessage", message.WebcastGiftMessage(
        common=_common(number=number), user=who, to_user=to, gift_id=len(name), repeat_count=count, repeat_end=int(end), group_id=group,
        gift=Gift(name=name, type=1 if combo else 2, diamond_count=coins), user_identity=data.UserIdentity()))


def like(who, count: int, total: int):
    return _packed("WebcastLikeMessage", message.WebcastLikeMessage(common=_common(), user=who, count=count, total=total))


def join(who):
    return _packed("WebcastMemberMessage", message.WebcastMemberMessage(common=_common(), user=who))


def follow(who, text: str = "pm_main_follow_message_viewer_2"):
    return _packed("WebcastSocialMessage", message.WebcastSocialMessage(common=_common(text), user=who))


def share(who):
    return _packed("WebcastSocialMessage", message.WebcastSocialMessage(common=_common("pm_mt_guidance_share"), user=who))


def viewers(total: int):
    return _packed("WebcastRoomUserSeqMessage", message.WebcastRoomUserSeqMessage(common=_common(), total=total))


def control(action: str):
    return _packed("WebcastControlMessage", message.WebcastControlMessage(common=_common(), action=im.ControlAction[action]))


class FakeTikTok:
    """One streamer's room. ``first`` are the messages every new connection is greeted with, as TikTok does. ``signed`` counts the connections, ``service``
    those the signing service was asked for."""

    def __init__(self, monkeypatch, page: bool = False):
        self.room, self.live, self.first = 7_300_000_000_000_000_001, True, []
        self.error = None                    # raised where a connection is signed
        self.think = 0.0                     # seconds until the web answers
        self.gifts = {"gifts": []}
        self.asked, self.signed, self.service, self.names = 0, 0, 0, []
        self.sockets = []
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, daemon=True)
        self.thread.start()
        self.server = self._do(self._open())
        self.port = self.server.sockets[0].getsockname()[1]
        stage = self

        async def room_id(_route, unique_id):
            stage.asked += 1
            stage.names.append(unique_id)
            await asyncio.sleep(stage.think)
            if not stage.live:
                raise UserOfflineError("offline")
            return str(stage.room)

        async def is_live(_route, room_id=None, unique_id=None):
            return stage.live

        async def signed(_route, platform, **_more):
            stage.service += 1
            if stage.error:
                raise stage.error
            stage.signed += 1
            return ProtoMessageFetchResult(cursor="1", push_server=f"ws://127.0.0.1:{stage.port}/", route_params={"room": "1"}, is_first=True, messages=list(stage.first))

        async def gift_list(_route, room_id=None):
            if isinstance(stage.gifts, Exception):
                raise stage.gifts
            return stage.gifts
        for route, answer in ((FetchRoomIdLiveHTMLRoute, room_id), (FetchIsLiveRoute, is_live), (FetchSignedWebSocketRoute, signed), (FetchGifListRoute, gift_list)):
            assert "__call__" in vars(route), "the library asks in another way now"
            monkeypatch.setattr(route, "__call__", answer)
        if page:
            self.show_the_page(monkeypatch)

    def show_the_page(self, monkeypatch) -> None:
        """From now on this computer has the program that opens TikTok's page. With ``error`` no page comes, or with ``closed_page``."""
        from tiknova import livepage
        self.closed_page = False
        monkeypatch.setattr(livepage, "possible", lambda: True)
        monkeypatch.setattr(livepage, "WANTED", True)
        monkeypatch.setattr(livepage, "BACK", 0.05)
        monkeypatch.setattr(livepage, "Helper", type("Shown", (Shown,), {"stage": self}))

    def _do(self, coroutine):
        return asyncio.run_coroutine_threadsafe(coroutine, self.loop).result(10)

    async def _open(self):
        async def connected(socket):
            self.sockets.append(socket)
            try:
                async for _frame in socket:           # what the library says about itself: that it is there, every few seconds
                    pass
            except ConnectionClosed:
                pass
            finally:
                self.sockets.remove(socket)
        return await serve(connected, "127.0.0.1", 0)

    def says(self, *messages) -> None:
        """Send messages to everybody who is connected."""
        frame = im.WebcastPushFrame(payload_type="msg", payload_encoding="pb", payload=bytes(ProtoMessageFetchResult(messages=list(messages))))

        async def send():
            for socket in list(self.sockets):
                await socket.send(bytes(frame))
        self._do(send())

    def drops(self, code: int = 1011) -> None:
        """The connection breaks."""
        async def close():
            for socket in list(self.sockets):
                await socket.close(code)
        self._do(close())

    def close(self) -> None:
        async def end():
            self.server.close()
            await self.server.wait_closed()
        try:
            self._do(end())
        finally:
            self.loop.call_soon_threadsafe(self.loop.stop)
            self.thread.join(5)


class Shown:
    """livepage.Helper without a process: it says what the script says in the page, and is a socket of the stage as long as the page has one."""
    stage: FakeTikTok
    latest = None
    ready, engine = True, "made up"

    def __init__(self, _origin, hear, gone):
        self._hear, self._gone, self.closed, self.over = hear, gone, False, threading.Event()
        self.socket = None

    def start(self) -> None:
        type(self).latest = self

    def says(self, *lines) -> None:
        for line in lines:
            try:
                self._hear(line, self)
            except RuntimeError:              # the listener's loop is closed
                pass

    def go(self, address: str) -> None:
        self._leave()
        if self.stage.error or self.stage.closed_page:
            return self._gone("not-loaded", self)
        self.stage.signed += 1
        greeting = ProtoMessageFetchResult(cursor="1", messages=list(self.stage.first))
        self.socket = Shown.Socket(self)
        self.stage.sockets.append(self.socket)
        self.says("new", "place /@" + address.partition("/@")[2], f"open 1 {self.stage.room} webcast-ws.tiktok.com",
                  f"first {self.stage.room} " + base64.b64encode(bytes(greeting)).decode())

    def ping(self) -> bool:
        return True

    def _leave(self) -> None:
        if self.socket in self.stage.sockets:
            self.stage.sockets.remove(self.socket)

    def close(self) -> None:
        self.closed = True
        self._leave()
        self.over.set()

    kill = close

    class Socket:
        def __init__(self, page: "Shown"):
            self.page = page

        async def send(self, frame: bytes) -> None:
            self.page.says("data 1 " + base64.b64encode(frame).decode())

        async def close(self, code: int) -> None:
            self.page._leave()
            self.page.says(f"shut 1 {code}")


def until(condition, seconds: float = 8.0):
    """Wait for something that happens in another thread."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        found = condition()
        if found:
            return found
        time.sleep(0.01)
    return condition()
