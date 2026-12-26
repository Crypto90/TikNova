"""Plays TikTok LIVE Studio or OBS on a real Windows: captures the window of a game, closes the game, opens it again, starts TikNova anew,
and says whether the capture ever took another window for it.

Run by test_round2_app.py, after scripts/build_game_windows.py. This process is the program that captures; TikNova runs in one of its own
(``--app``), because it is ended and started again. Ends with 0 when all is well, 1 when something was wrong, and 3 where no window can be
opened."""
import ctypes
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TITLE, PROGRAM, MAIN = "Lamplighter", "Lamplighter.exe", "TikNova"
PORT = 5391


# ── TikNova ──────────────────────────────────────────────────────────────────

def run_app() -> None:
    """The real start with the real pages, and a door to close the dashboard as a click on the cross does."""
    Path(os.environ["TIKNOVA_DATA_DIR"], "process").write_text(str(os.getpid()))        # in a virtual environment it is not the one that was started
    sys.path.insert(0, str(ROOT))
    import app as launcher
    from tiknova import server
    from tiknova.core import app, ok
    launcher._stream_would_notice = lambda: False                              # nobody is there to answer "Quit TikNova?"

    @app.route("/test/ready")
    def ready():
        import webview
        return ok(ready=bool(webview.windows and webview.windows[0].events.shown.is_set()))

    @app.route("/test/close")
    def close():
        import webview
        threading.Thread(target=webview.windows[0].destroy).start()          # Form.Close(), like the cross
        return ok()
    server.init()
    listener = server.listen(PORT, wait_seconds=20)
    threading.Thread(target=server.serve, args=(listener,), daemon=True).start()
    good = launcher._open_window(f"http://127.0.0.1:{PORT}", launcher._NoSplash())
    sys.stdout.flush()
    os._exit(0 if good else 3)


# ── The program that captures ────────────────────────────────────────────────

class Capture:
    """Looks for its window like OBS (libobs/util/windows/window-helpers.c): only when it has none, or the one it had is gone. ``rule``
    is what must fit: the kind of window (OBS and Streamlabs as they are set up), the title, or only the program, whatever its windows
    are called. How LIVE Studio does it is not written anywhere; it shows the program and the title."""

    def __init__(self, handle: int, rule: str):
        self.handle, self.rule = handle, rule
        self.kind, self.title, self.program = kind_of(handle), title_of(handle), program_of(handle)
        self.had = []

    def tick(self) -> int:
        if not user32.IsWindow(self.handle):
            rated = [(rating, place, handle) for place, handle in enumerate(windows()) if (rating := self.rate(handle)) is not None]
            self.handle = min(rated)[2] if rated else 0
            if self.handle:
                self.had.append((program_of(self.handle), title_of(self.handle)))
        return self.handle

    def rate(self, handle: int):
        same_kind, same_program, title = kind_of(handle) == self.kind, program_of(handle) == self.program, title_of(handle)
        if self.rule == "kind" and not same_kind or self.rule == "title" and title != self.title or self.rule == "program" and not same_program:
            return None
        return (0 if title == self.title else 1) + (0 if same_program else 0x1000)


def windows() -> list[int]:
    """What such a program offers for capturing, from front to back: visible, not minimised, no tool window, not hidden by the system."""
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HWND, wintypes.LPARAM)
    def each(handle, _):
        if user32.IsWindowVisible(handle) and not user32.IsIconic(handle) and not user32.GetWindowLongPtrW(handle, -20) & 0x80 and not cloaked(handle):
            box = wintypes.RECT()
            user32.GetClientRect(handle, ctypes.byref(box))
            if box.right and box.bottom:
                found.append(handle)
        return 1
    user32.EnumWindows(each, 0)
    return found


def cloaked(handle: int) -> bool:
    value = wintypes.DWORD()
    return ctypes.windll.dwmapi.DwmGetWindowAttribute(wintypes.HWND(handle), 14, ctypes.byref(value), 4) == 0 and bool(value.value)


def kind_of(handle: int) -> str:
    text = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(handle, text, 256)
    return text.value


def title_of(handle: int) -> str:
    text = ctypes.create_unicode_buffer(256)
    user32.GetWindowTextW(handle, text, 256)
    return text.value


def program_of(handle: int) -> str:
    """The name of its program, like OBS writes it down."""
    number, size, name = wintypes.DWORD(), wintypes.DWORD(1024), ctypes.create_unicode_buffer(1024)
    user32.GetWindowThreadProcessId(handle, ctypes.byref(number))
    process = kernel32.OpenProcess(0x1000, 0, number.value)
    if process:
        kernel32.QueryFullProcessImageNameW(process, 0, name, ctypes.byref(size))
        kernel32.CloseHandle(process)
    return os.path.basename(name.value)


def named(title: str) -> int:
    return next((handle for handle in windows() if title_of(handle) == title), 0)


def until(what, seconds: float, why: str):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if answer := what():
            return answer
        for capture in captures:                   # it never stops looking, and so it would find what is there only for a moment
            capture.tick()
        time.sleep(.02)
    raise AssertionError(why)


def ask(path: str, data: dict | None = None) -> dict:
    request = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", None if data is None else json.dumps(data).encode(), {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{PORT}"})
    with urllib.request.urlopen(request, timeout=60) as answer:
        return json.loads(answer.read())


def box_of(handle: int) -> tuple:
    box = wintypes.RECT()
    user32.GetWindowRect(handle, ctypes.byref(box))
    return box.left, box.top, box.right - box.left, box.bottom - box.top


def colours(handle: int) -> int:
    """How many different colours the window shows when it is copied, to tell a page from an empty surface."""
    _left, _top, width, height = box_of(handle)
    screen = user32.GetDC(None)
    memory = gdi32.CreateCompatibleDC(screen)
    bitmap = gdi32.CreateCompatibleBitmap(screen, width, height)
    gdi32.SelectObject(memory, bitmap)
    user32.PrintWindow(handle, memory, 2)          # PW_RENDERFULLCONTENT
    seen = {gdi32.GetPixel(memory, x, y) for x in range(20, width - 20, 23) for y in range(60, height - 20, 23)}
    gdi32.DeleteObject(bitmap)
    gdi32.DeleteDC(memory)
    user32.ReleaseDC(None, screen)
    return len(seen)


def running(name: str) -> bool:
    return name.lower() in subprocess.run(["tasklist", "/fo", "csv", "/nh"], capture_output=True, text=True, errors="replace").stdout.lower()


def start(folder: str) -> subprocess.Popen:
    note = Path(folder, "process")
    note.unlink(missing_ok=True)
    process = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "--app"], env={**os.environ, "TIKNOVA_DATA_DIR": folder, "TIKNOVA_LANGUAGE": "en", "PYTHONIOENCODING": "utf-8"}, stdout=log, stderr=subprocess.STDOUT)
    until(note.exists, 30, "TikNova did not start")
    until(lambda: named(MAIN) or process.poll() is not None, 60, "the dashboard did not appear")
    if process.poll() == 3:
        print("TikNova says that no window can be opened here")
        sys.exit(3)
    assert process.poll() is None, f"TikNova ended with {process.returncode}"
    until(lambda: ask("/test/ready")["ready"], 30, "the dashboard is not ready")
    return process


def play(shape: str) -> int:
    before = named(TITLE)
    assert not before, "the window of the game is still there"
    assert ask("/api/play/open", {"game": "lamp", "shape": shape})["window"] == "app", "the game did not open in the app"
    game = until(lambda: named(TITLE), 10, "the window of the game did not appear")
    assert (program_of(game), kind_of(game)) == (PROGRAM, TITLE), f"the game is a window of {program_of(game)}, of the kind {kind_of(game)}"
    return game


def end(process: subprocess.Popen) -> None:
    ask("/test/close")
    assert process.wait(40) == 0, "TikNova did not end with its dashboard"
    until(lambda: not running(PROGRAM), 10, "the program of the game goes on without TikNova")


def gone_within(game: int, seconds: float) -> bool:
    try:
        return until(lambda: not user32.IsWindow(game), seconds, "it is still there")
    except AssertionError:
        return False


def close(game: int, wait: bool = True) -> None:
    # In the first moments of a game Windows itself now and then swallows a press on the cross: it never reaches the window, which goes on as if
    # nothing had been pressed (measured on 26 Dec 2026: about one closing in ten, a few milliseconds after the game was there). Somebody at the
    # computer presses again, and so does this. A game that hangs, or does not want to close, is found all the same.
    for press in range(3):
        user32.PostMessageW(game, 0x0112, 0xF060, 0)   # WM_SYSCOMMAND, SC_CLOSE: the cross
        if gone_within(game, 3 if press < 2 else 10):
            break
        print("a press on the cross was lost" if press < 2 else "three presses on the cross did nothing")
    assert not user32.IsWindow(game), "the game did not close"
    if wait:
        until(lambda: not running(PROGRAM), 10, "the program of the game did not end")
        time.sleep(1)


def near(one: tuple, other: tuple) -> bool:
    return all(abs(a - b) <= 1 for a, b in zip(one, other))


def check(folder: str) -> None:
    process = start(folder)
    try:
        main = named(MAIN)
        game = play("landscape")
        captures.extend(Capture(game, rule) for rule in ("kind", "title", "program"))
        print("the dashboard:", program_of(main), kind_of(main), "the game:", program_of(game), kind_of(game), box_of(game), "in front:", user32.GetForegroundWindow() == game)
        until(lambda: colours(game) > 3, 40, "the window of the game stays empty")
        print("the game shows", colours(game), "colours")
        user32.SetWindowPos(game, None, 60, 40, 900, 620, 0x0014)
        time.sleep(.5)
        where = box_of(game)

        for turn in range(3):
            close(game, wait=turn != 1)                             # the second time the button is pressed a moment after closing
            assert [capture.tick() for capture in captures] == [0, 0, 0], f"the capture went to {[capture.had for capture in captures]}"
            assert ask("/api/play")["remembered"] == ["lamp"]
            game = play("front" if turn == 1 else "last")
            until(lambda: near(box_of(game), where), 5, f"the game was at {where} and came back at {box_of(game)}")
            until(lambda: all(capture.tick() == game for capture in captures), 5, f"the capture has {[title_of(capture.handle) for capture in captures]}")
            print("closed and open again", turn, box_of(game))

        ask("/api/play/fullscreen", {"game": "lamp"})
        screen = (0, 0, user32.GetSystemMetrics(0), user32.GetSystemMetrics(1))
        until(lambda: box_of(game) == screen, 5, f"the game does not fill the screen {screen}: {box_of(game)}")
        ask("/api/play/fullscreen", {"game": "lamp"})
        until(lambda: near(box_of(game), where), 5, f"after filling the screen the game is at {box_of(game)}")
        user32.ShowWindow(game, 3)                                  # maximised
        until(lambda: user32.IsZoomed(game) and not near(box_of(game), where), 5, "the game cannot be maximised")
        time.sleep(.5)
        large = box_of(game)
        ask("/api/play/fullscreen", {"game": "lamp"})
        until(lambda: box_of(game) == screen, 5, f"a maximised game does not fill the screen: {box_of(game)}")
        ask("/api/play/fullscreen", {"game": "lamp"})
        until(lambda: near(box_of(game), large), 5, f"a maximised game was at {large} and came back at {box_of(game)}")
        user32.ShowWindow(game, 9)
        until(lambda: near(box_of(game), where), 5, f"no longer maximised the game is at {box_of(game)}")
        time.sleep(.5)
        ask("/api/play/fullscreen", {"game": "lamp"})
        until(lambda: box_of(game) == screen, 5, "the game does not fill the screen a second time")
        close(game)
        game = play("last")
        until(lambda: near(box_of(game), where), 5, f"closed while it filled the screen, the game came back at {box_of(game)}")
        user32.ShowWindow(game, 6)                                  # minimised
        ask("/api/play/open", {"game": "lamp", "shape": "front"})
        until(lambda: not user32.IsIconic(game), 5, "a minimised game does not come to the front")
        ask("/api/play/open", {"game": "lamp", "shape": "portrait"})
        until(lambda: box_of(game)[2] < box_of(game)[3], 5, "the game does not take another shape")
        user32.SetWindowPos(game, None, *where, 0x0014)
        time.sleep(.5)

        end(process)                                                # with the game open
        time.sleep(1)
        assert [capture.tick() for capture in captures] == [0, 0, 0], f"the capture went to {[capture.had for capture in captures]}"
        process = start(folder)
        time.sleep(2)
        assert [capture.tick() for capture in captures] == [0, 0, 0], f"after a new start the capture went to {[capture.had for capture in captures]}"
        game = play("last")
        until(lambda: near(box_of(game), where), 5, f"after a new start the game was at {where} and came back at {box_of(game)}")
        until(lambda: all(capture.tick() == game for capture in captures), 5, "after a new start the capture does not find the game")
        process.kill()                                              # TikNova crashes
        until(lambda: not running(PROGRAM), 10, "the program of the game goes on after a crash of TikNova")
        for capture in captures:
            assert set(capture.had) == {(PROGRAM, TITLE)}, f"by {capture.rule} the capture had {capture.had}"
    finally:
        if process.poll() is None:
            process.kill()


if __name__ == "__main__":
    if "--app" in sys.argv:
        run_app()
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    from ctypes import wintypes
    user32, gdi32, kernel32, captures = ctypes.WinDLL("user32"), ctypes.WinDLL("gdi32"), ctypes.WinDLL("kernel32"), []
    for library, name, answer, *takes in ((user32, "GetWindowLongPtrW", ctypes.c_ssize_t, wintypes.HWND, ctypes.c_int), (user32, "GetForegroundWindow", wintypes.HWND),
                                          (user32, "PostMessageW", ctypes.c_int, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM), (user32, "GetDC", wintypes.HDC, wintypes.HWND),
                                          (user32, "SetWindowPos", ctypes.c_int, wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT),
                                          (user32, "PrintWindow", ctypes.c_int, wintypes.HWND, wintypes.HDC, wintypes.UINT), (user32, "ReleaseDC", ctypes.c_int, wintypes.HWND, wintypes.HDC),
                                          (gdi32, "CreateCompatibleDC", wintypes.HDC, wintypes.HDC), (gdi32, "CreateCompatibleBitmap", wintypes.HBITMAP, wintypes.HDC, ctypes.c_int, ctypes.c_int),
                                          (gdi32, "SelectObject", wintypes.HGDIOBJ, wintypes.HDC, wintypes.HGDIOBJ), (gdi32, "GetPixel", wintypes.COLORREF, wintypes.HDC, ctypes.c_int, ctypes.c_int),
                                          (gdi32, "DeleteObject", ctypes.c_int, wintypes.HGDIOBJ), (gdi32, "DeleteDC", ctypes.c_int, wintypes.HDC),
                                          (kernel32, "OpenProcess", wintypes.HANDLE, wintypes.DWORD, ctypes.c_int, wintypes.DWORD), (kernel32, "CloseHandle", ctypes.c_int, wintypes.HANDLE),
                                          (kernel32, "QueryFullProcessImageNameW", ctypes.c_int, wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD))):
        function = getattr(library, name)
        function.restype, function.argtypes = answer, takes
    user32.SetProcessDPIAware()
    with tempfile.TemporaryDirectory(prefix="tiknova-capture-", ignore_cleanup_errors=True) as data, open(os.path.join(data, "said.txt"), "w+", encoding="utf-8", errors="replace") as log:
        try:
            check(data)
            print("the capture never had another window than the one of the game")
        except Exception as error:  # noqa: BLE001 - told, with what TikNova said
            log.seek(0)
            print(repr(error), "\n--- TikNova:\n", log.read()[-6000:])
            sys.exit(1)
