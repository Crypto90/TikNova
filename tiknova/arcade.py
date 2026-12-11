"""What every full-page game shares.

A game is one module with its rules (titan.py, clash.py …), one page in
templates/overlays/ and one panel in the dashboard's Arcade tab. All of them
answer the same three addresses, so the tab can run any of them the same way:

    GET  /api/<game>            the game as its page sees it, and its settings
    POST /api/<game>/config     change settings
    POST /api/<game>/<action>   what the streamer can do in it

And all of them carry the same switches: ``enabled`` (a game does nothing until
the streamer starts it) and the sound (on unless switched off, with its own
volume and a quiet background).
"""
from .core import as_int

SWITCHES = {"enabled": False, "sound": True, "volume": 70, "ambience": True}


def sound(settings: dict) -> dict:
    """The sound settings as a game's page needs them."""
    return {"on": bool(settings["sound"]), "volume": as_int(settings["volume"], 70, 0, 100), "ambience": bool(settings["ambience"])}


def switches(data: dict) -> dict:
    """The changes to the shared switches that a request asks for."""
    changes = {key: bool(data[key]) for key in ("enabled", "sound", "ambience") if key in data}
    if "volume" in data:
        changes["volume"] = as_int(data["volume"], 70, 0, 100)
    return changes


def numbers(data: dict, current: dict, limits: dict) -> dict:
    """Whole-number settings a request changes, each kept inside its limits."""
    return {key: as_int(data[key], current[key], low, high) for key, (low, high) in limits.items() if key in data}


def word(value, fallback: str) -> str:
    """A word viewers type in chat: one word, small letters, no exclamation mark."""
    return "".join(str(value).strip().lower().lstrip("!").split())[:20] or fallback
