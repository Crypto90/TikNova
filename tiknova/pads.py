"""Controllers for the games the streamer plays: between the small process that speaks with them (``gamepad``) and the pages.

The process only runs while a page needs it: a 3D game that is open, or the 3D Games tab. Such a page says every two seconds that it
is there (``pad_here``) and then hears which controllers there are (``pad_state``) and what is held on the one that plays
(``pad_now``); what the hands should feel it sends back (``pad_feel``). How something feels is the page's business
(static/js/pad.js and the table of each game), because it knows what is under the wheels right now.

The streamer owns all of it: controllers can be switched off altogether, how hard they shake goes from off to strong, and the
heavy triggers have a switch of their own. It starts softly.
"""
import os
import sys
import threading
import time

from flask import request
from flask_socketio import join_room

from . import gamepad, paths
from .core import app, body, cfg_get, cfg_update, emit, fail, logger, ok, socketio
from .window import IS_LINUX, _libraries

FEELS = ("off", "soft", "medium", "strong")
DEFAULTS = {"on": True, "feel": "soft", "triggers": True, "flip": False}      # flip: the camera goes up when the stick is pushed down
ROOM = "controllers"                       # the pages that asked for them
HERE_SECONDS, AGAIN_SECONDS = 6.0, 60.0    # a page that says nothing for this long is gone; after a process that kept falling over it is tried again
_lock = threading.RLock()
_helper: gamepad.Helper | None = None
_pages: dict[str, float] = {}              # who needs controllers, and when they last said so
_order: dict[str, int] = {}                # the number of the last word of each page: two of them can overtake each other on their way
_state: dict = {}
_FRESH = {"library": "", "why": "", "pads": [], "used": None, "refused": 0, "gone": 0.0}
_state.update(_FRESH)


def config() -> dict:
    """The streamer's settings. Needs an app context."""
    stored = cfg_get("controller", DEFAULTS)
    return {"on": bool(stored["on"]), "feel": stored["feel"] if stored["feel"] in FEELS else "soft", "triggers": bool(stored["triggers"]), "flip": bool(stored["flip"])}


def public() -> dict:
    """What a page is told. library: the version of SDL, "" while it is still coming up, null where there is none. Needs an app context."""
    with _lock:
        return {"config": config(), "library": None if _state["gone"] else _state["library"], "why": _state["why"], "pads": list(_state["pads"]), "used": _state["used"], "refused": _state["refused"]}


def _command() -> list[str]:
    return [sys.executable, "--gamepad"] if paths.IS_FROZEN else [sys.executable, paths.resource("app.py"), "--gamepad"]


def _environment() -> dict:
    environment = dict(os.environ)
    if IS_LINUX and paths.IS_FROZEN:       # as for the trial of the window: this one needs the app's own libraries
        environment["LD_LIBRARY_PATH"] = _libraries()
    return environment


def _names(pads: list) -> set:
    return {(pad.get("id"), pad.get("name")) for pad in pads}


def _hear(said: dict) -> None:
    """A line from the process. They come one after the other, from one thread."""
    if "now" in said:
        axes, down = said["now"] or [[0] * 6, []]
        emit("pad_now", {"axes": axes, "down": down}, to=ROOM)
        return
    with _lock:
        if "library" in said:
            _state.update(_FRESH, library=said["library"], why=said.get("why") or "")      # a process that has just come up: nothing of the one before it counts
            if not said["library"]:
                logger.warning("Controllers cannot be used through SDL here (%s). The browser's own way is left.", _state["why"])
        elif "pads" in said:
            for pad in said["pads"]:
                if (pad["id"], pad["name"]) not in _names(_state["pads"]):
                    can = [word for word, has in (("shakes", pad["shakes"]), ("its triggers shake", pad["trigger_shakes"]), ("its triggers can be made heavy", pad["heavy"])) if has]
                    logger.info("Controller: %s (%s; %s)", pad["name"], pad["link"] or "connected", ", ".join(can) or "nothing to feel")
            _state.update(pads=said["pads"], used=said["used"], refused=said.get("refused") or 0)
        elif said.get("gone"):
            if _state["library"] is None:
                return                     # it has said why it ends: without SDL it makes no sense to try again every minute
            logger.warning("The part that speaks with controllers ended again and again; it is left alone for a while")
            _state.update(_FRESH, gone=time.monotonic())
    _tell()


def _tell(to: str | None = None) -> None:
    with app.app_context():
        emit("pad_state", public(), to=to)


def _wanted() -> bool:
    """Is a page there that needs controllers? Forgets the ones that are gone."""
    now = time.monotonic()
    for page in [page for page, at in _pages.items() if now - at > HERE_SECONDS]:
        _pages.pop(page), _order.pop(page, None)
    return bool(_pages)


def _follow(on: bool) -> None:
    """Start or stop the process, as it is needed right now."""
    global _helper
    with _lock:
        need = on and _wanted()
        hopeless = _state["library"] is None or bool(_state["gone"] and time.monotonic() - _state["gone"] < AGAIN_SECONDS)
        if need and not hopeless and (_helper is None or not _helper.running()):
            _state.update(_FRESH)
            _helper = gamepad.Helper(_command(), _hear, _environment())
            _helper.start()
            threading.Thread(target=_watch, args=(_helper,), name="tiknova-controllers", daemon=True).start()
    if not need:
        stop()


def _watch(helper: gamepad.Helper) -> None:
    """When the last page has gone, nobody needs the process any more. A page that is closed does not say so."""
    while helper is _helper:
        time.sleep(1)
        with _lock:
            idle = helper is _helper and not _wanted()
        if idle:
            stop()


def stop() -> None:
    """Let go of all controllers. TikNova calls it when it ends. Never under the lock: the process may be saying something just now."""
    global _helper
    with _lock:
        helper, _helper = _helper, None
        there = bool(_state["pads"])
        _state.update(pads=[], used=None, refused=0)
    if helper:
        helper.stop()
        if there:
            _tell()


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    stop()
    with _lock:
        _pages.clear()
        _order.clear()
        _state.clear()
        _state.update(_FRESH)


@socketio.on("pad_here")
def _pad_here(_data=None):
    """A page that needs controllers: said when it opens and every two seconds after that."""
    with _lock:
        new = request.sid not in _pages
        _pages[request.sid] = time.monotonic()
    if new:
        join_room(ROOM)
    with app.app_context():
        _follow(config()["on"])
    if new:
        _tell(request.sid)


@socketio.on("pad_feel")
def _pad_feel(data):
    """What the hands should feel now. Many a second, so it is only passed on; the process looks at the numbers itself."""
    if not isinstance(data, dict) or not isinstance(data.get("n"), int):
        return
    with _lock:
        if request.sid not in _pages or data["n"] <= _order.get(request.sid, -1):
            return
        _order[request.sid] = data["n"]
        helper = _helper
    if helper:
        helper.say({"feel": data.get("feel"), "weights": data.get("weights"), "light": data.get("light")})


@app.route("/api/controller")
def api_controller():
    return ok(**public())


@app.route("/api/controller/config", methods=["POST"])
def api_controller_config():
    data, changes = body(), {}
    for switch in ("on", "triggers", "flip"):
        if switch in data:
            changes[switch] = bool(data[switch])
    if "feel" in data:
        if data["feel"] not in FEELS:
            return fail("There is no such strength.")
        changes["feel"] = data["feel"]
    cfg_update("controller", changes, DEFAULTS)
    if changes.get("on"):                  # switched on by hand: whatever went wrong before, it is tried again
        with _lock:
            if _state["gone"] or _state["library"] is None:
                _state.update(_FRESH)
    _follow(config()["on"])
    _tell()
    return ok(**public())
