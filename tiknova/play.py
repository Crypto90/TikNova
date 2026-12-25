"""A window of its own for the games the streamer plays: bigger than a preview, and fullscreen if they want.

In the app the game opens in a second window of TikNova itself, in the shape the streamer asks for (landscape
or portrait, to match the scene it is captured into) or where it was the last time and as big as the streamer
left it. Where TikNova runs without a window of its own (with
--no-window, or on a Linux where Qt does not work: see window.py), the game opens in a browser, and its page goes
fullscreen by itself there. The page offers the fullscreen button in both cases; in a preview and in OBS it does
not show it.
"""
import time
import webbrowser

from flask import request

from . import window as desktop
from .core import app, body, cfg_get, cfg_update, emit, fail, logger, ok

PLAYABLE = {"lamp": "Lamplighter", "shine": "Station Shine", "home": "VacuumAdventure"}                  # the games the streamer plays themselves; a new one is added here
SHAPES = {"landscape": (1280, 720), "portrait": (540, 960)}
PLACES = "play_windows"                              # game -> where its window was, and how big
_windows: dict = {}                                 # game -> its window in the app
_closed: dict = {}                                  # game -> when that window was closed
JUST_CLOSED = 8.0                                   # a little longer than a game still counts as open after that (hosted.py, SEAT_SECONDS)


def _toolkit():
    """pywebview, if the app is running in a window of its own; else None. A window that was made but never appeared (Linux
    without a window toolkit) does not count: a game opened next to it would appear just as little."""
    try:
        import webview
    except Exception:  # noqa: BLE001 - not installed, or no GUI backend on this system
        return None
    return webview if webview.windows and webview.windows[0].events.shown.is_set() else None


def _window(game: str):
    toolkit = _toolkit()
    window = _windows.get(game)
    return window if toolkit and window in toolkit.windows else None


def remember(game: str) -> None:
    """Keep where the window of a game is. Asked before it closes or fills the screen."""
    try:
        window = _window(game)
        if window is None:
            return
        place = desktop.place_of(_toolkit(), window)
        with app.app_context():
            if place and cfg_get(PLACES).get(game) != place:
                cfg_update(PLACES, {game: place})
                emit("play_windows", {"remembered": list(cfg_get(PLACES))}, to="dashboard")
    except Exception as error:  # noqa: BLE001 - closing must always work
        logger.warning("Could not keep the place of the game window: %s", error)


def _closing(game: str) -> None:
    remember(game)
    _closed[game] = time.monotonic()


@app.route("/api/play")
def api_play():
    """The games whose window can be opened as it was the last time."""
    return ok(remembered=list(cfg_get(PLACES)) if _toolkit() else [])


@app.route("/api/play/open", methods=["POST"])
def api_play_open():
    """Open a game the streamer plays in a window of its own. Answers where it opened: "app" or "browser". The shape "front" opens
    nothing: a window that is there comes to the front, as big as it is; a game that runs in a browser or in OBS is "elsewhere".
    One that was closed a moment ago still counts as open for the dashboard: it comes back as it was."""
    data = body()
    game = str(data.get("game") or "")
    if game not in PLAYABLE:
        return fail("There is no such game to play.", 404)
    shape = data.get("shape")
    if shape == "front":
        window = _window(game)
        if window:
            window.show()
        if window or time.monotonic() - _closed.get(game, -JUST_CLOSED) >= JUST_CLOSED:
            return ok(window="app" if window else "elsewhere")
        shape = "last"
    width, height = SHAPES.get(shape, SHAPES["landscape"])
    url = request.host_url.rstrip("/") + "/overlay/" + game
    toolkit = _toolkit()
    if toolkit:
        try:
            window, last = _window(game), shape == "last"
            if window:                                # it is open already: the streamer gets it back in front, in the shape they asked for
                if not last:
                    window.resize(width, height)
                window.show()
            else:
                known = cfg_get(PLACES).get(game) if last else None
                place = desktop.as_it_was(toolkit, known) if known else {"width": width, "height": height}
                _windows[game] = window = toolkit.create_window("TikNova · " + PLAYABLE[game], url + "?app=1", **place, min_size=(360, 360), background_color="#050917")
                window.events.closing += lambda: _closing(game)
            return ok(window="app")
        except Exception as error:  # noqa: BLE001 - a toolkit that cannot open a second window
            logger.warning("The game window could not be opened in the app (%s); using the browser", error)
    if desktop.open_beside(url, width, height):       # without "?app=1": this page can go fullscreen by itself
        return ok(window="app")
    webbrowser.open_new(url)
    return ok(window="browser")


@app.route("/api/play/fullscreen", methods=["POST"])
def api_play_fullscreen():
    """Switch the game's window in the app to fullscreen and back. A page in a browser does that by itself."""
    game = str(body().get("game") or "")
    window = _window(game)
    if not window:
        return fail("This game is not open in a window of the app.")
    remember(game)                                    # a window that fills the screen says nothing about its place
    try:
        window.toggle_fullscreen()
    except Exception as error:  # noqa: BLE001
        logger.warning("The game window could not change to fullscreen: %s", error)
        return fail("The window could not change to fullscreen.")
    return ok()
