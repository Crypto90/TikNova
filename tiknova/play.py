"""A window of its own for the games the streamer plays: bigger than a preview, and fullscreen if they want.

In the app the game opens in a second window of TikNova itself, in the shape the streamer asks for (landscape
or portrait, to match the scene it is captured into). Where TikNova runs without a window of its own (in a
browser on a Linux without a GUI toolkit, or the developer's copy), the game opens in the system's browser, and
its page goes fullscreen by itself there. The page offers the fullscreen button in both cases; in a preview and
in OBS it does not show it.
"""
import webbrowser

from flask import request

from .core import app, body, fail, logger, ok

PLAYABLE = {"lamp": "Lamplighter", "shine": "Station Shine"}                  # the games the streamer plays themselves; a new one is added here
SHAPES = {"landscape": (1280, 720), "portrait": (540, 960)}
_windows: dict = {}                                 # game -> its window in the app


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


@app.route("/api/play/open", methods=["POST"])
def api_play_open():
    """Open a game the streamer plays in a window of its own. Answers where it opened: "app" or "browser"."""
    data = body()
    game = str(data.get("game") or "")
    if game not in PLAYABLE:
        return fail("There is no such game to play.", 404)
    width, height = SHAPES.get(data.get("shape"), SHAPES["landscape"])
    url = request.host_url.rstrip("/") + "/overlay/" + game
    toolkit = _toolkit()
    if toolkit:
        try:
            window = _window(game)
            if window:                                # it is open already: the streamer gets it back in front, in the shape they asked for
                window.resize(width, height)
                window.show()
            else:
                _windows[game] = toolkit.create_window("TikNova · " + PLAYABLE[game], url + "?app=1", width=width, height=height, min_size=(360, 360), background_color="#050917")
            return ok(window="app")
        except Exception as error:  # noqa: BLE001 - a toolkit that cannot open a second window
            logger.warning("The game window could not be opened in the app (%s); using the browser", error)
    webbrowser.open_new(url)
    return ok(window="browser")


@app.route("/api/play/fullscreen", methods=["POST"])
def api_play_fullscreen():
    """Switch the game's window in the app to fullscreen and back. A page in a browser does that by itself."""
    game = str(body().get("game") or "")
    window = _window(game)
    if not window:
        return fail("This game is not open in a window of the app.")
    try:
        window.toggle_fullscreen()
    except Exception as error:  # noqa: BLE001
        logger.warning("The game window could not change to fullscreen: %s", error)
        return fail("The window could not change to fullscreen.")
    return ok()
