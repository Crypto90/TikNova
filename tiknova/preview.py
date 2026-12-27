"""The preview on the Live page, and the quick switch to LIVE Studio or OBS and back.

What the card "Preview" can show:
  viewers  TikTok's own page of the LIVE, silent, in a window of ours that lies over the card. TikNova reads nothing from it.
  studio   the window "Mobile preview" of LIVE Studio, through Windows' own thumbnails
  obs      pictures asked for over the connection to OBS (obs.Eye): a part of the page, so it works on every system

The first two and the switch need the app window on Windows and the program of previewwindow.py; everywhere else the page offers what works
there. This module knows the settings, keeps what that program says, and turns both into one state for the page ("preview"). The page says
where the picture belongs and when nothing may lie over it; this module sees to it that nothing stays there when the page falls silent.

While the control panel lies beside a game (cockpit.py), the same program shows the picture of that game in it, and every window of it is left
out of recordings of the screen: that is said first of all to a program that has just started.

Nothing of this is reachable from the phone (companion.py knows none of these addresses and not the event) or from the address of the overlays.
"""
import queue
import threading
import time
import webbrowser
from urllib.parse import quote

from flask import Response, request

from . import hotkeys, i18n, matches, obs, previewwindow, tiktok
from .core import app, as_int, body, cfg_get, cfg_update, emit, fail, get_settings, logger, ok, onlookers

SOURCES, FORMS, KINDS = ("viewers", "studio", "obs"), ("tall", "wide", "both"), ("tall", "wide")
DEFAULTS = {"open": False, "source": "", "form": "tall", "program": "", "obs_tall": "", "obs_wide": "", "box": None, "zoom": 0}      # source "": nothing chosen yet
SILENT_PAGE = 8                                      # seconds without a word from the page, and nothing is shown any more: it may be gone
LET_GO = 120                                         # seconds hidden, and TikTok's page is closed: it costs the line of somebody who streams
STARTS, STARTS_WITHIN = 3, 600                       # how often the program is started again, and in how many seconds
SWITCH_SECONDS = 5                                   # it looks for half a second itself, and opening a minimised window takes a moment
VEIL_SECONDS = 0.5                                   # so long the panel waits until the windows of the program are out of every recording
GONE_SECONDS = 1                                     # and so long until one that does not answer has ended
STARTS_AS = {"veil": "veil 0", "game": "game none", "home": "home 0"}      # how a program is that has just started: that need not be said
CLOCK_SET_BACK = 10_000                              # an answer of the page that is so many milliseconds older than the last is no late one
WENT = {"program": ("front", "behind", "refused", "gone", "minimized"), "tiknova": ("back", "stayed")}
NOTES = {                                            # what is written into the window of its own while it has no picture
    "nouser": "Tell TikNova your TikTok username first.",
    "offline": "You are not live right now. What your viewers see appears here as soon as TikNova is connected to your LIVE.",
    "waiting": "TikNova is not connected to your LIVE yet. What your viewers see appears here as soon as it is.",
    "viewers failed": "TikTok's page could not be loaded.",
    "closed": "LIVE Studio is not running.",
    "missing": "The phone preview of LIVE Studio is not open.",
    "minimized": "The preview window of LIVE Studio is minimised. Open it again in the taskbar.",
    "studio failed": "Windows does not show this window here. Details are in the app log.",
}
ONLY_THERE = "This works only in TikNova's own window on Windows."


class _Now:
    """What is known at the moment. Nothing of it is kept."""

    def __init__(self):
        self.helper: previewwindow.Helper | None = None
        self.native, self.starts, self.closing, self.looked = "", [], False, 0.0      # native "": it was never started
        self.place, self.at, self.placed, self.hidden, self.loaded, self.out = None, 0.0, 0.0, 0.0, False, False
        self.pictures = {kind: ["starting", 0] for kind in KINDS}      # OBS: the state and how many a second
        self.form_may_turn, self.waiting, self.keep, self.told, self.refreshed = False, None, {}, None, 0.0
        self.live_of = ""                            # whose LIVE it is, as far as TikNova knows
        self.veiled, self.beside = False, None       # the control panel is open; the game whose picture stands in it: its window, the place in the page, and the words on it
        self.new_helper()

    def new_helper(self) -> None:
        """What only the program knows. It says all of it again when it starts."""
        self.programs, self.key, self.away, self.sent = {"studio": 0, "obs": 0}, True, False, {}
        self.found, self.others, self.refused, self.sure, self.page, self.seen = "", 0, 0, False, "", ""
        self.covered, self.unanswered, self.game = False, 0, ""      # whether its windows are out of every recording, to how many lines about that it has not answered yet, and what became of the picture of the game


_now = _Now()
_lock = threading.RLock()                            # holds _now together; nobody asks the database or waits for anything while holding it
_telling = threading.Lock()                          # one state after the other, so an old one never arrives last. Taken before _lock, never after it
_switching = threading.Lock()
_wake = threading.Event()                            # something may have changed: the thread below looks at once
_covered = threading.Event()                         # the program has answered to everything it was told about recordings


def panel_heard(_what: str) -> None:
    """cockpit.py puts its own here. "pressed": F8 or a click on the picture of the game; "picture": there is news of that picture. Called under _lock, so it must not wait."""


# ── What the page is told ────────────────────────────────────────────────────

def _facts() -> dict:
    """Everything that comes from elsewhere in TikNova. Needs an app context."""
    playing = matches.state()
    return {"config": cfg_get("preview", DEFAULTS), "name": tiktok.clean_username(get_settings().tiktok_username), "tiktok": tiktok.status()["state"],
            "match": bool(playing and not playing["over"]), "obs": bool(cfg_get("obs").get("worked")), "f9": any(entry["keys"].strip() == "f9" for entry in hotkeys.entries())}


def _live(facts: dict) -> bool:
    """Is the streamer on air? TikNova's own connection may break in the middle of a LIVE, and TikTok's page has nothing to do with it: so a LIVE
    goes on until TikTok says that it is over, or until somebody ends the connection."""
    if facts["tiktok"] in ("connected", "paused"):
        _now.live_of = facts["name"]
    elif facts["tiktok"] in ("offline", "idle") or _now.live_of != facts["name"]:
        _now.live_of = ""
    return bool(_now.live_of)


def _native() -> str:
    return _now.native or previewwindow.possible() or "starting"


def _source(facts: dict, native: str) -> str:
    chosen = facts["config"]["source"]
    return chosen if chosen in SOURCES else "viewers" if native not in ("system", "missing") or not facts["obs"] else "obs"


def _program(facts: dict, source: str, here: bool) -> str:
    """Which of the two the button in the head stands for. ``here``: other programs' windows can be reached at all."""
    if not here:
        return "obs"
    running = [name for name, how in _now.programs.items() if how]
    if len(running) == 1:
        return running[0]
    if running and source in running:
        return source
    return facts["config"]["program"] if facts["config"]["program"] in _now.programs else "obs" if facts["obs"] and not running else "studio"


def _picture_of(source: str, facts: dict) -> str:
    """The state of the one picture that the window over the card, or the window of its own, can show."""
    if source == "studio":
        if not _now.programs["studio"]:
            return "closed"
        if _now.found != "on":
            return _now.found or "starting"
        return _now.seen if _now.seen in ("still", "black") else "on"
    if not facts["name"]:
        return "nouser"
    if not facts["live"]:
        return "offline" if facts["tiktok"] == "offline" else "waiting"
    if _now.page != "on":
        return _now.page or "loading"
    return "still" if _now.seen in ("still", "black") else "on"


def _state(facts: dict) -> dict:
    config, native = facts["config"], _native()
    here, source = native not in ("system", "missing"), _source(facts, native)
    form, program = config["form"] if config["form"] in FORMS else "tall", _program(facts, source, here)
    offered = {"viewers", source}
    if not here or facts["obs"] or _now.programs["obs"]:
        offered.add("obs")
    if here and _now.programs["studio"]:
        offered.add("studio")
    if len(offered - {"viewers"}) == 0:
        offered.add(program)
    pictures = {}
    for kind in KINDS:
        if source == "obs":
            state, fps = _now.pictures[kind]
            pictures[kind] = {"state": state, "fps": fps, "others": 0, "refused": 0, "sure": True}
            continue
        if native in ("stopped", "starting"):
            state = native
        elif _now.out:
            state = "out"
        elif kind == ("tall" if form == "wide" else "wide"):
            state = "single"
        else:
            state = _picture_of(source, facts)
        there = source == "studio" and state in ("on", "still", "black")      # a window of LIVE Studio, and maybe not the right one
        pictures[kind] = {"state": state, "fps": 0, "others": _now.others if there else 0, "refused": _now.refused if there or source == "studio" and state == "missing" else 0, "sure": not there or _now.sure}
    return {"open": bool(config["open"]), "source": source, "form": form, "out": _now.out, "native": native, "program": program, "offers": [name for name in SOURCES if name in offered],
            "switch": {"can": native == "yes" and bool(any(_now.programs.values()) or config["program"] or facts["obs"]),      # nobody needs a way to a program that was never seen here
                       "key": "F9" if native == "yes" and _now.key and not facts["f9"] else "", "away": _now.away, "minimized": _now.programs[program] == 2},
            "pictures": pictures, "live": facts["live"], "match": facts["match"]}


def refresh() -> dict:
    """See to it that the program shows what it should, tell the page if anything is different, and return how it is. Needs an app context."""
    with _telling:
        facts = _facts()
        with _lock:
            facts["live"] = _live(facts)
            _lead(facts)
            state, _now.refreshed = _state(facts), time.monotonic()
            running = [name for name, how in _now.programs.items() if how and _now.native == "yes"]      # before that it may have told of one and not yet of the other
            news, _now.told = state != _now.told, state
        known = running[0] if len(running) == 1 else facts["config"]["program"] or state["program"] if running else ""
        if known and facts["config"]["program"] != known:      # for the next time, when neither of them runs
            cfg_update("preview", {"program": known})
        if news:
            emit("preview", state, to="dashboard")
        return state


# ── What the program is told ─────────────────────────────────────────────────

def _say(topic: str, line: str) -> bool:
    """Tell it something, unless that is what it was told last. A new program is told everything."""
    if _now.helper is None or not _now.helper.ready:
        return False
    if topic != "veil":                              # before anything else, or a window could lie over the game that the stream sees
        _say("veil", "veil 1" if _now.veiled else "veil 0")
    if _now.sent.get(topic, STARTS_AS.get(topic)) == line:
        return False
    _now.sent[topic] = line
    if topic == "veil":                              # what it said of the last one counts no longer
        _now.covered, _now.unanswered = False, _now.unanswered + 1
        _covered.clear()
    _now.helper.say(line)
    return True


def _say_place() -> None:
    place = None if _now.out or not _in_order() else _now.place
    _say("place", "place " + " ".join(f"{share:.6f}" for share in place) if place else "hide")      # what the program has said of the picture still stands


def _in_order() -> bool:
    """Whether its windows may lie over the page: while the control panel is open only once they are out of every recording."""
    return _now.covered or not _now.veiled


def _say_beside() -> None:
    window, place, drives, play, key = _now.beside or (0, None, "", "", "")
    if window:                                       # said without a place as well: the key counts from the start
        _say("drives", "word drives " + drives)
        _say("play", "word play " + play)
        _say("panel", "word panel " + key)
    _say("game", f"game {window} " + " ".join(f"{share:.6f}" for share in place) if place and _in_order() else "game none")


def _lead(facts: dict) -> None:
    config, source = facts["config"], _source(facts, _native())
    if source == "obs" and _now.out:                 # OBS has windows of its own for this
        _now.out, _now.hidden = False, time.monotonic()
    page = source == "viewers" and facts["live"] and facts["name"]
    _now.loaded = bool(page and (_now.loaded or _now.place or _now.out))
    if _now.helper is None or not _now.helper.ready:
        return
    _say("key", "key 0" if facts["f9"] else "key 1")
    _say("back", "word back " + i18n.t("Back"))
    if _now.out:
        state = _picture_of(source, facts)
        note = NOTES.get(state) or NOTES.get(f"{source} {state}")
        _say("note", "word note " + i18n.t(note) if note else "word note")
    if config["zoom"]:
        _say("zoom", f"zoom {config['zoom']:.3f}")
    show = f"show page https://www.tiktok.com/@{quote(facts['name'])}/live" if _now.loaded else "show studio" if source == "studio" and (config["open"] or _now.out) else "show none"
    if _say("show", show):
        _now.found, _now.others, _now.refused, _now.page, _now.seen = "", 0, 0, "", ""
    if _now.out and _now.sent.get("window") != "out":
        _now.sent["window"] = "out"
        box = config["box"] if isinstance(config["box"], list) and len(config["box"]) == 4 else []
        _now.helper.say(" ".join(["out", *(str(as_int(number)) for number in box)]))
    elif not _now.out and _now.sent.get("window") == "out":
        _now.sent["window"] = "in"
        _now.helper.say("in")
    _say_place()
    _say_beside()


# ── The program: starting it, hearing it, and what happens when it is gone ───

def _begin() -> None:
    """Start it, in a thread of its own: a virus scanner may look at it for seconds. Under _lock."""
    if _now.helper or _now.closing or _now.native in ("starting", "stopped"):
        return
    moment = time.monotonic()
    _now.starts = [then for then in _now.starts if moment - then < STARTS_WITHIN]
    if len(_now.starts) >= STARTS:
        _now.native = "stopped"
        logger.warning("Preview: its program has ended %s times in a row and is left alone until somebody presses \"Try again\"", STARTS)
        return
    _now.starts.append(moment)
    _now.native = "starting"
    threading.Thread(target=_open, args=(_now,), name="tiknova-preview-start", daemon=True).start()


def _open(now: _Now) -> None:
    path, window = previewwindow.installed(), previewwindow.owner()
    with _lock:
        if now is not _now or now.closing:
            return
        if not path or not window:
            now.native = "system" if path else "missing"
            _wake.set()
            return
        now.new_helper()
        helper = now.helper = previewwindow.Helper(path, window, _heard, _ended)
    try:
        helper.start()
    except OSError as error:
        _ended(helper, f"Windows does not start it: {error}")
        return
    with _lock:
        if _now.helper is not helper:                # TikNova has been closed meanwhile
            helper.kill("nobody needs it any more")


def _ended(helper, why: str) -> None:
    with _lock:
        if _now.helper is not helper:
            return
        _now.helper, _now.native = None, ""
        _now.new_helper()
        if _now.waiting:
            _now.waiting[1].put("refused")
        logger.warning("Preview: its program has ended: %s", why)
        _begin()
    _wake.set()


def _heard(helper, word: str, rest: str) -> None:
    """One line of the program. It runs in the thread that also hears whether the program still answers, so it never waits for anything."""
    with _lock:
        if _now.helper is not helper:
            return
        try:
            _take_in(word, rest.split())
        except (IndexError, KeyError, ValueError):
            logger.warning("Preview: its program said something that makes no sense: %.200s", f"{word} {rest}")
    _wake.set()


def _take_in(word: str, parts: list[str]) -> None:
    if word == "ready":
        _now.native = "yes"
    elif word == "program":                          # program <studio or obs> <0 gone, 1 there, 2 minimised>
        name, how = parts[0], int(parts[1])
        if name not in _now.programs or how not in (0, 1, 2):
            raise ValueError(name)
        _now.programs[name] = how
    elif word == "source":                           # source missing <how many the streamer has refused> | minimized | on <how many it may be> <1: he says it is the right one> | failed <why>
        found, many = {"missing": "missing", "minimized": "minimized", "on": "on", "failed": "failed"}[parts[0]], int(parts[1]) if parts[0] in ("missing", "on") else 0
        _now.sure = parts[2] == "1" if found == "on" else _now.sure and found == "minimized"
        _now.found, _now.others, _now.refused = found, max(0, many - 1) if found == "on" else 0, many if found == "missing" else 0
    elif word == "page":                             # page loading | on | failed <why>
        _now.page = {"loading": "loading", "on": "on", "failed": "failed"}[parts[0]]
    elif word == "seen":                             # seen moving | still | black | anew: another picture, and nothing can be said of it yet
        _now.seen = {"moving": "moving", "still": "still", "black": "black", "anew": ""}[parts[0]]
    elif word == "key":                              # key 1 | key 0 <why>: whether Windows gave it F9
        _now.key = parts[0] == "1"
    elif word == "went":
        _now.away = {"front": True, "behind": True, "back": False, "stayed": _now.away, "refused": _now.away, "gone": _now.away, "minimized": _now.away}[parts[0]]      # stayed: TikNova did not come to the front, so F9 and the sign still lead back
        if _now.waiting and parts[0] in _now.waiting[0]:
            _now.waiting[1].put(parts[0])
    elif word == "pressed" and parts == ["F8"]:      # that key, while the mouse was last in one of its windows, or a click on the picture of the game
        panel_heard("pressed")
    elif word == "pressed" and not parts:            # F9, while the mouse was last in the picture
        threading.Thread(target=_pressed, name="tiknova-preview-key", daemon=True).start()
    elif word == "veiled":                           # veiled 1 | veiled 0: all its windows are out of every recording, or none is any more
        _now.unanswered = max(0, _now.unanswered - 1)
        if _now.unanswered:                          # this was the answer to an older line, and the next one is on its way
            return
        _now.covered = parts[0] == "1"
        _covered.set()
        _say_place()
        _say_beside()
    elif word == "game":                             # game on | missing | failed: the picture of the game in the control panel
        _now.game = {"on": "on", "missing": "missing", "failed": "failed"}[parts[0]]
        panel_heard("picture")
    elif word == "box":                              # box <x> <y> <width> <height>: where the window of its own is, in dots of the screen
        _now.keep["box"] = [int(parts[number]) for number in range(4)]
    elif word == "zoomed":
        _now.keep["zoom"] = min(4.0, max(.1, float(parts[0])))
        _now.sent["zoom"] = f"zoom {_now.keep['zoom']:.3f}"
    elif word == "closed":                           # the cross of the window of its own: the picture is back in the card
        _now.out, _now.sent["window"], _now.hidden = False, "in", time.monotonic()
    else:
        raise ValueError(word)


def _pressed() -> None:
    with app.app_context():
        switch("")


def switch(to: str, home: int = 0) -> tuple[str, dict]:
    """Bring LIVE Studio or OBS to the front ("program"), or TikNova ("tiknova"), or whichever is not there (""). ``home``: the window
    the way back leads to instead of TikNova, for a game that F9 was pressed in.
    Returns what became of it and the state; "" where it cannot be done at all. Needs an app context."""
    with _switching:
        state, answers = refresh(), queue.SimpleQueue()
        with _lock:
            if state["native"] != "yes" or _now.helper is None:
                return "", state
            to = to or ("tiknova" if _now.away else "program")
            _now.waiting = (WENT[to], answers)
            if to == "program":
                _say("home", f"home {home}")
            _now.helper.let_through()
            _now.helper.say("back" if to == "tiknova" else "go " + state["program"])
        try:
            went = answers.get(timeout=SWITCH_SECONDS)
        except queue.Empty:
            went = "refused"
            logger.warning("Preview: its program did not say what became of the switch")
        finally:
            with _lock:
                _now.waiting = None
        return went, refresh()


# ── The control panel beside a game (cockpit.py) ─────────────────────────────

def told() -> dict:
    """The state as the page was told it last, empty before that."""
    return _now.told or {}


def veil(on: bool) -> bool:
    """The control panel is about to open, or has closed. Returns whether no window of the program can be in a recording now. Where no program runs there
    is nothing to hide, and one that starts later is told first of all. One that does not answer is ended before the panel opens: a window of it may lie over
    TikNova's, would come to the front with it, and whoever hangs does not hear that it should go. A new one takes its place."""
    with _lock:
        _now.veiled = on
        if on and previewwindow.possible() == "":
            _begin()
        helper = _now.helper
        if helper is None or not helper.ready:
            return True
        _say("veil", "veil 1" if on else "veil 0")
        if not _now.unanswered:                      # it was so already
            return True
    if _covered.wait(VEIL_SECONDS):
        return True
    logger.warning("Preview: its program did not say in time whether its windows are out of recordings")
    if not on:
        return False
    with _lock:
        if _now.helper is helper and _now.starts:    # ended by TikNova: that is no crash, or the preview would be off after three times (_begin)
            _now.starts.pop()
    helper.kill("it did not take its windows out of recordings")
    return helper.gone(GONE_SECONDS)


def beside(window: int = 0, place: list | None = None, drives: str = "", play: str = "", key: str = "") -> None:
    """Show the picture of a game's window at this place of the page, with these words on it and the key that leads back to the game, "" for none.
    Without a place it hides, and without a window it is over."""
    with _lock:
        _now.beside = (window, place, drives, play, key) if window else None
        if not window:
            _now.game = ""
        _say_beside()


def beside_state() -> str:
    """What became of it: "on", "missing" (there is no program to show it, or no such window), "failed", or "" as long as nobody knows."""
    with _lock:
        return "missing" if _native() in ("system", "missing", "stopped") else _now.game


# ── Once a second ────────────────────────────────────────────────────────────

def tick() -> None:
    """Needs an app context."""
    moment, news = time.monotonic(), _wake.is_set()
    _wake.clear()
    with _lock:
        if _now.helper and moment - _now.looked >= .9:
            _now.looked = moment
            _now.helper.look(_now.page == "loading" or _now.sent.get("show", "").startswith("show page") and not _now.page)
        if _now.place and moment - _now.placed > SILENT_PAGE:
            _now.place, _now.hidden = None, moment
            _say_place()
            news = True
        if _now.loaded and not _now.place and not _now.out and moment - _now.hidden > LET_GO:
            _now.loaded, news = False, True
        news = news or bool(_now.helper) and moment - _now.refreshed > 10       # a hotkey of TikNova may have become F9, for example
    _store()
    obs.eye.tidy()
    if news:
        refresh()


def _store() -> None:
    """Keep where the window of its own is, and the zoom: not at every step while they are changed. Needs an app context."""
    with _lock:
        keep, _now.keep = _now.keep, {}
    if keep:
        cfg_update("preview", keep)


def _work() -> None:
    while True:
        _wake.wait(1)
        try:
            with app.app_context():
                tick()
        except Exception:  # noqa: BLE001 - what went wrong once must not end the preview
            logger.exception("The preview could not be looked after")
            time.sleep(1)


def start_background() -> None:
    threading.Thread(target=_work, name="tiknova-preview", daemon=True).start()


def _listen_in(event: str, _payload, _to) -> None:
    """The LIVE began or ended, or a match. Whoever says that may be holding a lock, so it is only noted."""
    if event in ("tiktok_status", "match"):
        _wake.set()


onlookers.append(_listen_in)


def close() -> None:
    """TikNova is being closed."""
    with _lock:
        _now.closing, helper, _now.helper = True, _now.helper, None
    if helper:
        helper.close()
    try:
        with app.app_context():
            _store()
    except Exception:  # noqa: BLE001 - only where a window was
        logger.exception("The place of the preview could not be kept")


def forget() -> None:
    """Start anew, for the tests."""
    global _now
    close()
    obs.eye.forget()
    with _lock:
        _now = _Now()
    _wake.clear()


# ── Addresses ────────────────────────────────────────────────────────────────

@app.route("/api/preview", methods=["GET", "POST"])
def api_preview():
    if request.method == "POST":
        data, changes = body(), {}
        for name, good in (("open", lambda value: type(value) is bool), ("source", SOURCES.__contains__), ("form", FORMS.__contains__), ("obs_tall", _is_choice), ("obs_wide", _is_choice)):
            if name in data:
                if not isinstance(data[name], (bool, str)) or not good(data[name]):
                    return fail("Unknown action.")
                changes[name] = data[name]
        if "form" in changes and not cfg_get("preview", DEFAULTS)["source"]:      # whoever chooses a form has seen what is shown, and means it for that
            changes.setdefault("source", refresh()["source"])
        if changes:
            cfg_update("preview", changes)
        with _lock:
            if "form" in data:
                _now.form_may_turn = False
            elif "source" in data:
                _now.form_may_turn = data["source"] == "obs"
            for kind in KINDS:
                if "source" in changes or "obs_" + kind in changes:
                    _now.pictures[kind] = ["starting", 0]
        return ok(preview=refresh())
    return ok(preview=refresh())


def _is_choice(value) -> bool:
    return isinstance(value, str) and (not value or bool(obs.CHOICE.fullmatch(value)))


def _is_place(place) -> bool:
    """Shares of the page: left, top, width, height."""
    if not isinstance(place, list) or len(place) != 4 or not all(type(share) in (int, float) and 0 <= share <= 1 for share in place):
        return False
    left, top, width, height = place
    return width > 0 and height > 0 and left + width <= 1.001 and top + height <= 1.001


@app.route("/api/preview/place", methods=["POST"])
def api_preview_place():
    """Where the picture belongs in the page of the app window, or null: nothing may lie over the page now."""
    data = body()
    at, place = data.get("at"), data.get("place")
    if type(at) not in (int, float) or not 0 <= at < 1e15 or place is not None and not _is_place(place):      # so no nan and nothing endless either
        return fail("Unknown action.")
    can = previewwindow.possible() == ""
    with _lock:
        if at < _now.at and _now.at - at < CLOCK_SET_BACK:       # two answers of the page overtook each other
            return ok()
        before, _now.at, _now.place, _now.placed = _now.place, at, place if can else None, time.monotonic()
        if before and not _now.place:
            _now.hidden = _now.placed
        if can:
            _begin()
        if before:                                   # it is there already, or has to go: at once
            _say_place()
    if not before or not place:
        _wake.set()
    return ok()


@app.route("/api/preview/switch", methods=["POST"])
def api_preview_switch():
    to = body().get("to")
    if to not in ("program", "tiknova", ""):
        return fail("Unknown action.")
    went, state = switch(to)
    return ok(preview=state, went=went) if went else fail(ONLY_THERE, 409, preview=state)


@app.route("/api/preview/out", methods=["POST"])
def api_preview_out():
    """A window of its own for the picture, or back into the card. For OBS it is one of OBS itself."""
    data = body()
    out, kind = data.get("out"), data.get("kind")
    if type(out) is not bool:
        return fail("Unknown action.")
    state = refresh()
    if state["source"] == "obs":
        if out:
            if kind not in KINDS:
                return fail("Unknown action.")
            try:
                obs.eye.project(kind, cfg_get("preview", DEFAULTS)["obs_" + kind])
            except obs.ObsError as error:
                return fail(str(error), 200, preview=state)
        return ok(preview=state)
    if out and state["native"] != "yes":
        return fail(ONLY_THERE, 409, preview=state)
    with _lock:
        if _now.out and not out:
            _now.hidden = time.monotonic()
        _now.out = out
        if out and _now.helper:
            _now.helper.let_through()
    return ok(preview=refresh())


@app.route("/api/preview/window", methods=["POST"])
def api_preview_window():
    """Whether the window that was taken for the phone preview of LIVE Studio is the right one. If not, another one is shown, or none."""
    right = body().get("right")
    if type(right) is not bool:
        return fail("Unknown action.")
    state = refresh()
    with _lock:
        if _now.helper and state["source"] == "studio":
            _now.helper.say("keep" if right else "next")
    return ok(preview=state)


@app.route("/api/preview/again", methods=["POST"])
def api_preview_again():
    with _lock:
        if _now.native == "stopped":
            _now.native, _now.starts = "", []
            _begin()
        else:
            _now.sent.pop("show", None)
    return ok(preview=refresh())


@app.route("/api/preview/browser", methods=["POST"])
def api_preview_browser():
    """The streamer's LIVE in the browser he uses otherwise, where the app has no window that could show it."""
    name = tiktok.clean_username(get_settings().tiktok_username)
    if not name:
        return fail("Enter your TikTok username under Settings first.")
    webbrowser.open(f"https://www.tiktok.com/@{quote(name)}/live")
    return ok()


@app.route("/api/preview/choices", methods=["POST"])
def api_preview_choices():
    """What OBS could show in the card, and which of the two forms the picture on stream has."""
    try:
        return ok(choices=obs.eye.choices(), natural=obs.eye.natural())
    except obs.ObsError as error:
        return fail(str(error), 200, choices=[])


@app.route("/api/preview/picture", methods=["POST"])
def api_preview_picture():
    data = body()
    kind, config = data.get("kind"), cfg_get("preview", DEFAULTS)
    if kind not in KINDS:
        return fail("Unknown action.")
    try:
        picture, wait, rate = obs.eye.look(kind, config["obs_" + kind], as_int(data.get("width"), 480, 1, 4000))
    except obs.NoPicture as reason:
        if reason.state == "choose" and config["form"] == kind and (_now.form_may_turn or not config["source"]):      # OBS has the other form, and nobody has asked for this one
            _now.form_may_turn = False
            cfg_update("preview", {"form": "wide" if kind == "tall" else "tall"})
            _wake.set()
        _saw(kind, reason.state, 0, reason.why)
        return fail("", 200, state=reason.state, wait=round(reason.wait * 1000))      # not an error: the state says it
    _saw(kind, "on", rate)
    return Response(picture, mimetype="image/jpeg", headers={"X-Wait": str(round(wait * 1000)), "Cache-Control": "no-store"})


def _saw(kind: str, state: str, rate: float, why: str = "") -> None:
    """Remember what became of the last picture of OBS. The number a second is only told again when it is clearly another one."""
    with _lock:
        before, fps = _now.pictures[kind]
        now = [state, fps if state == "on" == before and abs(rate - fps) < max(1.5, fps * .25) else round(rate, 1) if rate < 1 else round(rate)]
        if now == _now.pictures[kind]:
            return
        _now.pictures[kind] = now
    if state != before:
        logger.info("Preview: the %s picture of OBS: %s%s", kind, state, f" ({why})" if why and why != state else "")
    _wake.set()
