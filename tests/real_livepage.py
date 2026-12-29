"""Tries the program that has TikTok's page of the LIVE open (windows/LivePage.cs, tiknova/livepage_mac.py) on a real system, led by
tiknova/livepage.py as in the app. The page is the made-up one of tests/made_up_live.py: nobody but this computer is asked.

    python tests/real_livepage.py                       every case of the page, the windows, the end with TikNova, a page that crashes
    python tests/real_livepage.py --only heavy,popup    these cases alone
    python tests/real_livepage.py --minutes 7           and one page for so long: it may never be taken for hidden, and its clocks may not fall behind

Run by GitHub (build.yml), on Windows after scripts/build_game_windows.py. Ends with 0 when all is well, 1 when something was wrong, and 3 where
there is no such program. What only TikTok can say is not tried here: whether its page lets the engine in, and what a real LIVE costs.

A second script goes into the page beside ours. It tells twice a second how the page sees itself, and leaves a cookie that nobody may find again."""
import argparse
import asyncio
import base64
import collections
import ctypes
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tests"), str(ROOT / "scripts")]
os.environ.setdefault("TIKNOVA_DATA_DIR", tempfile.mkdtemp(prefix="tiknova-livepage-"))
import psutil  # noqa: E402
from made_up_live import CASES, OUTCOME, ROOM, MadeUpLive  # noqa: E402

from tiknova import gamewindow, livepage, paths  # noqa: E402
from tiknova.core import logger  # noqa: E402

WINDOWS, MAC = sys.platform == "win32", sys.platform == "darwin"
COOKIE = "tiknova-made-up-cookie"
AS_IT_IS = {case: how[:2] for case, how in OUTCOME.items()} | {"flood": (True, "too-much")}      # whether messages come, and why none do or why they end
START = livepage.START
NEVER_READ = {"stuck": (1, 3)}                        # which of its messages the page itself holds back
IN_ANY_ORDER = ("two", "replaced", "own")             # they come over more than one way at once
PATIENCE = 20                                         # how long a page is asked that brings nothing. Every other one has as long as the first in the app: a shared computer is slow
LATE = 2000                                           # milliseconds a clock of the page may fall behind on a computer that is shared with others

PROBE = """(function (say) {
  "use strict";
  if (window.top !== window) return;
  const text = JSON.stringify, now = performance.now.bind(performance), soon = requestAnimationFrame.bind(window);
  const found = document.cookie + (localStorage.getItem("%s") || "");
  document.cookie = "%s=1; max-age=99999"; localStorage.setItem("%s", "kept");
  let last = now(), late = 0, drawn = 0, hidden = 0, spoken = "";
  const turn = function () { drawn += 1; soon(turn); }; turn();
  if (location.pathname.startsWith("/@heavy/")) fetch("http://pull-made-up.localhost:" + location.port + "/pull-by-name").catch(function () {});
  setInterval(function () {
    late = Math.max(late, now() - last - 500); last = now();
    if (document.hidden) hidden += 1;
    say("probe " + text({ hidden: hidden, late: Math.round(late), drawn: drawn, wide: innerWidth, high: innerHeight, ratio: devicePixelRatio, at: location.pathname, found: found, got: (window.got || []).slice(-40), agent: navigator.userAgent }));
  }, 500);
})""" % (COOKIE, COOKIE, COOKIE)

notes, codes, wrong = [], collections.Counter(), []


class Notes(logging.Handler):
    def emit(self, record):
        notes.append(record.getMessage())


def with_the_probe(own=livepage.script) -> str:
    return own() + "\n" + PROBE + "(" + livepage.SAY[sys.platform] + ");"


class Look:
    """One LIVE, led as tiktok.py leads it, with every line its page said."""

    def __init__(self, live: MadeUpLive, case: str):
        self.live, self.case, self.lines, self.helper, self.took, self.before = live, case, [], None, 0.0, 0
        self.page = livepage.Page(case, asyncio.get_running_loop(), live.origin)
        hear = self.page.hear

        def also(line, by=None):
            self.lines.append(line)
            hear(line, by)
        self.page.hear = also

    async def begin(self) -> bool:
        self.lines.clear()
        self.before, began = len(self.live.sent[self.case]), time.monotonic()
        try:
            return await self.page.begin(ROOM)
        finally:
            self.took, self.helper = time.monotonic() - began, livepage.Helper.latest

    async def until(self, what, why: str, seconds: float = 10):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if answer := what():
                return answer
            await asyncio.sleep(.05)
        raise AssertionError(f"{why} ({self.page.why or 'it is open'}; {self.page.about()}; the last lines: {[line[:80] for line in self.lines[-4:]]})")

    def probes(self) -> list[dict]:
        return [json.loads(line[6:]) for line in list(self.lines) if line.startswith("probe ")]

    async def all_out(self, quiet: float = 1.5, seconds: float = 40) -> None:
        """Until the page has been told everything and everything has come out, and then a moment longer, for what must not come. A computer that is
        busy takes seconds for what a case sends at once: to compare in the middle of it finds messages missing that are only on their way."""
        end, since, last = time.monotonic() + seconds, time.monotonic(), None
        while time.monotonic() < end and not self.page.why:
            now = len(self.told()), len(self.heard())
            if now != last:
                since, last = time.monotonic(), now
            elif now[0] and now[1] >= now[0] and time.monotonic() - since >= quiet:
                return
            await asyncio.sleep(.05)
        raise AssertionError(f"not everything came out: {last} ({self.page.why or 'it is open'}; {self.page.about()}; the last lines: {[line[:80] for line in self.lines[-4:]]})")

    def heard(self) -> list[str]:
        return [line.split(" ")[2] for line in list(self.lines) if line.startswith(("data ", "first "))]

    def told(self) -> list[str]:
        """What has gone out to this page and has to come out of the program: all but what is empty or larger than 1 MB."""
        sent = [(way, code) for way, code in self.live.sent[self.case][self.before:] if self.case != "own" or way != "first"]      # "own" gives one of its questions up in the middle
        return [code for at, (_way, code) in enumerate(sent) if code and len(base64.b64decode(code)) <= livepage.FRAME and at not in NEVER_READ.get(self.case, ())]

    async def end(self) -> None:
        """In order, as when a LIVE is over. What the program answers to that is counted in ``codes``."""
        self.page.close()
        if helper := self.helper:
            assert await asyncio.to_thread(helper.over.wait, livepage.END + 3), "its program does not end"
            if helper._process and not helper._doomed:
                codes[helper._process.returncode] += 1


# ── What is asked of the system ──────────────────────────────────────────────

def family(pid: int) -> list[psutil.Process]:
    """The program and the processes of its engine. On a Mac they are no children of it; it says their numbers."""
    try:
        one = psutil.Process(pid)
        numbers = [int(number) for number in next((note for note in reversed(notes) if f"processes {pid} " in note + " "), "").rpartition("processes ")[2].split()] if MAC else []
        return [one, *one.children(recursive=True), *(psutil.Process(number) for number in numbers if number != pid and psutil.pid_exists(number))]
    except psutil.NoSuchProcess:
        return []


def cost(pid: int) -> str:
    memory = seconds = 0
    for one in family(pid):
        try:
            memory, times = memory + one.memory_info().rss, one.cpu_times()
            seconds += times.user + times.system
        except psutil.Error:                          # another user's, or just gone
            pass
    return f"{len(family(pid))} processes, {memory // 2 ** 20} MB, {seconds:.1f} s of the processor"


def windows_of(pid: int) -> list[str]:
    """What a program that captures windows could offer of it, or somebody could see. The engine has a window of its own on Windows that counts as visible: it is
    cloaked, so the system shows it nowhere, and a tool window, which no list offers. Only both together make it harmless."""
    numbers = {one.pid for one in family(pid)}
    if MAC:
        import AppKit
        import Quartz
        app = AppKit.NSRunningApplication.runningApplicationWithProcessIdentifier_(pid)
        found = [] if app is None or app.activationPolicy() != AppKit.NSApplicationActivationPolicyRegular else ["a sign in the Dock"]
        for one in Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID):
            if one[Quartz.kCGWindowOwnerPID] in numbers and one[Quartz.kCGWindowAlpha] > 0:
                found.append(f"{one.get(Quartz.kCGWindowName)} {dict(one[Quartz.kCGWindowBounds])} alpha {one[Quartz.kCGWindowAlpha]}")
        return found
    from ctypes import wintypes
    user32, dwmapi, found = ctypes.WinDLL("user32"), ctypes.WinDLL("dwmapi"), []

    @ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HWND, wintypes.LPARAM)
    def each(window, _):
        owner, box, kind, title, cloaked = wintypes.DWORD(), wintypes.RECT(), ctypes.create_unicode_buffer(100), ctypes.create_unicode_buffer(100), wintypes.DWORD()
        user32.GetWindowThreadProcessId(wintypes.HWND(window), ctypes.byref(owner))
        if owner.value in numbers and user32.IsWindowVisible(wintypes.HWND(window)):
            user32.GetWindowRect(wintypes.HWND(window), ctypes.byref(box))
            user32.GetClassNameW(wintypes.HWND(window), kind, 100)
            user32.GetWindowTextW(wintypes.HWND(window), title, 100)
            dwmapi.DwmGetWindowAttribute(wintypes.HWND(window), 14, ctypes.byref(cloaked), 4)
            named = next((one.name() for one in family(pid) if one.pid == owner.value), "gone")
            style, more = (user32.GetWindowLongW(wintypes.HWND(window), which) & 0xFFFFFFFF for which in (-16, -20))
            if cloaked.value and more & 0x80:
                return 1
            found.append(f"{kind.value} {box.left},{box.top} {box.right - box.left} x {box.bottom - box.top} \"{title.value}\" of {named}, cloaked {cloaked.value}, style {style:#x}, {more:#x}, "
                         f"under {user32.GetAncestor(wintypes.HWND(window), 1) or 0}, owner {user32.GetWindow(wintypes.HWND(window), 4) or 0}")
        return 1
    user32.EnumWindows(each, 0)
    return found


# ── What is tried ────────────────────────────────────────────────────────────

async def try_case(live: MadeUpLive, case: str) -> str:
    look, downloads, (comes, why) = Look(live, case), Path.home() / "Downloads", AS_IT_IS.get(case, (True, ""))
    files, strangers = set(downloads.glob("file*.bin")), live.loads["stranger"]
    livepage.START = START if comes else PATIENCE
    try:
        came = await look.begin()
        if not comes:
            assert not came and look.page.why == why, f"it should bring nothing ({why}): {came}, {look.page.why}, {look.page.about()}"
            return f"brings nothing: {look.page.why}"
        assert came or why and look.page.why == why, f"no message: {look.page.why}, {look.page.about()}"      # what ends it may be there before the first message has counted
        if why:
            await look.until(lambda: look.page.why, "it goes on as if nothing were", livepage.BACK + 8)
            assert look.page.why == why, f"it should end with {why}: {look.page.why}"
            return f"ends: {look.page.why}"
        await look.all_out()
        heard, told = look.heard(), look.told()
        if case == "own":
            heard = [line.split(" ")[2] for line in look.lines if line.startswith("data ")]
        assert collections.Counter(heard) == collections.Counter(told) and (case in IN_ANY_ORDER or heard == told), f"{len(told)} messages went out and {len(heard)} came, or they are others"
        assert not look.page.why, f"it is over: {look.page.why}"
        last = look.probes()[-1]
        assert not last["hidden"], f"the page is hidden: {last}"
        assert last["at"].startswith(f"/@{case}/live"), f"the page is somewhere else: {last['at']}"
        assert last["wide"] == 1100 and last["high"] == 800, f"the page is {last['wide']} x {last['high']}"
        if case == "own":
            assert last["got"] and not [one for one in last["got"] if "WRONG" in str(one)], f"the page notices the script: {last['got']}"
        elif case == "popup":
            assert live.loads["stranger"] == strangers, "a window that the page has opened has loaded something"
        elif case == "download":
            assert "asked" in last["got"], "a box of the page holds it up"
            assert "microphone" not in last["got"], "the page got the microphone"
            assert set(downloads.glob("file*.bin")) == files, "a file of the page is kept"
        elif case == "elsewhere":
            assert not [line for line in look.lines if line.startswith(("open 9", "data 9"))], "a frame of another place is heard"
            print("   the other place was asked", live.asked["/@elsewhere/live"] - 1, "times")      # Microsoft: a request may be on its way before the answer to NavigationStarting is there
        elif case == "heavy":
            fetched = {name: live.asked[name] for name in ("/pull-video.mp4", "/sound.mp3", "/picture.png", "/pull-by-name") if live.asked[name]}
            assert not fetched, f"pictures, sound or video were fetched: {fetched}"
        seen = windows_of(look.helper.pid)
        assert not seen, f"somebody could see it: {seen}"
        return f"{len(told)} messages, the first after {look.took:.1f} s"
    finally:
        await look.end()


async def try_the_first(live: MadeUpLive) -> str:
    """The first start on this computer has 40 seconds, as in the app. Then the same program loads the page again, as after a drop."""
    look = Look(live, "steady")
    try:
        assert await look.begin(), f"no message: {look.page.why}, {look.page.about()}"
        took, first = look.took, look.helper
        probe = (await look.until(look.probes, "the page tells nothing of itself"))[0]
        print(f"   {first.engine}: the first message after {took:.1f} s; {probe['wide']} x {probe['high']}, enlarged {probe['ratio']} times; {probe['agent']}")
        assert not probe["found"], f"something of a page from before is still there: {probe['found']}"
        assert probe["ratio"] == 1 or MAC, f"the page is drawn enlarged {probe['ratio']} times"
        if WINDOWS:
            assert [note for note in notes if "sound off: True" in note], "nobody knows that its sound is off"
        live.drops("steady")
        await look.until(lambda: any(line.startswith("shut ") for line in look.lines), "the end of a socket is not told")
        look.page.left(look.page.line)
        assert await look.begin(), f"loaded again it brings nothing: {look.page.why}, {look.page.about()}"
        assert look.helper is first and look.lines[0] == "new" and look.lines[1].startswith("place /@steady/live"), f"it is another program, or the page from before still speaks: {look.lines[0][:80]}"
        await look.until(lambda: look.probes(), "the second page tells nothing of itself")
        assert COOKIE in look.probes()[0]["found"], "the same run has lost its cookies"
        return f"loaded again: the first message after {look.took:.1f} s; {cost(first.pid)}"
    finally:
        await look.end()


async def try_a_crash(live: MadeUpLive) -> str:
    """The page's own process ends, on a Mac the one that carries its connections, and the whole program. It is said soon, and the next page is there again."""
    said = []
    for part in ("the page", "the program") if WINDOWS else ("the page", "its connections", "the program"):
        look = Look(live, "steady")
        try:
            assert await look.begin(), f"no message: {look.page.why}"
            if part == "the program":
                parts = [look.helper.pid]
            elif WINDOWS:
                parts = [one.pid for one in family(look.helper.pid) if "--type=renderer" in " ".join(one.cmdline())]
            else:                                     # in the order in which livepage_mac.py names them
                parts = [(await look.until(lambda: look.helper.processes, "it does not say its processes"))[1 if part == "the page" else 2]]
            for number in parts:
                psutil.Process(number).kill()
            began = time.monotonic()
            await look.until(lambda: look.page.why, f"nobody notices the crash of {part}", 25)
            assert look.page.why == "crashed", f"it says {look.page.why}"
            said.append(f"{part}: noticed after {time.monotonic() - began:.1f} s")
        finally:
            look.helper._doomed = True                # not one of those that end in order
            await look.end()
    return ", ".join(said)


async def try_without_tiknova(live: MadeUpLive) -> str:
    """TikNova is ended from outside while the page is open: its program goes as well."""
    parent = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "--parent", live.origin], stdout=subprocess.PIPE, text=True)

    def numbers() -> list[int]:
        for line in parent.stdout:                    # what is written into the log comes out there as well
            if line.replace(" ", "").strip().isdecimal():
                return [int(number) for number in line.split()]
        raise AssertionError("its page brings nothing")
    try:
        own, pid, *engine = await asyncio.wait_for(asyncio.to_thread(numbers), 60)
        there = [number for number in (pid, *engine) if psutil.pid_exists(number)]
        assert pid in there, "its program is not there"
        psutil.Process(own).kill()
        began = time.monotonic()
        while [number for number in there if psutil.pid_exists(number)] and time.monotonic() - began < 15:
            await asyncio.sleep(.1)
        took = time.monotonic() - began
        assert not psutil.pid_exists(pid), "it goes on without TikNova"
        assert took < 8, f"it took {took:.1f} s"
        return f"{len(there)} processes gone after {took:.1f} s"
    finally:
        parent.kill()


def parent(origin: str) -> None:
    """In a process of its own: TikNova, as far as it matters here."""
    heard = threading.Event()
    helper = livepage.Helper(origin, lambda line, _by: line.startswith("data ") and heard.set(), lambda _why, _by: os._exit(1))
    helper.start()
    helper.go(origin + "/@steady/live")
    if heard.wait(50):
        time.sleep(1)                                 # by then all of them are there, and a Mac has told their numbers
        print(os.getpid(), *[one.pid for one in family(helper.pid)], flush=True)
        time.sleep(60)
    os._exit(1)


async def try_the_folder(_live) -> str:
    """Nothing of the pages is left on this computer."""
    folder, files = Path(paths.DATA_DIR, "webview-" + gamewindow.program(livepage.NAME)), 0
    await asyncio.sleep(2)                            # until the engine has written what it writes
    for file in folder.rglob("*"):
        try:
            if file.is_file():
                files += 1
                assert COOKIE.encode() not in file.read_bytes(), f"the page left something in {file}"
        except OSError:                               # still in use
            pass
    return f"nothing in the {files} files of {folder.name}"


async def stay(live: MadeUpLive, seconds: float) -> str:
    """One page for so long, with a message each second."""
    look, holes, gap = Look(live, "steady"), 0, 0.0
    try:
        assert await look.begin(), f"no message: {look.page.why}, {look.page.about()}"
        end, last, count = time.monotonic() + seconds, time.monotonic(), len(look.heard())
        told = time.monotonic()
        while time.monotonic() < end:
            await asyncio.sleep(.1)
            assert not look.page.why, f"it is over after {seconds - end + time.monotonic():.0f} s: {look.page.why}"
            now = len(look.heard())
            if now != count:
                gap, holes, count, last = max(gap, time.monotonic() - last), holes + (time.monotonic() - last > 3), now, time.monotonic()
            if time.monotonic() - told > 60:
                told = time.monotonic()
                print("  ", look.probes()[-1]["late"], "ms late at most,", cost(look.helper.pid), flush=True)
        probe, heard, sent = look.probes()[-1], look.heard(), look.told()
        said = f"hidden {probe['hidden']} times, late by {probe['late']} ms at most, {probe['drawn'] / max(1, len(look.probes())) * 2:.0f} pictures a second, {len(heard)} messages, {gap:.1f} s between two at most, {cost(look.helper.pid)}"
        if seconds > 40:
            here = [line.split(" ")[1:3] for line in look.lines if line.startswith("here ")]
            assert len(here) >= seconds // 30 - 1 and not [one for one in here if one[0] != "0" or int(one[1]) > LATE], f"our script says of it: {here}"
        assert not probe["hidden"] and probe["late"] < LATE and not holes and heard == sent[:len(heard)] and len(sent) - len(heard) < 3, said
        return said
    finally:
        await look.end()


async def try_the_other_way(live: MadeUpLive) -> str:
    """Windows: the page under no window at all, as people get it, and in a window beside the screen. Measured and printed, in case one of them is once taken for hidden."""
    import build_game_windows as build
    said, command, compiler = [], livepage._command, os.path.join(os.environ["SystemRoot"], "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe")
    with tempfile.TemporaryDirectory(prefix="tiknova-livepage-", ignore_cleanup_errors=True) as folder:
        for file in gamewindow.BROWSER:
            shutil.copyfile(Path(build.TARGET, file), Path(folder, file))
        names = Path(folder, "Game.cs")
        names.write_text(build.names(livepage.NAME), encoding="utf-8")
        line = build.command(compiler, livepage.NAME, str(names), folder)
        subprocess.run([line[0], "/define:TRIAL", *line[1:]], check=True)
        livepage._command = lambda origin: [str(Path(folder, gamewindow.program(livepage.NAME) + ".exe")), str(Path(folder, "browser")), origin]
        try:
            for way in ("nowhere", "aside"):
                os.environ["TIKNOVA_TRIAL"] = way
                try:
                    said.append(f"{way}: {await stay(live, 12)}")
                except AssertionError as error:
                    said.append(f"{way}: WRONG {error}")
        finally:
            livepage._command = command
            del os.environ["TIKNOVA_TRIAL"]
    return "MEASURED " + " | ".join(said)


async def main(only: list[str], minutes: float) -> None:
    began = time.monotonic()
    with MadeUpLive() as live:
        async def do(name: str, what) -> None:
            start = len(notes)
            try:
                print(f"{name}: {await what}", flush=True)
            except Exception as error:  # noqa: BLE001 - the others are tried all the same: a round on GitHub takes a while
                wrong.append(name)
                print(f"WRONG {name}: {error or repr(error)}\n   --- log:\n   " + "\n   ".join(notes[start:][-12:]), flush=True)
        if not only:
            await do("the first start", try_the_first(live))
        livepage.START = START
        for case in only or [case for case in CASES if case not in ("steady", "ended")]:      # "ended" is no matter of the program, and "steady" is tried on its own
            await do(f"{case} ({CASES[case][0]})", try_case(live, case))
        if not only:
            await do("a crash", try_a_crash(live))
            await do("without TikNova", try_without_tiknova(live))
            await do("what is left", try_the_folder(live))
            if WINDOWS:
                await do("where the page lies", try_the_other_way(live))
        if minutes:
            await do(f"{minutes:g} minutes", stay(live, minutes * 60))
        assert not live.asked["said"], "something was sent over the socket"
    livepage.shut_down()
    print("the programs that were told to end did so with", dict(codes))                       # 0: by themselves within two seconds
    if not codes[0]:
        wrong.append("not one of them ended by itself")
    print(f"{len(wrong)} wrong: {', '.join(wrong)}" if wrong else "TikTok's page is read as it should be", f"after {time.monotonic() - began:.0f} s", flush=True)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    asked = argparse.ArgumentParser()
    asked.add_argument("--only", default="")
    asked.add_argument("--minutes", type=float, default=0)
    asked.add_argument("--parent", default="")
    how = asked.parse_args()
    if not WINDOWS and not MAC:
        print("on this system there is no such program: the library listens")
        sys.exit(3)
    if not livepage.there():
        print("needs the programs: python scripts/build_game_windows.py")
        sys.exit(1)
    logger.addHandler(Notes())
    if how.parent:
        parent(how.parent)
    livepage.script = with_the_probe

    def give_up() -> None:
        print("it hangs\n--- log:\n" + "\n".join(notes[-40:]), flush=True)
        livepage.forget()
        os._exit(1)
    late = threading.Timer(600 + how.minutes * 60, give_up)
    late.daemon = True
    late.start()
    asyncio.run(main([one for one in re.split(r"[ ,]+", how.only) if one], how.minutes))
    sys.stdout.flush()
    os._exit(1 if wrong else 0)
