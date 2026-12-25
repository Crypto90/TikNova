"""Opens a game's window and another picture of it with the real toolkit of this computer: the page opens the second window, draws into it
and finds out that it is closed; the window has its title, its size and its place.

    python tests/real_pictures.py [<seconds to look at it>]

Run by test_pictures.py in a process of its own, because the toolkit wants the main thread. Ends with 0 when all is well, 1 when something
was wrong, and 3 where no window can be opened. On Windows it uses the program of the game, so scripts/build_game_windows.py comes first."""
import http.server
import json
import os
import sys
import tempfile
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("TIKNOVA_DATA_DIR", tempfile.mkdtemp(prefix="tiknova-pictures-"))
import webview  # noqa: E402

from tiknova import gamewindow, picturewindow  # noqa: E402
from tiknova import window as desktop  # noqa: E402

LOOK = float(sys.argv[1]) if len(sys.argv) > 1 else 0
in_turn = sys.platform.startswith("linux") or "in-turn" in sys.argv[2:]
result = {"code": 3, "said": "nothing was shown within 60 seconds"}
heard, moved, wants, refused = {}, [], [], []

GAME = """<!DOCTYPE html><title>game</title><body style="margin:0;background:#050917"><canvas id="c" width="600" height="600" style="width:100vw;height:100vh"></canvas><script>
const g = document.getElementById("c").getContext("2d"); let other = null, shown = 0, film = null, two = [];
const tell = function (what) { fetch("/say", { method: "POST", body: JSON.stringify(what) }); };
setInterval(function () { shown += 1; g.fillStyle = "hsl(" + shown * 3 % 360 + " 80% 50%)"; g.fillRect(0, 0, 600, 600); }, 16);
const look = async function () {
  const want = await (await fetch("/want")).json();
  if (want === "close" && other) other.close();
  if (want === "open") { film = null; other = window.open("/view?view=tall&app=1", "other", "popup=1,width=300,height=500"); tell({ opened: !!other }); }
  if (/^open /.test(want)) want.split(" ").slice(1).forEach(function (kind) { two.push(window.open("/view?view=" + kind + "&app=1", "two" + kind, "popup=1,width=300,height=300")); });
  if (want === "neither") two.forEach(function (one) { if (one) one.close(); });
  if (two.length) tell({ two: two.map(function (one) { return !one ? "no window" : one.closed ? "closed" : [one.innerWidth, one.innerHeight]; }) });
  if (other) tell({ closed: other.closed, there: !!(other.closed ? 0 : other.ready), size: other.closed ? null : [other.innerWidth, other.innerHeight, other.devicePixelRatio], hidden: other.closed ? null : other.document.hidden, frames: other.closed ? null : other.frames_ });
  if (other && !other.closed && other.ready && !film && document.getElementById("c").captureStream) { film = other.document.createElement("video"); film.muted = true; film.style.cssText = "width:100vw;height:100vh;object-fit:fill"; other.document.body.appendChild(film); film.srcObject = document.getElementById("c").captureStream(); film.play(); }
  if (film && !other.closed) { const g2 = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); g2.canvas.width = g2.canvas.height = 1; g2.drawImage(film, 0, 0, 1, 1); tell({ film: film.currentTime, colour: Array.from(g2.getImageData(0, 0, 1, 1).data).join() }); }
  setTimeout(look, 200);
};
look();
</script>"""
VIEW = """<!DOCTYPE html><title>view</title><body style="margin:0;background:#071022"><script>
let frames_ = 0; window.frames_ = 0; const turn = function () { window.frames_ += 1; requestAnimationFrame(turn); }; turn(); window.ready = !!window.opener;
</script>"""


class Pages(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        page = json.dumps(wants.pop(0) if wants else "") if self.path == "/want" else VIEW if self.path.startswith("/view") else GAME
        data = page.encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json" if self.path == "/want" else "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        heard.update(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(204)
        self.end_headers()

    def log_message(self, *_args):
        pass


def until(what, why: str, seconds: float = 20):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if answer := what():
            return answer
        time.sleep(.05)
    raise AssertionError(f"{why}; heard {heard}, moved {moved[-3:]}")


def locked() -> bool:
    """Is the screen of this Mac locked?"""
    if sys.platform != "darwin":
        return False
    from Quartz import CGSessionCopyCurrentDictionary
    return bool((CGSessionCopyCurrentDictionary() or {}).get("CGSSessionScreenIsLocked"))


def check(main):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pages)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{server.server_address[1]}/"
    try:
        if not main.events.shown.wait(40):
            return
        result.update(code=1, said="it took too long")
        place = {"width": 640, "height": 420, "x": 60, "y": 60}
        note = lambda *told: moved.append(told[-1])  # noqa: E731
        if program := gamewindow.installed("VacuumAdventure"):
            game = gamewindow.GameWindow(program, address, place, lambda _w: None, lambda _w: None, note)
            assert game.appeared(), "the game's window did not appear"

            def expect(there, dots=None, kind="tall"):
                game.picture(kind, there, dots)
        else:
            if sys.platform == "win32":
                raise AssertionError("needs the programs: python scripts/build_game_windows.py")
            game = webview.create_window("A game", address, background_color="#050917", **place)
            assert game.events.shown.wait(40), "a second window did not appear"
            game.events.closed += lambda: picturewindow.close(game)               # as in tiknova/play.py

            def expect(there, dots=None, kind="tall"):
                if not picturewindow.expect(game, kind, "VacuumAdventure " + {"tall": "TikTok", "wide": "Twitch"}[kind], there, dots, note):
                    refused.append(kind)

        # Both at once, as when a game starts with both switched on: two requests announce them in the same moment, and nothing has been made ready yet.
        # Qt does not say which one it is asked for, so there the last one announced has to be the one that comes: one after the other, as static/js/pictures.js does it everywhere.
        ask = [threading.Thread(target=expect, args=(there, None, kind)) for kind, there in (("tall", {"width": 270, "height": 480}), ("wide", {"width": 480, "height": 270}))]
        if in_turn:
            for one, kind, size in zip(ask, ("tall", "wide"), ([270, 480], [480, 270]), strict=True):
                one.start()
                one.join(20)
                wants.append("open " + kind)
                until(lambda: refused or size in (heard.get("two") or []), f"the {kind} one did not open in its size")  # noqa: B023 - asked before the next turn
        else:
            [one.start() for one in ask]
            [one.join(20) for one in ask]
            wants.append("open tall wide")
        assert not refused, f"no way to open {refused}"
        until(lambda: heard.get("two") == [[270, 480], [480, 270]], "not both of them opened, each in its own size")
        print("both at once", heard["two"])
        wants.append("neither")
        until(lambda: heard.get("two") == ["closed", "closed"], "the game does not see that both are closed")

        def open_it(*how):
            moved.clear()
            heard.clear()
            expect(*how)
            wants.append("open")
            until(lambda: heard.get("there"), "the page did not get its other window, or that one does not know who opened it")
            return until(lambda: heard.get("size"), "it has no size")

        size = open_it({"width": 270, "height": 480})
        print("opened the first time", size, moved[-1:])
        until(lambda: heard["size"][:2] == [270, 480], "the picture has another size than it was given")
        first = until(lambda: moved and moved[-1], "nobody was told where it is")
        frames = heard["frames"]
        until(lambda: heard["frames"] > frames + 20, "it does not draw")
        if sys.platform == "darwin":                                              # there the game's drawing is shown as a film of itself
            seen = until(lambda: heard.get("colour"), "there is no film")
            until(lambda: heard["colour"] != seen, "the picture of the game does not move in it")
        time.sleep(LOOK)
        there = {"x": 120, "y": 90, "width": 292, "height": 519}
        wants.append("close")
        until(lambda: heard.get("closed"), "the game does not see that its other window is closed")
        open_it(there)
        until(lambda: moved and all(abs(moved[-1][key] - there[key]) <= 1.01 for key in ("x", "y")), f"it did not come back at {there}")
        until(lambda: all(abs(heard["size"][n] - there[key]) <= 1.01 for n, key in enumerate(("width", "height"))), "it has another size than it was given")
        assert not can_be_pulled(), "its edges can be pulled at"
        print("came back at", moved[-1])
        if program:
            game.picture("tall", {"width": 270, "height": 480}, (1080, 1920))
        else:
            picturewindow.resize(game, "tall", {"width": 270, "height": 480}, (1080, 1920))
        until(lambda: [round(side * heard["size"][2]) for side in heard["size"][:2]] == [1080, 1920], "it is not as big as the stream")
        print("as big as the stream", heard["size"])
        if sys.platform == "darwin":
            covered(address)
        if not program:                                                           # as with the cross at its corner
            picturewindow.close(game)
            until(lambda: heard.get("closed"), "the game does not see that its other window is closed")
            print("closed, and the game knows")
            open_it(there)
        game.destroy()
        until(lambda: not picturewindow._open, "the other picture stayed open when the game was closed")
        result.update(code=0, said="all pictures were where they belong")
    except Exception as error:  # noqa: BLE001 - told below
        result.update(code=1, said=repr(error))
    finally:
        leave()


def can_be_pulled() -> bool:
    """Whether the system lets anybody change the size of the window."""
    if sys.platform == "win32":
        import ctypes
        find, style = ctypes.windll.user32.FindWindowW, ctypes.windll.user32.GetWindowLongW
        find.restype = ctypes.c_void_p
        there = find("VacuumAdventureTikTok", "VacuumAdventure TikTok")
        assert there, "nobody finds it by its name"
        return bool(style(ctypes.c_void_p(there), -16) & 0x00050000)
    window = next(iter(picturewindow._open.values())).native
    return bool(window.styleMask() & 8) if sys.platform == "darwin" else window.minimumSize() != window.maximumSize()


def covered(address):
    """Another window lies on top of it, as the game does in fullscreen: it must go on."""
    from webview.platforms import cocoa  # noqa: F401
    over = webview.create_window("On top", html="<body style='background:#300'></body>", x=0, y=0, width=1600, height=1100, on_top=True)
    assert over.events.shown.wait(20)
    time.sleep(2)
    frames, began, colours = heard["frames"], time.monotonic(), set()
    while time.monotonic() < began + 3:
        colours.add(heard["colour"])
        time.sleep(.05)
    print("covered: hidden", heard["hidden"], "·", round((heard["frames"] - frames) / (time.monotonic() - began)), "pictures a second ·", len(colours), "different ones seen in 3 seconds")
    assert not heard["hidden"] and heard["frames"] > frames + 60, "it stops while another window lies on top of it"
    if locked():                                     # then macOS slows down the game itself, with nothing on top of it just the same (measured 25 Dec 2026): this says nothing about the pictures
        print("the screen is locked, so how fluent it is cannot be judged")
    else:
        assert len(colours) > 5, "its picture stands still while another window lies on top of it"
    over.destroy()


def leave():
    print(result["said"], flush=True)
    os._exit(result["code"])                      # without waiting for the toolkit


if __name__ == "__main__":
    threading.Timer(200, leave).start()
    try:
        first = webview.create_window("TikNova", html="<body style='background:#050917'></body>", width=500, height=400)
        webview.start(check, first, **desktop.start_options())
    except Exception as error:  # noqa: BLE001 - a Linux without a window toolkit
        result["said"] = repr(error)
    leave()
