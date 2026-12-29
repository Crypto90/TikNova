"""TikTok's own page as the place the messages come from (tiknova/livepage.py) and the script that listens in it (static/js/live_ear.js).

Nothing here reaches TikTok. The page itself is played by lines, the program that opens it by tests/made_up_reader.py, and the pages for a real browser
come from tests/made_up_live.py on this computer. The library behind it is the real one."""
import asyncio
import base64
import os
import random
import shutil
import subprocess
import sys
import threading
import time
import types
from pathlib import Path

import pytest
from fake_tiktok import chat, control, gift, like, person, until
from made_up_live import BEAT, CASES, IN, LUNA, OUTCOME, ROOM, STRANGER, MadeUpLive, answer, frame, of, says
from TikTokLive import TikTokLiveClient
from TikTokLive.client.ws.ws_client import WebcastWSClient
from TikTokLive.events import CommentEvent, ConnectEvent, GiftEvent, LikeEvent, LiveEndEvent
from TikTokLive.proto import ProtoMessageFetchResult

from tiknova import livepage, tiktok
from tiknova.core import app, cfg_set
from tiknova.livepage import Page

ROOT = Path(__file__).resolve().parent.parent
POSSIBLE, WANTED = livepage.possible, livepage.wanted
PLACE, OPEN = "place /@nova/live", f"open 1 {ROOM} webcast-ws.tiktok.com"


def data(what: bytes, number: int = 1) -> str:
    return f"data {number} " + base64.b64encode(what).decode()


HI = data(says("hi"))


@pytest.fixture(autouse=True)
def here(monkeypatch):
    """A computer that has the program, and nothing of one test in the next."""
    monkeypatch.setattr(livepage, "possible", lambda: True)
    monkeypatch.setattr(livepage, "wanted", lambda: True)
    livepage.forget()
    yield
    livepage.forget()
    assert until(lambda: not [one for one in threading.enumerate() if one.name.startswith("tiknova-livepage")], 5), "a thread is left behind"


@pytest.fixture()
def clock(monkeypatch):
    now = types.SimpleNamespace(plus=0.0)
    monkeypatch.setattr(livepage, "time", types.SimpleNamespace(monotonic=lambda: time.monotonic() + now.plus, thread_time=lambda: now.plus))
    return now


@pytest.fixture()
def played(monkeypatch):
    """The program without a process: ``played.says`` are the lines for every "go", ``played.then`` those of one connection after the other."""
    stage = types.SimpleNamespace(says=["new", PLACE, OPEN, HI], then=[], made=[], went=[], answers=True)

    class Played:
        latest = None
        ready, engine = True, "made up"

        def __init__(self, origin, hear, gone):
            self.origin, self.hear, self.gone, self.closed, self.killed = origin, hear, gone, False, False
            stage.made.append(self)

        def start(self):
            pass

        def go(self, address):
            stage.went.append(address)
            self.say(*(stage.then.pop(0) if stage.then else stage.says))

        def say(self, *lines):
            for line in lines:
                self.hear(line, self)

        def ping(self):
            return stage.answers

        def close(self):
            self.closed = True

        def kill(self):
            self.closed = self.killed = True

        def dies(self, why="crashed"):
            self.closed = True
            self.gone(why, self)
    monkeypatch.setattr(livepage, "Helper", Played)
    return stage


@pytest.fixture()
def quick(monkeypatch):
    for name, value in {"START": .3, "AGAIN": .15, "BACK": .1}.items():
        monkeypatch.setattr(livepage, name, value)


async def heard(page, seconds: float = .05, lines=()) -> tuple[list, str]:
    """What the library gets out of one connection, and why it ended ("" while it stands)."""
    got, socket = [], page.socket()

    async def read():
        async for one in socket.connect(ProtoMessageFetchResult(is_first=True)):
            got.append(one)
    task = asyncio.ensure_future(read())
    for line in lines:
        page.hear(line)
    await asyncio.sleep(seconds)
    if task.done():
        assert isinstance(task.exception(), ConnectionError)
        assert str(task.exception()) == "TikTok's page: " + page.why
    await socket.disconnect()
    await asyncio.wait([task])
    texts = [CommentEvent().parse(message.payload).comment for one in got[1:] for message in one.messages if message.method == "WebcastChatMessage"]
    assert got[0].is_first and not any(one.is_first for one in got[1:])
    return texts, page.why


# ── The bounds of the plan ───────────────────────────────────────────────────


def test_the_times_and_bounds_that_were_agreed_on():
    assert (livepage.START, livepage.AGAIN, livepage.BACK, livepage.RESTS) == (40, 25, 10, (600, 1800, 3600))
    assert (livepage.STEADY, livepage.DROPS, livepage.HOUR, livepage.DEAD, livepage.PATIENCE, livepage.END) == (60, 3, 3600, 100, 3, 2)
    assert (livepage.LINE, livepage.FRAME, livepage.WAITING, livepage.WAITING_BYTES) == (1_500_000, 1024 * 1024, 2000, 32_000_000)
    assert (livepage.RATE, livepage.RATE_SECONDS, livepage.MESSAGES, livepage.READING, livepage.READING_SECONDS, livepage.UNREADABLE, livepage.STRANGERS) == (2000, 10, 2000, 10, 60, 20, 20)
    assert livepage.BETWEEN == tiktok.LINKS and livepage.ORIGIN == "https://www.tiktok.com"
    assert livepage.LINE > livepage.FRAME * 4 / 3 + 100                 # the largest message the script passes on fits into a line


def test_it_is_not_there_on_linux_and_can_be_switched_off(monkeypatch, tmp_path):
    monkeypatch.setattr(livepage, "possible", POSSIBLE)
    monkeypatch.setattr(livepage, "wanted", WANTED)
    for system, there in (("linux", False), ("darwin", True)):
        monkeypatch.setattr(sys, "platform", system)
        assert livepage.there() is there and livepage.possible() is there
    monkeypatch.setattr(sys, "platform", "win32")
    copied = []
    monkeypatch.setattr(livepage.gamewindow, "installed", lambda name: copied.append(name) or "C:\\games\\" + name.replace(" ", "") + ".exe")
    monkeypatch.setattr(livepage.paths, "resource", lambda *parts: str(tmp_path.joinpath(*parts)))
    assert livepage.there() is False
    (tmp_path / "libs" / livepage.gamewindow.FOLDER).mkdir(parents=True)
    (tmp_path / "libs" / livepage.gamewindow.FOLDER / "TikNovaReader.exe").write_bytes(b"MZ")
    assert livepage.there() is True and not copied, "to look whether it is there puts nothing on the computer"
    assert livepage.possible() is False, "on Windows it is not offered before the real check has found nothing wrong with it"
    with app.app_context():
        cfg_set("tiktok", {"own_page": True})
        assert livepage.wanted() and not livepage.here(), "whoever has switched it on elsewhere and brings the settings along gets the usual way"
        cfg_set("tiktok", {})
    monkeypatch.setattr(livepage, "OFFERED", ("darwin", "win32"))
    assert livepage.possible() is True
    monkeypatch.setattr(livepage, "wanted", lambda: False)
    monkeypatch.setattr(livepage, "possible", lambda: pytest.fail("nobody wants it, so nobody asks for it"))
    assert livepage.here() is False
    monkeypatch.setattr(livepage, "wanted", WANTED)
    command = livepage._command("https://www.tiktok.com")
    assert command[0].endswith("TikNovaReader.exe") and command[1].endswith("webview-TikNovaReader") and command[2:] == ["https://www.tiktok.com"]
    monkeypatch.setattr(sys, "platform", "darwin")
    assert livepage._command("https://www.tiktok.com")[-2:] == ["--live-page", "https://www.tiktok.com"]
    monkeypatch.setattr(livepage, "possible", lambda: True)
    page = Page("nova", asyncio.new_event_loop())
    assert page.due(ROOM) is livepage.WANTED
    with app.app_context():
        cfg_set("tiktok", {"own_page": not livepage.WANTED})
    assert page.due(ROOM) is not livepage.WANTED
    page.loop.close()


def test_the_script_is_whole_and_says_its_lines_the_way_of_this_system(monkeypatch):
    for system, call in (("win32", "chrome.webview.postMessage(t)"), ("darwin", "webkit.messageHandlers.tn.postMessage(t)")):
        monkeypatch.setattr(sys, "platform", system)
        text = livepage.script()
        assert text.startswith("(/* Runs in TikTok's public LIVE page") and call in text and text.endswith("});") and text.isascii()


# ── Messages ─────────────────────────────────────────────────────────────────


def play(page_does, name: str = "nova", origin: str = livepage.ORIGIN):
    """Run ``page_does(page)`` in a loop of its own and see to it that nothing is left over."""
    async def main():
        page = Page(name, asyncio.get_running_loop(), origin)
        try:
            return await page_does(page)
        finally:
            page.close()
            page.close()
            assert page.helper is None and page._asking is None and page._later is None
    return asyncio.run(main())


def test_the_first_message_connects_and_every_message_arrives_in_order(played):
    async def does(page):
        assert page.due(ROOM) and await page.begin(ROOM)
        assert page.why == "" and played.went == ["https://www.tiktok.com/@nova/live"]
        return await heard(page, lines=[data(says("two", zipped=True)), data(BEAT), data(IN), f"first {ROOM} " + base64.b64encode(answer(*of(ROOM, chat(LUNA, "three")), first=True)).decode(), data(says("four"))])
    assert play(does) == (["hi", "two", "three", "four"], "")


@pytest.mark.parametrize("lines, why", [
    ([], "no-socket"), ([PLACE], "no-socket"), ([PLACE, "here 0 12 0 0 3"], "worker"), ([PLACE, "here 0 12 1 1 3"], "captcha"), ([PLACE, "here 0 12 0 1 0"], "dialog"),
    ([PLACE, OPEN], "silent"), ([PLACE, OPEN, data(BEAT), data(IN), data(BEAT)], "silent"), ([PLACE, OPEN, "here 0 5 0 1 0"], "dialog"), ([PLACE, OPEN, "shut 1 1006"], "shut"),
    ([PLACE, f"open 1 {STRANGER} webcast-ws.tiktok.com", HI], "no-socket"),
    ([PLACE, f"open 1 {ROOM} evil-tiktok.com", f"open 2 {ROOM} webcast.tiktok.com.evil.net", f"open 3 {ROOM} tiktok.com", f"open 4 {ROOM}", "open 5", data(says("no"), 1), data(says("no"), 2), data(says("no"), 3), data(says("no"), 4)], "no-socket"),
    ([PLACE, OPEN, data(says("no", STRANGER))], "silent"), ([PLACE, OPEN, data(says("no"), 2)], "silent"), ([PLACE, OPEN, data(frame(body=b"")), data(frame(body=b"\0" * 5000)), f"first {ROOM} " + base64.b64encode(b'{"status_code":4003110,"status_msg":"no"}').decode()], "silent"),
    ([PLACE, f"first {STRANGER} " + base64.b64encode(answer()).decode(), "first - AAAA"], "no-socket"),
    ([OPEN, HI], "no-socket"),                                          # what the page before this one still said
    (["place /@other/live", OPEN, HI], "no-socket"), ([PLACE, "place /@other/live", OPEN, HI], "left"), ([PLACE, "place /login", OPEN, HI], "left"),
])
def test_what_does_not_connect_and_what_the_log_says_then(played, quick, lines, why):
    async def does(page):
        played.says = lines
        assert not await page.begin(ROOM)
        assert page.helper is None and played.made[0].closed and not page.due(ROOM)
        return page.why
    assert play(does) == why


@pytest.mark.parametrize("path, stays", [("/@nova/live", True), ("/@Nova/live", True), ("/%40nova/live", True), ("/de-DE/@nova/live", True), ("/en/@nova/live/", True), ("/@nova/live/event", True), ("/zh-Hant-TW/@nova/live", True),
                                         ("/@nova", False), ("/@nova2/live", False), ("/@nova/lively", False), ("/live", False), ("/login/@nova/live", False), ("", False)])
def test_where_the_page_may_be(played, path, stays):
    async def does(page):
        assert await page.begin(ROOM)
        return await heard(page, lines=["place " + path, data(says("two"))])
    assert play(does) == ((["hi", "two"], "") if stays else (["hi"], "left"))


def test_a_name_with_a_dot_is_no_pattern(played):
    async def does(page):
        played.says = ["place /@no.va_1/live", OPEN, HI]
        assert await page.begin(ROOM) and played.went == ["https://www.tiktok.com/@no.va_1/live"]
        return await heard(page, lines=["place /@noxva_1/live"])
    assert play(does, "no.va_1") == (["hi"], "left")


def test_only_messages_of_this_live_come_through_whatever_socket_they_took(played):
    """The page keeps its socket when it goes on to somebody else."""
    async def does(page):
        assert await page.begin(ROOM)
        mixed = frame(*of(ROOM, chat(LUNA, "ours")), *of(STRANGER, chat(LUNA, "theirs"), gift(LUNA, "Lion", coins=29999)), chat(LUNA, "nobody's"))
        assert await heard(page, lines=[data(mixed)] * 30 + [data(says("theirs", STRANGER))] * 17 + [data(says("ours again"))]) == (["hi"] + ["ours", "nobody's"] * 30 + ["ours again"], "")
        assert page.seen["strangers"] == 77
        assert await page.begin(ROOM)
        assert await heard(page, lines=[data(says("theirs", STRANGER))] * 20 + [data(says("too late"))]) == (["hi"], "left")
        return page.until
    assert play(does) == 0


def test_messages_between_streamers_may_carry_the_other_number(played):
    from fake_tiktok import _packed
    from TikTokLiveProto.v3.webcast.model import message
    battle = _packed("WebcastLinkMicBattle", message.WebcastLinkMicBattle(common=livepage_common(STRANGER)))

    async def does(page):
        assert await page.begin(ROOM)
        page.hear(data(frame(*[battle] * 40)))
        await asyncio.sleep(.02)
        return page.why, page.line.qsize(), page.seen["strangers"]
    assert play(does) == ("", 2, 0)


def livepage_common(room: int):
    from TikTokLiveProto.v3.webcast.shared.message import CommonMessageData
    return CommonMessageData(msg_id=5, room_id=room)


def test_the_number_of_the_live_is_found_in_every_kind_of_message():
    from fake_tiktok import follow, join, share, viewers
    kinds = [chat(LUNA, "x"), gift(LUNA), like(LUNA, 1, 1), join(LUNA), follow(LUNA), share(LUNA), viewers(3), control("STREAM_PAUSED")]
    assert [livepage.room_of(one) for one in kinds] == [0] * len(kinds) and [livepage.room_of(one) for one in of(STRANGER, *kinds)] == [STRANGER] * len(kinds)
    made = random.Random(3)
    for _ in range(500):
        assert isinstance(livepage.room_of(types.SimpleNamespace(payload=made.randbytes(made.randrange(40)))), int)


# ── What is not trusted ──────────────────────────────────────────────────────


@pytest.mark.parametrize("lines, texts, why", [
    (["", " ", "data", "data 1", "data 1 !!!", "open", "open 9", "first", "shut", "shut x", "here", "here x y z", "here " + "9" * 5000, "place", "big", "big x", "what is this", data(b"\xff\xff\xffno"), HI], ["hi"], "left"),
    ([" ", "data 1 ", "data 1 AAA", "data 1 AAAA AAAA", "open 1", "here -1 0 0", "what", OPEN, HI], ["hi", "hi"], ""),
    ([data(b"\xff\xff\xffno")] * 19 + [HI] + [data(b"\xff\xff\xffno")] * 19 + [HI], ["hi"] * 3, ""),
    ([data(b"\xff\xff\xffno")] * 20 + [HI], ["hi"], "unreadable"),
    ([data(frame(body=b"\0" * 200_000_000, zipped=True)), data(says("cut", zipped=True)[:-9]), HI], ["hi", "hi"], ""),
    ([data(frame(body=b"\0" * 1_048_600)), "data 1 " + "A" * 1_400_000, "data 1 " + "A" * 1_600_000, HI], ["hi", "hi"], ""),
    ([data(frame(*of(ROOM, chat(LUNA, "x")) * 2001, zipped=True)), HI], ["hi", "hi"], ""),
    (["shut 1 1006", "open 2 " + OPEN[7:], data(says("again"), 2), data(says("the old one"), 1)], ["hi", "again"], ""),
    (["new", PLACE, f"open 1 {STRANGER} webcast-ws.tiktok.com", HI], ["hi"], ""),        # the page loaded itself again and counts from one again
    (["open 2 " + OPEN[7:], "new", PLACE, OPEN, data(says("of before"), 2), HI], ["hi", "hi"], ""),
    (["shut 1 1006", "open 3 " + OPEN[7:], data(says("one"), 3), "open 2 " + OPEN[7:], data(says("two"), 3), data(says("late"), 2), "shut 2 1006", data(says("three"), 3)], ["hi", "one", "two", "late", "three"], ""),      # the socket made first may open last
    ([f"open 3 {OPEN[7:]}", f"open 2 {STRANGER} webcast-ws.tiktok.com", data(says("one"), 3), HI], ["hi", "one", "hi"], ""),
    ([f"open {n} {OPEN[7:]}" for n in range(2, 300)] + [data(says("the last"), 299), data(says("fits"), 100)], ["hi", "fits"], ""),
])
def test_junk_is_left_out_and_never_breaks_anything(played, lines, texts, why):
    async def does(page):
        assert await page.begin(ROOM)
        return await heard(page, .15, lines)
    assert play(does) == (texts, why)


def test_a_bomb_is_never_unpacked_whole():
    import tracemalloc
    bomb = frame(body=b"\0" * 100_000_000, zipped=True)
    tracemalloc.start()
    try:
        with pytest.raises(livepage.Unreadable):
            livepage._answer(base64.b64encode(bomb).decode(), True)
        assert tracemalloc.get_traced_memory()[1] < 8_000_000
    finally:
        tracemalloc.stop()


def test_what_the_program_before_still_says_does_not_count(played):
    async def does(page):
        assert await page.begin(ROOM)
        old = played.made[0]
        page.close()
        assert await page.begin(ROOM)
        old.say("place /live", data(says("too late")))                    # on its way when it was closed
        old.gone("crashed", old)
        assert await heard(page) == (["hi"], "") and page.helper is played.made[1]
        assert await page.begin(ROOM)
        played.made[1].gone("not-loaded", played.made[1])                 # it runs on, but there is no page
        assert await heard(page) == (["hi"], "not-loaded") and page.helper is played.made[1]
    play(does)


def test_too_much_at_once_ends_the_connection_and_the_program(played):
    async def does(page):
        assert await page.begin(ROOM)
        played.made[0].say(*[HI] * 3000)
        texts, why = await heard(page, .2)
        assert len(texts) <= livepage.WAITING + 1 and played.made[0].killed and page.helper is None
        assert await page.begin(ROOM) and len(played.made) == 2           # the next one is a new program
        return why
    assert play(does) == "too-much"


def test_what_waits_for_a_loop_that_is_held_up_has_an_end(played):
    """Counted where it comes in, in the thread of the program: nothing piles up behind the loop."""
    async def does(page):
        assert await page.begin(ROOM)
        await asyncio.sleep(0)
        put, helper = [], played.made[0]
        real, page.loop = page.loop, types.SimpleNamespace(call_soon_threadsafe=lambda *what: put.append(what))
        for _ in range(60):
            helper.say("what is this " + "A" * 1_000_000)
        assert len(put) == 32 and helper.killed and page._bytes <= livepage.WAITING_BYTES      # 31 lines and the end
        page.loop = real
        for what in put:
            what[0](*what[1:])
        assert page.why == "too-much" and page._bytes == page._waiting == 0
    play(does)


def test_packed_messages_that_pile_up_unread_have_an_end(played):
    large = data(frame(*of(ROOM, chat(LUNA, "x" * 1_000_000)), zipped=True))
    assert len(large) < 5000

    async def does(page):
        assert await page.begin(ROOM)
        for _ in range(100):
            page.hear(large)
        await asyncio.sleep(.5)
        assert page.line.qsize() < 40
        return page.why
    assert play(does) == "too-much"


def test_rubbish_that_takes_long_to_read_ends_it_and_good_messages_do_not(played, monkeypatch, clock):
    """Zeros by the hundred thousand are read without an error, and take many seconds."""
    def slow(code, framed):
        clock.plus += .9 if code == "good" else 3
        if code == "bad":
            raise ValueError
        return ProtoMessageFetchResult(messages=of(ROOM, chat(LUNA, "x")) if code == "good" else []), 0

    async def does(page):
        assert await page.begin(ROOM)
        monkeypatch.setattr(livepage, "_answer", slow)
        for line in ["data 1 good"] * 50 + ["data 1 bad"] * 3:
            page.hear(line)
        await asyncio.sleep(.02)
        assert page.why == ""
        clock.plus += 61
        page.hear("data 1 bad"); page.hear("data 1 bad"); page.hear("data 1 bad")
        await asyncio.sleep(.02)
        assert page.why == ""
        page.hear("data 1 nothing")
        await asyncio.sleep(.02)
        return page.why
    assert play(does) == "too-heavy"


# ── Times and rests ──────────────────────────────────────────────────────────


def test_the_page_has_forty_seconds_at_first_and_twenty_five_after_a_drop(played, monkeypatch):
    waited, real = [], asyncio.wait_for

    async def short(what, seconds):
        waited.append(seconds)
        return await real(what, .02)
    monkeypatch.setattr(livepage.asyncio, "wait_for", short)

    async def does(page):
        assert await page.begin(ROOM) and await heard(page, lines=["place /live"]) == (["hi"], "left")
        assert await page.begin(ROOM)
        await heard(page)
        played.says = []
        assert not await page.begin(ROOM) and not await page.begin(ROOM) and not await page.begin(STRANGER)
    play(does)
    assert waited == [40, 25, 25, 40, 40]


def test_a_failure_rests_ten_then_thirty_then_sixty_minutes_and_a_new_live_starts_anew(played, quick, clock):
    async def does(page):
        played.says = []
        for minutes in (10, 30, 60, 60):
            assert page.due(ROOM) and not await page.begin(ROOM)
            clock.plus += minutes * 60 - 5
            assert not page.due(ROOM)
            clock.plus += 5
        assert not await page.begin(ROOM) and not page.due(ROOM)
        page.soon(300)
        clock.plus += 299
        assert not page.due(ROOM)
        page.soon(3000)                                                   # never later than it was
        clock.plus += 1
        assert page.due(ROOM) and not await page.begin(ROOM) and not page.due(ROOM)
        assert page.due(ROOM + 1) and not await page.begin(ROOM + 1)
        clock.plus += 600
        assert page.due(ROOM + 1)
    play(does)


def test_two_short_connections_in_a_row_or_three_drops_in_an_hour_and_the_page_rests(played, clock):
    async def once(page, held, ends=("place /live",)):
        assert page.due(ROOM) and await page.begin(ROOM)
        clock.plus += held
        await heard(page, .01, ends)
        return page.due(ROOM)

    async def does(page):
        assert [await once(page, 59), await once(page, 59)] == [True, False]
        clock.plus += 600
        assert [await once(page, 59), await once(page, 61), await once(page, 59)] == [True, True, False]      # the third within the hour
        clock.plus += 1800
        assert [await once(page, 61), await once(page, 3600), await once(page, 3600), await once(page, 59), await once(page, 61)] == [True, True, True, True, False]
        clock.plus += 3600
        assert [await once(page, 1, ()) for _ in range(5)] == [True] * 5      # we ended these ourselves
        assert len(played.made) == 1                                      # a drop keeps the program
    play(does)


def test_a_silent_connection_is_given_up_by_the_listener_and_counts_once(played, clock):
    async def does(page):
        assert await page.begin(ROOM)
        socket = page.socket()
        page.rest("silent")
        await socket.disconnect()
        assert page.why == "silent" and page.failures == 1 and not page.due(ROOM)
        clock.plus += 600
        assert page.due(ROOM)
    play(does)


def test_a_socket_that_closes_has_ten_seconds_to_come_back(played, quick):
    async def does(page):
        assert await page.begin(ROOM)
        assert await heard(page, .3, ["shut 1 1006"]) == (["hi"], "shut")
        assert await page.begin(ROOM)
        page.hear("shut 1 1006")
        await asyncio.sleep(.05)
        assert await heard(page, .3, ["open 2 " + OPEN[7:], data(says("back"), 2), "shut 9 1000"]) == (["hi", "back"], "")
        assert await page.begin(ROOM)
        assert await heard(page, .3, ["open 2 " + OPEN[7:], "shut 1 1006"]) == (["hi"], "")
        assert await page.begin(ROOM)                                     # loaded itself again in between: the second socket is gone, too
        return await heard(page, .3, ["open 2 " + OPEN[7:], "new", PLACE, OPEN, "shut 1 1006"])
    assert play(does) == (["hi"], "shut")


@pytest.mark.parametrize("lines, left", [((), ()), ((f"open 1 {STRANGER} webcast-ws.tiktok.com",), ()), (("here 0 0 1 1 0",), ()), ((OPEN, HI), ("hi",)), ((f"open 1 {STRANGER} webcast-ws.tiktok.com", OPEN[:5] + "2" + OPEN[6:], data(says("again"), 2)), ("again",))])
def test_a_page_that_loads_itself_again_has_ten_seconds_for_a_socket_as_well(played, quick, lines, left):
    """It does not say that the one it had is gone: before, only four minutes of silence showed it."""
    async def does(page):
        assert await page.begin(ROOM)
        return await heard(page, .3, ["new", PLACE, *lines])
    assert play(does) == (["hi", *left], "" if left else "shut")


def test_what_the_script_had_to_leave_out_is_counted_and_said_once(played, caplog):
    async def does(page):
        assert await page.begin(ROOM)
        assert await heard(page, lines=["lost 1", "lost 1", "big 1100000", HI]) == (["hi", "hi"], "")
        assert page.about()["lost"] == 2 and page.about()["large"] == 1
    with caplog.at_level("INFO"):
        play(does)
    assert [one.getMessage() for one in caplog.records if "left out" in one.getMessage()] == ["TikTok's page: a message was left out, it could not be read in time", "TikTok's page: a message was left out, it is too large"]


def test_first_messages_over_http_and_no_socket_behind_them(played, quick):
    before = f"first {ROOM} " + base64.b64encode(answer(*of(ROOM, chat(LUNA, "from before")))).decode()

    async def does(page):
        played.says = [PLACE, before]
        assert await page.begin(ROOM)
        assert await heard(page, .3) == (["from before"], "no-socket")
        assert await page.begin(ROOM)
        assert await heard(page, .3, [OPEN]) == (["from before"], "")
        assert await page.begin(ROOM)                                     # a page that never gets a socket and goes on asking
        line = page.line
        for _ in range(8):
            page.hear(before)
            await asyncio.sleep(.05)
        assert page.why == "" and line.qsize() == 9
    play(does)


def test_a_program_that_hangs_and_a_script_that_says_nothing_are_noticed(played, monkeypatch, quick):
    monkeypatch.setattr(livepage, "PING", .02)
    monkeypatch.setattr(livepage, "DEAD", .2)

    async def does(page):
        assert await page.begin(ROOM)
        for _ in range(8):                                                # it says that it is there: this goes on for as long as it likes
            page.hear("here 0 0 0 0 0")
            await asyncio.sleep(.05)
        assert page.why == ""
        assert await heard(page, .5) == (["hi"], "crashed") and played.made[0].killed
        assert await page.begin(ROOM)
        played.answers = False
        assert await heard(page, .1) == (["hi"], "crashed") and played.made[1].killed
    play(does)


# ── With the library in front of it, as tiktok.py uses it ────────────────────


def through(page, room: int = ROOM):
    """A client of the library whose connection is the page: section 3 of the plan."""
    client, noted = TikTokLiveClient(unique_id="nova"), types.SimpleNamespace(connected=0, texts=[], coins=[], likes=0, ended=0, service=0)

    async def number(*_how):
        return str(room)

    async def live(*_how, **_more):
        return True

    async def signed(*_how, **_more):
        if page.due(client.room_id):
            if await page.begin(client.room_id):
                client._ws = page.socket()
                return ProtoMessageFetchResult(is_first=True)
        page.close()
        noted.service += 1
        raise ConnectionError("the service")
    client.web.fetch_room_id_from_html, client.web.fetch_is_live, client.web.fetch_signed_websocket = number, live, signed

    def took(field, value):
        setattr(noted, field, getattr(noted, field) + value)
    client.add_listener(ConnectEvent, lambda _event: took("connected", 1))
    client.add_listener(CommentEvent, lambda event: noted.texts.append(event.comment))
    client.add_listener(GiftEvent, lambda event: noted.coins.append(event.gift.diamond_count))
    client.add_listener(LikeEvent, lambda event: took("likes", event.count))
    client.add_listener(LiveEndEvent, lambda _event: took("ended", 1))
    return client, noted


def test_the_library_reads_from_the_page_as_from_its_own_connection(played):
    async def does(page):
        client, noted = through(page)
        task = await client.start()
        assert isinstance(client._ws, WebcastWSClient) and client.connected
        page.hear(data(frame(*of(ROOM, chat(person("max"), "hello"), gift(LUNA, "Lion", coins=29999, combo=False), like(LUNA, 5, 5)), zipped=True)))
        await asyncio.sleep(.05)
        assert (noted.connected, noted.texts, noted.coins, noted.likes, noted.service) == (1, ["hi", "hello"], [29999], 5, 0)
        await client._ws.send(b"never sent")
        page.hear("place /@somebody/live")
        with pytest.raises(ConnectionError, match="TikTok's page: left"):
            await task
        await client.disconnect()
        old = client._ws

        client, noted = through(page)                                     # and the next connection, while the old one says goodbye late
        task = await client.start()
        await asyncio.sleep(.02)
        old.over = False
        await old.disconnect()
        page.hear(data(says("still here")))
        await asyncio.sleep(.02)
        assert noted.texts == ["hi", "still here"] and client.connected and page.open
        page.hear(data(frame(*of(ROOM, control("STREAM_ENDED"), chat(LUNA, "the last word")))))
        await asyncio.wait_for(task, 2)
        assert noted.ended == 1 and noted.texts[-1] == "the last word" and not page.open and page.due(ROOM)

        client, noted = through(page)                                     # stopped before the reading began
        task = await client.start()
        await asyncio.wait_for(client.disconnect(), 2)
        assert task.done() and not page.open and len(played.made) == 1
        await client.web.close()
    play(does)


# ── The program itself ───────────────────────────────────────────────────────


@pytest.fixture()
def program(monkeypatch, tmp_path):
    """The real ``Helper`` with tests/made_up_reader.py. ``heard()`` is what the program was told, ``says`` what it says at every "go"."""
    kind = types.SimpleNamespace(how="good", started=[])
    monkeypatch.setattr(livepage, "_command", lambda origin: [sys.executable, "-S", str(ROOT / "tests" / "made_up_reader.py"), kind.how, str(tmp_path), origin])

    def start(command, **options):
        if kind.how == "refused":
            raise PermissionError("a virus scanner has something against it")
        assert options["env"] and (sys.platform != "win32" or options["creationflags"])
        kind.started.append(subprocess.Popen(command, **options))
        return kind.started[-1]
    monkeypatch.setattr(livepage, "subprocess", types.SimpleNamespace(Popen=start, PIPE=subprocess.PIPE, DEVNULL=subprocess.DEVNULL, TimeoutExpired=subprocess.TimeoutExpired))

    def says_(*lines, at=""):
        (tmp_path / f"says{at}.txt").write_text("\n".join(lines), encoding="utf-8")
    kind.says = says_
    kind.heard = lambda: (tmp_path / "heard.txt").read_text(encoding="utf-8").splitlines() if (tmp_path / "heard.txt").exists() else []
    says_(*("note " + line for line in (PLACE, OPEN, HI, data(says("number {n}")))))
    yield kind
    livepage.forget()
    for one in kind.started:
        one.wait(5)                                                       # nothing is left behind


def running(kind) -> int:
    return sum(one.poll() is None for one in kind.started)


def test_one_program_serves_one_connection_after_the_other(program):
    async def does(page):
        for n in range(3):
            assert await page.begin(ROOM), page.why
            assert await heard(page, .1) == (["hi", "number {n}"], "")
        assert page.about()["engine"] == "MadeUp 1.0" and page.helper.pid == program.started[0].pid
        helper = page.helper
        page.close()
        assert await page.begin(ROOM) and running(program) == 1 and page.helper is not helper      # after "close" another one, and the first is gone before
    play(does)
    assert until(lambda: running(program) == 0, 4)
    lines = [line.split(" ")[0] for line in program.heard()]
    assert lines == ["start", "script", "go", "go", "go", "close", "start", "script", "go", "close"] and program.heard()[1:3] == ["script whole", "go https://www.tiktok.com/@nova/live"]


@pytest.mark.parametrize("how, why, seconds", [("gone", "not-started", 3.9), ("failed", "not-started", 3.9), ("refused", "not-started", 2), ("silent", "not-started", 6), ("unloaded", "not-loaded", 3.9), ("deaf", "no-socket", 6)])
def test_a_program_that_brings_nothing(program, monkeypatch, how, why, seconds):
    monkeypatch.setattr(livepage, "START", 4)
    program.how = how

    async def does(page):
        began = time.monotonic()
        assert not await page.begin(ROOM) and page.why == why and page.helper is None
        assert time.monotonic() - began < seconds
    play(does)
    assert until(lambda: running(program) == 0, 6)


def test_a_program_that_dies_ends_the_connection_and_the_next_one_starts_another(program):
    async def does(page):
        for how in ("leave", "crash", "mute"):
            program.how = how if how != "leave" else "good"
            assert await page.begin(ROOM)
            if how == "leave":
                page.helper.say("leave")
            began = time.monotonic()
            assert await heard(page, 3.5 if how == "mute" else 1) == (["hi", "number {n}"], "crashed"), how
            assert page.helper is None and time.monotonic() - began < 5
            page.until = page.brief = 0
    play(does)
    assert len(program.started) == 3 and running(program) == 0


@pytest.mark.parametrize("how", ["flood", "noisy", "long"])
def test_a_program_that_floods_costs_nothing_but_its_own_end(program, monkeypatch, how, caplog):
    program.how = how

    async def does(page):
        came = await page.begin(ROOM)
        if how == "flood":                                                 # it may be over before the first message was looked at
            texts, why = await heard(page, 1.5) if came else ([], page.why)
            assert why == "too-much" and len(texts) < livepage.WAITING + 5 and page.helper is None
        else:
            assert await heard(page, 1.5) == (["hi", "number {n}"], "")
        assert page._waiting == page._bytes == 0
    with caplog.at_level("INFO", "tiknova"):
        play(does)
    assert until(lambda: running(program) == 0, 6)
    assert len(caplog.records) < livepage.MOST_NOTES + 20


def test_nobody_waits_for_a_program_that_does_not_end(program):
    program.how = "stubborn"

    async def does(page):
        assert await page.begin(ROOM)
        began = time.monotonic()
        page.close()
        assert time.monotonic() - began < .1
        program.how = "good"
        assert await page.begin(ROOM), page.why                             # begins when the one before has been ended
        assert 1.5 < time.monotonic() - began < 8 and running(program) == 1
        program.how = "stubborn"
    play(does)
    assert until(lambda: running(program) == 0, 4)


def test_the_app_ends_and_waits_for_its_program_two_seconds_at_the_most(program):
    async def does(how):
        program.how = how
        page = Page("nova", asyncio.get_running_loop())
        assert await page.begin(ROOM)
        began = time.monotonic()
        livepage.shut_down()
        assert running(program) == 0
        return time.monotonic() - began
    assert asyncio.run(does("good")) < 2 and 1.5 < asyncio.run(does("stubborn")) < 4
    livepage.shut_down()
    livepage.forget()
    livepage.shut_down()


def test_two_names_within_a_second_and_a_stop_in_the_middle(program):
    """A new name makes a new listener at once: both would use the same folder of the browser."""
    async def one(name, stop):
        page = Page(name, asyncio.get_running_loop())
        program.says("note " + PLACE.replace("nova", name))                  # it opens and nothing comes
        task = asyncio.ensure_future(page.begin(ROOM))
        await asyncio.sleep(stop)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert page.helper is None and not page.open
    most = []
    watching = threading.Event()

    def watch():
        while not watching.wait(.005):
            most.append(running(program))
    watcher = threading.Thread(target=watch)
    watcher.start()
    try:
        for n, stop in enumerate((0, .01, .05, .2, .5, 0, 0, .02)):
            asyncio.run(one(f"name{n}", stop))                               # its loop is closed at once, whatever the program still says
        program.says(*("note " + line for line in (PLACE, OPEN, HI)))

        async def last():
            page = Page("nova", asyncio.get_running_loop())
            assert await page.begin(ROOM), page.why
            assert await heard(page) == (["hi"], "")
            page.close()
        asyncio.run(last())
        assert until(lambda: running(program) == 0, 4)
    finally:
        watching.set()
        watcher.join()
    assert max(most) == 1


def test_a_loop_that_was_closed_ends_the_program_quietly(program, caplog):
    program.how = "chatty"

    async def does():
        assert await Page("nova", asyncio.get_running_loop()).begin(ROOM)
    with caplog.at_level("ERROR"):
        asyncio.run(does())
        assert until(lambda: running(program) == 0, 4)
    assert not caplog.records


# ── The script ───────────────────────────────────────────────────────────────


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_script_says_everything_whole_and_in_order():
    result = subprocess.run(["node", str(ROOT / "tests" / "live_ear_check.mjs")], capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert result.returncode == 0, result.stdout[-6000:] + result.stderr[-3000:]


in_a_browser = pytest.mark.skipif(os.environ.get("TIKNOVA_BROWSER_TESTS") != "required", reason="opens a browser; set TIKNOVA_BROWSER_TESTS=required")


@in_a_browser
def test_the_script_in_a_real_browser():
    result = subprocess.run(["node", str(ROOT / "tests" / "live_ear_check.mjs"), "browser", sys.executable], capture_output=True, text=True, encoding="utf-8", timeout=580)
    assert result.returncode == 0, result.stdout[-6000:] + result.stderr[-3000:]


@in_a_browser
def test_the_page_the_script_and_the_core_together(monkeypatch):
    """Every page of tests/made_up_live.py as it comes out behind ``Page``, with a real browser in the place of the program of Windows or macOS."""
    monkeypatch.setattr(livepage, "_command", lambda origin: ["node", str(ROOT / "tests" / "live_ear_check.mjs"), "reader", origin])
    monkeypatch.setitem(livepage.SAY, sys.platform, "function (t) { window.tn(t); }")
    for name, value in {"START": 12, "AGAIN": 7, "BACK": 2}.items():
        monkeypatch.setattr(livepage, name, value)
    wrong = {}

    async def does(live, name, connects, why, texts):
        page = Page(name, asyncio.get_running_loop(), live.origin)
        came = await page.begin(ROOM)
        chat_, ended = [], page.why
        if came:
            line, end = page.line, time.monotonic() + 6
            while time.monotonic() < end and (len(chat_) < len(texts) or not ended and why):      # in the end what has come too much would show
                try:
                    one = await asyncio.wait_for(line.get(), .3)
                except asyncio.TimeoutError:
                    continue
                if one is None:
                    ended = page.why
                    break
                chat_ += [CommentEvent().parse(message.payload).comment for message in one[0].messages if message.method == "WebcastChatMessage"]
            if not why:
                await asyncio.sleep(.3)
                ended = page.why
        if (came, ended, chat_) != (connects, why, texts) and (came, ended, why == ended) != (False, why, bool(why)):      # it may be over in the moment it began
            wrong[name] = came, ended, chat_[:20], page.about()
        page.close()
        assert await asyncio.to_thread(until, lambda: not [one for one in threading.enumerate() if one.name.startswith("tiknova-livepage")], 8)
    with MadeUpLive() as live:
        assert set(OUTCOME) <= set(CASES)
        for name, how in OUTCOME.items():
            asyncio.run(does(live, name, *how))
        asked = dict(live.asked)
    assert not wrong
    assert [one for one in asked if one == "said" or one.startswith(("/pull", "/sound", "/picture"))] == [] and live.loads["elsewhere"] == 1
