"""Tries the preview of the Live page on a real Windows: the program TikNovaPreview.exe, a real window of TikNova, and a made-up LIVE Studio.

    python tests/real_preview.py

Run by GitHub (build.yml) after scripts/build_game_windows.py. What the program decides by numbers alone is tried on every
system by tests/judge_check.mjs. Ends with 0 when all is well, 1 when something was wrong, and 3 where no window can be opened. It does not try LIVE Studio itself, a program that runs as administrator, two screens or screens that are enlarged differently.

What nobody has decided but Windows, it measures and prints: whether a covered window of a Chromium browser goes on drawing, with and without the
mark that the preview gives TikNova's window, and what is seen of a window that hides itself from capture."""
import ctypes
import http.server
import json
import logging
import os
import subprocess
import sys
import tempfile
import threading
import time
from ctypes import wintypes
from pathlib import Path

if sys.platform != "win32":
    print("only on Windows there is such a program")
    sys.exit(3)
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.setdefault("TIKNOVA_DATA_DIR", tempfile.mkdtemp(prefix="tiknova-preview-"))
import webview  # noqa: E402

from tiknova import paths, previewwindow  # noqa: E402
from tiknova.core import logger  # noqa: E402

user32, gdi32 = ctypes.WinDLL("user32", use_last_error=True), ctypes.WinDLL("gdi32")
for library, name, answer, *takes in ((user32, "GetWindowLongPtrW", ctypes.c_ssize_t, wintypes.HWND, ctypes.c_int), (user32, "SetWindowLongPtrW", ctypes.c_ssize_t, wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t),
                                      (user32, "GetForegroundWindow", wintypes.HWND), (user32, "GetWindow", wintypes.HWND, wintypes.HWND, wintypes.UINT), (user32, "GetAncestor", wintypes.HWND, wintypes.HWND, wintypes.UINT),
                                      (user32, "WindowFromPoint", wintypes.HWND, wintypes.POINT), (user32, "GetDC", wintypes.HDC, wintypes.HWND), (user32, "ReleaseDC", ctypes.c_int, wintypes.HWND, wintypes.HDC),
                                      (user32, "SetWindowPos", ctypes.c_int, wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT),
                                      (user32, "GetClientRect", ctypes.c_int, wintypes.HWND, ctypes.POINTER(wintypes.RECT)), (user32, "GetWindowRect", ctypes.c_int, wintypes.HWND, ctypes.POINTER(wintypes.RECT)),
                                      (user32, "ClientToScreen", ctypes.c_int, wintypes.HWND, ctypes.POINTER(wintypes.POINT)), (user32, "ShowWindow", ctypes.c_int, wintypes.HWND, ctypes.c_int),
                                      (user32, "IsWindowVisible", ctypes.c_int, wintypes.HWND), (user32, "SetForegroundWindow", ctypes.c_int, wintypes.HWND), (user32, "LockSetForegroundWindow", ctypes.c_int, wintypes.UINT), (user32, "PostMessageW", ctypes.c_int, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM),
                                      (user32, "RegisterHotKey", ctypes.c_int, wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT), (user32, "UnregisterHotKey", ctypes.c_int, wintypes.HWND, ctypes.c_int),
                                      (user32, "GetClassNameW", ctypes.c_int, wintypes.HWND, wintypes.LPWSTR, ctypes.c_int), (user32, "GetWindowTextW", ctypes.c_int, wintypes.HWND, wintypes.LPWSTR, ctypes.c_int),
                                      (user32, "keybd_event", None, wintypes.BYTE, wintypes.BYTE, wintypes.DWORD, ctypes.c_size_t), (gdi32, "GetPixel", wintypes.COLORREF, wintypes.HDC, ctypes.c_int, ctypes.c_int)):
    function = getattr(library, name)
    function.restype, function.argtypes = answer, takes

PLACE, COOKIE = (.1, .1, .3, .7), "tiknova-made-up-cookie"
result = {"code": 3, "said": "nothing was shown within 60 seconds"}
said, notes, asked, wants, elsewhere, frames = [], [], [], [], [], {"count": 0}


class Notes(logging.Handler):
    def emit(self, record):
        notes.append(record.getMessage())


# ── Pages ────────────────────────────────────────────────────────────────────

BACK = "<!DOCTYPE html><title>TikNova</title><body style='margin:0;background:#3a3a3a'></body>"
LIVE = """<!DOCTYPE html><title>made-up LIVE</title><body style="margin:0;background:#00c040"><script>
document.cookie = "%s=1; max-age=99999"; localStorage.setItem("kept", "%s");
const tell = function (what) { fetch("/say", { method: "POST", body: JSON.stringify(what) }); };
tell({ wide: innerWidth, high: innerHeight });
const look = async function () { const want = await (await fetch("/want")).text(); if (want) location.href = want; setTimeout(look, 200); };
look();
</script>""" % (COOKIE, COOKIE)
DRAWS = """<!DOCTYPE html><title>made-up browser</title><body style="margin:0;background:#c07000"><script>
let frames = 0; const turn = function () { frames += 1; requestAnimationFrame(turn); }; turn();
setInterval(function () { fetch("/frames", { method: "POST", body: JSON.stringify(frames) }); }, 200);
</script>"""


class Pages(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        asked.append(self.headers["Host"].split(":")[0] + self.path)
        if self.path == "/elsewhere":
            elsewhere.append({name: value for name, value in self.headers.items() if name.lower() not in ("host", "accept", "accept-encoding", "accept-language")})
        if self.path == "/drop":                                                # a connection that ends without an answer
            self.close_connection = True
            return
        page = (wants.pop(0) if wants else "") if self.path == "/want" else {"/live": LIVE, "/draws": DRAWS}.get(self.path, BACK)
        data = page.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        told = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/frames":
            frames["count"] = told
        else:
            asked.append(told)
        self.send_response(204)
        self.end_headers()

    def log_message(self, *_args):
        pass


# ── Looking at the screen ────────────────────────────────────────────────────

def until(what, why: str, seconds: float = 15):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if answer := what():
            return answer
        time.sleep(.05)
    raise AssertionError(why)


def last(word: str) -> str:
    return next((line for line in reversed(said) if line.split(" ")[0] == word), "")


def note(part: str, seconds: float = 5) -> str:
    return until(lambda: next((line for line in reversed(notes) if part in line), ""), f'the log has no "{part}"', seconds)


def box_of(window: int) -> tuple:
    box = wintypes.RECT()
    user32.GetWindowRect(window, ctypes.byref(box))
    return box.left, box.top, box.right, box.bottom


def windows(program_window=None) -> list[int]:
    """Every window of the preview that can be seen, from front to back."""
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HWND, wintypes.LPARAM)
    def each(handle, _):
        kind = ctypes.create_unicode_buffer(100)
        user32.GetClassNameW(handle, kind, 100)
        if kind.value == "TikNovaPreview" and user32.IsWindowVisible(handle):
            found.append(handle)
        return 1
    user32.EnumWindows(each, 0)
    return [handle for handle in found if program_window is None or user32.GetWindow(handle, 4) == program_window]


def own_window() -> int:
    """The preview in a window of its own: it has a title bar."""
    return next((handle for handle in windows() if user32.GetWindowLongPtrW(handle, -16) & 0x00C00000 == 0x00C00000), 0)


def sign() -> int:
    """The small sign with the way back: a layered window."""
    return next((handle for handle in windows() if user32.GetWindowLongPtrW(handle, -20) & 0x00080000), 0)


def middle(window: int) -> tuple:
    left, top, right, bottom = box_of(window)
    return (left + right) // 2, (top + bottom) // 2


def on_top(x: int, y: int) -> int:
    return user32.GetAncestor(user32.WindowFromPoint(wintypes.POINT(x, y)), 2)


def colour(x: int, y: int) -> tuple:
    screen = user32.GetDC(None)
    value = gdi32.GetPixel(screen, x, y)
    user32.ReleaseDC(None, screen)
    return value & 255, value >> 8 & 255, value >> 16 & 255


def is_phone(seen: tuple) -> bool:
    return seen[0] > 200 and seen[2] < 90


def is_chat(seen: tuple) -> bool:
    return seen[2] > 200 and seen[0] < 90


def belongs(main: int) -> tuple:
    inside, corner = wintypes.RECT(), wintypes.POINT(0, 0)
    user32.GetClientRect(main, ctypes.byref(inside))
    user32.ClientToScreen(main, ctypes.byref(corner))
    left, top, width, height = PLACE
    return (corner.x + left * inside.right, corner.y + top * inside.bottom, corner.x + (left + width) * inside.right, corner.y + (top + height) * inside.bottom)


def fits(main: int) -> bool:
    card = windows(main)
    return bool(card) and all(abs(is_there - wanted) <= 2 for is_there, wanted in zip(box_of(card[0]), belongs(main)))


def front(window: int) -> None:
    """Lay a window on top of the others, whoever is in front. By way of the topmost ones, because Windows keeps the place at the top for the program in front."""
    for place in (-1, -2):
        user32.SetWindowPos(window, place, 0, 0, 0, 0, 0x0013)


# ── What is tried ────────────────────────────────────────────────────────────

class LiveStudio:
    def __init__(self, folder: str):
        compiler = os.path.join(os.environ["SystemRoot"], "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe")
        program = os.path.join(folder, "TikTok LIVE Studio.exe")
        subprocess.run([compiler, "/nologo", "/target:winexe", "/platform:x64", "/warnaserror+", "/codepage:65001", "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll", "/out:" + program, str(ROOT / "tests" / "StandIn.cs")], check=True)
        self.process = subprocess.Popen([program], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        assert self.process.stdout.readline().strip() == "ready"

    def tell(self, line: str) -> None:
        self.process.stdin.write(line + "\n")
        self.process.stdin.flush()
        assert self.process.stdout.readline().strip() == "done " + line

    def windows(self) -> dict:
        """phone, chat and main by their size, which nobody changes here."""
        found = {}

        @ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HWND, wintypes.LPARAM)
        def each(handle, _):
            title, inside = ctypes.create_unicode_buffer(100), wintypes.RECT()
            user32.GetWindowTextW(handle, title, 100)
            if title.value == "TikTok LIVE Studio" and user32.IsWindowVisible(handle):
                user32.GetClientRect(handle, ctypes.byref(inside))
                found[{270: "phone", 300: "chat", 700: "main", 225: "list"}.get(inside.right, inside.right)] = handle
            return 1
        user32.EnumWindows(each, 0)
        return found


def try_picture(helper, main: int, studio: LiveStudio) -> None:
    assert last("program") and "program studio 1" in said, f"LIVE Studio was not found: {said}"
    helper.say("place " + " ".join(map(str, PLACE)))
    helper.say("show studio")
    until(lambda: last("source") == "source on 2 0", f"the phone preview was not found among two: {last('source')}")
    print("found:", note("phone preview found"))
    print("listed:", note("of LIVE Studio: class"), "|", note(": the main window"))
    until(lambda: fits(main), f"it should be at {belongs(main)} and is at {[box_of(one) for one in windows(main)]}")
    front(main)                                                                 # the made-up LIVE Studio may lie over it, and its phone is red as well
    card = windows(main)[0]
    until(lambda: on_top(*middle(card)) == card, "TikNova is on top, and its picture is not")
    seen = set()

    def colours():
        now = colour(*middle(windows(main)[0]))
        if is_phone(now):
            seen.add(now[1] // 8)
        return len(seen) > 5
    until(colours, f"the picture does not move, or it is another one: {seen}, {colour(*middle(windows(main)[0]))}")
    until(lambda: last("seen") == "seen moving", "nobody noticed that it moves", 10)
    helper.say("next")
    until(lambda: is_chat(colour(*middle(windows(main)[0]))), "the next window did not come")
    assert last("source") == "source on 1 0", f"one is refused: {last('source')}"
    helper.say("next")
    until(lambda: last("source") == "source missing 2", "both are refused, and it does not say so")
    until(lambda: not windows(main), "a window that is refused stays over the card")
    helper.say("show studio")
    until(lambda: last("source") == "source on 2 0", "looked for anew, and what was refused still counts")
    until(lambda: is_phone(colour(*middle(windows(main)[0]))), "and not the first one again")
    helper.say("keep")
    until(lambda: last("source") == "source on 2 1", "it does not know that it is the right one")
    studio.tell("close chat")
    until(lambda: last("source") == "source on 1 1", "it did not notice that a window has closed")
    studio.tell("close phone")
    until(lambda: last("source") == "source missing 0", "it did not notice that the phone preview has closed")
    until(lambda: not windows(main), "the empty window stays over the card")
    studio.tell("open phone")
    until(lambda: last("source") == "source on 1 0", "it was not found again")
    until(lambda: fits(main) and is_phone(colour(*middle(windows(main)[0]))), "it did not come back")
    studio.tell("open list")                                                    # without a title bar, and its shape is nearer to 9 to 16
    until(lambda: last("source") == "source on 2 0", "it did not notice the list")
    time.sleep(5)
    assert is_phone(colour(*middle(windows(main)[0]))), "a list that drops down has taken the place of the phone preview"
    studio.tell("close list")
    until(lambda: last("source") == "source on 1 0", "it did not notice that the list has closed")
    print("the picture is there, the next one, none left, the right one, closed and opened again")


def try_place(helper, main: int, studio: LiveStudio) -> None:
    for how in ((40, 30, 820, 600), (10, 10, 700, 640)):
        user32.SetWindowPos(main, None, *how, 0x0014)
        until(lambda: fits(main), f"TikNova moved: it should be at {belongs(main)} and is at {[box_of(one) for one in windows(main)]}")
    user32.ShowWindow(main, 3)
    until(lambda: fits(main), "TikNova is maximised, and the picture is somewhere else")
    user32.ShowWindow(main, 9)
    until(lambda: fits(main), "no longer maximised")
    helper.say("hide")
    until(lambda: not windows(main), "it does not hide")
    helper.say("place " + " ".join(map(str, PLACE)))
    until(lambda: fits(main), "it does not come back")
    user32.ShowWindow(main, 6)
    until(lambda: not windows(main), "TikNova is minimised, and the picture stays")
    user32.ShowWindow(main, 9)
    until(lambda: fits(main), "TikNova is back, and the picture is not")
    front(main)
    card = windows(main)[0]
    until(lambda: on_top(*middle(card)) == card, "TikNova lies over its own picture")
    other = studio.windows()["main"]
    front(other)
    until(lambda: on_top(*middle(card)) == other, "the picture lies over another program that covers TikNova")
    front(main)
    until(lambda: on_top(*middle(card)) == card, "and it does not come to the front with TikNova")
    print("it lies where it belongs, over TikNova and under everything else")
    helper.say("word note Nothing to see")
    helper.say("out")
    own = until(own_window, "no window of its own")
    until(lambda: is_phone(colour(*middle(own))), "the window of its own is empty")
    until(lambda: last("box"), "nobody was told where it is")
    assert not windows(main), "the one over the card is still there"
    user32.PostMessageW(own, 0x0010, 0, 0)
    until(lambda: last("closed"), "the cross was not told")
    until(lambda: not own_window() and fits(main) and is_phone(colour(*middle(windows(main)[0]))), "it is not back over the card")
    print("a window of its own and back:", last("box"))


def try_hidden(helper, main: int, studio: LiveStudio) -> None:
    studio.tell("minimize phone")
    until(lambda: last("source") == "source minimized", "it did not notice that the window is minimised")
    studio.tell("restore phone")
    until(lambda: last("source") == "source on 1 0", "it did not notice that the window is open again")
    front(main)
    studio.tell("shy phone 1")
    time.sleep(8)
    print("MEASURED: of a window that hides itself from capture one sees", colour(*middle(windows(main)[0])) if windows(main) else "nothing", "and it says", last("seen"))
    studio.tell("shy phone 0")


def try_switch(helper, main: int, studio: LiveStudio) -> None:
    def f9_is_free() -> bool:
        free = user32.RegisterHotKey(None, 77, 0x4000, 0x78)
        if free:
            user32.UnregisterHotKey(None, 77)
        return bool(free)

    def go() -> str:
        before = len(said)
        user32.SetForegroundWindow(main)
        helper.let_through()
        helper.say("go studio")
        return until(lambda: next((line for line in said[before:] if line.startswith("went ")), ""), "nobody said what became of the switch")
    helper.say("word back Zurück")
    assert f9_is_free(), "somebody else has F9 here"
    went = go()
    print("the switch:", went, "|", note("to LIVE Studio:"))
    assert went in ("went front", "went behind"), "LIVE Studio did not come"
    there = until(sign, "the sign with the way back is not there")
    until(lambda: not f9_is_free(), "F9 does not lead back")
    left, top, right, bottom = box_of(there)
    print("the sign is at", box_of(there), "on a screen of", user32.GetSystemMetrics(0), "x", user32.GetSystemMetrics(1))
    assert abs((left + right) // 2 - user32.GetSystemMetrics(0) // 2) < 4 and top < 60 and bottom - top >= 40, "it is not in the middle at the top"
    before = len(said)
    user32.keybd_event(0x78, 0, 0, 0)
    user32.keybd_event(0x78, 0, 2, 0)
    until(lambda: "went back" in said[before:], "F9 did not lead back")
    until(lambda: not sign() and f9_is_free(), "back again, and the sign or F9 stays")
    print("back by F9:", note("back to TikNova:"), "in front:", user32.GetForegroundWindow() == main)
    assert user32.RegisterHotKey(None, 77, 0x4000, 0x78)
    try:                                                                        # another program has it
        go()
        until(lambda: last("key") == "key 0 1409", "it does not say that F9 is taken")
        until(sign, "without F9 the sign is still the way back")
    finally:
        user32.UnregisterHotKey(None, 77)
    before = len(said)
    user32.SetForegroundWindow(main)                                            # whoever presses TikNova's button has clicked into it
    helper.let_through()
    helper.say("back")
    until(lambda: "went back" in said[before:], "the way back by the button of TikNova")
    studio.tell("minimize main")
    until(lambda: last("program") == "program studio 2", "it did not notice that LIVE Studio is minimised")
    print("minimised before the switch:", go(), "|", note("it was minimised"))
    user32.SetForegroundWindow(main)
    helper.let_through()
    helper.say("back")
    until(lambda: not sign(), "the sign stays")
    front(main)


def try_behind(helper, main: int, studio: LiveStudio) -> None:
    """LIVE Studio is maximised, and Windows does not let it come to the front: TikNova steps behind it, and that must be noticed."""
    studio.tell("maximize main")
    time.sleep(.5)
    front(main)
    user32.SetForegroundWindow(main)
    locked, before = bool(user32.LockSetForegroundWindow(1)), len(said)
    helper.say("go studio")                                                     # without leave
    went = until(lambda: next((line for line in said[before:] if line.startswith("went ")), ""), "nobody said what became of the switch")
    user32.LockSetForegroundWindow(2)
    if went == "went front":
        print("MEASURED: Windows let LIVE Studio come to the front all the same, so stepping behind it was not tried; locked:", locked)
    else:
        assert went == "went behind", f"LIVE Studio is maximised and can be seen, and it says {went}: {note('to LIVE Studio:')}"
        print("Windows did not let it, and TikNova stepped behind a maximised LIVE Studio:", note("to LIVE Studio:"))
    before = len(said)
    user32.SetForegroundWindow(main)
    helper.let_through()
    helper.say("back")
    print("the way back:", until(lambda: next((line for line in said[before:] if line in ("went back", "went stayed")), ""), "nothing is said of the way back"), "|", note("back to TikNova:"))
    if said[-1] == "went stayed":
        assert sign(), "TikNova did not come to the front, and the sign with the way back is gone"
    studio.tell("restore main")
    helper.say("back")
    front(main)


def try_page(helper, main: int, port: int) -> None:
    helper.say(f"show page http://127.0.0.1:{port}/live")
    until(lambda: last("page") == "page on", "the page does not load", 60)
    until(lambda: fits(main) and colour(*middle(windows(main)[0]))[1] > 150, "the page cannot be seen")
    told = until(lambda: next((one for one in asked if isinstance(one, dict)), None), "the page says nothing")
    print("the page:", told, "|", note("browser engine"))
    assert "sound off: True" in note("browser engine"), "it can be heard"
    assert 440 <= told["wide"] <= 520, f"it is drawn {told['wide']} wide, and TikTok's page wants about 480"
    wants.append(f"http://localhost:{port}/elsewhere")                         # another name, so another place
    note("wanted to go to another place, which is not allowed", 10)            # nobody has clicked, so no browser opens either
    time.sleep(1)
    print("the other place was asked:", elsewhere or "not at all")              # Microsoft: a request may be on its way before the answer to NavigationStarting is there
    assert last("page") == "page on" and colour(*middle(windows(main)[0]))[1] > 150, "it went to a place that is not allowed"
    assert all(one.get("Sec-Fetch-Site") == "cross-site" for one in elsewhere), "it was opened in a browser"      # what a browser opens for another program says "none"
    helper.say("show none")
    until(lambda: not windows(main), "the page stays")
    helper.say(f"show page http://127.0.0.1:{port}/drop")
    print("a page that is not there:", until(lambda: last("page").startswith("page failed") and last("page"), "it does not say that it failed", 30))
    helper.say("show none")


def try_mark(helper, main: int, studio: LiveStudio) -> None:
    """A picture that stands still under TikNova: TikNova's window gets its mark, stays what it is, and loses the mark again."""
    def style() -> int:
        return user32.GetWindowLongPtrW(main, -16) & 0xFFFFFFFF
    user32.ShowWindow(main, 3)
    time.sleep(.5)
    large = box_of(main)
    before = len(said)
    helper.say("show studio")
    until(lambda: "source on 1 0" in said[before:], "the phone preview is not there any more")
    front(main)
    before = len(said)
    studio.tell("still phone 1")
    until(lambda: "seen still" in said[before:], "it does not notice that the picture stands still", 40)
    after = len(said)
    helper.say("hide")                                                          # a dialog lies over it for a moment
    time.sleep(2.5)
    helper.say("place " + " ".join(map(str, PLACE)))
    time.sleep(5)
    assert not [line for line in said[after:] if line.startswith("seen ")], f"hidden for a moment, and it says something else of the same picture: {said[after:]}"
    print("covered:", note("the window it comes from"), "|", note("the mark WS_POPUP of TikNova's window set"))
    assert style() & 0x80000000 and style() & 0x00C00000 == 0x00C00000, f"TikNova's window has the style {style():08X}"
    assert box_of(main) == large, f"maximised it was at {large} and is at {box_of(main)}"
    user32.ShowWindow(main, 9)
    time.sleep(.3)
    user32.ShowWindow(main, 3)
    time.sleep(.5)
    assert box_of(main) == large, f"maximised again it is at {box_of(main)} and not at {large}: it covers the taskbar"
    assert not user32.GetWindowLongPtrW(main, -20) & 0x80 and not user32.GetWindow(main, 4), "it has lost its button in the taskbar"
    print("ten seconds later:", note("ten seconds after the mark", 25))
    studio.tell("still phone 0")
    helper.say("show none")
    until(lambda: not style() & 0x80000000, "the mark stays")
    user32.ShowWindow(main, 9)


def begin_again(helper, main: int, studio: LiveStudio) -> None:
    """After something went wrong: as every part of the test finds it."""
    user32.UnregisterHotKey(None, 77)
    user32.LockSetForegroundWindow(2)
    studio.tell("reset all")
    user32.ShowWindow(main, 9)
    user32.SetWindowPos(main, None, 20, 20, 900, 680, 0x0014)
    user32.SetForegroundWindow(main)
    helper.let_through()
    for line in ("back", "in", "show none", "place " + " ".join(map(str, PLACE)), "show studio"):
        helper.say(line)
    time.sleep(3)


def measure_browser(main: int, port: int, folder: str) -> None:
    """Does a Chromium window that is completely covered go on drawing? Printed, not demanded."""
    edge = next((path for root in ("ProgramFiles(x86)", "ProgramFiles") if os.path.isfile(path := os.path.join(os.environ.get(root, ""), "Microsoft", "Edge", "Application", "msedge.exe"))), None)
    if not edge:
        print("MEASURED: nothing, there is no Edge here")
        return
    user32.SetWindowPos(main, None, 20, 20, 900, 680, 0x0014)
    process = subprocess.Popen([edge, f"--app=http://127.0.0.1:{port}/draws", "--user-data-dir=" + os.path.join(folder, "edge"), "--no-first-run", "--window-position=120,120", "--window-size=420,400"])
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HWND, wintypes.LPARAM)
    def each(handle, _):
        title = ctypes.create_unicode_buffer(100)
        user32.GetWindowTextW(handle, title, 100)
        if "made-up browser" in title.value and user32.IsWindowVisible(handle):
            found.append(handle)
        return 1

    def rate() -> float:
        time.sleep(3)
        before = frames["count"]
        time.sleep(3)
        return round((frames["count"] - before) / 3, 1)

    def mark(on: bool) -> None:
        style = user32.GetWindowLongPtrW(main, -16)
        user32.SetWindowLongPtrW(main, -16, style | 0x80000000 if on else style & ~0x80000000)
        user32.SetWindowPos(main, None, 0, 0, 0, 0, 0x0037)
    try:
        until(lambda: user32.EnumWindows(each, 0) and found and frames["count"], "Edge did not open", 40)
        browser = found[0]
        user32.SetWindowPos(browser, None, 120, 120, 420, 400, 0x0010)
        seen = {"in front": rate()}
        front(main)
        seen["covered by TikNova"] = rate()
        mark(True)
        seen["covered, TikNova with WS_POPUP"] = rate()
        user32.SetWindowPos(main, None, 21, 20, 900, 680, 0x0014)
        seen["the same, after TikNova has moved by one dot"] = rate()
        mark(False)
        user32.SetWindowPos(main, None, 20, 20, 900, 680, 0x0014)
        seen["covered, without the mark again"] = rate()
        print("MEASURED: pictures a second of a Chromium window:", json.dumps(seen))
    except AssertionError as error:
        print("MEASURED: nothing,", error)
    finally:
        mark(False)
        subprocess.run(["taskkill", "/pid", str(process.pid), "/t", "/f"], capture_output=True)


def check(window) -> None:
    helper = studio = None
    try:
        if not window.events.shown.wait(40):
            return
        result.update(code=1, said="it took too long")
        with tempfile.TemporaryDirectory(prefix="tiknova-preview-", ignore_cleanup_errors=True) as folder:
            assert previewwindow.possible() == "", f"the preview cannot work here: {previewwindow.possible()}; needs the programs: python scripts/build_game_windows.py"
            program, main = previewwindow.installed(), previewwindow.owner()
            assert program and main, f"the program {program} or TikNova's window {main} is missing"
            studio = LiveStudio(folder)
            previewwindow.ORIGIN = f"http://127.0.0.1:{port}"
            ended = []
            helper = previewwindow.Helper(program, main, lambda _helper, word, rest: said.append(f"{word} {rest}".strip()), lambda _helper, why: ended.append(why))
            helper.start()
            until(lambda: helper.ready or ended, "it does not get ready", 30)
            assert not ended, f"it ended at once: {ended}"
            alive = threading.Event()

            def ping():
                while not alive.wait(1):
                    helper.look(last("page") == "page loading")
            threading.Thread(target=ping, daemon=True).start()
            wrong = []
            for what, *with_it in ((try_picture, studio), (try_place, studio), (try_hidden, studio), (try_switch, studio), (try_behind, studio), (try_page, port), (try_mark, studio)):
                try:
                    front(main)
                    what(helper, main, *with_it)
                except AssertionError as error:                                 # the others are tried all the same: a round on GitHub takes a while
                    wrong.append(f"{what.__name__}: {error}")
                    print("WRONG in", wrong[-1], "\n--- said:", said[-25:], "\n--- log:\n" + "\n".join(notes[-25:]), flush=True)
                    assert not ended, f"it ended: {ended}"
                    begin_again(helper, main, studio)
            assert not wrong, f"{len(wrong)} parts are wrong"
            for part in ("Windows 10.", "LIVE Studio is running", "runs as administrator: ", "DwmRegisterThumbnail: 0x00000000", "DwmUpdateThumbnailProperties: 0x00000000", "F9 leads back", "F9 is taken"):
                note(part)
            assert not ended, f"it ended: {ended}"
            alive.set()
            helper.close(8)
            assert ended == ["TikNova has ended it"], f"it did not end in order: {ended}"
            time.sleep(2)                                                       # until the engine has written what it writes
            for file in Path(paths.DATA_DIR, "webview-TikNovaPreview").rglob("*"):
                try:
                    assert not file.is_file() or COOKIE.encode() not in file.read_bytes(), f"the page left something in {file}"
                except OSError:
                    pass
            print("nothing of the page is left in the folder")
            measure_browser(main, port, folder)
            result.update(code=0, said="the preview does what it should")
    except Exception as error:  # noqa: BLE001 - told below
        result.update(code=1, said=repr(error))
    finally:
        if helper and helper.open:
            helper.close()
        if studio:
            studio.process.kill()
        for one in list(webview.windows):
            one.destroy()


def give_up() -> None:
    print("it hangs;", result["said"], "\n--- said:", said[-40:], "\n--- log:\n" + "\n".join(notes[-60:]), flush=True)
    os._exit(result["code"])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    logger.addHandler(Notes())
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pages)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    main_window = webview.create_window("TikNova", f"http://127.0.0.1:{port}/", width=900, height=680, x=20, y=20)
    threading.Thread(target=check, args=(main_window,), daemon=True).start()
    late = threading.Timer(480, give_up)
    late.daemon = True
    late.start()
    webview.start()
    if result["code"]:
        print("--- said:", said[-40:], "\n--- log:\n" + "\n".join(notes[-60:]))
    print(result["said"])
    sys.stdout.flush()
    os._exit(result["code"])
