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
"""
from .core import as_int, cfg_get, cfg_update

SWITCHES = {"enabled": False, "sound": True, "volume": 70, "ambience": True, "music_volume": 70}      # ambience: the music (its older name, kept for what is stored)
_GAMES: dict = {}                   # key -> (name, defaults, announce): every full-page game there is


def register(key: str, name: str, defaults: dict, announce) -> None:
    """A game makes itself known, so the others can be switched off when it is switched on."""
    _GAMES[key] = (name, defaults, announce)


def only(key: str, changes: dict) -> list[str]:
    """Called when a game's settings were stored: if it was just switched on, every other game is switched off.
    Returns the names of the games that were running. Needs an app context."""
    if not changes.get("enabled"):
        return []
    stopped = []
    for other, (name, defaults, announce) in _GAMES.items():
        if other != key and cfg_get(other, defaults)["enabled"]:
            cfg_update(other, {"enabled": False}, defaults)
            announce()                                # its page and its panel show that it is paused
            stopped.append(name)
    return stopped


def config(key: str, defaults: dict) -> dict:
    """A game's settings. Up to version 2.2.6 one volume turned sounds and music down together, and the switch of the sound silenced both. What
    was stored then is taken apart when it is first read, so nobody who had a game quiet suddenly hears music. Needs an app context."""
    stored = cfg_get(key)
    if "music_volume" not in stored:
        cfg_update(key, {"music_volume": as_int(stored.get("volume"), 70, 0, 100), "ambience": bool(stored.get("ambience", True) and stored.get("sound", True))})
    return cfg_get(key, defaults)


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
