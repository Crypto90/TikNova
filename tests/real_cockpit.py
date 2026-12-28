"""Tries on a real Windows what only the streamer may see: the stream bar over the game and the control panel beside it (tiknova/cockpit.py).

    python tests/real_cockpit.py [technique|panel]

Run by GitHub (build.yml) after scripts/build_game_windows.py. The first part, the technique, stands on its own: plain pages, one program of a
game, no TikNova. It builds that program once more with TRIAL, which can make the windows of the bar in other ways and can take the mark off,
and measures all of them in one run: whether they can be seen through, whether clicks go through, whether Windows accepts the mark, and
whether a copy of the screen shows them. **Without the mark the copy has to show the bar**, else the test would prove nothing. The second
part, the panel, is all of TikNova with the real programs, a made-up LIVE Studio, and a page of plain colours in the place of a game.
Without an argument both are tried, the second also when something in the first is wrong.

Ends with 0 when all is well, 1 when something was wrong, and 3 where no window can be opened. What it cannot say: how TikTok LIVE Studio
captures, what a real graphics card does, screens that are enlarged, and rights as administrator."""
import ctypes
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from ctypes import wintypes
from pathlib import Path

if sys.platform != "win32":
    print("only on Windows there is such a program")
    sys.exit(3)
ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "scripts")]
os.environ.setdefault("TIKNOVA_DATA_DIR", tempfile.mkdtemp(prefix="tiknova-cockpit-"))

user32, gdi32 = ctypes.WinDLL("user32", use_last_error=True), ctypes.WinDLL("gdi32", use_last_error=True)
RECT, POINT = ctypes.POINTER(wintypes.RECT), ctypes.POINTER(wintypes.POINT)
for library, name, answer, *takes in ((user32, "GetWindowLongPtrW", ctypes.c_ssize_t, wintypes.HWND, ctypes.c_int), (user32, "GetWindow", wintypes.HWND, wintypes.HWND, wintypes.UINT),
                                      (user32, "GetAncestor", wintypes.HWND, wintypes.HWND, wintypes.UINT), (user32, "WindowFromPoint", wintypes.HWND, wintypes.POINT), (user32, "GetForegroundWindow", wintypes.HWND),
                                      (user32, "GetDC", wintypes.HDC, wintypes.HWND), (user32, "ReleaseDC", ctypes.c_int, wintypes.HWND, wintypes.HDC), (user32, "GetClientRect", ctypes.c_int, wintypes.HWND, RECT),
                                      (user32, "GetWindowRect", ctypes.c_int, wintypes.HWND, RECT), (user32, "ClientToScreen", ctypes.c_int, wintypes.HWND, POINT), (user32, "PrintWindow", ctypes.c_int, wintypes.HWND, wintypes.HDC, wintypes.UINT),
                                      (user32, "SetWindowPos", ctypes.c_int, wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT), (user32, "SetForegroundWindow", ctypes.c_int, wintypes.HWND),
                                      (user32, "GetWindowDisplayAffinity", ctypes.c_int, wintypes.HWND, ctypes.POINTER(wintypes.DWORD)), (user32, "SetWindowDisplayAffinity", ctypes.c_int, wintypes.HWND, wintypes.DWORD),
                                      (user32, "SetLayeredWindowAttributes", ctypes.c_int, wintypes.HWND, wintypes.COLORREF, wintypes.BYTE, wintypes.DWORD), (user32, "DestroyWindow", ctypes.c_int, wintypes.HWND),
                                      (user32, "UpdateLayeredWindow", ctypes.c_int, wintypes.HWND, wintypes.HDC, ctypes.c_void_p, ctypes.c_void_p, wintypes.HDC, ctypes.c_void_p, wintypes.COLORREF, ctypes.c_void_p, wintypes.DWORD),
                                      (user32, "CreateWindowExW", wintypes.HWND, wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, ctypes.c_void_p),
                                      (user32, "IsWindowVisible", ctypes.c_int, wintypes.HWND), (user32, "IsIconic", ctypes.c_int, wintypes.HWND), (user32, "GetClassNameW", ctypes.c_int, wintypes.HWND, wintypes.LPWSTR, ctypes.c_int),
                                      (user32, "GetWindowTextW", ctypes.c_int, wintypes.HWND, wintypes.LPWSTR, ctypes.c_int), (user32, "SetCursorPos", ctypes.c_int, ctypes.c_int, ctypes.c_int),
                                      (user32, "mouse_event", None, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, ctypes.c_size_t),
                                      (user32, "keybd_event", None, wintypes.BYTE, wintypes.BYTE, wintypes.DWORD, ctypes.c_size_t), (user32, "ShowWindow", ctypes.c_int, wintypes.HWND, ctypes.c_int),
                                      (user32, "PostMessageW", ctypes.c_int, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM), (user32, "IsWindow", ctypes.c_int, wintypes.HWND),
                                      (user32, "RegisterHotKey", ctypes.c_int, wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT), (user32, "UnregisterHotKey", ctypes.c_int, wintypes.HWND, ctypes.c_int),
                                      (user32, "SystemParametersInfoW", ctypes.c_int, wintypes.UINT, wintypes.UINT, ctypes.c_void_p, wintypes.UINT),
                                      (gdi32, "CreateCompatibleDC", wintypes.HDC, wintypes.HDC), (gdi32, "CreateCompatibleBitmap", wintypes.HBITMAP, wintypes.HDC, ctypes.c_int, ctypes.c_int), (gdi32, "SelectObject", wintypes.HGDIOBJ, wintypes.HDC, wintypes.HGDIOBJ),
                                      (gdi32, "BitBlt", ctypes.c_int, wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.HDC, ctypes.c_int, ctypes.c_int, wintypes.DWORD),
                                      (gdi32, "GetPixel", wintypes.COLORREF, wintypes.HDC, ctypes.c_int, ctypes.c_int), (gdi32, "DeleteObject", ctypes.c_int, wintypes.HGDIOBJ), (gdi32, "DeleteDC", ctypes.c_int, wintypes.HDC)):
    function = getattr(library, name)
    function.restype, function.argtypes = answer, takes

GAME, BAR = (0, 192, 64), (208, 0, 208)
HALF = tuple((one + 255) // 2 for one in GAME)          # white that lets half of the game through
UNSEEN = 0x11
NAME = "Made Up Game"                                  # the program of the trial: no window of anybody else is called that
# How the windows of the bar are made (windows/GameWindow.cs, class Bar): the way people get, and the others in the order in which they would take
# its place. The last two show why the engine is told when its window can be seen: "moves" is a page in which something changes all the time.
WAYS = {"as it is built": "", "shown before there is a page in it": "first", "clicks go through only after it was made": "later", "cut to its plates, full colour": "plates",
        "the engine is not told that it can be seen": "untold", "the same, and the page moves": "untold moves"}
heard, clicks, sizes = [], [], {}


# ── Pages ────────────────────────────────────────────────────────────────────

GAME_PAGE = """<!DOCTYPE html><title>made-up game</title><body style="margin:0;background:rgb%s"><i id="moves" style="position:fixed;left:0;bottom:0;width:20px;height:20px"></i><script>
const tell = function (where, what) { fetch(where, { method: "POST", body: JSON.stringify(what) }); };
addEventListener("mousedown", function (event) { tell("/click", [event.screenX, event.screenY]); });
let step = 0; setInterval(function () { step += 1; document.getElementById("moves").style.background = step %% 2 ? "#ffffff" : "#000000"; }, 100);
setInterval(function () { tell("/size", ["game", innerWidth, innerHeight, devicePixelRatio]); }, 300);
</script>""" % (GAME,)
BAR_PAGE = """<!DOCTYPE html><title>made-up bar</title><body style="margin:0"><div style="position:fixed;left:30%%;right:30%%;top:30%%;bottom:30%%;background:rgb%s"></div><div style="position:fixed;left:8%%;width:16%%;top:30%%;bottom:30%%;background:rgba(255,255,255,.5)"></div><script>
if (location.search === "?moves") { const dot = document.createElement("i"); dot.style.cssText = "position:fixed;left:0;top:45%%;width:4px;height:4px"; document.body.append(dot); let step = 0; setInterval(function () { step += 1; dot.style.background = step %% 2 ? "#fff" : "#000"; }, 100); }
setInterval(function () { fetch("/size", { method: "POST", body: JSON.stringify([location.pathname, innerWidth, innerHeight, devicePixelRatio]) }); }, 300);
</script>""" % (BAR,)


class Pages(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        data = {"/game": GAME_PAGE, "/bar/top": BAR_PAGE, "/bar/chat": BAR_PAGE}.get(self.path.partition("?")[0], "").encode()
        self.send_response(200 if data else 404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        told = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/click":
            clicks.append(tuple(told))
        else:
            sizes[told[0]] = told[1:]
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


def box_of(window: int) -> tuple:
    box = wintypes.RECT()
    user32.GetWindowRect(window, ctypes.byref(box))
    return box.left, box.top, box.right, box.bottom


def inside_of(window: int) -> tuple:
    """The picture of a window without its frame, on the screen."""
    box, corner = wintypes.RECT(), wintypes.POINT(0, 0)
    user32.GetClientRect(window, ctypes.byref(box))
    user32.ClientToScreen(window, ctypes.byref(corner))
    return corner.x, corner.y, corner.x + box.right, corner.y + box.bottom


def middle(window: int) -> tuple:
    left, top, right, bottom = box_of(window)
    return (left + right) // 2, (top + bottom) // 2


def half(window: int) -> tuple:
    """A place of the made-up bar that lets half of the game through."""
    left, top, right, bottom = box_of(window)
    return left + (right - left) * 16 // 100, (top + bottom) // 2


def corners(window: int) -> list[tuple]:
    left, top, right, bottom = box_of(window)
    return [(left + 6, top + 6), (right - 7, top + 6), (left + 6, bottom - 7), (right - 7, bottom - 7)]


def text_of(window: int, ask) -> str:
    text = ctypes.create_unicode_buffer(256)
    ask(window, text, 256)
    return text.value


def every(fits) -> list[int]:
    """The windows of the screen that fit, from front to back."""
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HWND, wintypes.LPARAM)
    def each(handle, _):
        if user32.IsWindowVisible(handle) and fits(handle):
            found.append(handle)
        return 1
    user32.EnumWindows(each, 0)
    return found


def cloaked(handle: int) -> bool:
    value = wintypes.DWORD()
    return ctypes.windll.dwmapi.DwmGetWindowAttribute(wintypes.HWND(handle), 14, ctypes.byref(value), 4) == 0 and bool(value.value)


def offered() -> list[int]:
    """What a streaming program offers for capturing, by the rules of OBS (libobs/util/windows/window-helpers.c)."""
    def fits(handle):
        box = wintypes.RECT()
        user32.GetClientRect(handle, ctypes.byref(box))
        return not user32.IsIconic(handle) and not user32.GetWindowLongPtrW(handle, -20) & 0x80 and not cloaked(handle) and box.right and box.bottom
    return every(fits)


def bars(program: str = NAME.replace(" ", "")) -> list[int]:
    return every(lambda handle: text_of(handle, user32.GetClassNameW) == program + "Bar")


def mark_of(window: int) -> int:
    value = wintypes.DWORD()
    return value.value if user32.GetWindowDisplayAffinity(window, ctypes.byref(value)) else -1


def on_top(place: tuple) -> int:
    return user32.GetAncestor(user32.WindowFromPoint(wintypes.POINT(*place)), 2)


def rgb(value: int) -> tuple:
    return value & 255, value >> 8 & 255, value >> 16 & 255


def like(seen: tuple | None, wanted: tuple) -> bool:
    return seen is not None and all(abs(a - b) <= 24 for a, b in zip(seen, wanted))


def copied(places: list[tuple], window: int = 0, layered: bool = True) -> list[tuple]:
    """The colours at some places of the screen in a copy of the whole screen, or in a copy of one window. ``layered``: asked to take see-through windows along by name."""
    wide, high = user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)
    screen = user32.GetDC(None)
    memory, bitmap = gdi32.CreateCompatibleDC(screen), gdi32.CreateCompatibleBitmap(screen, wide, high)
    before = gdi32.SelectObject(memory, bitmap)
    left = top = 0
    if window:
        left, top, *_ = box_of(window)
        user32.PrintWindow(window, memory, 2)                                  # PW_RENDERFULLCONTENT
    else:
        gdi32.BitBlt(memory, 0, 0, wide, high, screen, 0, 0, 0x00CC0020 | (0x40000000 if layered else 0))
    seen = [rgb(gdi32.GetPixel(memory, x - left, y - top)) for x, y in places]
    gdi32.SelectObject(memory, before)
    gdi32.DeleteObject(bitmap)
    gdi32.DeleteDC(memory)
    user32.ReleaseDC(None, screen)
    return seen


def duplicated(places: list[tuple]) -> list[tuple]:
    """The same with Desktop Duplication, the way in which OBS captures a whole screen. In a process of its own: whoever talks to the graphics
    card by hand can fall. Empty where the machine does not offer it."""
    done = subprocess.run([sys.executable, str(Path(__file__).resolve()), "--duplicate", json.dumps(places)], capture_output=True, text=True, timeout=60)
    if done.returncode == 0:
        return [tuple(one) for one in json.loads(done.stdout)]
    if not duplicated.said:
        duplicated.said = True
        print("MEASURED: Desktop Duplication is not offered here:", (done.stderr.strip() or f"it ended with {done.returncode}").splitlines()[-1])
    return []


duplicated.said = False


def duplicate(places: list[tuple]) -> list[tuple]:
    def call(thing, number: int, *given, answer=ctypes.HRESULT):
        table = ctypes.cast(ctypes.cast(thing, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
        kinds = [type(one) if isinstance(one, (ctypes.c_uint, ctypes.c_void_p)) else ctypes.c_void_p for one in given]
        return ctypes.WINFUNCTYPE(answer, ctypes.c_void_p, *kinds)(table[number])(thing, *given)

    def as_a(thing, kind: str):
        other = ctypes.c_void_p()
        call(thing, 0, ctypes.byref((ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID(kind).bytes_le)), ctypes.byref(other))
        return other

    user32.SetProcessDPIAware()
    device, context, adapter, output, copier = (ctypes.c_void_p() for _ in range(5))
    create = ctypes.WinDLL("d3d11").D3D11CreateDevice
    create.restype, create.argtypes = ctypes.c_long, [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p, ctypes.c_uint, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
    if create(None, 1, None, 0, None, 0, 7, ctypes.byref(device), None, ctypes.byref(context)) < 0:
        raise OSError("there is no graphics card")
    call(as_a(device, "54ec77fa-1377-44e6-8c32-88fd5f44c84c"), 7, ctypes.byref(adapter))                       # IDXGIDevice.GetAdapter
    call(adapter, 7, ctypes.c_uint(0), ctypes.byref(output))                                                   # EnumOutputs
    call(as_a(output, "00cddea8-939b-4b83-a340-a685226666cc"), 22, device, ctypes.byref(copier))               # IDXGIOutput1.DuplicateOutput
    end = time.monotonic() + 5
    while True:
        about, resource = (ctypes.c_longlong * 8)(), ctypes.c_void_p()
        call(copier, 8, ctypes.c_uint(1000), ctypes.byref(about), ctypes.byref(resource))                      # AcquireNextFrame
        if about[0] or time.monotonic() > end:                                                                 # else it only says that the mouse has moved
            break
        call(copier, 14)                                                                                       # ReleaseFrame
    picture, kind, own, there = as_a(resource, "6f15aaf2-d208-4e89-9ab4-489535d34f9c"), (ctypes.c_uint * 11)(), ctypes.c_void_p(), (ctypes.c_void_p * 2)()
    call(picture, 10, ctypes.byref(kind), answer=None)                                                         # ID3D11Texture2D.GetDesc
    kind[7:11] = [3, 0, 0x20000, 0]                                                                            # one the processor may read
    call(device, 5, ctypes.byref(kind), None, ctypes.byref(own))                                               # CreateTexture2D
    call(context, 47, own, picture, answer=None)                                                               # CopyResource
    call(context, 14, own, ctypes.c_uint(0), ctypes.c_uint(1), ctypes.c_uint(0), ctypes.byref(there))          # Map
    row = there[1] & 0xFFFFFFFF
    return [tuple(ctypes.string_at(there[0] + y * row + x * 4, 3)[::-1]) for x, y in places]


def click(place: tuple) -> None:
    user32.SetCursorPos(*place)
    time.sleep(.1)
    user32.mouse_event(2, 0, 0, 0, 0)
    time.sleep(.05)
    user32.mouse_event(4, 0, 0, 0, 0)


def front(window: int) -> None:
    """Lay a window on top of the others, whoever is in front. By way of the topmost ones, because Windows keeps the place at the top for the program in front."""
    for place in (-1, -2):
        user32.SetWindowPos(window, place, 0, 0, 0, 0, 0x0013)
    user32.SetForegroundWindow(window)


# ── The technique ────────────────────────────────────────────────────────────

def measure_marks() -> None:
    """Which kinds of window Windows takes out of a copy of the screen at all, and whether it says so afterwards. Microsoft writes of the question that it is answered for layered windows only."""
    class Mix(ctypes.Structure):
        _fields_ = [("how", ctypes.c_ubyte), ("flags", ctypes.c_ubyte), ("opacity", ctypes.c_ubyte), ("alpha", ctypes.c_ubyte)]

    def drawn(window):                                                          # the way the small signs of the preview are drawn (windows/PreviewWindow.cs, Pill)
        screen = user32.GetDC(None)
        memory, bitmap = gdi32.CreateCompatibleDC(screen), gdi32.CreateCompatibleBitmap(screen, 60, 40)
        gdi32.SelectObject(memory, bitmap)
        good = user32.UpdateLayeredWindow(window, None, None, ctypes.byref(wintypes.SIZE(60, 40)), memory, ctypes.byref(wintypes.POINT(0, 0)), 0, ctypes.byref(Mix(0, 0, 255, 0)), 2)
        gdi32.DeleteDC(memory)
        gdi32.DeleteObject(bitmap)
        user32.ReleaseDC(None, screen)
        return good
    for name, more, style, prepare in (("an ordinary window", 0, 0x00CF0000, None), ("a bare window", 0x80, 0x80000000, None), ("a layered one", 0x80080, 0x80000000, lambda window: user32.SetLayeredWindowAttributes(window, 0, 255, 2)),
                                       ("one that is drawn with UpdateLayeredWindow", 0x80080, 0x80000000, drawn)):
        for shown in (False, True):
            window = user32.CreateWindowExW(more, "STATIC", "trial", style | (0x10000000 if shown else 0), 200, 200, 160, 120, None, None, None, None)
            prepared = prepare(window) if prepare else 1
            ctypes.set_last_error(0)
            given = user32.SetWindowDisplayAffinity(window, UNSEEN)
            fault, mark = ctypes.get_last_error(), mark_of(window)
            taken = user32.SetWindowDisplayAffinity(window, 0)
            print(f"MEASURED: the mark on {name}, {'shown' if shown else 'not shown yet'}: {'accepted' if given else f'refused with {fault}'}, read back as {mark:#x}" + ("" if prepared else ", and it could not be drawn") + ("" if taken else ", and it cannot be taken off"))
            user32.DestroyWindow(window)


def build_trial(folder: str, name: str = NAME) -> str:
    """The program of a made-up game, or the one of the preview, with what only the trial can do."""
    import build_game_windows as build

    from tiknova import gamewindow
    programs = Path(build.TARGET)
    for file in gamewindow.BROWSER:
        assert (programs / file).is_file(), "needs the programs: python scripts/build_game_windows.py"
        shutil.copyfile(programs / file, Path(folder, file))
    for program in programs.glob("*.exe"):
        assert "TIKNOVA_TRIAL".encode("utf-16-le") not in program.read_bytes(), f"{program.name} can take the mark off: that belongs only into the trial"
    names = Path(folder, "Game.cs")
    names.write_text(build.names(name), encoding="utf-8")
    compiler = os.path.join(os.environ["SystemRoot"], "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe")
    line = build.command(compiler, name, str(names), folder)
    subprocess.run([line[0], "/define:TRIAL", *line[1:]], check=True)
    program = Path(folder, gamewindow.program(name) + ".exe")
    assert "TIKNOVA_TRIAL".encode("utf-16-le") in program.read_bytes(), "the look into the programs does not find what it looks for"
    return str(program)


def look(program: str, port: int, way: str, bare: bool) -> dict:
    """One start of the program: what can be seen of the bar, on the screen and in copies of it."""
    from tiknova import gamewindow
    heard.clear()
    clicks.clear()
    sizes.clear()
    os.environ["TIKNOVA_TRIAL"] = way + (" bare" if bare else "")
    here = f"http://127.0.0.1:{port}"
    game = gamewindow.GameWindow(program, here + "/game", {"width": 1000, "height": 640, "x": 8, "y": 8}, lambda _window: None, lambda _window: None, heard=lambda _window, what, more="": heard.append(f"{what} {more}".strip()))
    try:
        assert game.appeared(), f"the program does not start: {game.error}"
        assert game.handle, "it did not say which window is its own"
        front(game.handle)
        until(lambda: "game" in sizes, "the page of the game does not load", 40)
        more = "?moves" if "moves" in way else ""
        game.bar(here + "/bar/top" + more, here + "/bar/chat" + more)
        said = until(lambda: next((line for line in heard if line.startswith("bar ")), ""), "nobody says what became of the bar", 40)
        if said != "bar on":
            return {"said": said}
        both = until(lambda: len(bars()) == 2 and bars(), f"there are {len(bars())} windows of the bar")
        until(lambda: "/bar/top" in sizes and "/bar/chat" in sizes, "the pages of the bar do not load")
        time.sleep(1)                                                           # until everything is drawn
        inside, places = inside_of(game.handle), [middle(one) for one in both]
        around = [half(one) for one in both] + [place for one in both for place in corners(one)]
        facts = {"said": said, "marked": all(mark_of(one) == UNSEEN for one in both), "owned": all(user32.GetWindow(one, 4) == game.handle for one in both),
                 "offered": any(one in offered() for one in both), "found": game.handle in offered(), "front": user32.GetForegroundWindow() == game.handle,
                 "within": all(inside[0] <= box_of(one)[0] and inside[1] <= box_of(one)[1] and box_of(one)[2] <= inside[2] and box_of(one)[3] <= inside[3] for one in both),
                 "pages": {name: size for name, size in sizes.items()}, "boxes": [box_of(one) for one in both]}
        copies = {"a copy of the screen": copied(places + around), "one without the layered windows": copied(places + around, layered=False), "the window of the game": copied(places + around, game.handle)}
        if other := duplicated(places + around):
            copies["Desktop Duplication"] = other
        facts["copies"] = copies
        facts["through"] = [on_top(place) == game.handle for place in places]
        facts["clicks"], facts["clicks after ms"] = [], []
        for place in places:                                                    # the page tells of it over the network: on a busy computer that takes a while, so it is waited for
            begun = time.monotonic()
            click(place)
            while not (came := any(abs(x - place[0]) <= 3 and abs(y - place[1]) <= 3 for x, y in clicks)) and time.monotonic() - begun < 10:
                time.sleep(.02)
            facts["clicks"].append(came)
            facts["clicks after ms"].append(round((time.monotonic() - begun) * 1000))
        time.sleep(.3)
        facts["still in front"] = user32.GetForegroundWindow() == game.handle
        user32.ShowWindow(game.handle, 6)                                       # and once more after the game was away: Windows shows the bar again by itself
        until(lambda: not bars(), "the game is minimised, and the bar stays")
        user32.ShowWindow(game.handle, 9)
        front(game.handle)
        until(lambda: len(bars()) == 2, "the game is back, and the bar is not")
        time.sleep(1)
        facts["after the game was minimised"], facts["marked again"] = copied(places), all(mark_of(one) == UNSEEN for one in bars())
        game.bar("", "")
        until(lambda: not bars(), "the bar does not go away")
        return facts
    finally:
        game.destroy()
        os.environ.pop("TIKNOVA_TRIAL", None)


def judge(marked: dict, bare: dict) -> dict:
    """What a way can do. Every answer has to be yes."""
    if "copies" not in marked or "copies" not in bare:
        return {"accepted by Windows": "copies" in marked, "shown without the mark": "copies" in bare}
    screens = [one for one in marked["copies"] if one != "the window of the game"]
    seen = [one for one in bare["copies"] if one != "the window of the game" and all(like(colour, BAR) for colour in bare["copies"][one][:2])]
    return {
        "accepted by Windows": marked["marked"] and marked["marked again"],
        "in the copy without the mark": bool(seen),                             # the counter-check: these copies do show such windows
        "there again after the game was minimised": all(like(colour, BAR) for colour in bare["after the game was minimised"]) and all(like(colour, GAME) for colour in marked["after the game was minimised"]),
        "see-through": all(like(colour, GAME) for one in seen for colour in bare["copies"][one][4:]) and bool(seen),
        "half see-through": all(like(colour, HALF) for one in seen for colour in bare["copies"][one][2:4]) and bool(seen),
        "in no copy with the mark": all(like(colour, GAME) for one in screens for colour in marked["copies"][one]),
        "not in the game's window": all(like(colour, GAME) for each in (marked, bare) for colour in each["copies"]["the window of the game"]),
        "in no list, the game is": marked["owned"] and not marked["offered"] and marked["found"],
        "clicks go through": all(marked["clicks"]) and marked["still in front"],
        "where it belongs": marked["within"] and all(abs(marked["pages"][page][at] - size) <= 2 for page, wanted in (("/bar/top", (600, 220)), ("/bar/chat", (336, 200))) for at, size in enumerate(wanted)),
        "the game stays as it is": marked["pages"]["game"][2] == bare["pages"]["game"][2] == 1,
    }


def try_technique(port: int) -> list[str]:
    """What is wrong with the way people get; the others are measured and printed."""
    wrong, good = [], []
    try:
        measure_marks()
    except Exception as error:  # noqa: BLE001 - only measured
        print("MEASURED: nothing about the mark by itself:", repr(error))
    with tempfile.TemporaryDirectory(prefix="tiknova-trial-", ignore_cleanup_errors=True) as folder:
        program = build_trial(folder)
        for name, way in WAYS.items():
            print(f"\n── {name} ──", flush=True)
            try:
                facts = [look(program, port, way, bare) for bare in (False, True)]
            except Exception as error:  # noqa: BLE001 - the other ways are measured all the same: a round on GitHub takes a while
                print("WRONG:", repr(error), flush=True)
                if not way:
                    wrong.append(f"{name}: {error!r}")
                continue
            for title, one in zip(("with the mark", "without it"), facts):
                print(title + ":", json.dumps(one), flush=True)
            answers = judge(*facts)
            for what, answer in answers.items():
                print("  yes " if answer else "  NO  ", what)
            if all(answers.values()):
                good.append(name)
            elif not way:
                wrong += [f"{name}: not {what}" for what, answer in answers.items() if not answer]
    print("\nTHESE WAYS WORK:", ", ".join(good) or "none; the bar cannot be built like this", flush=True)
    if wrong:
        print("THE WAY IT IS BUILT DOES NOT:", "; ".join(wrong), flush=True)
    return wrong


# ── The panel, with all of TikNova ───────────────────────────────────────────

RED, BLUE, LIGHT, DARK = (224, 32, 32), (0, 64, 224), (248, 248, 248), (8, 8, 8)
# Where which colour is, in shares of the page: an edge on both sides that the panel must not show, one spot at the very top, and one in the middle that changes.
SPOTS = {"left": (0, 0, .1, 1), "right": (.9, 0, 1, 1), "top": (.46, 0, .54, .08), "moves": (.46, .45, .54, .6)}
LAMP_PAGE = """<!DOCTYPE html><title>Lamplighter</title><body style="margin:0;background:rgb%s">%s<script>
let frames = 0, last = "", keys = 0; const say = function (what) { fetch("/test/said", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(what) }); };
const turn = function () { frames += 1; document.getElementById("moves").style.background = Math.floor(frames / 20) %% 2 ? "rgb%s" : "rgb%s"; requestAnimationFrame(turn); }; turn();
const window_ = window.chrome && window.chrome.webview;
if (window_) { window_.addEventListener("message", function (event) { last = String(event.data); say({ heard: last }); }); window_.postMessage("here"); }
addEventListener("keydown", function (event) { keys += 1; say({ key: event.key, repeat: event.repeat }); });
addEventListener("mousedown", function (event) { say({ click: [event.screenX, event.screenY] }); });
setInterval(function () { say({ frames: frames, focus: document.hasFocus() }); }, 250);
</script>""" % (GAME, "".join(f'<i id="{name}" style="position:fixed;left:{left:.0%};top:{top:.0%};width:{right - left:.0%};height:{bottom - top:.0%};background:rgb{RED if name == "top" else BLUE}"></i>' for name, (left, top, right, bottom) in SPOTS.items()), LIGHT, DARK)
notes: list[str] = []


def key(code: int, seconds: float = 0) -> None:
    """Press a key and let it go. Held, it repeats, the mouse moves and another key goes down meanwhile."""
    user32.keybd_event(code, 0, 0, 0)
    end, step = time.monotonic() + seconds, 0
    while time.monotonic() < end:
        time.sleep(.03)
        step += 1
        user32.keybd_event(code, 0, 0, 0)
        user32.mouse_event(1, 2 if step % 2 else -2 & 0xFFFFFFFF, 0, 0, 0)
        if step == 20:
            user32.keybd_event(0x57, 0, 0, 0)                                   # W, which drives
            user32.keybd_event(0x57, 0, 2, 0)
    user32.keybd_event(code, 0, 2, 0)


class Desk:
    """TikNova, one game, and what can be seen of them."""

    def __init__(self, port: int, folder: str, told: list):
        import webview
        from real_preview import LiveStudio

        from tiknova import cockpit, play, preview, previewwindow
        self.port, self.folder, self.cockpit, self.play, self.preview, self.toolkit, self.told = port, folder, cockpit, play, preview, webview, told      # told: what the page of the game has said
        self.main = until(previewwindow.owner, "TikNova has no window", 40)
        self.studio = LiveStudio(folder)
        self.ask("/api/cockpit", {"on": True})
        self.game = self.window = None
        self.open()

    def ask(self, path: str, data: dict | None = None) -> dict:
        import urllib.request
        origin = f"http://127.0.0.1:{self.port}"
        request = urllib.request.Request(origin + path, None if data is None else json.dumps(data).encode(), {"Content-Type": "application/json", "Origin": origin})
        with urllib.request.urlopen(request, timeout=60) as answer:
            return json.loads(answer.read())

    def open(self) -> None:
        assert self.ask("/api/play/open", {"game": "lamp", "shape": "landscape"})["window"] == "app", "the game did not open"
        self.window = self.play._windows["lamp"]
        self.game = self.window.handle
        assert self.game, "the game did not say which window is its own"
        user32.SetWindowPos(self.game, None, 20, 20, 900, 600, 0x0014)
        until(lambda: any("frames" in one for one in self.told), "the page of the game does not load", 40)
        self.to_game()
        until(lambda: len(bars("Lamplighter")) == 2, f"there are {len(bars('Lamplighter'))} windows of the bar", 40)

    def close(self) -> None:
        self.studio.process.kill()
        self.play.close_all()

    def panel(self) -> str:
        return self.cockpit._now.panel or ("moving" if self.cockpit._now.moving else "")

    def last(self, what: str):
        return next((one[what] for one in reversed(self.told) if what in one), None)

    def to_game(self) -> None:
        """As somebody who plays: the window is in front, and its page has the keyboard."""
        front(self.game)
        left, top, right, _bottom = inside_of(self.game)
        click((left + (right - left) // 5, top + 40))
        until(lambda: user32.GetForegroundWindow() == self.game and self.last("focus"), "the page of the game does not get the keyboard")

    def f8(self, wanted: str, seconds: float = 0) -> None:
        begun = time.monotonic()
        key(0x77, seconds)
        try:
            until(lambda: self.panel() == wanted, f"F8 was pressed, and the panel is {self.panel()!r}, not {wanted!r}; in front is {title_and_kind(user32.GetForegroundWindow())}", 8)
        except AssertionError:
            if wanted or user32.GetForegroundWindow() != self.main:
                raise
            left, top, right, _bottom = inside_of(self.main)                    # is it the keyboard? Then it is that which has to be repaired
            click((left + (right - left) * 3 // 5, top + 3))
            time.sleep(.5)
            key(0x77)
            until(lambda: not self.panel(), "F8 does not close the panel, not even after a click into it", 8)
            raise AssertionError("F8 closes the panel only after a click into it: its page did not get the keyboard") from None
        if not seconds:
            print(f"MEASURED: the panel was {'there' if wanted else 'gone'} after {(time.monotonic() - begun) * 1000:.0f} ms")

    def points(self) -> list[tuple]:
        """Places all over the game, and the colour each of them has in it."""
        left, top, right, bottom = inside_of(self.game)
        found = []
        for across in range(1, 20):
            for down in range(1, 14):
                x, y = across / 20, down / 14
                spot = next((name for name, (from_x, from_y, to_x, to_y) in SPOTS.items() if from_x - .02 < x < to_x + .02 and from_y - .02 < y < to_y + .02), "")
                if spot != "moves" and not (spot and not (SPOTS[spot][0] + .02 < x < SPOTS[spot][2] - .02 and SPOTS[spot][1] + .02 <= y + .02)):
                    found.append(((int(left + x * (right - left)), int(top + y * (bottom - top))), GAME if not spot else RED if spot == "top" else BLUE))
        return found

    def share_seen(self) -> dict:
        """How much of the game is as it should be in a copy of the screen, although the bar and the panel lie over it."""
        places = self.points()
        ways = {"a copy of the screen": copied([place for place, _ in places]), "the window of the game": copied([place for place, _ in places], self.game)}
        if other := duplicated([place for place, _ in places]):
            ways["Desktop Duplication"] = other
        return {name: round(sum(like(colour, wanted) for colour, (_, wanted) in zip(seen, places)) / len(places), 3) for name, seen in ways.items()}

    def strangers(self) -> set:
        """Windows over the game that Windows would show in a recording: every one that can be seen and has no mark, whichever program it belongs to."""
        left, top, right, bottom = box_of(self.game)
        found = set()
        for handle in every(lambda one: not cloaked(one)):
            if handle == self.game:
                break
            box = box_of(handle)
            if box[0] < right and box[2] > left and box[1] < bottom and box[3] > top and box[2] - box[0] > 1 and mark_of(handle) != UNSEEN:
                found.add((handle, *title_and_kind(handle)))
        return found

    def looks(self) -> tuple:
        """Everything of TikNova's window that must be the same afterwards."""
        above, order = every(lambda _one: True), []
        for handle in above:
            if handle in (self.main, self.game):
                order.append("TikNova" if handle == self.main else "game")
        return box_of(self.main), user32.GetWindowLongPtrW(self.main, -16) & 0xFFFFFFFF, user32.GetWindowLongPtrW(self.main, -20) & 0xFFFFFFFF, bool(user32.IsIconic(self.main)), mark_of(self.main), tuple(order)

    def place(self) -> tuple:
        """Where the picture of the game lies on the screen."""
        share, (left, top, right, bottom) = self.preview._now.beside[1], inside_of(self.main)
        return (int(left + share[0] * (right - left)), int(top + share[1] * (bottom - top)), int(left + (share[0] + share[2]) * (right - left)), int(top + (share[1] + share[3]) * (bottom - top)))


def title_and_kind(window: int) -> tuple:
    return text_of(window, user32.GetWindowTextW), text_of(window, user32.GetClassNameW)


def work_area() -> tuple:
    box = wintypes.RECT()
    user32.SystemParametersInfoW(48, 0, ctypes.byref(box), 0)
    return box.left, box.top, box.right, box.bottom


def signs() -> list[int]:
    """The small signs of the preview: layered windows of its program."""
    return every(lambda handle: text_of(handle, user32.GetClassNameW) == "TikNovaPreview" and user32.GetWindowLongPtrW(handle, -20) & 0x00080000)


def try_bar(desk: Desk) -> None:
    """It lies where it belongs, wherever the game goes, and nobody else sees it."""
    def fits() -> bool:
        inside, both = inside_of(desk.game), [box_of(one) for one in bars("Lamplighter")]
        top = min(both, key=lambda box: box[1], default=None)
        return bool(both) and all(inside[0] <= box[0] and inside[1] <= box[1] and box[2] <= inside[2] and box[3] <= inside[3] for box in both) and top[1] == inside[1] and abs(top[0] + top[2] - inside[0] - inside[2]) <= 3
    until(fits, f"the bar is at {[box_of(one) for one in bars('Lamplighter')]}, the game at {inside_of(desk.game)}")
    assert all(mark_of(one) == UNSEEN and user32.GetWindow(one, 4) == desk.game for one in bars("Lamplighter")), "a window of the bar has no mark, or does not belong to the game"
    assert not set(bars("Lamplighter")) & set(offered()) and desk.game in offered(), "the bar can be chosen for capturing, or the game cannot"
    shares = desk.share_seen()
    print("with the bar over it, of the game is as it should be:", shares)
    assert min(shares.values()) == 1, "something lies over the game in a recording"
    for how in ((60, 50, 760, 560), (10, 10, 940, 620)):
        user32.SetWindowPos(desk.game, None, *how, 0x0014)
        until(fits, f"the game went to {how}, the bar is at {[box_of(one) for one in bars('Lamplighter')]}")
    before = box_of(desk.game)
    desk.window.toggle_fullscreen()
    until(lambda: box_of(desk.game)[2] >= user32.GetSystemMetrics(0) and fits(), "the game fills the screen, and the bar is somewhere else")
    desk.window.toggle_fullscreen()
    until(lambda: box_of(desk.game) == before and fits(), "the game is small again, and the bar is somewhere else")
    user32.ShowWindow(desk.game, 6)
    until(lambda: not bars("Lamplighter"), "the game is minimised, and the bar stays")
    user32.ShowWindow(desk.game, 9)
    until(lambda: len(bars("Lamplighter")) == 2 and fits(), "the game is back, and the bar is not")
    print("the bar goes with the game")


def try_panel(desk: Desk) -> None:
    """F8 in the game and F8 in the panel, and everything is as it was, however TikNova's window was before."""
    for how, show in (("normal", 9), ("maximised", 3), ("minimised", 6)):
        user32.ShowWindow(desk.main, show)
        time.sleep(.7)
        desk.to_game()
        before, game, ours = desk.looks(), box_of(desk.game), desk.strangers()
        desk.f8("open")
        assert user32.GetForegroundWindow() == desk.main, "TikNova is not in front"
        assert box_of(desk.main) == work_area(), f"the panel is at {box_of(desk.main)}, and there is room at {work_area()}"
        assert box_of(desk.game) == game, "the window of the game was moved"
        until(lambda: desk.last("heard") and desk.last("heard").split()[3] == "1", f"the page of the game was not told that the wheel is lent: {desk.last('heard')}")
        until(lambda: desk.preview.beside_state() == "on", f"the picture of the game is {desk.preview.beside_state()!r}")
        assert desk.strangers() <= ours, f"these windows would be in a recording: {desk.strangers() - ours}"
        shares = desk.share_seen()
        print(f"with the panel over it (TikNova was {how}), of the game is as it should be:", shares)
        assert min(shares.values()) == 1, "the panel lies over the game in a recording"
        frames = desk.last("frames")
        time.sleep(3)
        print(f"MEASURED: covered by the panel the game draws {(desk.last('frames') - frames) / 3:.0f} pictures a second")
        assert desk.last("frames") - frames > 15, "a game that is covered stands still"
        desk.f8("")
        until(lambda: user32.GetForegroundWindow() == desk.game, "the game is not in front again")
        until(lambda: desk.looks() == before, f"TikNova was {before} and is {desk.looks()}", 5)
        until(lambda: desk.last("heard").split()[3] == "0", "the wheel was not given back")
        assert box_of(desk.game) == game, "the window of the game was moved"
        print(f"TikNova was {how} and is so again")
    user32.ShowWindow(desk.main, 9)
    desk.to_game()
    before = desk.looks()
    desk.f8("open")
    user32.ShowWindow(desk.main, 6)                                             # by a click on it in the taskbar
    desk.to_game()
    until(lambda: not desk.panel() and mark_of(desk.main) == 0, "TikNova was minimised while it was the panel, and it still is one", 5)
    assert user32.IsIconic(desk.main), f"it is at {box_of(desk.main)}"
    user32.ShowWindow(desk.main, 9)
    until(lambda: desk.looks()[:3] == before[:3], f"TikNova was {before} and is {desk.looks()} after it was minimised as the panel", 5)
    desk.to_game()
    desk.f8("open", 2)                                                          # held, with the mouse moving and another key
    time.sleep(1)
    assert desk.panel() == "open", "F8 was held, and the panel went away again"
    user32.PostMessageW(desk.main, 0x0010, 0, 0)                                # what Alt and F4 do
    until(lambda: not desk.panel(), "Alt and F4 do not close the panel")
    assert user32.IsWindow(desk.main), "Alt and F4 have closed TikNova"
    desk.to_game()
    before = desk.looks()
    desk.window.toggle_fullscreen()
    until(lambda: box_of(desk.game)[2] >= user32.GetSystemMetrics(0), "the game does not fill the screen")
    full = box_of(desk.game)
    desk.f8("open")
    assert box_of(desk.main) == full, f"the game fills the screen, and the panel is at {box_of(desk.main)}"
    corner, begun = (full[0] + 9, full[3] - 5), time.monotonic()                # where the taskbar is: Windows takes it away by itself, a moment after such a window came to the front
    try:
        until(lambda: on_top(corner) == desk.main, "", 3)
    except AssertionError:
        raise AssertionError(f"the game fills the screen, and over the panel lies {title_and_kind(on_top(corner))}") from None
    print(f"MEASURED: over a game that fills the screen nothing lay on the panel after {(time.monotonic() - begun) * 1000:.0f} ms")
    desk.f8("")
    until(lambda: box_of(desk.game) == full and user32.GetForegroundWindow() == desk.game and desk.looks()[:5] == before[:5], "after a game that fills the screen something is different")
    desk.window.toggle_fullscreen()
    until(lambda: box_of(desk.game) != full, "the game stays large")


def try_little_windows(desk: Desk) -> None:
    """The browser engine opens windows of its own for lists and hints, and they have no mark. In the panel there must be none."""
    desk.to_game()
    ours = desk.strangers()
    desk.f8("open")
    time.sleep(1)                                                               # until what is in it has come in
    found = desk.toolkit.windows[0].evaluate_js("""JSON.stringify([...document.querySelectorAll("select, button, a[href]")].map(function (one) { const box = one.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
        return box.width && one.contains(document.elementFromPoint(x, y)) ? [one.tagName, Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio)] : null; }).filter(Boolean))""")
    found = json.loads(found) if isinstance(found, str) else found
    left, top, *_ = inside_of(desk.main)
    lists, buttons = [one for one in found if one[0] == "SELECT"], [one for one in found if one[0] != "SELECT"]
    print(f"in the panel there are {len(lists)} lists and {len(buttons)} buttons that can be seen")
    assert buttons, "the panel is empty"
    for _, x, y in lists:
        click((left + x, top + y))
        time.sleep(.6)
        assert desk.strangers() <= ours, f"a list opens a window of its own: {desk.strangers() - ours}"
        key(0x1B)
    for _, x, y in buttons[::max(1, len(buttons) // 10)]:
        user32.SetCursorPos(left + x - 3, top + y)
        time.sleep(.1)
        user32.SetCursorPos(left + x, top + y)
        time.sleep(1.2)
        assert desk.strangers() <= ours, f"a hint opens a window of its own: {desk.strangers() - ours}"
    where = desk.toolkit.windows[0].evaluate_js("""(function () { const field = [...document.querySelectorAll('[data-bar="text"]')].find((one) => one.getClientRects().length), words = document.getElementById("ck-head").querySelector("b, h2, span"), box = words.getBoundingClientRect();
        field.focus(); getSelection().selectAllChildren(words);
        return JSON.stringify([[...document.querySelectorAll("input, textarea")].filter((one) => one.getAttribute("autocomplete") !== "off").length, Math.round((box.left + box.width / 2) * devicePixelRatio), Math.round((box.top + box.height / 2) * devicePixelRatio)]); })()""")
    offers, x, y = json.loads(where) if isinstance(where, str) else where
    assert not offers, f"{offers} fields would open a list of what was typed into them before"
    user32.SetCursorPos(left + x, top + y)                                      # the words are marked, and now they are dragged: Windows would draw them beside the mouse
    user32.mouse_event(2, 0, 0, 0, 0)
    try:
        for step in range(1, 20):
            user32.SetCursorPos(left + x + step * 4, top + y + step * 3)
            time.sleep(.05)
            assert desk.strangers() <= ours, f"what is dragged has a window of its own: {desk.strangers() - ours}"
    finally:
        user32.mouse_event(4, 0, 0, 0, 0)
    assert desk.panel() == "open", "the panel went away by itself"
    desk.f8("")


def try_way_there(desk: Desk) -> None:
    """F9 in the game leads to LIVE Studio, and the way back leads to the game: by F9, by the sign, and by a click on the game."""
    def there() -> bool:
        return title_and_kind(user32.GetForegroundWindow())[0] == "TikTok LIVE Studio" and bool(signs())

    def is_back() -> bool:
        if user32.GetForegroundWindow() != desk.game or signs() or not user32.RegisterHotKey(None, 77, 0x4000, 0x78):
            return False
        user32.UnregisterHotKey(None, 77)
        return True
    until(lambda: desk.cockpit._now.sent.get(desk.window, {}).get("keys", (0, 0, 0))[1], f"the game does not listen for F9: {desk.preview.told().get('switch')}", 20)
    for how in ("F9", "the sign", "a click on the game"):
        desk.to_game()
        key(0x78)
        until(there, f"F9 did not lead to LIVE Studio; in front is {title_and_kind(user32.GetForegroundWindow())}, the bar says {desk.cockpit._now.note!r}")
        assert not desk.panel(), "F9 has opened the panel"
        shares = desk.share_seen() if how == "F9" else None                     # LIVE Studio lies over the game now, so only the sign is looked for
        sign = signs()[0]
        print("the sign with the way back has the mark", hex(mark_of(sign)), shares or "")
        if how == "F9":
            key(0x78)
        elif how == "the sign":
            click(middle(sign))
        else:
            left, _top, _right, bottom = box_of(desk.game)
            click((left + 40, bottom - 60))
        until(is_back, f"{how} did not lead back to the game, or F9 or the sign stayed; in front is {title_and_kind(user32.GetForegroundWindow())}")
    print("there by F9, and back by F9, by the sign and by a click on the game")


def try_ends(desk: Desk) -> None:
    """The program of the preview, and then the game, end while the panel is open."""
    desk.to_game()
    before = desk.looks()
    desk.f8("open")
    until(lambda: desk.preview.beside_state() == "on", "there is no picture of the game")
    ours = desk.strangers()
    desk.preview._now.helper._process.kill()
    until(lambda: desk.preview.beside_state() != "on", "nobody noticed that the program of the preview has ended")
    until(lambda: desk.preview.beside_state() == "on", "the picture of the game does not come back", 40)
    assert desk.panel() == "open" and desk.strangers() <= ours, f"these windows would be in a recording: {desk.strangers() - ours}"
    desk.window._process.kill()
    until(lambda: not desk.panel(), "the game has ended, and the panel stays")
    until(lambda: desk.looks()[:4] == before[:4], f"TikNova was {before} and is {desk.looks()}", 5)
    assert user32.GetForegroundWindow() == desk.main, "the game has ended, and TikNova is not in front"
    time.sleep(2)
    assert mark_of(desk.main) == UNSEEN and desk.strangers() <= ours, "the game has ended, and all at once everybody sees TikNova"
    desk.told.clear()
    desk.open()                                                                 # she goes back into a game
    until(lambda: mark_of(desk.main) == 0, "TikNova is behind the game again, and still in no recording", 5)
    print("the preview may end, and the game too")


def try_without_mark(desk: Desk, program: str) -> None:
    """The counter-check. Without the mark a copy of the screen has to show the panel, the picture of the game and its sign. And only so can be looked at the picture."""
    from tiknova import panelwindow, previewwindow
    hidden, installed = panelwindow._hidden, previewwindow.installed
    panelwindow._hidden, previewwindow.installed, os.environ["TIKNOVA_TRIAL"] = lambda _system, _window: True, lambda: program, "bare"
    try:
        old = desk.preview._now.helper
        desk.preview._now.starts.clear()                                        # it has been ended by hand before
        old._process.kill()
        until(lambda: desk.preview._now.helper not in (old, None) and desk.preview._now.native == "yes", "the program of the preview does not start again", 40)
        desk.to_game()
        desk.f8("open")
        until(lambda: desk.preview.beside_state() == "on", "there is no picture of the game")
        time.sleep(1)
        shares = desk.share_seen()
        print("without the mark, of the game is as it should be:", shares)
        assert shares["a copy of the screen"] < .5, "without the mark the copy shows the game all the same, so the test proves nothing"
        left, top, right, bottom = desk.place()
        middle_of, seen = ((left + right) // 2, top + (bottom - top) * 52 // 100), set()
        around = [(left + 4, top + (bottom - top) // 3), (right - 5, top + (bottom - top) // 3), ((left + right) // 2, top + (bottom - top) // 4)]
        for _ in range(40):
            seen |= {name for name, colour in (("light", LIGHT), ("dark", DARK)) if like(copied([middle_of])[0], colour)}
            time.sleep(.1)
        colours = copied([*around, ((left + right) // 2, top + 3)])
        print("the picture of the game lies at", (left, top, right, bottom), "with", colours, "and its middle is", sorted(seen))
        assert seen == {"light", "dark"}, "the picture of the game does not move, or it shows another part of it"
        assert all(like(colour, GAME) for colour in colours[:3]), "it does not show the middle of the game from edge to edge"
        assert like(colours[3], RED), "it does not begin at the top of the game: the title bar may be in it"
        sign = [one for one in signs() if left <= middle(one)[0] <= right and top <= middle(one)[1] <= bottom]
        assert sign, "the sign on the picture is not there"
        ground = copied([(box_of(sign[0])[0] + 12, middle(sign[0])[1])])[0]
        assert not like(ground, GAME), f"the sign has no ground: {ground}"
        user32.SetCursorPos(*middle(sign[0]))
        click(((left + right) // 2, top + (bottom - top) // 4))
        until(lambda: not desk.panel() and user32.GetForegroundWindow() == desk.game, "a click on the picture does not lead back to the game")
    finally:
        panelwindow._hidden, previewwindow.installed = hidden, installed
        os.environ.pop("TIKNOVA_TRIAL", None)


def begin_again(desk: Desk) -> None:
    """After something went wrong: as every part finds it."""
    user32.UnregisterHotKey(None, 77)
    for code in (0x57, 0x77, 0x78):
        user32.keybd_event(code, 0, 2, 0)
    from tiknova.core import app
    with app.app_context():
        desk.cockpit._shut()
    desk.studio.tell("reset all")
    user32.ShowWindow(desk.main, 9)
    if not desk.window.open:
        desk.told.clear()
        desk.open()
    user32.ShowWindow(desk.game, 9)
    user32.SetWindowPos(desk.game, None, 20, 20, 900, 600, 0x0014)
    time.sleep(1)


def try_all(port: int, told: list) -> list[str]:
    wrong = []
    print("the screen has", user32.GetSystemMetrics(0), "x", user32.GetSystemMetrics(1), "dots, without the taskbar", work_area())
    with tempfile.TemporaryDirectory(prefix="tiknova-panel-", ignore_cleanup_errors=True) as folder:
        from tiknova import previewwindow
        program = build_trial(folder, previewwindow.NAME)
        desk = Desk(port, folder, told)
        try:
            for what, *more in ((try_bar,), (try_panel,), (try_little_windows,), (try_way_there,), (try_ends,), (try_without_mark, program)):
                print(f"\n── {what.__name__} ──", flush=True)
                try:
                    what(desk, *more)
                except Exception as error:  # noqa: BLE001 - the others are tried all the same: a round on GitHub takes a while
                    wrong.append(f"{what.__name__}: {error!r}")
                    print("WRONG:", wrong[-1], "\n--- the state:", {name: value for name, value in vars(desk.cockpit._now).items() if name not in ("told", "bar")}, "\n--- log:\n" + "\n".join(notes[-25:]), flush=True)
                    begin_again(desk)
        finally:
            desk.close()
    return wrong


def run_panel() -> None:
    """All of TikNova, in a process of its own: the window toolkit wants its first thread. Only what talks to the internet does not start."""
    import logging

    import app as launcher
    from flask import request
    from tiknova import cockpit, preview, server
    from tiknova.core import app, db, get_settings, logger, ok
    told, faults, late = [], [], threading.Timer(420, lambda: (print("it hangs\n--- log:\n" + "\n".join(notes[-40:]), flush=True), os._exit(1)))
    keep = logging.Handler()
    keep.emit = lambda record: notes.append(record.getMessage())
    logger.addHandler(keep)
    launcher._stream_would_notice = lambda: False                               # nobody is there to answer "Quit TikNova?"
    name = app.url_map.bind("").match("/overlay/lamp")[0]
    page = app.view_functions[name]
    app.view_functions[name] = lambda overlay_id: LAMP_PAGE if overlay_id == "lamp" else page(overlay_id)

    @app.route("/test/said", methods=["POST"])
    def said():
        told.append(request.get_json())
        return ok()
    server.init()
    with app.app_context():                                                     # else the guide for new streamers opens
        get_settings().tiktok_username = "tester"
        db.session.commit()
    listener = server.listen(0, wait_seconds=20)
    port = listener.getsockname()[1]
    threading.Thread(target=server.serve, args=(listener,), daemon=True).start()
    preview.start_background()
    cockpit.start_background()

    def check():
        import webview
        try:
            until(lambda: webview.windows and webview.windows[0].events.loaded.is_set(), "the dashboard did not load", 60)
            time.sleep(2)
            faults.extend(try_all(port, told))
        except Exception as error:  # noqa: BLE001 - told
            faults.append(repr(error))
            print("--- log:\n" + "\n".join(notes[-40:]))
        print("bar and panel do what they should" if not faults else "\n".join(["wrong:", *faults]), flush=True)
        os._exit(1 if faults else 0)
    late.daemon = True
    late.start()
    threading.Thread(target=check, daemon=True).start()
    if not launcher._open_window(f"http://127.0.0.1:{port}", launcher._NoSplash()):
        print("no window can be opened here")
        os._exit(3)
    os._exit(1)                                                                 # it was closed before the trial was over


if __name__ == "__main__":
    if "--duplicate" in sys.argv:
        print(json.dumps(duplicate(json.loads(sys.argv[-1]))), flush=True)        # the end below is so sudden that nothing else would be written
        os._exit(0)                                                             # nothing is given back by hand
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    user32.SetProcessDPIAware()
    if "--panel" in sys.argv:
        run_panel()
    part, faults = sys.argv[1] if len(sys.argv) > 1 else "", []
    if part != "panel":
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pages)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            faults = try_technique(server.server_address[1])
        except Exception as error:  # noqa: BLE001 - told
            faults = [repr(error)]
        print("the technique holds" if not faults else "\n".join(["wrong:", *faults]), flush=True)
    code = 0
    if part != "technique":
        with tempfile.TemporaryDirectory(prefix="tiknova-cockpit-", ignore_cleanup_errors=True) as data:
            code = subprocess.run([sys.executable, str(Path(__file__).resolve()), "--panel"], env={**os.environ, "TIKNOVA_DATA_DIR": data, "TIKNOVA_LANGUAGE": "en", "PYTHONIOENCODING": "utf-8"}).returncode
    sys.stdout.flush()
    os._exit(1 if faults or code not in (0, 3) else code)
