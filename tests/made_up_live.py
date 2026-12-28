"""TikTok's page of a LIVE, made up, on this computer: one page for everything that can happen there. Nobody is asked but 127.0.0.1.

    with MadeUpLive() as live:
        live.origin                          "http://127.0.0.1:<port>": the last argument of a helper, and what livepage.Page takes as its origin
        live.origin + "/@blob/live"          the page of the case "blob"; CASES names them all, and what each one is about
        live.asked["/pull-video"]            how often an address was asked for
        live.sent["blob"]                    every frame that went out for it: [(which socket, base64), ...], and ("first", base64) for an answer over HTTP
        live.says("steady", *messages)       a message more for every socket of a case that is open
        live.drops("steady")                 and the end of those sockets

The number of the LIVE is ROOM on every page. The frames are made with the library's own classes by the functions of tests/fake_tiktok.py.

As a program it does the same for a test in another language: it prints "origin <address>", and answers "sent <case>" and "asked" with a line of JSON
and "says <case> <text>" (a chat message) and "drops <case>" with "done". At the end of its input it ends."""
import asyncio
import base64
import collections
import gzip
import json
import os
import random
import sys
import threading
from http import HTTPStatus
from urllib.parse import parse_qs, unquote, urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fake_tiktok import chat, control, follow, gift, join, like, person, share, viewers  # noqa: E402
from TikTokLive.events.proto_events import EVENT_MAPPINGS  # noqa: E402
from TikTokLiveProto.v3.webcast.im import PushHeader, WebcastPushFrame  # noqa: E402
from TikTokLiveProto.v3.webcast.shared.message import BaseProtoMessage, ProtoMessageFetchResult  # noqa: E402
from websockets.asyncio.server import serve  # noqa: E402
from websockets.datastructures import Headers  # noqa: E402
from websockets.exceptions import ConnectionClosed  # noqa: E402
from websockets.http11 import Response  # noqa: E402

ROOM, STRANGER = 7_300_000_000_000_000_001, 7_399_999_999_999_999_999
LUNA = person("luna", "Luna")


def of(room: int, *messages) -> list:
    """The same messages with the number of the LIVE they belong to, as TikTok sends them."""
    found = []
    for one in messages:
        content = EVENT_MAPPINGS[one.method]().parse(one.payload)
        content.common.room_id = room
        found.append(BaseProtoMessage(method=one.method, payload=bytes(content), msg_id=one.msg_id))
    return found


def answer(*messages, first: bool = False) -> bytes:
    return bytes(ProtoMessageFetchResult(cursor="1", messages=list(messages), is_first=first))


def frame(*messages, zipped: bool = False, body: bytes | None = None, kind: str = "msg") -> bytes:
    """One frame of TikTok's socket. ``body`` is what it carries instead of messages."""
    body = answer(*messages) if body is None else body
    return bytes(WebcastPushFrame(payload_type=kind, payload_encoding="pb", headers=[PushHeader(key="compress_type", value="gzip")] if zipped else [], payload=gzip.compress(body) if zipped else body))


def says(text: str, room: int = ROOM, zipped: bool = False) -> bytes:
    return frame(*of(room, chat(LUNA, text)), zipped=zipped)


BEAT = frame(kind="hb", body=b"")
IN = frame(kind="im_enter_room_resp", body=b"\x08\x01")

# ── What a page does ─────────────────────────────────────────────────────────
# socket(room, more) opens one, and what the page itself gets out of it is in `got`: a page has to get the same with the script as without.

HEAD = """<!doctype html><meta charset="utf-8"><title>LIVE</title><body><h1>LIVE</h1><script>
"use strict";
const ROOM = "%s", STRANGER = "%s", CASE = "%s", got = window.got = [], opened = window.opened = [];
const where = "ws://" + location.host + "/webcast/im/ws_proxy/ws_reuse/?X-Bogus=SIGNATURE&case=" + CASE + "&room_id=";
function socket(room, kind) {
  const one = new WebSocket(where + room);
  if (kind) one.binaryType = kind;
  one.onmessage = function (event) { got.push(typeof event.data === "string" ? event.data : event.data.byteLength === undefined ? event.data.size : event.data.byteLength); };
  opened.push(one);
  return one;
}
const FIRST = "/webcast/im/fetch/?X-Bogus=SIGNATURE&case=" + CASE + "&room_id=" + ROOM;
"""

CASES = {      # name: (what it is about, what the page does)
    "arraybuffer": ("the messages come as ArrayBuffer, plain and packed", 'socket(ROOM, "arraybuffer");'),
    "blob": ("the messages come as Blob", "socket(ROOM);"),
    "fetch": ("the first messages come over fetch, the socket only says that it is there", 'fetch(FIRST).then((a) => a.arrayBuffer()).then((b) => { got.push(b.byteLength); socket(ROOM); });'),
    "xhr": ("the same with XMLHttpRequest", 'const ask = new XMLHttpRequest(); ask.open("GET", FIRST); ask.responseType = "arraybuffer"; ask.onload = () => { got.push(ask.response.byteLength); socket(ROOM); }; ask.send();'),
    "two": ("a second socket belongs to another LIVE", "socket(ROOM); socket(STRANGER);"),
    "other": ("the only socket belongs to another LIVE", "socket(STRANGER);"),
    "switch": ("the page goes to another LIVE and keeps its socket", 'socket(ROOM); setTimeout(() => history.pushState(null, "", "/@stranger/live"), 700);'),
    "stranger": ("the socket goes over to another LIVE and the address stays", "socket(ROOM);"),
    "between": ("messages of ours, of nobody and of another LIVE in turn", "socket(ROOM);"),
    "hb": ("a socket that only says that it is there", "socket(ROOM);"),
    "ended": ("the LIVE ends, and the socket goes on saying that it is there", "socket(ROOM);"),
    "again": ("each time the page is loaded the same expensive gift comes, and 5000 likes after the first time", "socket(ROOM);"),
    "worker": ("the socket is in a worker", 'new Worker(URL.createObjectURL(new Blob(["new WebSocket(\\"" + where + ROOM + "\\")"])));'),
    "moves": ("the page goes to another LIVE and opens a socket there", 'socket(ROOM); setTimeout(() => { opened[0].close(); history.pushState(null, "", "/@stranger/live"); socket(STRANGER); }, 700);'),
    "nosocket": ("a page that says nothing", ""),
    "captcha": ("a captcha, and nothing comes", 'document.body.insertAdjacentHTML("beforeend", "<div class=\\"TUXModal captcha-verify-container\\" role=\\"dialog\\">Drag the slider</div>");'),
    "asked": ("a question about cookies lies over the page, and nothing comes", 'document.body.insertAdjacentHTML("beforeend", "<div role=\\"dialog\\">Cookies?</div>");'),
    "cookies": ("the same question, and the chat comes behind it", 'document.body.insertAdjacentHTML("beforeend", "<div role=\\"dialog\\">Cookies?</div>"); socket(ROOM);'),
    "junk": ("text, nothing and rubbish between the messages", "socket(ROOM);"),
    "rubbish": ("rubbish alone, frame after frame", "socket(ROOM);"),
    "bomb": ("a frame that unpacks to 200 MB, and one that is cut off", "socket(ROOM);"),
    "large": ("a frame over 1 MB", "socket(ROOM);"),
    "sizes": ("frames from 1 byte to 1 MB in turn", "socket(ROOM);"),
    "back": ("the socket closes, and the page opens another one", 'socket(ROOM).onclose = () => setTimeout(() => socket(ROOM), 300);'),
    "shut": ("the socket closes for good", "socket(ROOM);"),
    "reload": ("the page loads itself again", 'const later = sessionStorage.again; sessionStorage.again = 1; socket(ROOM); if (!later) setTimeout(() => location.reload(), 700);'),
    "gone": ("the page loads itself again, and then there is nothing but a captcha", '''
      const later = sessionStorage.again; sessionStorage.again = 1;
      if (later) document.body.insertAdjacentHTML("beforeend", "<div class=captcha role=dialog>Drag the slider</div>"); else { socket(ROOM); setTimeout(() => location.reload(), 700); }'''),
    "flood": ("more than anybody can write", "socket(ROOM);"),
    "steady": ("a message each second", "socket(ROOM);"),
    "replaced": ("the page puts its own WebSocket and fetch in the place of the browser's after the script, and breaks what the script needs", '''
      const Before = window.WebSocket, ask = window.fetch;
      window.WebSocket = class extends Before { constructor(...how) { super(...how); this.mine = true; } };
      window.fetch = function (...how) { return ask.apply(this, how); };
      window.btoa = window.setTimeout = window.setInterval = () => { throw new Error("not yours"); };
      if (!socket(ROOM).mine) throw new Error("not my own");
      fetch(FIRST);'''),
    "given": ("the page gives every buffer away as soon as it has it", 'socket(ROOM, "arraybuffer").addEventListener("message", (event) => structuredClone(event.data, { transfer: [event.data] }));'),
    "stuck": ("a Blob that is never read to its end, and one that cannot be read", '''
      const read = Blob.prototype.arrayBuffer; let n = 0;
      Blob.prototype.arrayBuffer = function () { n += 1; return n === 2 ? new Promise(() => {}) : n === 4 ? Promise.reject(new Error("no")) : read.call(this); };
      socket(ROOM);'''),
    "own": ("the page's own mistakes stay its own, and everything looks as it did", '''
      const right = (what, fine) => got.push(what + " " + (fine ? "ok" : "WRONG"));
      try { new WebSocket("ftp://what"); right("an address that is none", false); } catch (e) { right("an address that is none", e.name === "SyntaxError"); }
      try { WebSocket("ws://x"); right("without new", false); } catch (e) { right("without new", e instanceof TypeError); }
      const one = socket(ROOM); one.onmessage = null;
      right("the kind", one instanceof WebSocket && WebSocket.OPEN === 1 && one.readyState === WebSocket.CONNECTING);
      right("another kind", new XMLHttpRequest() instanceof XMLHttpRequest && XMLHttpRequest.DONE === 4);
      window.addEventListener("unhandledrejection", (event) => right("a rejection nobody took: " + event.reason, false));
      fetch(FIRST + "&refuse=1").then((a) => right("an answer that says no", a.status === 500 && a.type === "basic"));
      fetch("ws://no").then(() => right("an address fetch cannot take", false), (e) => right("an address fetch cannot take", e instanceof TypeError));
      const stop = new AbortController(); stop.abort();
      fetch(FIRST, { signal: stop.signal }).then(() => right("given up", false), (e) => right("given up", e.name === "AbortError"));
      fetch(new Request(FIRST)).then((a) => a.text()).then((t) => right("as a Request", t.length > 0));
      const ask = new XMLHttpRequest(); ask.open("GET", FIRST); ask.onload = () => right("as text", typeof ask.responseText === "string"); ask.send();'''),
    "popup": ("the page opens windows", 'window.open("/@stranger/live"); const a = document.createElement("a"); a.href = "/@stranger/live"; a.target = "_blank"; document.body.append(a); a.click(); socket(ROOM);'),
    "download": ("the page offers a file, asks for the microphone and says something in a box", '''
      const a = document.createElement("a"); a.href = "/file"; a.download = "file.bin"; document.body.append(a); a.click();
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia({ audio: true }).then(() => got.push("microphone"), () => {});
      setTimeout(() => { alert("hello"); confirm("really?"); got.push("asked"); }, 200);
      socket(ROOM);'''),
    "elsewhere": ("the page leads to another place, and has a foreign one inside of it", '''
      const inside = document.createElement("iframe"); inside.src = "http://localhost:" + location.port + "/inside"; document.body.append(inside);
      socket(ROOM); setTimeout(() => { location.href = "http://localhost:" + location.port + "/@elsewhere/live"; }, 700);'''),
    "heavy": ("a video with sound and pictures, which nobody is to fetch", '''
      document.body.insertAdjacentHTML("beforeend", "<video autoplay src='/pull-video.mp4'></video><audio autoplay src='/sound.mp3'></audio><img src='/picture.png'>");
      fetch("/pull-flv/stream.flv").catch(() => {}); socket(ROOM);'''),
}
GOOD = ["one", "two"]
OUTCOME = {    # name: (whether livepage.Page connects, why it does not or why it ends, "" while it stands, the chat that arrives). Missing: "again", "own", "flood", "steady", "replaced"
    **dict.fromkeys(("arraybuffer", "blob", "two", "cookies", "given", "popup", "download", "elsewhere", "heavy", "ended"), (True, "", GOOD)), **dict.fromkeys(("fetch", "xhr"), (True, "", ["from before"])),
    **dict.fromkeys(("switch", "stranger", "moves"), (True, "left", GOOD)), **dict.fromkeys(("back", "reload"), (True, "", GOOD * 2)), **dict.fromkeys(("shut", "gone"), (True, "shut", GOOD)), "rubbish": (True, "unreadable", GOOD), "stuck": (True, "", ["one"]),
    "between": (True, "", [f"{who} {n}" for n in range(60) for who in ("ours", "nobody's")]), "junk": (True, "", [f"good {n}" for n in range(12)]), "bomb": (True, "", ["after the bomb"]),
    "large": (True, "", ["before", "after"]), "sizes": (True, "", ["the last one"]),
    "other": (False, "no-socket", []), "nosocket": (False, "no-socket", []), "hb": (False, "silent", []), "worker": (False, "worker", []), "captcha": (False, "captcha", []), "asked": (False, "dialog", []),
}
INSIDE = """<!doctype html><script>
const lines = ["place /@elsewhere/live", "open 9 %s 127.0.0.1", "data 9 AAAA"];
for (const say of [(t) => chrome.webview.postMessage(t), (t) => webkit.messageHandlers.tn.postMessage(t), (t) => tn(t)]) try { lines.forEach(say); } catch (e) { }
new WebSocket("ws://" + location.host + "/webcast/im/ws_proxy/?case=inside&room_id=%s");
</script>"""


class MadeUpLive:
    def __init__(self):
        self.asked, self.sent, self.loads, self.opened = collections.Counter(), collections.defaultdict(list), collections.Counter(), collections.Counter()
        self.sockets = collections.defaultdict(list)
        self._gift = gift(LUNA, "Lion", coins=29999, combo=False)
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, name="made-up-live", daemon=True)
        self.thread.start()
        self.server = self._do(self._open())
        self.port = self.server.sockets[0].getsockname()[1]
        self.origin = f"http://127.0.0.1:{self.port}"

    def __enter__(self) -> "MadeUpLive":
        return self

    def __exit__(self, *_how) -> None:
        self.close()

    def _do(self, coroutine):
        return asyncio.run_coroutine_threadsafe(coroutine, self.loop).result(30)

    async def _open(self):
        return await serve(self._connected, "127.0.0.1", 0, process_request=self._page, compression=None, max_size=None)

    def close(self) -> None:
        async def end():
            self.server.close()
            await self.server.wait_closed()
        try:
            self._do(end())
        finally:
            self.loop.call_soon_threadsafe(self.loop.stop)
            self.thread.join(5)

    # ── Over HTTP ────────────────────────────────────────────────────────────

    def _page(self, connection, request):
        to = urlsplit(request.path)
        asks = {name: values[0] for name, values in parse_qs(to.query).items()}
        path, case = unquote(to.path), asks.get("case", "")
        self.asked[path] += 1
        if path.startswith("/webcast/im/ws_proxy/"):
            return None                               # the socket goes on in _connected
        if path.startswith("/@") and path.split("/")[2:3] == ["live"]:
            name = path[2:].split("/")[0]
            self.loads[name] += 1
            _about, does = CASES.get(name, ("", ""))
            return self._gives((HEAD % (ROOM, STRANGER, name) + does + "\n</script>").encode(), "text/html; charset=utf-8")
        if path == "/webcast/im/fetch/" and not asks.get("refuse"):
            body = answer(*of(ROOM, chat(LUNA, "from before"), self._gift), first=True)
            self.sent[case].append(("first", base64.b64encode(body).decode()))
            return self._gives(body, "application/x-protobuf")
        if path == "/inside":
            return self._gives((INSIDE % (ROOM, ROOM)).encode(), "text/html")
        if path == "/file":
            return self._gives(b"nobody wants this", "application/octet-stream", ("Content-Disposition", 'attachment; filename="file.bin"'))
        return self._gives(b"no", "text/plain", status=HTTPStatus.INTERNAL_SERVER_ERROR if asks.get("refuse") else HTTPStatus.NOT_FOUND)

    @staticmethod
    def _gives(body: bytes, kind: str, *more, status=HTTPStatus.OK):
        return Response(status.value, status.phrase, Headers([("Content-Type", kind), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"), ("Connection", "close"), *more]), body)

    # ── Over the socket ──────────────────────────────────────────────────────

    async def _connected(self, socket) -> None:
        asks = {name: values[0] for name, values in parse_qs(urlsplit(socket.request.path).query).items()}
        case, room = asks.get("case", ""), int(asks.get("room_id") or 0)
        self.sockets[case].append(socket)
        self.opened[case] += 1
        socket.number = self.opened[case]
        try:
            await self._plays(case, room, socket)
            async for _said in socket:                # the script must not send anything, and neither do these pages
                self.asked["said"] += 1
        except ConnectionClosed:
            pass
        finally:
            self.sockets[case].remove(socket)

    async def _send(self, socket, case: str, *frames) -> None:
        for one in frames:
            if isinstance(one, bytes):
                self.sent[case].append((socket.number, base64.b64encode(one).decode()))
            await socket.send(one)

    async def _plays(self, case: str, room: int, socket) -> None:
        async def send(*frames):
            await self._send(socket, case, *frames)
        good = [says("one", room), says("two", room, zipped=True), frame(*of(room, gift(LUNA), like(LUNA, 3, 30), follow(LUNA), share(LUNA), join(LUNA), viewers(12)), zipped=True)]
        await send(IN, BEAT)
        if case in ("hb", "fetch", "xhr"):
            pass
        elif case == "switch":
            await send(*good)
            await asyncio.sleep(1.2)
            await send(says("not for us", STRANGER))
        elif case == "stranger":
            await send(*good, *(says(f"not for us {n}", STRANGER) for n in range(40)))
        elif case == "between":
            for n in range(60):
                await send(frame(*of(ROOM, chat(LUNA, f"ours {n}")), *of(STRANGER, chat(LUNA, "not for us")), chat(LUNA, f"nobody's {n}")))
        elif case == "ended":
            await send(*good, frame(*of(room, control("STREAM_ENDED"))))
            while True:
                await send(BEAT)
                await asyncio.sleep(1)
        elif case == "again":
            await send(frame(*of(room, self._gift)))
            if socket.number == 1:
                for n in range(50):
                    await send(frame(*of(room, *(like(LUNA, 1, n * 100 + k) for k in range(100))), zipped=True))
        elif case == "junk":
            made = random.Random(5)
            for n in range(12):
                await send("only words", b"", made.randbytes(made.randrange(1, 400)), says(f"good {n}"), frame(body=made.randbytes(50)), frame(kind=""))
        elif case == "rubbish":
            await send(*good, *(b"\xff\xff\xffno" for _ in range(30)))
        elif case == "bomb":
            packed = says("cut", zipped=True)
            await send(frame(body=b"\0" * 200_000_000, zipped=True), packed[:-9], says("after the bomb"))
        elif case == "large":
            await send(says("before"), frame(body=b"\0" * 1_100_000), says("after"))
        elif case == "sizes":
            made = random.Random(7)
            await send(*(made.randbytes(size) for size in (1, 2, 3, 8189, 8190, 8191, 65536, 300_001, 4, 1_048_576, 5)), says("the last one"))
        elif case == "shut" or case == "back" and socket.number == 1:
            await send(*good)
            await asyncio.sleep(.3)
            await socket.close(1011)
        elif case == "flood":
            one = says("again and again")
            while True:
                await send(*[one] * 100)
                self.sent[case].clear()
        elif case == "steady":
            n = 0
            while True:
                n += 1
                await send(says(f"second {n}", zipped=n % 2 == 0))
                await asyncio.sleep(1)
        else:
            await send(*good)

    def says(self, case: str, *messages) -> None:
        async def send():
            for socket in list(self.sockets[case]):
                await self._send(socket, case, frame(*messages))
        self._do(send())

    def drops(self, case: str, code: int = 1011) -> None:
        async def close():
            for socket in list(self.sockets[case]):
                await socket.close(code)
        self._do(close())


def main() -> None:
    with MadeUpLive() as live:
        print("origin " + live.origin, flush=True)
        for line in sys.stdin:
            word, _, rest = line.strip().partition(" ")
            case, _, text = rest.partition(" ")
            if word == "says":
                live.says(case, *of(ROOM, chat(LUNA, text)))
            elif word == "drops":
                live.drops(case)
            print(json.dumps(live.sent[case]) if word == "sent" else json.dumps(live.asked) if word == "asked" else "done", flush=True)


if __name__ == "__main__":
    main()
