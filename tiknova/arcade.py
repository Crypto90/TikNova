"""What every full-page game shares.

A game is one module with its rules (titan.py, clash.py …), one page in
templates/overlays/ and one panel in the dashboard's Arcade tab. All of them
answer the same three addresses, so the tab can run any of them the same way:

    GET  /api/<game>            the game as its page sees it, and its settings
    POST /api/<game>/config     change settings
    POST /api/<game>/<action>   what the streamer can do in it

And all of them carry the same switches: ``enabled`` (a game does nothing until
the streamer starts it), the sounds (``sound``, ``volume``) and the music
(``ambience``, ``music_volume``). Sounds and music are two things: each has a
switch and a volume of its own, so a streamer who plays music of their own turns
the game's off and still hears the game.

One game runs at a time. The games share the chat: a like, a gift and a typed
word would reach all of them, and the same word means different things in
different games. So switching a game on switches the others off.

Two things can come at a bad moment, and every game treats them the same way.
Time: a game that was switched off, or whose app was closed, goes on where it
stopped (``go_on``). A gift: one that arrives while a round is celebrated is
thanked at once, kept, and played as soon as the game can use it (``keep`` and
``kept``).
"""
import time

from .core import OVERLAY_READS, app, as_int, cfg_get, cfg_together, cfg_update, emit, ok

MUSIC_SCALE = 2                                      # which volume of the music is stored: see config()
SWITCHES = {"enabled": False, "sound": True, "volume": 70, "ambience": True, "music_volume": 70}      # ambience: the music (its older name, kept for what is stored)
STILL_SECONDS = 3                   # a running game ticks four times a second: after a longer gap it stood still
GONE_SECONDS = 600                  # after this long, whoever had lined up for a game is not waiting for it any more
GIFTS_KEPT = 40                     # gifts one game keeps for its next chance
GIFT_SECONDS = 1.5                  # kept gifts are played one after the other, so everybody sees their own
GIFT_AGE = 1800                     # a gift that found no chance for this long (the game was switched off) is not played any more
AT_ANY_TIME = ("reset", "empty", "new", "next", "stop", "hide", "questions", "restore")       # what the streamer may do while a game is switched off
_GAMES: dict = {}                   # key -> (name, defaults, announce, carry_on): every full-page game there is
_marks = {"beat": 0.0, "waits": False}      # beat: when the game that is switched on last looked at the time; waits: see wait()
clock = time.time                   # tests put their own clock here


def register(key: str, name: str, defaults: dict, announce, carry_on=None) -> None:
    """A game makes itself known, so the others can be switched off when it is switched on. ``carry_on`` is what it does
    before a tick to go on where it stopped, if it plans ahead (see go_on)."""
    _GAMES[key] = (name, defaults, announce, carry_on)
    OVERLAY_READS.add("/api/" + key)


def only(key: str, changes: dict) -> list[str]:
    """Called when a game's settings were stored: if it was just switched on, every other game is switched off.
    Returns the names of the games that were running. Needs an app context."""
    if "enabled" in changes:
        emit("arcade_changed", {"game": key, "enabled": bool(changes["enabled"])})
    if not changes.get("enabled"):
        return []
    stopped = []
    for other, (name, defaults, announce, _carry_on) in _GAMES.items():
        if other != key and cfg_get(other, defaults)["enabled"]:
            cfg_update(other, {"enabled": False}, defaults)
            announce()                                # its page and its panel show that it is paused
            stopped.append(name)
    return stopped


def put(key: str, changes: dict) -> None:
    """Change settings of a game from another part of the app; its page and its panel are told. Needs an app context."""
    _name, defaults, announce, _carry_on = _GAMES[key]
    cfg_update(key, changes, defaults)
    announce()


def _taken_apart(stored: dict) -> dict:
    """What has to change in settings an older version stored: see config()."""
    changes = {}
    if "music_volume" not in stored:
        changes = {"music_volume": as_int(stored.get("volume"), 70, 0, 100), "ambience": bool(stored.get("ambience", True) and stored.get("sound", True))}
    if stored.get("music_scale") != MUSIC_SCALE:           # up to version 2.3.1 100 was as loud as 70 is now: who had chosen a volume keeps it, who had not gets the louder one
        volume = as_int({**stored, **changes}["music_volume"], 70, 0, 100)
        changes.update(music_volume=volume if volume == 70 else round(volume * 0.7), music_scale=MUSIC_SCALE)
    return changes


def prepare() -> None:
    """At the start of the app, and in one step: what config() would otherwise do for every game while the first gift waits. Needs an app context."""
    changes = {key: _taken_apart(cfg_get(key)) for key in _GAMES}
    if any(changes.values()):
        with cfg_together() as put:
            for key, change in changes.items():
                if change:
                    put(key, {**cfg_get(key), **change})


def config(key: str, defaults: dict) -> dict:
    """A game's settings. Up to version 2.2.6 one volume turned sounds and music down together, and the switch of the sound silenced both. What
    was stored then is taken apart when it is first read, so nobody who had a game quiet suddenly hears music. Needs an app context."""
    changes = _taken_apart(cfg_get(key))
    if changes:
        cfg_update(key, changes)
    return {name: value for name, value in cfg_get(key, defaults).items() if name != "music_scale"}


def off(settings: dict, action: str) -> str | None:
    """Why the streamer cannot do this right now: most of it happens on the scene, so the game has to be on."""
    return None if settings["enabled"] or action in AT_ANY_TIME else "Switch the game on first."


# ── A game that stood still goes on where it stopped ─────────────────────────

def shift(part, times: tuple, seconds: float) -> None:
    """Move stored times by so many seconds. A time is named by its way through the game: "ends_at", or
    "racers.*.stun_until" for one that every racer has. One that is 0 is not planned and stays 0."""
    for way in times:
        name, _, rest = way.partition(".")
        for key in (list(part) if name == "*" else [name] if name in part else []):
            if rest:
                shift(part[key], (rest,), seconds)
            elif part[key]:
                part[key] += seconds


def go_on(game: dict, now: float, times: tuple) -> float:
    """Called before a tick of a game that is switched on. ``game["at"]`` is when it ticked last; if that is longer ago
    than a moment, the game was switched off, the app was closed or the computer slept. Then everything the game has
    planned moves by that time. Whoever plans something anew while the game is off (the streamer may start a new game
    then) sets ``game["at"]`` as well. Returns the seconds it stood still, 0 if it did not."""
    gap = now - (game.get("at") or now)
    game["at"] = _marks["beat"] = now
    if gap <= STILL_SECONDS:
        return 0.0
    shift(game, times, gap)
    return gap


def awake() -> None:
    """Called before an event reaches the games. When the computer has just slept, an event can be quicker than the next
    tick; the game goes on first, or what this event plans would be moved along with the old plans. Needs an app context."""
    now = clock()
    if now - _marks["beat"] <= STILL_SECONDS:
        return
    _marks["beat"] = now
    for key, (_name, defaults, _announce, carry_on) in _GAMES.items():
        if carry_on and cfg_get(key, defaults)["enabled"]:
            carry_on()


def wait(yes: bool) -> None:
    """In the middle of a stream TikTok does not answer for a moment: nobody can take part, so the games do not tick (each asks
    ``waits`` before it does). When it is back they go on where they stopped, as after a pause."""
    _marks["waits"] = yes


def waits() -> bool:
    return _marks["waits"]


def moment(settings: dict, game: dict, now: float) -> float:
    """The time for the clocks a page shows: it stands still while the game is paused."""
    return now if settings["enabled"] else min(now, game.get("at") or now)


# ── A gift that comes at the wrong moment is kept for the next chance ────────

def thank(key: str, event: dict) -> None:
    """A line on the scene for a gift that counts in the next round: the page shows it above the winners' card."""
    emit("arcade_gift", {"game": key, "username": event["username"], "nickname": event.get("nickname") or event["username"], "avatar_url": event.get("avatar_url") or "",
                         "gift": event["gift"], "count": event["count"]})


def keep(key: str, game: dict, event: dict, now: float, **more) -> None:
    """Thank for a gift the game has no use for right now, and keep it for when it has. The game saves itself right
    after this: somebody paid for it. ``more`` is what the game wants to know of it then."""
    gifts = game.setdefault("gifts", [])
    if event.get("kept_at"):
        gifts.insert(0, event)                        # it was kept already, and its chance passed: back in front, without a second thank-you
        return
    gifts.append({**{name: event.get(name) for name in ("username", "nickname", "avatar_remote", "avatar_url", "gift", "gift_image", "count", "diamonds_total")}, **more, "kept_at": now})
    if len(gifts) > GIFTS_KEPT:
        gifts.remove(min(gifts, key=lambda gift: gift["diamonds_total"]))
    thank(key, event)


def kept(game: dict, now: float, fits=None) -> dict | None:
    """The next kept gift the game can use now (``fits`` says so, if not every gift does), or None. It is handed out
    once; a game calls this in every tick in which it takes gifts and gives the gift to its own on_gift."""
    gifts = game.get("gifts")
    if not gifts or 0 < game.get("next_gift", 0.0) - now <= GIFT_SECONDS:
        return None
    gifts[:] = [gift for gift in gifts if now - gift["kept_at"] <= GIFT_AGE]
    for index, gift in enumerate(gifts):
        if fits is None or fits(gift):
            game["next_gift"] = now + GIFT_SECONDS
            return gifts.pop(index)
    return None


def owed(game: dict) -> dict:
    """What a game that is started over takes along: the gifts it thanked for and has not played yet."""
    return {"gifts": game.get("gifts", [])}


def sound(settings: dict) -> dict:
    """The sound settings as a game's page needs them (``SFX.hear`` in static/js/sfx.js)."""
    return {"on": bool(settings["sound"]), "volume": as_int(settings["volume"], 70, 0, 100), "music": bool(settings["ambience"]), "music_volume": as_int(settings["music_volume"], 70, 0, 100)}


def switches(data: dict) -> dict:
    """The changes to the shared switches that a request asks for."""
    changes = {key: bool(data[key]) for key in ("enabled", "sound", "ambience") if key in data}
    changes.update({key: as_int(data[key], 70, 0, 100) for key in ("volume", "music_volume") if key in data})
    return changes


def numbers(data: dict, current: dict, limits: dict) -> dict:
    """Whole-number settings a request changes, each kept inside its limits."""
    return {key: as_int(data[key], current[key], low, high) for key, (low, high) in limits.items() if key in data}


def word(value, fallback: str) -> str:
    """A word viewers type in chat: one word, small letters, no exclamation mark."""
    return "".join(str(value).strip().lower().lstrip("!").split())[:20] or fallback


def names() -> dict[str, str]:
    """Every full-page game there is: {key: name}."""
    return {key: name for key, (name, *_rest) in _GAMES.items()}


@app.route("/api/arcade")
def api_arcade():
    """The game that runs now, for the Controls dock, and all there are, for the Companion."""
    running = next(({"key": key, "name": name} for key, (name, defaults, *_rest) in _GAMES.items() if cfg_get(key, defaults)["enabled"]), None)
    return ok(running=running, games=[{"key": key, "name": name} for key, name in names().items()])
