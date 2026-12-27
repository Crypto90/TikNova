"""What only the streamer sees while she plays: the stream bar over the game, and the control panel beside it.

The bar is two see-through windows of the game's own program (windows/GameWindow.cs) that show /streambar/top and /streambar/chat. The panel is
TikNova's own window, laid over the screen of the game (panelwindow.py), with the live picture of the game in it (preview.py). Both are left out
of every recording of the screen, and where Windows does not promise that, neither of them is there.

The panel opens only out of the window of a game, with F8 or its round button. As long as it is open the automatic mode has the wheel. It is lent
and not switched on: the switch of the streamer is not touched, nothing of it is stored, and it is given back when the panel closes. TikNova never
minimises LIVE Studio and presses nothing in it, and the window of the game is neither moved nor resized.

Everything is in one state, "cockpit", for the dashboard, and in one event, "bar", for the pages over the game. Nothing of this is reachable from
the phone (companion.py) or under the address of the overlays. Off until the streamer switches it on.
"""
import contextlib
import os
import sys
import threading
import time
from urllib.parse import urlsplit

from flask import request

from . import gamewindow, home, hotkeys, i18n, lamp, matches, misc, obs, panelwindow, paths, play, preview, previewwindow, shine, tiktok
from .core import ChatMessage, app, body, cfg_get, cfg_update, emit, fail, has_role, logger, ok, onlookers
from .state import session

DEFAULTS = {"on": False, "bar": True, "chat": True, "gift_from": 1000}
MOST_COINS = 1_000_000
LEAST_BUILD = 19041                                  # Windows 10 version 2004: before that the mark against recordings paints a black box into them
FIRST_PLACE = 0.4                                    # seconds the panel waits for the page, so it does not come up with the old page in it
LAST_LOOK = 0.2                                      # and so long until the page has its old shape again, before anybody else may see it
COMES = 0.5                                          # and so long for a window that should come to the front
SILENT_PAGE = 10                                     # seconds without a word from the page while TikNova is in front: it hangs, and the streamer gets her game back
NOTE_SECONDS, SOUND_SECONDS = 6, 2
BAR_AGAIN, BAR_TRIES, BAR_WITHIN = 5, 3, 600         # a bar that has failed is asked for again after so many seconds, and left alone after so many times within so many seconds
LINES = 5                                            # of the chat, for a page that has just been opened
CONFIGS = {"lamp": lamp.config, "shine": shine.game.config, "home": home.game.config}
NOTES = {
    "mark": "The control panel cannot be hidden from your stream on this computer, so it stays closed.",
    "front": "Windows did not let the control panel come to the front. Try it once more.",
    "stuck": "Windows did not let the control panel come to the front. Try it once more.",
    ("gone", "studio"): "LIVE Studio is not running.",
    ("gone", "obs"): "OBS is not running.",
    ("refused", "studio"): "Windows does not let TikNova bring LIVE Studio to the front. Click it in the taskbar.",
    ("refused", "obs"): "Windows does not let TikNova bring OBS to the front. Click it in the taskbar.",
    ("minimized", "studio"): "LIVE Studio is minimised, and Windows does not let TikNova open it. Click it in the taskbar.",
    ("minimized", "obs"): "OBS is minimised, and Windows does not let TikNova open it. Click it in the taskbar.",
}


class _Now:
    """What is known at the moment. Nothing of it is kept."""

    def __init__(self):
        self.panel, self.game, self.window, self.moving, self.closing = "", "", None, False, False      # panel: "", "opening" or "open". moving: windows are being laid or put back
        self.refused, self.old = "", False           # what Windows did not allow; both hold until TikNova starts again
        self.place, self.at, self.spoken, self.front_since = None, 0.0, 0.0, 0.0
        self.note, self.noted, self.mic, self.listened, self.asking = "", 0.0, "", 0.0, False      # asking: OBS has not answered yet
        self.sent, self.shown = {}, set()            # what every program was told last and when its bar has failed, and which of them show the bar
        self.told, self.bar, self.refreshed, self.looked = None, None, 0.0, 0.0


_now = _Now()
_lock = threading.RLock()                            # holds _now together. preview.py may be asked while holding it, but never the database, and nobody waits
_telling = threading.Lock()                          # one state after the other. Taken before _lock, never after it
_moving = threading.Lock()                           # one opening or closing at a time. Taken before the other two. Never waited for by the thread of TikNova's window, which has to answer while it is moved
_placed = threading.Event()                          # the page has said where the picture of the game belongs
_left = threading.Event()                            # and that it is no panel any more
_wake = threading.Event()                            # something may have changed: the thread below looks at once


@contextlib.contextmanager
def _moves():
    """Windows are laid or put back. Whatever goes wrong in it, it is over afterwards: else TikNova's window would never close again (``leave``)."""
    with _moving:
        try:
            yield
        finally:
            with _lock:
                _now.moving = False


# ── What there is ────────────────────────────────────────────────────────────

def _build() -> int:
    ask = getattr(sys, "getwindowsversion", None)
    return (ask().platform_version or (0, 0, ask().build))[2] if ask else LEAST_BUILD


def _can() -> str:
    if previewwindow.possible() == "system":
        return "system"
    if _now.old or _build() < LEAST_BUILD:
        return "old"
    there = all(os.path.isfile(os.path.join(paths.resource("libs", gamewindow.FOLDER), gamewindow.program(name) + ".exe")) for name in play.PLAYABLE.values())
    return "yes" if there else "missing"


def _facts() -> dict:
    """Everything that comes from elsewhere in TikNova. Needs an app context."""
    windows = play.open_windows()
    return {"config": cfg_get("cockpit", DEFAULTS), "can": _can(), "f8": any(entry["keys"].strip() == "f8" for entry in hotkeys.entries()), "windows": windows,
            "enabled": {game: bool(CONFIGS[game]()["enabled"]) for game in windows}, "preview": preview.told(),
            "words": [i18n.t("Automatic mode is driving"), i18n.t("The game is switched off."), i18n.t("Continue playing")]}


def _usable(facts: dict) -> bool:
    return facts["can"] == "yes" and bool(facts["config"]["on"]) and not _now.refused and not _now.closing


def _drives(facts: dict, game: str) -> str:
    return "yes" if facts["enabled"].get(game) else "off"


def _state(facts: dict) -> dict:
    config, game = facts["config"], _now.game if _now.panel else next(reversed(facts["windows"]), "")
    return {"can": facts["can"], **{name: config[name] for name in DEFAULTS}, "key": "" if facts["f8"] else "F8", "game": game, "name": play.PLAYABLE.get(game, ""),
            "refused": _now.refused, "panel": _now.panel, "drives": _drives(facts, game), "picture": preview.beside_state() if _now.panel else ""}


def _bar(facts: dict) -> dict:
    """What the pages over the game show. Needs an app context."""
    state, seen = tiktok.status()["state"], facts["preview"]
    live = "paused" if state == "paused" else "on" if state == "connected" or seen.get("live") else "off"      # a short break in TikNova's own connection does not end a LIVE (preview.py)
    return {"live": live, "mic": _now.mic, "key": "" if facts["f8"] else "F8", "chat": bool(facts["config"]["chat"]), "gift_from": facts["config"]["gift_from"],
            "program": seen.get("program") or "studio", "match": matches.state(), "note": _now.note}


def refresh() -> dict:
    """See to it that every program knows what it should, tell the pages if anything is different, and return the state. Needs an app context."""
    with _telling:
        facts = _facts()
        with _lock:
            _settle(facts)
            state, _now.refreshed = _state(facts), time.monotonic()
            news, _now.told = state != _now.told, state
        if news:
            emit("cockpit", state, to="dashboard")
        if has_role("bar"):
            bar = _bar(facts)
            if bar != _now.bar:
                _now.bar = bar
                emit("bar", bar, to="bar")
        else:
            _now.bar = None
        return state


# ── What the programs of the games are told ──────────────────────────────────

def _settle(facts: dict) -> None:
    """Under _lock."""
    usable, config, switch = _usable(facts), facts["config"], facts["preview"].get("switch") or {}
    noting = bool(_now.note) and facts["can"] == "yes" and bool(config["on"]) and not _now.closing      # what the bar has to say stays readable, even when there is no bar after it
    for window in facts["windows"].values():
        if not window.handle:                        # a program from before there was a bar; it could not be replaced (gamewindow.installed)
            continue
        origin, sent = "{0.scheme}://{0.netloc}".format(urlsplit(window.address)), _now.sent.setdefault(window, {"bar": ("", ""), "failed": []})
        wanted = (origin + "/streambar/top", origin + "/streambar/chat" if config["chat"] else "") if (usable or noting) and config["bar"] else ("", "")
        if sent["bar"] != wanted and (not wanted[0] or _may_again(sent["failed"])):
            sent["bar"] = wanted
            window.bar(*wanted)
            if not wanted[0]:
                sent["failed"] = []                  # switched on again she sees at once what becomes of it
                _now.shown.discard(window)
        keys = (usable and not facts["f8"], usable and bool(switch.get("can")) and switch.get("key") == "F9", usable)
        if sent.get("keys") != keys:
            sent["keys"] = keys
            window.keys(*keys)
    for window in [one for one in _now.sent if not one.open]:
        del _now.sent[window]
        _now.shown.discard(window)
    if _now.panel == "open":
        if not usable:                               # switched off in another window of the dashboard
            _later(_shut)
        drives, off, play_on = facts["words"]
        preview.beside(_now.window.handle, _now.place, drives if _drives(facts, _now.game) == "yes" else off, play_on, "" if facts["f8"] else "F8")


def _may_again(failed: list[float]) -> bool:
    """Whether a bar may be asked for that has failed at these moments."""
    moment = time.monotonic()
    return not failed or moment - failed[-1] >= BAR_AGAIN and len([then for then in failed if moment - then < BAR_WITHIN]) < BAR_TRIES


def _lend(game: str, window, on: bool) -> None:
    """The automatic mode has the wheel, or gives it back. The ship of Lamplighter moves on the server, so there the page alone would not do."""
    if game == "lamp":
        lamp.lend(on)
    window.drive(on)


# ── Opening and closing the panel ────────────────────────────────────────────

def _until(what, seconds: float) -> bool:
    end = time.monotonic() + seconds
    while not what():
        if time.monotonic() >= end:
            return False
        time.sleep(.02)
    return True


def _say_note(what) -> None:
    """One sentence in the bar over the game, for a few seconds. Needs an app context."""
    with _lock:
        _now.note, _now.noted = i18n.t(NOTES[what]), time.monotonic()
    refresh()


def _open(game: str, window) -> None:
    """F8 in the window of a game. Needs an app context."""
    with _moves():
        facts = _facts()
        with _lock:
            if _now.panel or not _usable(facts) or not window.open or not window.handle:
                return
            _now.moving = True
        why = "front"
        try:
            why = panelwindow.hide(window.handle)    # before anything else: the page must not turn into the panel where others can see it
            if not why:
                with _lock:
                    _now.panel, _now.game, _now.window, _now.place = "opening", game, window, None
                    _placed.clear()
                why = _lay(game, window)
        except Exception:  # noqa: BLE001 - whatever it is, she gets her game back
            logger.exception("The control panel could not be opened")
            why = "front"
        if why:
            logger.warning("The control panel stays closed: %s", {"mark": "Windows does not hide TikNova's window from recordings", "front": "it did not come to the front", "gone": "a window is gone",
                                                                  "stuck": "the program of the preview hangs, does not hide its windows and cannot be ended"}[why])
            with _lock:
                begun, _now.panel = _now.panel, ""
                if why == "mark":
                    _now.refused = "mark"
            elsewhere = panelwindow.front() not in (0, window.handle) and not panelwindow.in_front()      # she has gone to LIVE Studio while the panel was still coming: there she stays, and Windows is not to blame
            if begun:                                # else nothing was changed yet
                _put_back(game, window, not window.open, stayed=True, elsewhere=elsewhere)
            if why in NOTES and not (why == "front" and elsewhere):
                _say_note(why)
        else:
            with _lock:
                _now.panel, _now.spoken = "open", time.monotonic()
        refresh()


def _lay(game: str, window) -> str:
    """TikNova's window is out of every recording: now the page turns into the panel, and the window goes over the game. Returns "", or why not."""
    _lend(game, window, True)
    refresh()                                        # the page says where the picture belongs
    asked = time.monotonic()
    if not preview.veil(True):
        return "stuck"
    _placed.wait(max(0.0, asked + FIRST_PLACE - time.monotonic()))
    why = panelwindow.lay(panelwindow.fills(window.handle)) if window.open else "gone"
    if why:
        return why
    window.give(panelwindow.handle())
    return "" if _until(panelwindow.in_front, COMES) else "front"


def _shut(then: str = "", gone: bool = False, only=None, elsewhere: bool = False) -> bool:
    """The panel closes, and she gets her game back. ``gone``: the window of the game is not there any more, ``only``: no other than this game,
    ``elsewhere``: she plays another one by now, and that stays in front. False if none is open. Needs an app context."""
    with _moves():
        with _lock:
            if _now.panel != "open" or only is not None and _now.window is not only:
                return False
            game, window = _now.game, _now.window
            _now.panel, _now.moving = "", True       # from now on it counts for nothing that the game says it is in front
        _put_back(game, window, gone or not window.open, elsewhere=elsewhere)
        if then == "levels" and window.open:
            window.levels()
        with _lock:
            _now.window = None
        refresh()
        return True


def _put_back(game: str, window, gone: bool, stayed: bool = False, elsewhere: bool = False) -> None:
    """In this order: the game comes to the front and covers the panel, she has the wheel, the page has its old shape, and only then TikNova's window is
    put back behind the game. Its mark goes last, and the small windows over it keep theirs until then. ``stayed``: the panel never came, she is still in
    the game, so the wheel comes first. ``elsewhere``: she is in another window, which stays in front. When the game is gone and she is in the panel,
    TikNova stays in front, and all the marks stay with it (``tick``)."""
    def front():
        if not gone and not elsewhere:
            window.show()
            _until(lambda: panelwindow.front() == window.handle, COMES)

    def wheel():
        _lend(game, window, False)

    def page():
        _left.clear()
        refresh()
        if has_role("dashboard"):
            _left.wait(LAST_LOOK)

    def back():
        nonlocal marked
        marked = panelwindow.restore(stays=gone and panelwindow.in_front())

    def seen():
        if not marked:
            preview.veil(False)
    marked = False
    for step in (*((wheel, front) if stayed else (front, wheel)), page, back, preview.beside, seen):
        try:
            step()
        except Exception:  # noqa: BLE001 - one step that fails must not keep the others from happening
            logger.exception("The control panel could not be closed in order")


def _program(window) -> None:
    """F9 in the window of a game: to LIVE Studio or OBS, and the way back leads to the game. The panel has nothing to do with it, so nobody else drives."""
    went, state = preview.switch("program", home=window.handle)
    if (went, state.get("program")) in NOTES:
        _say_note((went, state["program"]))


def _pressed(game: str, window) -> None:
    panel, other = _now.panel, _now.window
    if panel == "open" and other is window:
        _shut()
    elif panel != "opening":                         # else it is just coming: whoever presses twice means it once
        if panel:
            _shut(only=other, elsewhere=True)        # the panel of another game, which she has left for this one
        _open(game, window)


def _later(work, *given, **more) -> None:
    """Moving windows waits for them, and whoever tells of a key must not."""
    def run():
        try:
            with app.app_context():
                work(*given, **more)
        except Exception:  # noqa: BLE001 - told, and TikNova goes on
            logger.exception("The control panel: something went wrong")
    threading.Thread(target=run, name="tiknova-cockpit-moves", daemon=True).start()


# ── Who says something ───────────────────────────────────────────────────────

def _game_says(game: str, window, what: str, more: str) -> None:
    """The window of a game (play.py), in the thread that hears it."""
    if what == "opened" and not window.handle:
        logger.warning("The window of %s has a program from an older version: without the stream bar and the control panel", play.PLAYABLE[game])
    elif what == "closed":
        _later(_shut, gone=True, only=window)
    elif what == "key" and more == "F8":
        _later(_pressed, game, window)
    elif what == "key" and more == "F9":
        _later(_program, window)
    elif what == "active":                           # she came back by Alt+Tab or the taskbar. It is said at every closing as well, and then the panel is no longer open
        if _now.panel == "open" and _now.window is window:
            _later(_shut, only=window)
    elif what == "bar":
        _bar_says(window, more)
    _wake.set()


def _bar_says(window, said: str) -> None:
    word, _, why = said.partition(" ")
    with _lock:
        if word == "on":
            _now.shown.add(window)
            return
        _now.shown.discard(window)
        if why == "mark":
            _now.refused = "mark"
        elif why == "old":
            _now.old = True
        elif window in _now.sent:                    # its page has ended, say. That happens once, and it is asked for again (_settle)
            _now.sent[window]["bar"] = None
            _now.sent[window]["failed"].append(time.monotonic())
    logger.warning("There is no stream bar over the game: %s", {"mark": "Windows does not hide it from recordings", "old": "this Windows cannot hide a window from recordings"}.get(why, why))


def _preview_says(what: str) -> None:
    """The program with the picture of the game. It is said under the lock of preview.py, so it is only noted here."""
    if what == "pressed":
        _later(_shut)
    _wake.set()


def _listen_in(event: str, _payload, to) -> None:
    """The LIVE began or ended, a match, or another program to switch to. Whoever says that may be holding a lock, so it is only noted."""
    if event in ("tiktok_status", "match") or event == "preview" and to == "dashboard":
        _wake.set()


play.listeners.append(_game_says)
preview.panel_heard = _preview_says
onlookers.append(_listen_in)


# ── Once a second ────────────────────────────────────────────────────────────

def tick() -> None:
    """Needs an app context."""
    moment, news = time.monotonic(), _wake.is_set()
    _wake.clear()
    hears = bool(_now.shown) and bool(cfg_get("obs").get("worked"))      # only while a bar is there, and only where OBS has answered before: nothing here is guessed
    silent = False
    with _lock:
        if not hears and _now.mic:
            _now.mic, news = "", True
        if hears and not _now.asking and moment - _now.listened >= SOUND_SECONDS:
            _now.asking, _now.listened = True, moment
            _later(_hear)
        if _now.note and moment - _now.noted >= NOTE_SECONDS:
            _now.note, news = "", True
        if _now.panel == "open":
            if not panelwindow.in_front() or moment - _now.looked > SILENT_PAGE:      # a page behind LIVE Studio may sleep, and after the whole computer has slept nobody could say anything yet
                _now.front_since = moment
            silent = moment - max(_now.spoken, _now.front_since) > SILENT_PAGE
        _now.looked = moment
    if _moving.acquire(blocking=False):              # not while a panel is coming or going
        try:
            if panelwindow.settle():                 # she has left TikNova, which stayed in front when the game went away
                preview.veil(False)
        finally:
            _moving.release()
    if silent:
        logger.warning("The page of the control panel does not answer any more: back to the game")
        _shut()
    elif news or moment - _now.refreshed > 10:       # a hotkey of TikNova may have become F8, for example
        refresh()


def _hear() -> None:
    """Ask OBS for the microphone, in a thread of its own: one that is not running takes seconds to say nothing. Needs an app context."""
    mic = ""
    try:
        mic = obs.eye.microphones()
    finally:
        with _lock:
            _now.asking = False
            if mic != _now.mic and _now.shown:
                _now.mic = mic
                _wake.set()


def _work() -> None:
    while True:
        _wake.wait(1)
        try:
            with app.app_context():
                tick()
        except Exception:  # noqa: BLE001 - what went wrong once must not end it
            logger.exception("The stream bar could not be looked after")
            time.sleep(1)


def start_background() -> None:
    threading.Thread(target=_work, name="tiknova-cockpit", daemon=True).start()


def leave() -> bool:
    """TikNova's window is asked to close, with Alt+F4 for example. True while it is the control panel: then only that closes, and nobody is asked over
    the game whether TikNova should end. Called by the thread of the window, so it waits for nothing."""
    with _lock:
        there = bool(_now.panel) or _now.moving
    if there:
        _later(_shut)
    return there


def close() -> None:
    """TikNova is being closed, and its window is gone."""
    with _lock:
        was, _now.closing, _now.panel = _now.panel, True, ""
        game, window = _now.game, _now.window
    if was and window:
        _lend(game, window, False)
    panelwindow.forget()


def forget() -> None:
    """Start anew, for the tests."""
    global _now
    close()
    with _moving, _lock:                             # what is still being opened or closed is over first
        lamp.lend(False)
        _now = _Now()
    _placed.clear()
    _left.clear()
    _wake.clear()


# ── Addresses ────────────────────────────────────────────────────────────────

@app.route("/api/cockpit", methods=["GET", "POST"])
def api_cockpit():
    if request.method == "POST":
        data = body()
        for name, value in data.items():
            if name not in DEFAULTS or type(value) is not type(DEFAULTS[name]) or name == "gift_from" and not 1 <= value <= MOST_COINS:
                return fail("Unknown action.")
        if not data:
            return fail("Unknown action.")
        cfg_update("cockpit", data)
    return ok(cockpit=refresh())


@app.route("/api/cockpit/place", methods=["POST"])
def api_cockpit_place():
    """Where the picture of the game belongs in the page, or null: something of the page lies there. Said at every change and every 3 seconds, so it is also the sign that the page is alive.
    Once more null when the panel is closed: now the page has its old shape."""
    data = body()
    at, place = data.get("at"), data.get("place")
    if type(at) not in (int, float) or not 0 <= at < 1e15 or place is not None and not preview._is_place(place):
        return fail("Unknown action.")
    with _lock:
        if not _now.panel and place is None:
            _left.set()
        _now.spoken = time.monotonic()
        if not _now.panel or at < _now.at and _now.at - at < preview.CLOCK_SET_BACK:      # two answers of the page overtook each other
            return ok()
        other, _now.at, _now.place = place != _now.place, at, place
        _placed.set()
    if other:
        refresh()
    return ok()


@app.route("/api/cockpit/close", methods=["POST"])
def api_cockpit_close():
    """Back to the game. There is no address that opens the panel: it opens only out of the window of a game."""
    then = body().get("then", "")
    if then not in ("", "levels"):
        return fail("Unknown action.")
    if not _shut(then):
        return fail("Unknown action.", 409, cockpit=refresh())
    return ok(cockpit=refresh())


@app.route("/api/cockpit/bar")
def api_cockpit_bar():
    """For a page of the bar that has just been opened."""
    rows = ChatMessage.query.filter(ChatMessage.id > misc.live_view()["chat"]).order_by(ChatMessage.id.desc()).limit(LINES).all()
    return ok(bar=_bar(_facts()), stats=session.snapshot(), chat=misc.told(rows))
