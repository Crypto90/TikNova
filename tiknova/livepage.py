"""TikTok's own page of the LIVE as the place the messages come from.

A small program opens https://www.tiktok.com/@name/live where nobody sees it, the way any visitor would, and a script (static/js/live_ear.js)
says once more what the page hears. Nobody signs in there, nothing is pressed and nothing is sent. tiknova/tiktok.py puts what comes here in the
place of the library's own connection; brings the page nothing, the library connects as it did before.

``Page`` decides, in the loop of the listener. ``Helper`` leads the program over two pipes, one line each time, plain ASCII:

    Windows   TikNovaReader.exe <folder of the browser> <origin>       windows/LivePage.cs, made by scripts/build_game_windows.py; not offered yet, see ``OFFERED``
    macOS     <the app> --live-page <origin>                           tiknova/livepage_mac.py
    Linux     not here yet: the library listens there

  it is told: script <base64>     the whole text for every page of the main frame before the page's own scripts, once and before anything else
              go <address>        load this page; said when it is "ready", and again for every new connection. Always inside of <origin>
              ping <number>
              close               and the end of the input means that the app is gone: then it ends within five seconds
  it says:    ready <engine>      the engine runs and the script is in place
              note <line>         a line of the script, from the main frame and from <origin> alone, printable ASCII only
              page on             the page has been loaded
              page failed <code>  it has not, and there is no page now
              pong <number>
              log <text> | fault <text>       for the log, without names. "log processes <numbers>": those of the engine that are no children of it
              failed <why>        it cannot go on and ends: "crashed", or why the engine does not come up, in a few words

What the script says is written at the top of static/js/live_ear.js. The script comes over the pipe, so no helper has to look for a file; how it
gets a line out of the page is another call on every system, see ``SAY``. Whatever a page says is not trusted: the bounds are the constants below.
"""
import asyncio
import base64
import functools
import os
import queue
import re
import subprocess
import sys
import threading
import time
import zlib
from collections import deque
from urllib.parse import quote, unquote, urlsplit

from . import gamewindow, paths, window as desktop
from .core import app, cfg_get, logger

WANTED = False                     # the switch "own_page" on the card "TikTok connection", as long as nobody has touched it: this is the one place that says so
OFFERED = ("darwin",)              # not on Windows yet: on 29 Dec 2026 the check there found a window of the engine that counts as visible, and a stream program could offer it
NAME = paths.APP_NAME + " Reader"
ORIGIN = "https://www.tiktok.com"
SAY = {                            # how the script hands a line to the program
    "win32": "function (t) { window.chrome.webview.postMessage(t); }",
    "darwin": "function (t) { window.webkit.messageHandlers.tn.postMessage(t); }",
}

START, AGAIN = 40, 25              # so many seconds the page has for its first message, and after a drop, when the engine is there already
BACK = 10                          # the page connects again by itself after its socket has closed; after this it is a drop
RESTS = (600, 1800, 3600)          # after a failure the page is left alone for so long; a new LIVE starts at the first one
STEADY, HOUR = 60, 3600            # a connection that broke before this was a short one: two in a row and the page rests, as it does …
DROPS = 3                          # … after so many drops within an hour
PING, PATIENCE = 10, 3             # so often it is asked whether it still answers, and so many times without an answer it hangs
DEAD = 100                         # the script says "here" every half minute; the page of one that has not for so long is dead
END = 2                            # so long the program has to end by itself
MOST_NOTES = 600                   # lines for the log from one program: a fault that repeats must not push everything else out of there

LINE, FRAME = 1_500_000, 1_048_576                        # characters of one line; bytes of one message, as it came and unpacked
WAITING, WAITING_BYTES = 2000, 32_000_000                 # what may wait for a loop that is held up
RATE, RATE_SECONDS = 2000, 10
MESSAGES = 2000                                           # in one answer
READING, READING_SECONDS = 10, 60                         # so long may be spent on what turned out unreadable or empty, within a minute
UNREADABLE = STRANGERS = 20                               # so many in a row: this is not what we take it for; this is somebody else's LIVE
SOCKETS = 100
BETWEEN = ("Link", "Battle", "Cohost")                    # as tiktok.LINKS: messages about streamers who are connected may carry the number of the other one's LIVE


def there() -> bool:
    """Whether there is a program for it here. Only looks: it is put in place when the page is opened (``_command``)."""
    return sys.platform == "darwin" or sys.platform == "win32" and os.path.isfile(os.path.join(paths.resource("libs", gamewindow.FOLDER), gamewindow.program(NAME) + ".exe"))


def possible() -> bool:
    """Whether TikNova offers it on this system: only where tests/real_livepage.py has found nothing wrong with the program."""
    return sys.platform in OFFERED and there()


def wanted() -> bool:
    with app.app_context():
        return bool(cfg_get("tiktok", {"own_page": WANTED})["own_page"])


def here() -> bool:
    """Whether the page is asked at all on this computer."""
    return wanted() and possible()                # in this order: whoever does not want it is not asked for anything


def script() -> str:
    """What runs in the page before the page's own scripts."""
    with open(paths.resource("static", "js", "live_ear.js"), encoding="utf-8") as handle:
        return f"({handle.read().strip()})({SAY.get(sys.platform, 'function () {}')});"


def _command(origin: str) -> list[str]:
    if sys.platform == "win32":
        path = gamewindow.installed(NAME)
        if not path:
            raise FileNotFoundError(NAME)
        return [path, os.path.join(paths.DATA_DIR, "webview-" + gamewindow.program(NAME)), origin]
    return [*([sys.executable] if paths.IS_FROZEN else [sys.executable, paths.resource("app.py")]), "--live-page", origin]


def _options() -> dict:
    if sys.platform == "win32":
        return {"env": desktop.clean_environment(), "creationflags": 0x4000}      # BELOW_NORMAL_PRIORITY_CLASS: the game comes first
    return {"env": dict(os.environ)}                                              # it is this app once more, as for the controllers


class Helper:
    """The program while it runs. ``hear`` is called in a thread of its own with every line of the script and this object, ``gone`` with why the page
    is over; nothing of either comes after ``close``."""

    latest: "Helper | None" = None
    _turn = threading.Lock()

    def __init__(self, origin: str, hear, gone):
        self.ready, self.engine, self.closed = False, "", False
        self.processes: list[int] = []                # the numbers of all its processes, where they cannot be found as its children (macOS)
        self.over = threading.Event()                 # it has ended, or never began
        self._origin, self._hear, self._gone = origin, hear, gone
        self._address, self._why, self._doomed = "", "", False
        self._pings = self._answered = self._missed = self._notes = 0
        self._lock = threading.Lock()
        self._told: queue.SimpleQueue = queue.SimpleQueue()
        self._process: subprocess.Popen | None = None
        self._guard = threading.Timer(END, self.kill)      # whoever closes it does not wait, and it may hang
        self._guard.daemon = True

    @property
    def pid(self) -> int | None:
        return self._process.pid if self._process else None

    def start(self) -> None:
        """Never waits. The one before has to be gone first: both would use the same folder of the browser."""
        with Helper._turn:
            before, Helper.latest = Helper.latest, self
        threading.Thread(target=self._run, args=(before,), name="tiknova-livepage-hears", daemon=True).start()

    def go(self, address: str) -> None:
        with self._lock:
            self._address, now = address, self.ready
        if now:
            self.say("go " + address)

    def say(self, line: str) -> None:
        """Never waits: a program that hangs does not read either."""
        self._told.put(line)

    def ping(self) -> bool:
        """Said every ``PING`` seconds. False: it does not answer any more. Questions are counted and not seconds, so a computer that was asleep
        does not look like a program that hangs."""
        if self.ready and self._answered == self._pings:
            self._missed, self._pings = 0, self._pings + 1
            self.say(f"ping {self._pings}")
        elif self.ready:
            self._missed += 1
        return self._missed < PATIENCE

    def close(self) -> None:
        """Never waits, and may be said twice. It has ``END`` seconds to end by itself."""
        with self._lock:
            if self.closed:
                return
            self.closed = True
        self.say("close")
        self._guard.start()

    def kill(self) -> None:
        self._doomed = self.closed = True             # it may just be starting
        if self._process:
            try:
                self._process.kill()
            except OSError:                           # it has just ended
                pass

    def _run(self, before: "Helper | None") -> None:
        try:
            if before and not before.over.is_set():
                before.close()
                before.over.wait(END + 2)
            if not self.closed:
                self.say("script " + base64.b64encode(script().encode()).decode())
                self._process = subprocess.Popen(_command(self._origin), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, **_options())
                threading.Thread(target=self._write, name="tiknova-livepage-says", daemon=True).start()
                if self._doomed:
                    self.kill()
                self._listen()
        except RuntimeError:                          # the loop of the listener is closed: nobody hears this any more
            self.kill()
        except OSError as error:                      # the system does not start it, for example because a virus scanner has something against it
            logger.warning("TikTok's page: its program does not start: %s", error)
        finally:
            self._finish()

    def _write(self) -> None:
        pipe = self._process.stdin
        try:
            while (line := self._told.get()) is not None:
                pipe.write(line.encode("ascii", "ignore") + b"\n")
                pipe.flush()
                if line == "close":
                    break
        except OSError:                               # it has just ended
            pass
        finally:
            try:
                pipe.close()
            except OSError:                           # what it did not take is still in there
                pass

    def _lines(self):
        """A line that is too long is left out whole."""
        whole = True
        while piece := self._process.stdout.readline(LINE):
            end = piece.endswith(b"\n")
            if whole and end:
                yield piece.decode("utf-8", "replace").strip()
            whole = end

    def _listen(self) -> None:
        for line in self._lines():
            word, _, rest = line.partition(" ")
            if self.closed:
                continue                              # it is ending, and what it still says must not hold it up
            if word == "note":
                if rest.isascii() and rest.isprintable():
                    self._hear(rest, self)
            elif word == "ready":
                with self._lock:
                    self.ready, self.engine, address = True, rest[:100], self._address
                if address:
                    self.say("go " + address)
            elif word == "page" and rest.startswith("failed"):
                self._note(logger.info, "it was not loaded: " + rest[7:])
                self._gone("not-loaded", self)
            elif word == "pong":
                self._answered = int(rest) if rest.isdecimal() and len(rest) < 10 else 0
            elif word in ("log", "fault"):
                if rest.startswith("processes "):
                    self.processes = [int(number) for number in rest.split()[1:20] if number.isdecimal() and len(number) < 10]
                self._note(logger.warning if word == "fault" else logger.info, rest)
            elif word == "failed":
                if rest != "crashed":
                    self._note(logger.warning, "its program cannot go on: " + rest)
                self._why = "crashed" if rest == "crashed" or self.ready else "not-started"

    def _note(self, log, text: str) -> None:
        self._notes += 1
        if self._notes <= MOST_NOTES:
            log("TikTok's page: %s", text[:600])
        elif self._notes == MOST_NOTES + 1:
            logger.warning("TikTok's page: its program writes too much into the log, the rest is left out")

    def _finish(self) -> None:
        self._told.put(None)
        self._guard.cancel()
        if self._process:
            try:
                self._process.wait(END)
            except subprocess.TimeoutExpired:         # it shut its mouth but goes on
                self._process.kill()
                self._process.wait()
            self._process.stdout.close()
        self.over.set()
        if not self.closed:
            self.closed = True
            try:
                self._gone(self._why or ("crashed" if self.ready else "not-started"), self)
            except RuntimeError:
                pass


def shut_down() -> None:
    """The app ends: its program has to be gone before that, or an update could not take its place."""
    helper = Helper.latest
    if helper:
        helper.close()
        if not helper.over.wait(END + 1):
            helper.kill()
            helper.over.wait(1)


def forget() -> None:
    """For the tests: nothing of the one before runs on."""
    helper, Helper.latest = Helper.latest, None
    if helper:
        helper.kill()
        helper.over.wait(END + 2)


class Page:
    """TikTok's page of one account, for one listener. Everything here belongs into the listener's loop, except ``hear`` and ``gone``.

        if page.due(room) and await page.begin(room):
            client._ws = page.socket()                # and the library reads from it as from its own connection
        else:
            page.why                                  # one of: not-started not-loaded no-socket worker silent captcha dialog left shut crashed unreadable too-much too-heavy

    A message that belongs to another LIVE never gets past here: the page keeps its connection when it goes on to somebody else."""

    def __init__(self, username: str, loop: asyncio.AbstractEventLoop, origin: str = ORIGIN):
        self.username, self.loop, self.origin = username, loop, origin
        there = urlsplit(origin).hostname or ""
        self._hosts = there, "." + there.removeprefix("www.")
        self._place = re.compile(r"(/[a-z]{2,3}([-_][a-z0-9]{2,8})*)?/@" + re.escape(username.lower()) + r"/live(/|$)")      # a language may stand in front, and something behind
        self.helper: Helper | None = None
        self.room, self.why, self.open = 0, "", False
        self.line: asyncio.Queue = asyncio.Queue()    # what the library reads: (answer, how large it was), None at the end
        self.until, self.failures, self.brief = 0.0, 0, 0
        self.drops: deque[float] = deque()
        self._again, self._since = False, 0.0         # the page has brought messages of this LIVE before; since when it does now, 0 while it does not
        self._asking = self._later = None             # what is due: the next ping, the end of a page without a socket
        self._lock = threading.Lock()                 # for what the thread of the program counts
        self._came: deque[float] = deque()
        self._waiting = self._bytes = 0
        self._full = False
        self._new()

    def _new(self) -> None:
        self.line, self._alive, self.why = asyncio.Queue(), asyncio.Event(), ""
        self._since, self._there, self._sockets, self._unread, self._quiet = 0.0, False, set(), 0, 0
        self._bad, self._strange, self._spent = 0, 0, deque()
        self.seen = dict.fromkeys(("frames", "bytes", "messages", "sockets", "elsewhere", "strangers", "unreadable", "large", "lost", "hidden", "late", "captcha", "dialog", "workers"), 0)
        with self._lock:
            self._full = False
            self._came.clear()

    def about(self) -> dict:
        """What was seen since ``begin``, in numbers. "elsewhere" are sockets of another LIVE or another place, "strangers" messages of another LIVE."""
        return dict(self.seen, why=self.why, engine=self.helper.engine if self.helper else "")

    # ── What the listener says ───────────────────────────────────────────────

    def due(self, room: int) -> bool:
        """Whether the page is to be asked for this LIVE: it can be, the streamer wants it, and it does not rest. A new LIVE ends every rest."""
        self._is(room)
        return time.monotonic() >= self.until and here()

    def _is(self, room: int) -> None:
        if room != self.room:
            self.room, self.until, self.failures, self.brief, self._again = room, 0.0, 0, 0, False
            self.drops.clear()

    async def begin(self, room: int) -> bool:
        """Open the page and wait for its first message. False: ``why`` says what was missing, and the page rests."""
        self._is(room)
        self._stop()
        self._new()
        self.open = True
        try:
            if self.helper is None or self.helper.closed:
                self.helper = Helper(self.origin, self.hear, self.gone)
                self.helper.start()
            self.helper.go(f"{self.origin}/@{quote(self.username)}/live")
            if self._asking is None:
                self._asking = self.loop.call_later(PING, self._look)
            await asyncio.wait_for(self._alive.wait(), AGAIN if self._again else START)
        except asyncio.TimeoutError:
            self.why = self._missing()
        except BaseException:                         # the listener is stopped
            self.close()
            raise
        if self.why:
            logger.info("TikTok's page brought no message: %s", self._numbers())
            self._rest()
            self.close()
            return False
        logger.info("TikTok's page brings the messages: %s", self._numbers())
        self._again, self._since = True, time.monotonic()
        self._without_socket("no-socket")             # the first ones may have come over HTTP
        return True

    def _numbers(self) -> str:
        return ", ".join(f"{name} {value}" for name, value in self.about().items() if value)

    def _missing(self) -> str:
        if not (self.helper and self.helper.ready):
            return "not-started"
        if self.seen["captcha"]:
            return "captcha"
        if self.seen["sockets"]:
            return "dialog" if self.seen["dialog"] else "silent" if self._sockets else "shut"
        return "worker" if self.seen["workers"] else "dialog" if self.seen["dialog"] else "no-socket"

    def socket(self):
        """What the library reads from, in the place of its own connection."""
        return _socket()(self)

    def left(self, line: asyncio.Queue) -> None:
        """The connection that read from ``line`` is over. The program stays for the next one. One that was over before cannot end the present one."""
        if line is not self.line or not self.open:
            return
        self._leave()
        now = time.monotonic()
        if not self.why or now < self.until:          # we ended it; or the page rests already
            return
        self.brief = self.brief + 1 if now - self._since < STEADY else 0
        self.drops.append(now)
        while now - self.drops[0] > HOUR:
            self.drops.popleft()
        if self.brief >= 2 or len(self.drops) >= DROPS:
            self._rest()

    def _leave(self) -> None:
        self.open = False
        if self._later:
            self._later.cancel()
            self._later = None

    def _stop(self) -> None:
        if self.open:
            self._leave()
            self.line.put_nowait(None)                # whoever still reads from it does not wait for ever

    def close(self) -> None:
        """Nothing of the page runs on. Never waits, and may be said twice; the next ``begin`` starts another program."""
        self._stop()
        if self._asking:
            self._asking.cancel()
            self._asking = None
        helper, self.helper, self._again = self.helper, None, False
        if helper:
            helper.close()

    def rest(self, why: str) -> None:
        """The listener gives the page up, for example because nothing came for minutes: the library is next."""
        self.why = self.why or why
        self._rest()

    def _rest(self) -> None:
        seconds = RESTS[min(self.failures, len(RESTS) - 1)]
        self.until, self.failures, self.brief = time.monotonic() + seconds, self.failures + 1, 0
        self.drops.clear()
        logger.info("TikTok's page is left alone for %d minutes (%s)", seconds // 60, self.why)

    def soon(self, seconds: float) -> None:
        """The other way does not work either: do not rest any longer than this."""
        self.until = min(self.until, time.monotonic() + seconds)

    # ── What the program says, in any thread ─────────────────────────────────

    def hear(self, line: str, by: Helper | None = None) -> None:
        """A line of the script. RuntimeError: the loop is closed."""
        now = time.monotonic()
        if len(line) > LINE:
            return
        with self._lock:                              # counted here: behind a loop that is held up they would pile up without a bound
            if self._full:
                return
            self._came.append(now)
            while now - self._came[0] > RATE_SECONDS:
                self._came.popleft()
            full = self._full = len(self._came) > RATE or self._waiting >= WAITING or self._bytes + len(line) > WAITING_BYTES
            if not full:
                self._waiting += 1
                self._bytes += len(line)
        if not full:
            self.loop.call_soon_threadsafe(self._take, line, by)
            return
        if by:
            by.kill()                                 # at once: the loop may be held up for long
        self.gone("too-much", by)

    def gone(self, why: str, by: Helper | None = None) -> None:
        """The page is over, and with it the program if that is closed. RuntimeError: the loop is closed."""
        self.loop.call_soon_threadsafe(self._over, why, by)

    # ── The same in the loop ─────────────────────────────────────────────────

    def _over(self, why: str, by: Helper | None) -> None:
        if by is not None and by is not self.helper:
            return                                    # the one before
        if by is not None and by.closed:
            self.helper = None
        self._end(why)

    def _end(self, why: str) -> None:
        """The page ends this connection, not we."""
        if self.open and not self.why:
            self.why = why
            self._alive.set()
            self.line.put_nowait(None)

    def _give_up(self, why: str) -> None:
        """Like ``_end``, and its program is not to be trusted with the next one."""
        self._end(why)
        helper, self.helper = self.helper, None
        if helper:
            helper.kill()

    def _look(self) -> None:
        self._asking = self.loop.call_later(PING, self._look)
        if self.helper and not self.helper.ping():
            logger.warning("TikTok's page: its program does not answer any more")
            self._give_up("crashed")
        elif self.open and self._since:
            self._quiet += 1                          # looks and not seconds, as for the pings
            if self._quiet * PING >= DEAD:
                logger.warning("TikTok's page: its script says nothing any more")
                self._give_up("crashed")

    def _take(self, line: str, by: Helper | None) -> None:
        with self._lock:
            self._waiting -= 1
            self._bytes -= len(line)
        if not self.open or self.why or (by is not None and by is not self.helper):
            return
        word, _, rest = line.partition(" ")
        if word == "new":                             # the page has loaded itself again, or another one has come: what was open before is gone without a word
            if self._sockets:
                self._sockets.clear()
                self._without_socket("shut")
        elif word == "place":
            if self._place.match(unquote(rest).lower()):
                self._there = True
            elif self._there:
                self._end("left")
        elif word == "here":
            self._quiet = 0
            self.seen.update((name, int(value)) for name, value in zip(("hidden", "late", "captcha", "dialog", "workers"), rest.split(" ")) if value.isdecimal() and len(value) < 12)
        elif not self._there:                         # still the page from before this ``begin``
            return
        elif word == "data":
            number, _, code = rest.partition(" ")
            if number in self._sockets:
                self._frame(code, True)
        elif word == "first":
            room, _, code = rest.partition(" ")
            if room == str(self.room):
                self._frame(code, False)
        elif word == "open":
            self._opened(*(rest.split(" ") + ["", ""])[:3])
        elif word == "shut":
            number = rest.partition(" ")[0]
            if number in self._sockets:
                self._sockets.discard(number)
                self._without_socket("shut")
        elif word in ("big", "lost"):
            kind = "large" if word == "big" else "lost"
            self.seen[kind] += 1
            if self.seen[kind] == 1:
                logger.info("TikTok's page: a message was left out, it %s", "is too large" if word == "big" else "could not be read in time")

    def _without_socket(self, why: str) -> None:
        """The page has a moment to open one. It may also go on asking over HTTP, then every answer is another moment."""
        if self._later:
            self._later.cancel()
            self._later = None
        if self._since and not self._sockets:
            self._later = self.loop.call_later(BACK, self._end, why)

    def _opened(self, number: str, room: str, host: str) -> None:
        if not number.isdecimal() or len(number) > 9:
            return
        there = host.rpartition(":")[0] or host
        if room != str(self.room) or not (there == self._hosts[0] or there.endswith(self._hosts[1])) or len(self._sockets) >= SOCKETS:
            self.seen["elsewhere"] += 1
            return
        self.seen["sockets"] += 1
        self._sockets.add(number)
        self._without_socket("")

    def _frame(self, code: str, framed: bool) -> None:
        self.seen["frames"] += 1
        self.seen["bytes"] += len(code) * 3 // 4
        answer, size, wrong, began = None, 0, None, time.thread_time()
        try:
            answer, size = _answer(code, framed)
        except Exception as error:  # noqa: BLE001 - whatever a page makes up
            wrong = error
        took = time.thread_time() - began             # of this thread alone: on a computer that is busy with a game nothing else counts
        if took > .001 and (wrong or took > 1 or not (answer and answer.messages)):      # no message of TikTok's takes a second here, but what brings none can
            now = time.monotonic()
            self._spent.append((now, took))
            while now - self._spent[0][0] > READING_SECONDS:
                self._spent.popleft()
            if sum(seconds for _, seconds in self._spent) > READING:
                return self._give_up("too-heavy")
        if wrong:
            self._bad += 1
            self.seen["unreadable"] += 1
            if self.seen["unreadable"] == 1:
                logger.info("TikTok's page: a message cannot be read (%s)", wrong if isinstance(wrong, Unreadable) else wrong.__class__.__name__)
            return self._give_up("unreadable") if self._bad >= UNREADABLE else None
        self._bad = 0
        if answer is None:                            # only that the connection stands
            return
        came = len(answer.messages)
        answer.messages = [message for message in answer.messages if self._ours(message)]
        if self._strange >= STRANGERS:
            return self._end("left")
        if came and not answer.messages:
            return
        if self._unread + size > WAITING_BYTES:
            return self._give_up("too-much")
        answer.is_first = False                       # the library makes its one ConnectEvent out of what tiktok.py gives it
        self.seen["messages"] += len(answer.messages)
        self._unread += size
        self.line.put_nowait((answer, size))
        self._alive.set()
        if not framed:
            self._without_socket("no-socket")

    def _ours(self, message) -> bool:
        """Whether a message belongs to this LIVE, or says nothing about it."""
        if any(word in message.method for word in BETWEEN):
            return True
        room = room_of(message)
        if room == self.room:
            self._strange = 0
        elif room:
            self._strange += 1
            self.seen["strangers"] += 1
        return room in (0, self.room)

    def read(self, line: asyncio.Queue, size: int) -> None:
        if line is self.line:
            self._unread -= size


# ── The messages ─────────────────────────────────────────────────────────────


class Unreadable(ValueError):
    """What the page passed on is not a message of TikTok's, or more than there may be."""


class Over(ConnectionError):
    """The page has ended the connection, not we."""


def _unpacked(data: bytes) -> bytes:
    """gzip, but never more than ``FRAME`` of it: some hundred bytes can stand for gigabytes, whatever length they claim."""
    tool = zlib.decompressobj(31)
    plain = tool.decompress(data, FRAME + 1)
    if len(plain) > FRAME or not tool.eof:
        raise Unreadable("too large, or cut off")
    return plain


def _answer(code: str, framed: bool):
    """What the script passed on, as the library knows it, and how large it is: (ProtoMessageFetchResult, bytes), or (None, 0) for a frame that
    brings no messages. Raises whatever it likes if this is not one of TikTok's."""
    from TikTokLive.client.ws.ws_utils import extract_webcast_push_frame, extract_webcast_response_message
    from TikTokLive.proto import ProtoMessageFetchResult
    if len(code) > FRAME * 4 // 3 + 4:
        raise Unreadable("too large")
    data = base64.b64decode(code, validate=True)
    if not data:
        raise Unreadable("nothing in it")
    if not framed:
        answer, size = ProtoMessageFetchResult().parse(data), len(data)
    else:
        push = extract_webcast_push_frame(data)
        if not push.payload_type:
            raise Unreadable("no frame")
        if push.payload_type != "msg":
            return None, 0
        if any(header.key == "compress_type" and header.value == "gzip" for header in push.headers or []):
            push.payload, push.headers = _unpacked(push.payload), []
        answer, size = extract_webcast_response_message(push), len(push.payload)
    if len(answer.messages) > MESSAGES:
        raise Unreadable("too many messages")
    if not (answer.messages or answer.cursor or answer.internal_ext):      # an error in words is "readable", too: everything in it is a field nobody knows
        raise Unreadable("not an answer of the message service")
    return answer, size


def _field(data: bytes, wanted: int):
    """The first field of this number in a message as protobuf writes it: a number or bytes, None if there is none. IndexError, Unreadable: it is none."""
    at = 0

    def number() -> int:
        nonlocal at
        value = 0
        for shift in range(0, 70, 7):
            byte = data[at]
            at += 1
            value |= (byte & 127) << shift
            if byte < 128:
                return value
        raise Unreadable("no number")
    while at < len(data):
        key = number()
        value, kind = None, key & 7
        if kind == 0:
            value = number()
        elif kind in (1, 2, 5):
            length = {1: 8, 5: 4}.get(kind) or number()
            value = data[at:at + length]
            at += length
        else:
            raise Unreadable("no field")
        if key >> 3 == wanted:
            return value
    return None


def room_of(message) -> int:
    """The number of the LIVE a message belongs to, 0 if it names none. It stands in the part every message begins with (CommonMessageData), so
    nothing else is read."""
    try:
        return int(_field(_field(message.payload, 1) or b"", 3) or 0)
    except (IndexError, TypeError, ValueError):       # the library cannot read it either
        return 0


@functools.cache
def _socket():
    from TikTokLive.client.ws.ws_client import WebcastWSClient

    class PageSocket(WebcastWSClient):
        """Every connection has a line of its own, so an old one that says goodbye late can never end the new one."""

        connected = property(lambda self: not self.over)

        def __init__(self, page: Page):
            super().__init__()
            self.page, self.line, self.over = page, page.line, False

        async def connect(self, initial_webcast_response, **_how):
            try:
                yield initial_webcast_response
                while (came := await self.line.get()) is not None:
                    answer, size = came
                    self.page.read(self.line, size)
                    yield answer
                if not self.over:
                    raise Over(f"TikTok's page: {self.page.why}")
            finally:
                await self.disconnect()

        async def disconnect(self) -> None:
            """Never waits. What is in the line already is still read."""
            if not self.over:
                self.over = True
                self.line.put_nowait(None)
                self.page.left(self.line)

        async def send(self, message) -> None:
            """The page speaks for itself, nothing is sent through it."""
    return PageSocket
