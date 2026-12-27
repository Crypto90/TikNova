"""A window of its own for the games the streamer plays: bigger than a preview, and fullscreen if they want.

In the app the game opens in a second window, in the shape the streamer asks for (landscape or portrait, to
match the scene it is captured into) or where it was the last time and as big as the streamer left it. On
Windows that window belongs to a program with the name of the game (gamewindow.py says why), elsewhere to
TikNova itself. Where TikNova runs without a window of its own (with
--no-window, or on a Linux where Qt does not work: see window.py), the game opens in a browser, and its page goes
fullscreen by itself there. The page offers the fullscreen button in both cases; in a preview and in OBS it does
not show it.
"""
import os
import threading
import time
import webbrowser

from flask import request

from . import gamewindow, picturewindow, window as desktop
from .core import app, body, cfg_get, cfg_update, emit, fail, logger, notify, ok

PLAYABLE = {"lamp": "Lamplighter", "shine": "Station Shine", "home": "VacuumAdventure"}                  # the games the streamer plays themselves; a new one is added here
SHAPES = {"landscape": (1280, 720), "portrait": (540, 960)}
PLACES = "play_windows"                              # game -> where its window was, and how big; "home:tall" -> where another picture of that game was (pictures.py)
PROGRAMS = "play_programs"                          # game -> True since its window belongs to a program of its own
_windows: dict = {}                                 # game -> its window in the app
_closed: dict = {}                                  # game -> when that window was closed
_opening = threading.Lock()                         # a second click waits until the first one has its window
JUST_CLOSED = 8.0                                   # a little longer than a game still counts as open after that (hosted.py, SEAT_SECONDS)
listeners: list = []                                # who is told what happens to the window of a game: function(game, window, what, more). See _heard and cockpit.py


def _toolkit():
    """pywebview, if the app is running in a window of its own; else None. A window that was made but never appeared (Linux
    without a window toolkit) does not count: a game opened next to it would appear just as little."""
    try:
        import webview
    except Exception:  # noqa: BLE001 - not installed, or no GUI backend on this system
        return None
    return webview if webview.windows and webview.windows[0].events.shown.is_set() else None


def _window(game: str):
    window = _windows.get(game)
    if isinstance(window, gamewindow.GameWindow):
        return window if window.open else None
    toolkit = _toolkit()
    return window if toolkit and window in toolkit.windows else None


def remember(game: str, window=None) -> None:
    """Keep where the window of a game is. Asked before it closes or fills the screen."""
    try:
        window = window or _window(game)
        if window is None:
            return
        place = window.place if isinstance(window, gamewindow.GameWindow) else desktop.place_of(_toolkit(), window)
        with app.app_context():
            if place and cfg_get(PLACES).get(game) != place:
                cfg_update(PLACES, {game: place})
                emit("play_windows", {"remembered": _remembered()}, to="dashboard")
    except Exception as error:  # noqa: BLE001 - closing must always work
        logger.warning("Could not keep the place of the game window: %s", error)


def _remembered() -> list[str]:
    """The games whose window can be opened as it was the last time."""
    return [game for game in cfg_get(PLACES) if game in PLAYABLE]


def remember_all() -> None:
    """TikNova is about to end, and the windows of the games with it."""
    for game in PLAYABLE:
        remember(game)
    picturewindow.keep_all()


def _moved(game: str, window) -> None:
    """Kept at once and not only at the end, so it is known even if TikNova does not get to end properly."""
    if _windows.get(game) is window and not window.error:
        remember(game, window)


def _closing(game: str, window=None) -> None:
    if window and (window.error or _windows.get(game) is not window):
        return                                        # it never showed the game, or the next one is there already
    remember(game, window)
    _closed[game] = time.monotonic()
    _heard(game, window, "closed")


def _heard(game: str, window, what: str, more: str = "") -> None:
    """Something for the stream bar and the control panel: the window is "opened" or "closed", or its program has said something (gamewindow.py)."""
    if _windows.get(game) is window:
        for tell in listeners:
            tell(game, window, what, more)


def open_windows() -> dict[str, "gamewindow.GameWindow"]:
    """The games that are open in a window of a program of their own."""
    return {game: window for game, window in list(_windows.items()) if isinstance(window, gamewindow.GameWindow) and window.open and not window.error}


def _open(toolkit, game: str, url: str, shape: str) -> None:
    (width, height), last, window = SHAPES.get(shape, SHAPES["landscape"]), shape == "last", _window(game)
    if window:                                        # it is open already: the streamer gets it back in front, in the shape they asked for
        if not last:
            window.resize(width, height)
        window.show()
        return
    known = cfg_get(PLACES).get(game) if last else None
    place = desktop.as_it_was(toolkit, known) if known else {"width": width, "height": height}
    if program := gamewindow.installed(PLAYABLE[game]):
        try:
            before = game in cfg_get(PLACES)
            _windows[game] = window = gamewindow.GameWindow(program, url, place, lambda moved: _moved(game, moved), lambda closed: _closing(game, closed), lambda kind, there: _picture_moved(game, kind, there),
                                                                     lambda heard, what, more="": _heard(game, heard, what, more))
            if window.appeared():
                _heard(game, window, "opened")
                if not cfg_get(PROGRAMS).get(game):
                    cfg_update(PROGRAMS, {game: True})
                    if before:                        # played with an older version: what captures the window of TikNova.exe finds only the dashboard now
                        notify(f"Choose the window of the game once more in OBS or TikTok LIVE Studio: {os.path.basename(program)}. It is a program of its own now, and your old source shows the TikNova window.")
                return
        except OSError as error:                      # an antivirus program may not let it start
            logger.warning("The program for the window of %s does not start: %s", PLAYABLE[game], error)
    _windows[game] = window = toolkit.create_window("TikNova · " + PLAYABLE[game], url, **place, min_size=(360, 360), background_color="#050917")
    window.events.closing += lambda: _closing(game)
    window.events.closed += lambda: picturewindow.close(window)      # its other pictures go with it, and come back with it


# ── The other pictures of a game (pictures.py) ───────────────────────────────


def _picture_moved(game: str, kind: str, place: dict) -> None:
    try:
        with app.app_context():
            if min(place["width"], place["height"]) >= 180 and cfg_get(PLACES).get(f"{game}:{kind}") != place:
                cfg_update(PLACES, {f"{game}:{kind}": place})
    except Exception as error:  # noqa: BLE001 - it is shown, wherever it is
        logger.warning("Could not keep the place of another picture: %s", error)


def _smaller(toolkit, size: tuple) -> dict:
    """Half as big as the stream, or as big as the screen lets it be."""
    wide, high = size[0] / 2, size[1] / 2
    try:
        room = min(low - 120 for _x, _y, _wide, low in desktop._screens(toolkit)[:1])
    except Exception:  # noqa: BLE001 - then the system makes it fit
        room = high
    much = max(.3, min(1, room / high))
    return {"width": round(wide * much), "height": round(high * much)}


def expect_picture(game: str, kind: str, size: tuple, whole: bool) -> dict:
    """The page of a game opens another picture in a moment, ``size`` dots of the stream large. A window of the app is told where it was
    and how big it is: nobody can pull it into another size. A browser finds a place itself. "none": this window of the app has no way to show one."""
    window, toolkit = _window(game), _toolkit()
    if window and toolkit:
        known = cfg_get(PLACES).get(f"{game}:{kind}")
        there = desktop.as_it_was(toolkit, known) if known else {}      # without x and y on a screen that is gone
        place = {**_smaller(toolkit, size), **{key: there[key] for key in ("x", "y") if key in there}}
        if isinstance(window, gamewindow.GameWindow):
            window.picture(kind, place, size if whole else None)
        elif not picturewindow.expect(window, kind, picture_title(game, kind), place, size if whole else None, lambda there: _picture_moved(game, kind, there)):
            return {"window": "none"}
        return {"window": "app", "width": place["width"], "height": place["height"]}
    return {"window": "browser", "width": size[0] // 2, "height": size[1] // 2}


def picture_title(game: str, kind: str) -> str:
    """No other window has this title, so a streaming program finds the right one. windows/GameWindow.cs and the page build the same."""
    return PLAYABLE[game] + (" TikTok" if kind == "tall" else " Twitch")


def resize_pictures(kind: str, size: tuple, whole: bool) -> None:
    """The streamer wants them as big as the stream, or no longer, or in another shape: windows that are there change at once."""
    for game in PLAYABLE:
        window, toolkit = _window(game), _toolkit()
        if not window or not toolkit:
            continue
        if isinstance(window, gamewindow.GameWindow):
            window.picture(kind, _smaller(toolkit, size), size if whole else None)
        else:
            picturewindow.resize(window, kind, _smaller(toolkit, size), size if whole else None)


def close_all() -> None:
    """The dashboard has been closed, and the games go with it."""
    for window in list(_windows.values()):
        if isinstance(window, gamewindow.GameWindow) and window.open:
            window.destroy()


@app.route("/api/play")
def api_play():
    """The games whose window can be opened as it was the last time."""
    return ok(remembered=_remembered() if _toolkit() else [])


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
            with _opening:
                _open(toolkit, game, url + "?app=1", shape)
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
