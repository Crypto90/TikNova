"""Treasure Grid, the fourth full-page game: chat digs up a field of a hundred tiles for one buried treasure.

A viewer types a field like C7 and digs there. An empty field tells how close
the treasure is: cold, warm or hot. Some fields hold a few coins, some a trap
that costs the digger coins and a pause. Digging takes energy that everybody
shares: it comes back slowly by itself, and likes refill it. A small gift
lights up a whole row (every field in it shows how warm it is, without being
dug), a big one drops a bomb that digs nine fields at once; both land where
the sender typed last, or as near to it as there is something left to dig. A
gift that comes while a find is celebrated is for the next field. Whoever digs
up the treasure gets it, the field is shown as it was, and a new treasure is
buried: by the game, or by the streamer on a field of their choice.

How many likes a dig costs follows this chat, so the field empties at the pace
the streamer set, with three viewers or three thousand. One gift is one row
or one bomb, however big it is.

The server decides everything and tells the page (templates/overlays/treasure.html)
only what has been dug up: where the treasure lies is not in what the page
gets until it is found. The game lives in memory and is written to the
settings every few seconds, so a restart of the app or of OBS loses nothing.
"""
import math
import random
import re
import threading
import time
from collections import deque

from . import arcade, economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .rounds import plain
from .state import avatar_for

SIZE = 10                           # ten columns A to J, ten rows 1 to 10
FIELDS = SIZE * SIZE
LETTERS = "abcdefghij"
DEFAULTS = {
    **arcade.SWITCHES,
    "reward": 500,                  # the treasure, in coins
    "find_coins": 25,               # what a small find is worth
    "trap_coins": 50,               # what a trap costs the digger (never more than they have)
    "coin_fields": 8, "trap_fields": 6,
    "pace": 6,                      # fields the chat's likes can dig in a minute
    "cooldown": 6,                  # seconds before the same viewer digs again
    "bomb_coins": 100,              # a gift worth at least this is a bomb; a smaller one lights a row
}
HOT, WARM = 2.3, 4.5                # closer than this many fields: hot, warm; everything else is cold
ENERGY_MOST = 5.0                   # digs the shared energy can hold
ENOUGH = 1 - 1e-6                   # one dig of energy, allowing for sums of many small parts
TRICKLE_SECONDS = 20                # one dig comes back by itself in this time, so the game never stands still
FIRST_COST = 5                      # likes for one dig before the chat's pace is known
TRAP_SECONDS = 30                   # a trapped digger sits out this long
PAUSE_SECONDS = 14                  # the treasure is celebrated before the next one is buried
SUPPORT = {"follow": 1.0, "share": 1.0, "subscribe": 3.0}      # digs of energy
GIFT_ENERGY = 3.0                   # digs of energy for a small gift when there is no row left to light
FIELD = re.compile(r"^(?:([a-j])\s?(10|[1-9])|(10|[1-9])\s?([a-j]))$")

TIMES = ("pause_until", "diggers.*.next_at")      # what the game has planned: it waits while the game is paused
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_recent: deque = deque()            # (time, likes) of the last minute: the pace of this chat
_events: list[dict] = []            # what happened on the field since the pages were last told
_marks = {"dirty": False, "saved": 0.0, "ticked": 0.0, "priced": 0.0, "told": 0.0, "empty": 0.0}


def name_of(field: int) -> str:
    return LETTERS[field % SIZE].upper() + str(field // SIZE + 1)


def field_of(text) -> int | None:
    """The field a word like C7, c 7 or 7c means."""
    match = FIELD.match(plain(text).lower())
    if not match:
        return None
    letter, number = (match.group(1), match.group(2)) if match.group(1) else (match.group(4), match.group(3))
    return (int(number) - 1) * SIZE + LETTERS.index(letter)


def _warmth(field: int, treasure: int) -> str:
    far = math.hypot(field % SIZE - treasure % SIZE, field // SIZE - treasure // SIZE)
    return "hot" if far < HOT else "warm" if far < WARM else "cold"


def _bury(settings: dict, field: int | None = None) -> dict:
    """A new field: the treasure (where the streamer wants it, or anywhere), small finds and traps around it."""
    treasure = _rng.randrange(FIELDS) if field is None else field
    others = [index for index in range(FIELDS) if index != treasure]
    _rng.shuffle(others)
    coins = as_int(settings["coin_fields"], 8, 0, 30)
    traps = as_int(settings["trap_fields"], 6, 0, 30)
    return {"treasure": treasure, "hidden_by": "game" if field is None else "streamer", "coins": others[:coins], "traps": others[coins:coins + traps],
            "cells": [None] * FIELDS, "hints": {}, "diggers": {}, "energy": ENERGY_MOST, "phase": "dig", "pause_until": 0.0}


def _fresh(settings: dict | None = None) -> dict:
    return {"game": 1, **_bury(settings or DEFAULTS), "cost": FIRST_COST, "last": None, "next_field": None, "found": 0}


def config() -> dict:
    return arcade.config("treasure", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("treasure_game", _fresh())
        _game["hints"] = {int(field): warmth for field, warmth in _game["hints"].items()}       # the settings store text keys
    return _game


def _save() -> None:
    cfg_set("treasure_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _recent.clear()
        _events.clear()
        _marks.update(dirty=False, saved=0.0, ticked=0.0, priced=0.0, told=0.0, empty=0.0)


def _person(digger: dict) -> dict:
    return {"username": digger["username"], "nickname": digger["nickname"], "avatar_url": avatar_for(digger["username"], digger.get("avatar") or None)}


def public() -> dict:
    """The game as its page and the dashboard see it: what has been dug up, never what still lies hidden. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        over = game["phase"] == "found"
        best = sorted(game["diggers"].values(), key=lambda digger: digger["digs"], reverse=True)[:5]
        return {
            "enabled": bool(settings["enabled"]), "game": game["game"], "phase": game["phase"], "size": SIZE, "cells": list(game["cells"]),
            "hints": {str(field): warmth for field, warmth in game["hints"].items() if game["cells"][field] is None},
            "left": sum(1 for cell in game["cells"] if cell is None), "energy": round(game["energy"] / ENERGY_MOST, 3), "can_dig": game["energy"] >= ENOUGH,
            "hidden_by": game["hidden_by"], "reward": as_int(settings["reward"], 0, 0), "find_coins": as_int(settings["find_coins"], 0, 0), "trap_coins": as_int(settings["trap_coins"], 0, 0),
            "diggers": [dict(_person(digger), digs=digger["digs"]) for digger in best if digger["digs"]], "digger_count": sum(1 for digger in game["diggers"].values() if digger["digs"]),
            "pause_left": round(max(0.0, game["pause_until"] - now), 1) if over else 0, "last": game["last"], "found": game["found"],
            "shown": {"treasure": game["treasure"], "coins": list(game["coins"]), "traps": list(game["traps"])} if over else None,      # after the game everybody sees how it was
            "next_hidden": game["next_field"] is not None,
            "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _flush() -> None:
    """Tell the pages what happened since the last time."""
    if not _events:
        return
    game = _load()
    emit("treasure_digs", {"events": _events[:60], "energy": round(game["energy"] / ENERGY_MOST, 3), "left": sum(1 for cell in game["cells"] if cell is None)})
    _events.clear()
    _marks["told"] = clock()


def _announce(event: str, **extra) -> None:
    _flush()                                              # what happened before stays before
    emit("treasure_updated", {"state": public(), "event": event, **extra})


# ── Digging ──────────────────────────────────────────────────────────────────

def _digger(game: dict, event: dict) -> dict:
    username = event["username"]
    digger = game["diggers"].setdefault(username, {"username": username, "nickname": username, "avatar": "", "digs": 0, "last": None, "next_at": 0.0})
    digger.update(nickname=event.get("nickname") or digger["nickname"], avatar=event.get("avatar_remote") or digger["avatar"])
    return digger


def _open(settings: dict, game: dict, digger: dict, field: int, bombed: bool = False) -> dict:
    """One field is dug up. Returns what the pages hear about it; the treasure ends the game."""
    now = clock()
    found = {"field": field, "name": name_of(field), **_person(digger), "bombed": bombed}
    if field == game["treasure"]:
        game["cells"][field] = "treasure"
        return dict(found, kind="treasure")
    if field in game["coins"]:
        coins = as_int(settings["find_coins"], 0, 0)
        game["cells"][field] = "coins"
        if coins:
            economy.earn(digger["username"], coins, "Treasure Grid", digger["nickname"], digger["avatar"] or None)
        return dict(found, kind="coins", coins=coins)
    if field in game["traps"]:
        game["cells"][field] = "trap"
        if bombed:                                        # a bomb sets a trap off without anybody in it
            return dict(found, kind="trap", coins=0)
        lost = min(economy.balance(digger["username"]), as_int(settings["trap_coins"], 0, 0))
        if lost:
            economy.spend(digger["username"], lost, "Treasure Grid")
        digger["next_at"] = now + TRAP_SECONDS
        return dict(found, kind="trap", coins=lost, seconds=TRAP_SECONDS)
    game["cells"][field] = _warmth(field, game["treasure"])
    return dict(found, kind=game["cells"][field])


def _found(settings: dict, game: dict, digger: dict | None) -> None:
    """The treasure is out: its finder gets it, and everybody sees how the field was."""
    reward, now = as_int(settings["reward"], 0, 0), clock()
    if digger and reward:
        economy.earn(digger["username"], reward, "Treasure Grid", digger["nickname"], digger["avatar"] or None)
    db.session.commit()
    dug = FIELDS - sum(1 for cell in game["cells"] if cell is None)
    game["last"] = {"game": game["game"], "finder": dict(_person(digger), coins=reward) if digger else None, "field": name_of(game["treasure"]), "dug": dug,
                    "diggers": sum(1 for one in game["diggers"].values() if one["digs"]), "hidden_by": game["hidden_by"]}
    game["found"] += 1 if digger else 0
    game.update(phase="found", pause_until=now + PAUSE_SECONDS)
    _save()
    _announce("found" if digger else "shown")
    logger.info("Treasure Grid game %s: %s", game["game"], "found by " + digger["nickname"] if digger else "shown by the streamer")


def _dig(event: dict, field: int) -> None:
    settings, game, now = config(), _load(), clock()
    if game["phase"] != "dig":
        return
    digger = _digger(game, event)
    digger["last"] = field                                # a gift of theirs lands here
    _marks.update(dirty=True)
    if game["cells"][field] is not None or now < digger["next_at"]:
        return                                            # dug already, or this viewer has to wait
    if game["energy"] < ENOUGH:
        if now - _marks["empty"] >= 2:                    # the page shows that the energy is used up, not for every message
            _marks["empty"] = now
            _events.append({"kind": "empty", **_person(digger)})
        return
    game["energy"] = max(0.0, game["energy"] - 1)
    digger["digs"] += 1
    digger["next_at"] = now + as_int(settings["cooldown"], 6, 0)
    found = _open(settings, game, digger, field)
    _events.append(found)
    if found["kind"] == "treasure":
        _found(settings, game, digger)
    else:
        db.session.commit()


def on_chat(event: dict) -> bool:
    """A field typed in chat. Returns True if the message was a field, so it is not read aloud or answered.
    Needs an app context."""
    with _lock:
        if not config()["enabled"]:
            return False
        field = field_of(event.get("message"))
        if field is None:
            return False
        _dig(event, field)
        return True


def on_like(event: dict) -> None:
    """Likes refill the energy everybody digs with. Needs an app context."""
    with _lock:
        game = _load()
        if not config()["enabled"] or game["phase"] != "dig":
            return
        _recent.append((clock(), event["count"]))
        game["energy"] = min(ENERGY_MOST, game["energy"] + event["count"] / max(1, game["cost"]))
        _marks.update(dirty=True)


def on_support(event: dict) -> None:
    with _lock:
        game = _load()
        if not config()["enabled"] or game["phase"] != "dig":
            return
        game["energy"] = min(ENERGY_MOST, game["energy"] + SUPPORT[event["type"]])
        _events.append({"kind": "energy", "type": event["type"], "username": event["username"], "nickname": event.get("nickname") or event["username"],
                        "avatar_url": avatar_for(event["username"], event.get("avatar_remote") or None)})
        _marks.update(dirty=True)


def _around(centre: int) -> list[int]:
    """The field and the ones around it: what a bomb digs."""
    col, row = centre % SIZE, centre // SIZE
    return [r * SIZE + c for r in range(row - 1, row + 2) for c in range(col - 1, col + 2) if 0 <= r < SIZE and 0 <= c < SIZE]


def _target(game: dict, last: int | None) -> int:
    """Where a bomb goes off: where its sender dug last while something is still closed there, otherwise on the closed
    field nearest to it. A sender who never dug gets any closed field."""
    closed = [field for field, cell in enumerate(game["cells"]) if cell is None]
    if last is None:
        return _rng.choice(closed)
    if any(game["cells"][field] is None for field in _around(last)):
        return last
    return min(closed, key=lambda field: (math.hypot(field % SIZE - last % SIZE, field // SIZE - last // SIZE), _rng.random()))


def _dark_row(game: dict, last: int | None) -> int:
    """Which row a gift lights: the one its sender dug in last while something in it is neither dug nor lit, otherwise
    the row where most is."""
    def dark(row: int) -> int:
        return sum(1 for field in range(row * SIZE, row * SIZE + SIZE) if game["cells"][field] is None and field not in game["hints"])
    if last is not None and dark(last // SIZE):
        return last // SIZE
    return max(range(SIZE), key=lambda row: (dark(row), _rng.random()))


def on_gift(event: dict) -> None:
    """A small gift lights a row, a big one drops a bomb: where the sender typed last, or where something is left to
    find. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        if not settings["enabled"]:
            return
        if game["phase"] != "dig":
            arcade.keep("treasure", game, event, clock())
            _save()
            return
        digger = _digger(game, event)
        gift = {"gift": event["gift"], "gift_image": event.get("gift_image") or "", "count": event["count"], "coins": event["diamonds_total"]}
        _marks.update(dirty=True)
        if event["diamonds_total"] >= as_int(settings["bomb_coins"], 100, 1):
            centre = _target(game, digger["last"])
            opened = [_open(settings, game, digger, field, bombed=True) for field in _around(centre) if game["cells"][field] is None]
            digger["digs"] += len(opened)
            _events.append({"kind": "bomb", "field": centre, "name": name_of(centre), "opened": opened, **_person(digger), **gift})
            if any(one["kind"] == "treasure" for one in opened):
                _found(settings, game, digger)
            else:
                db.session.commit()
            return
        row, known, lit = _dark_row(game, digger["last"]), len(game["hints"]), {}
        for field in range(row * SIZE, row * SIZE + SIZE):
            if game["cells"][field] is None:
                lit[field] = game["hints"][field] = _warmth(field, game["treasure"])
        if len(game["hints"]) == known:                   # the whole field is lit already: the gift is energy instead
            game["energy"] = min(ENERGY_MOST, game["energy"] + GIFT_ENERGY)
            _events.append({"kind": "energy", "type": "gift", **_person(digger), **gift})
            return
        _events.append({"kind": "light", "row": row, "lit": {str(field): warmth for field, warmth in lit.items()}, **_person(digger), **gift})


def _next_game(settings: dict, game: dict) -> None:
    """A new treasure is buried: where the streamer said, or anywhere."""
    field = game["next_field"]
    game.update(game=game["game"] + 1, **_bury(settings, field), next_field=None)
    _save()
    _announce("buried")


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        passed = min(0.5, max(0.0, now - _marks["ticked"])) if _marks["ticked"] else 0.25
        _marks["ticked"] = now
        if not settings["enabled"]:
            return
        game["at"] = now
        if game["phase"] == "found":
            if now >= game["pause_until"]:
                _next_game(settings, game)
            return
        gift = arcade.kept(game, now)                     # one that came while the last find was celebrated
        if gift:
            on_gift(gift)
        if game["energy"] < ENERGY_MOST:
            game["energy"] = min(ENERGY_MOST, game["energy"] + passed / TRICKLE_SECONDS)
            _marks.update(dirty=True)
        if now - _marks["priced"] >= 4:                   # what a dig costs in likes follows the pace of this chat
            _marks["priced"] = now
            while _recent and now - _recent[0][0] > 60:
                _recent.popleft()
            game["cost"] = max(FIRST_COST, round(sum(count for _at, count in _recent) / as_int(settings["pace"], 6, 1)))
        _flush()
        if _marks["dirty"] and now - _marks["told"] >= 2:
            _marks["told"] = now
            emit("treasure_updated", {"state": public(), "event": "tick"})
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()


def _go_on() -> None:
    """The game goes on where it was paused (see arcade.go_on). Needs an app context."""
    with _lock:
        if config()["enabled"] and arcade.go_on(_load(), clock(), TIMES):
            _announce("config")


def _watch() -> None:
    while True:
        time.sleep(0.25)
        if arcade.waits():
            continue
        try:
            with app.app_context():
                _go_on()
                tick()
        except Exception:  # noqa: BLE001
            logger.exception("Treasure Grid watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-treasure", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def new(_data: dict) -> str | None:
    """Give this field up and bury a new treasure."""
    game = _load()
    if game["phase"] == "found":
        return "A new treasure is being buried already."
    _next_game(config(), game)
    return None


def hide(data: dict) -> str | None:
    """The streamer buries the next treasure on a field of their choice. It starts a new game at once."""
    field = field_of(data.get("field"))
    if field is None:
        return "Name a field from A1 to J10."
    game = _load()
    game["next_field"] = field
    if game["phase"] == "dig":
        _next_game(config(), game)
    else:
        _save()
        _announce("config")
    return None


def show(_data: dict) -> str | None:
    """End the game and show where the treasure was. Nobody gets it."""
    game = _load()
    if game["phase"] != "dig":
        return "The treasure is out already."
    game["cells"][game["treasure"]] = "treasure"
    _found(config(), game, None)
    return None


def refill(_data: dict) -> str | None:
    game = _load()
    if game["phase"] != "dig":
        return "The treasure is out already."
    game["energy"] = ENERGY_MOST
    _marks.update(dirty=True)
    _announce("refill")
    return None


def reset(_data: dict) -> str | None:
    """Start over with game 1."""
    global _game
    _game = {**_fresh(config()), **arcade.owed(_load())}
    _recent.clear()
    _events.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"new": new, "hide": hide, "show": show, "refill": refill, "reset": reset}
_LIMITS = {"reward": (0, 10000000), "find_coins": (0, 1000000), "trap_coins": (0, 1000000), "coin_fields": (0, 30), "trap_fields": (0, 30),
           "pace": (1, 60), "cooldown": (0, 600), "bomb_coins": (1, 100000)}


@app.route("/api/treasure")
def api_treasure():
    return ok(state=public(), config=config())


@app.route("/api/treasure/config", methods=["POST"])
def api_treasure_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    with _lock:
        cfg_update("treasure", changes, DEFAULTS)
        stopped = arcade.only("treasure", changes)
        _go_on()
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/treasure/<action>", methods=["POST"])
def api_treasure_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("treasure", "Treasure Grid", DEFAULTS, lambda: _announce("config"), _go_on)
