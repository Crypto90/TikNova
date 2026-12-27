"""Lamplighter: the streamer flies a little ship through a dark sky and lights its stars, and the viewers help or get in the way.

This is the first game the streamer plays: the others are played by chat. The sky starts dark, a few thousand
stars that nobody has lit. The streamer's ship carries a lantern and lights the stars around it. It is flown
with the arrow keys (or W A S D) or by clicking where it should go. With auto mode on, a switch the streamer
flips, it finds the dark by itself while nobody steers, so the scene is alive while the streamer talks to chat. A big number counts the stars that are still dark. When it
reaches zero the night is lit: the best helpers earn coins, and the next night starts dark again.

Gifts decide how it goes, and the streamer chooses which gift does what. Four of them help: a spark with the
sender's name that lights stars for a while, a bright lantern, a meteor shower and a supernova. Five of them are
trouble: a dark cloud that drifts across and puts stars out, frost that freezes the ship until the streamer has
hammered it free, a black hole, an eclipse and the new moon, which puts out the whole sky. Free for everybody:
the first message of a viewer names a star after them, and the ship comes to light it; likes charge a flare the
streamer fires; a follow or a share sends a short spark. A gift that comes while a lit sky is shown is thanked and
does its work in the next night.

The server decides everything; the page (templates/overlays/lamp.html) only shows it. The ship, the sparks and
the clouds are moved here ten times a second, and the page is told five times a second where they are and how
fast, and carries them on in between. What happens to many stars at once (a supernova, an eclipse) is decided
in one go and sent with the moment each star changes, so every page plays the same wave. The game reads the
time from ``clock`` so a test can move it, lives in memory and is written to the settings every few seconds.
"""
import base64
import itertools
import math
import random
import threading
import time
from collections import deque

from . import arcade, economy, hosted
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .state import avatar_for

HELP = ("spark", "boost", "shower", "supernova")
TROUBLE = ("cloud", "frost", "hole", "eclipse", "newmoon")
EFFECTS = HELP + TROUBLE
NAMES = {"spark": "Spark", "boost": "Bright lantern", "shower": "Meteor shower", "supernova": "Supernova",
         "cloud": "Dark cloud", "frost": "Frost", "hole": "Black hole", "eclipse": "Eclipse", "newmoon": "New moon"}
GIFTS = {"spark": "Rose", "boost": "Finger Heart", "shower": "Doughnut", "supernova": "Galaxy",
         "cloud": "TikTok", "frost": "Ice Cream Cone", "hole": "Perfume", "eclipse": "Hand Heart", "newmoon": "Lion"}
MOST = {"spark": 10, "boost": 4, "shower": 3, "supernova": 2, "cloud": 5, "frost": 2, "hole": 3, "eclipse": 2, "newmoon": 1}     # what one gift sent many times can do at once
SKIES = {"small": (48, 42), "medium": (72, 63), "large": (96, 84)}        # columns and rows of stars: nearly square, so the sky fills a portrait scene (the page turns it on its side) and a landscape one

DEFAULTS = {
    **arcade.SWITCHES,
    "sky": "medium",                # how many stars a night has
    "lantern": 10,                  # stars the ship lights in a second
    "autopilot": False,             # the ship finds the dark by itself while nobody steers: only when the streamer switches it on
    "others": True,                 # a gift that is not in the list helps, by its worth
    "coins": 50,                    # coins for the best helper of a night; the second gets half, the third a quarter
    **hosted.defaults(GIFTS),
}
BLOCK = 6                           # the sky is looked at in blocks of this many stars when something searches the dark
TICK = 0.1                          # seconds between two steps of everything that moves
TELL = 0.2                          # seconds between two messages to the pages
IDLE_SECONDS = 3.0                  # after this long without steering the ship flies by itself again
STEER_SECONDS = 1.2                 # a held key has to be confirmed this often, so a closed page cannot leave the ship flying
PAUSE_SECONDS = 20                  # a lit sky is shown before the next night starts
OWED_MOST, OWED_SECONDS = 20, 1.5   # gifts kept for the next night, and the time between two of them there
NEEDS_LIGHT, LIGHT_FIRST = ("hole", "eclipse", "newmoon"), 0.25     # what only puts stars out waits there until this share of them is lit
SPARK_SECONDS, SPARK_RATE, SPARKS_MOST = 25.0, 6.0, 24
SUPPORT_SECONDS, SHORT_MOST = 15.0, 10      # the spark of a follow, a share or a gift that is worth less than every help; for such a gift only while there are fewer than this many
BOOST_SECONDS, BOOST_RATE, BOOST_WIDE = 15.0, 3.0, 1.5
CLOUD_RATE, CLOUD_SHARE, CLOUDS_MOST = 12.0, 0.035, 8
ICE, ICE_MOST, THAW_SECONDS = 10, 20, 0.9      # cracks a frozen ship needs; the ship works one loose by itself this often
SHARES = {"shower": 0.06, "supernova": 0.3, "hole": 0.08, "flare": 0.04}       # of the whole sky
ECLIPSE_SHARE = 1 / 3               # of the stars that are lit
FIRST_COST, FLARE_MINUTES, FLARE_WAIT = 40, 0.75, 5.0
NAMED_MOST, PEOPLE_MOST = 14, 600

TIMES = ("ends_at",)                 # what the game has planned: it waits while the game is paused
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.Random()              # tests seed it
_ids = itertools.count(1)
_game: dict | None = None
_sky = bytearray()                  # one byte for every star: 1 = lit
_blocks: list[int] = []             # dark stars in every block
_ship: dict = {}
_lent = False                       # the control panel is open: the ship finds the dark by itself, whatever is switched on (lend)
_sparks: list[dict] = []
_clouds: list[dict] = []
_out = {"lit": [], "dark": []}      # stars that changed since the pages were told
_recent: deque = deque()            # (time, likes) of the last minute: the pace of this chat
_marks = {"dirty": False, "saved": 0.0, "priced": 0.0, "told": 0.0, "ticked": 0.0, "full": 0.0, "wave_until": 0.0, "beat": 0.0, "owed": 0.0}
_OFFSETS = sorted(((dx, dy, math.hypot(dx, dy)) for dx in range(-10, 11) for dy in range(-10, 11) if math.hypot(dx, dy) <= 10), key=lambda offset: offset[2])


def config() -> dict:
    stored = cfg_get("lamp")
    if stored and not {"autopilot", "music_volume"} & set(stored):
        cfg_update("lamp", {"autopilot": True})           # set up with a version where auto mode was on from the start: it stays as it was
    return arcade.config("lamp", DEFAULTS)


# ── The sky ──────────────────────────────────────────────────────────────────

def _pack(sky: bytearray) -> str:
    """The sky as text: one bit for every star."""
    bits = bytearray((len(sky) + 7) // 8)
    for cell, lit in enumerate(sky):
        if lit:
            bits[cell >> 3] |= 1 << (cell & 7)
    return base64.b64encode(bytes(bits)).decode("ascii")


def _unpack(text: str, size: int) -> bytearray:
    try:
        bits = base64.b64decode(text or "")
    except ValueError:
        bits = b""
    return bytearray(1 if cell >> 3 < len(bits) and bits[cell >> 3] >> (cell & 7) & 1 else 0 for cell in range(size))


def _new_ship(game: dict) -> dict:
    return {"x": game["cols"] / 2, "y": game["rows"] / 2, "vx": 0.0, "vy": 0.0, "steer": (0.0, 0.0), "steer_at": 0.0, "goto": None, "manual_until": 0.0,
            "target": None, "fuel": 0.0, "frozen": 0, "thaw_at": 0.0, "boost_until": 0.0, "mode": "auto"}


def _night(settings: dict, night: int) -> dict:
    cols, rows = SKIES.get(settings["sky"], SKIES["medium"])
    return {"night": night, "cols": cols, "rows": rows, "seed": _rng.randrange(1, 2 ** 31), "phase": "play", "ends_at": 0.0, "elapsed": 0.0, "dark": cols * rows,
            "lit": "", "people": {}, "named": {}, "wished": [], "by_ship": 0}


def _fresh(settings: dict) -> dict:
    return {**_night(settings, 1), "meter": 0.0, "cost": FIRST_COST, "flare": False, "record": 0, "nights": 0, "last": None, "owed": []}


def _wake(game: dict) -> None:
    """Build what is kept beside the saved game: the sky as bytes, the dark stars of every block, a ship in the middle."""
    global _sky, _blocks, _ship
    cols, rows = game["cols"], game["rows"]
    _sky = _unpack(game.get("lit", ""), cols * rows)
    wide = math.ceil(cols / BLOCK)
    _blocks = [0] * (wide * math.ceil(rows / BLOCK))
    for cell, lit in enumerate(_sky):
        if not lit:
            _blocks[(cell // cols) // BLOCK * wide + (cell % cols) // BLOCK] += 1
    game["dark"] = sum(_blocks)
    _ship = _new_ship(game)
    _sparks.clear()
    _clouds.clear()
    _out["lit"].clear()
    _out["dark"].clear()


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("lamp_game", _fresh(config()))
        _wake(_game)
    return _game


def _save() -> None:
    game = _load()
    game["lit"] = _pack(_sky)
    cfg_set("lamp_game", game)
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game, _lent
    with _lock:
        _game, _lent = None, False
        _sky[:] = b""
        _blocks.clear()
        _ship.clear()
        _sparks.clear()
        _clouds.clear()
        _recent.clear()
        _out["lit"].clear()
        _out["dark"].clear()
        _marks.update(dirty=False, saved=0.0, priced=0.0, told=0.0, ticked=0.0, full=0.0, wave_until=0.0, beat=0.0, owed=0.0)


def _scale(game: dict) -> float:
    """Distances are written for the medium sky; a smaller or bigger one has them in proportion."""
    return game["cols"] / 72


def _credit(game: dict, who: dict | None, lit: int) -> None:
    if who is None:
        game["by_ship"] += 1 if lit else 0
    else:
        who["lit" if lit else "dark"] += 1


def _set(game: dict, cell: int, lit: int, who: dict | None = None, quiet: bool = False) -> bool:
    """Light a star or put it out. Returns False if it already was that way. ``quiet`` stars are told to the pages by a wave."""
    if _sky[cell] == lit:
        return False
    _sky[cell] = lit
    cols = game["cols"]
    _blocks[(cell // cols) // BLOCK * math.ceil(cols / BLOCK) + (cell % cols) // BLOCK] += -1 if lit else 1
    game["dark"] += -1 if lit else 1
    _credit(game, who, lit)
    if not quiet:
        _out["lit" if lit else "dark"].append(cell)
    if lit and game["named"]:
        owner = game["named"].pop(str(cell), None)
        if owner:
            emit("lamp_named", {"cell": cell, "nickname": owner["nickname"], "avatar_url": avatar_for(owner["username"], owner.get("avatar") or None)})
    _marks.update(dirty=True)
    return True


def _near(game: dict, x: float, y: float, radius: float, most: int, lit: int, who: dict | None) -> int:
    """Change up to ``most`` stars around a place, the nearest first: light the dark ones (lit = 1) or put out the lit ones (lit = 0)."""
    cols, rows, column, row, done = game["cols"], game["rows"], int(x), int(y), 0
    for dx, dy, far in _OFFSETS:
        if far > radius or done >= most:
            break
        cx, cy = column + dx, row + dy
        if 0 <= cx < cols and 0 <= cy < rows and _sky[cy * cols + cx] != lit:
            _set(game, cy * cols + cx, lit, who)
            done += 1
    return done


def _aim(game: dict, x: float, y: float, taken: set, named: bool) -> tuple | None:
    """Where something that looks for the dark should fly: to a star with a viewer's name, or into the block that
    has the most dark stars for the way there. Returns (x, y, block) or None when no star is dark."""
    cols, rows = game["cols"], game["rows"]
    if named and game["named"]:
        cell = min((int(key) for key in game["named"]), key=lambda c: (c % cols + 0.5 - x) ** 2 + (c // cols + 0.5 - y) ** 2)
        return cell % cols + 0.5, cell // cols + 0.5, -1
    wide, best, where = math.ceil(cols / BLOCK), 0.0, None
    for block, dark in enumerate(_blocks):
        if dark:
            score = dark / (math.hypot((block % wide + 0.5) * BLOCK - x, (block // wide + 0.5) * BLOCK - y) + 4) ** 1.3 * (0.3 if block in taken else 1)
            if score > best:
                best, where = score, block
    if where is None:
        return None
    left, top = where % wide * BLOCK, where // wide * BLOCK
    cells = [(cx, cy) for cy in range(top, min(rows, top + BLOCK)) for cx in range(left, min(cols, left + BLOCK)) if not _sky[cy * cols + cx]]
    cx, cy = min(cells, key=lambda c: (c[0] + 0.5 - x) ** 2 + (c[1] + 0.5 - y) ** 2)
    return cx + 0.5, cy + 0.5, where


def _fly(mover: dict, x: float, y: float, speed: float, dt: float) -> bool:
    """One step towards a place. Returns True once the mover is there."""
    dx, dy = x - mover["x"], y - mover["y"]
    far = math.hypot(dx, dy)
    if far < 0.05:
        mover["vx"] = mover["vy"] = 0.0
        return True
    step = min(far, speed * dt)
    mover.update(x=mover["x"] + dx / far * step, y=mover["y"] + dy / far * step, vx=dx / far * speed, vy=dy / far * speed)
    return far <= speed * dt


def _seek(game: dict, mover: dict, speed: float, rate: float, radius: float, dt: float, taken: set, named: bool) -> None:
    """Fly to the dark: keep the star that was aimed at while it is dark, and choose a new one when it is lit.
    Far from it the mover hurries; near it, it glides no faster than its lantern can light what comes into reach,
    so it leaves a lit sky behind and not a thin line through the dark."""
    target = mover.get("target")
    if target is None or _sky[int(target[1]) * game["cols"] + int(target[0])]:
        target = mover["target"] = _aim(game, mover["x"], mover["y"], taken, named)
    if target is None:
        mover["vx"] = mover["vy"] = 0.0
    else:
        near = math.hypot(target[0] - mover["x"], target[1] - mover["y"]) <= radius * 1.6
        _fly(mover, target[0], target[1], min(speed, rate / (2 * radius)) if near else speed, dt)


def _burn(game: dict, mover: dict, rate: float, radius: float, dt: float, lit: int, who: dict | None) -> int:
    """What a lantern (or a cloud) does in one step: it has a number of stars a second, and no more than that."""
    mover["fuel"] = min(mover["fuel"] + rate * dt, max(1.0, rate * 0.5))
    want = int(mover["fuel"])
    done = _near(game, mover["x"], mover["y"], radius, want, lit, who) if want else 0
    mover["fuel"] -= done
    return done


# ── People ───────────────────────────────────────────────────────────────────

def _person(game: dict, event: dict) -> dict:
    username = event["username"]
    person = game["people"].get(username)
    if person is None:
        if len(game["people"]) >= PEOPLE_MOST:              # a very long night: the one who did least makes room
            least = min(game["people"].values(), key=lambda p: p["lit"] + p["dark"])
            del game["people"][least["username"]]
        person = game["people"][username] = {"username": username, "nickname": username, "avatar": "", "lit": 0, "dark": 0}
    person.update(nickname=event.get("nickname") or person["nickname"], avatar=event.get("avatar_remote") or person["avatar"])
    return person


def _card(person: dict) -> dict:
    return {"username": person["username"], "nickname": person["nickname"], "avatar_url": avatar_for(person["username"], person.get("avatar") or None), "lit": person["lit"], "dark": person["dark"]}


def _best(game: dict, what: str, most: int = 3) -> list[dict]:
    return [_card(person) for person in sorted(game["people"].values(), key=lambda p: -p[what])[:most] if person[what] > 0]


def public(full: bool = True) -> dict:
    """The night as its page and the dashboard see it. The sky itself is only sent when a page asks for everything. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        state = {
            "enabled": bool(settings["enabled"]), "night": game["night"], "phase": game["phase"], "cols": game["cols"], "rows": game["rows"], "seed": game["seed"],
            "dark": game["dark"], "total": game["cols"] * game["rows"], "elapsed": round(game["elapsed"], 1), "left": round(max(0.0, game["ends_at"] - now), 1) if game["phase"] == "lit" else 0,
            "record": game["record"], "nights": game["nights"], "meter": round(min(1.0, game["meter"]), 3), "flare": bool(game["flare"]), "by_ship": game["by_ship"],
            "ship": _ship_now(now), "sparks": [{"id": spark["id"], "nickname": spark["nickname"], "x": round(spark["x"], 2), "y": round(spark["y"], 2), "vx": round(spark["vx"], 2), "vy": round(spark["vy"], 2)} for spark in _sparks],
            "clouds": [_cloud_now(cloud) for cloud in _clouds], "named": [{"cell": int(cell), "nickname": owner["nickname"]} for cell, owner in game["named"].items()],
            "legend": hosted.legend(settings, EFFECTS, HELP), "top": _best(game, "lit"), "darkest": _best(game, "dark", 1), "helpers": sum(1 for person in game["people"].values() if person["lit"]), "last": game["last"],
            "autopilot": bool(settings["autopilot"]), "coins": as_int(settings["coins"], 50, 0), "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }
        if full:
            state["sky"] = _pack(_sky)
        return state


def _ship_now(now: float) -> dict:
    return {"x": round(_ship["x"], 2), "y": round(_ship["y"], 2), "vx": round(_ship["vx"], 2), "vy": round(_ship["vy"], 2), "mode": _ship["mode"], "frozen": _ship["frozen"],
            "boost": round(max(0.0, _ship["boost_until"] - now), 1)}


def _cloud_now(cloud: dict) -> dict:
    return {"id": cloud["id"], "x": round(cloud["x"], 2), "y": round(cloud["y"], 2), "vx": round(cloud["vx"], 2), "vy": round(cloud["vy"], 2), "r": round(cloud["r"], 2)}


def _announce(event: str, **extra) -> None:
    emit("lamp_updated", {"state": public(full=False), "event": event, **extra})


def _tell(game: dict, now: float) -> None:
    """Where everything is and which stars changed, for the pages to carry on from."""
    emit("lamp_tick", {"ship": _ship_now(now), "sparks": [[spark["id"], round(spark["x"], 2), round(spark["y"], 2), round(spark["vx"], 2), round(spark["vy"], 2)] for spark in _sparks],
                       "clouds": [[cloud["id"], round(cloud["x"], 2), round(cloud["y"], 2), round(cloud["vx"], 2), round(cloud["vy"], 2), round(cloud["r"], 2)] for cloud in _clouds],
                       "lit": _out["lit"][:], "out": _out["dark"][:], "dark": game["dark"], "meter": round(min(1.0, game["meter"]), 3), "flare": bool(game["flare"]), "elapsed": round(game["elapsed"], 1)})
    _out["lit"].clear()
    _out["dark"].clear()
    _marks["told"] = now


# ── What gifts do ────────────────────────────────────────────────────────────

def _stars(game: dict, share: float) -> int:
    return max(1, round(game["cols"] * game["rows"] * share))


def _wave(game: dict, kind: str, changes, lit: int, who: dict | None, seconds: float, **extra) -> dict:
    """Many stars at once: each one with the moment it changes, so every page plays the same wave."""
    cells, delays = [], []
    for cell, delay in changes:
        if _set(game, cell, lit, who, quiet=True):
            cells.append(cell)
            delays.append(round(delay * 100))
    return {"kind": kind, "lit": lit, "cells": cells, "delays": delays, "seconds": seconds, **extra}


def _ring(game: dict, x: float, y: float, most: int, lit: int, seconds: float) -> tuple[list, float]:
    """The stars nearest to a place that can still change, with the time a wave from there needs to reach each."""
    cols = game["cols"]
    far = sorted((math.hypot(cell % cols + 0.5 - x, cell // cols + 0.5 - y), cell) for cell in range(len(_sky)) if _sky[cell] != lit)[:most]
    reach = far[-1][0] if far else 1.0
    return [(cell, distance / max(reach, 1.0) * seconds) for distance, cell in far], reach


def _spark(game: dict, who: dict, seconds: float) -> dict:
    """A helper with a viewer's name. When the sky is full of them, the viewer's own spark (or the oldest) stays longer instead."""
    now = clock()
    if len(_sparks) >= SPARKS_MOST:
        spark = next((s for s in _sparks if s["username"] == who["username"]), _sparks[0])
        spark["until"] = max(spark["until"], now) + seconds
        return spark
    cols, rows = game["cols"], game["rows"]
    edge = _rng.randrange(4)
    x, y = (_rng.uniform(0, cols), 0.5) if edge == 0 else (_rng.uniform(0, cols), rows - 0.5) if edge == 1 else (0.5, _rng.uniform(0, rows)) if edge == 2 else (cols - 0.5, _rng.uniform(0, rows))
    spark = {"id": next(_ids), "username": who["username"], "nickname": who["nickname"], "x": x, "y": y, "vx": 0.0, "vy": 0.0, "until": now + seconds, "fuel": 0.0, "target": None}
    _sparks.append(spark)
    return spark


def _cloud(game: dict, who: dict | None) -> dict | None:
    if len(_clouds) >= CLOUDS_MOST:
        return None
    cols, rows, scale = game["cols"], game["rows"], _scale(game)
    side = _rng.choice((-1, 1))
    radius = 7.0 * scale
    cloud = {"id": next(_ids), "x": -radius if side > 0 else cols + radius, "y": _rng.uniform(rows * 0.15, rows * 0.85), "vx": side * cols / 12, "vy": _rng.uniform(-1, 1) * scale, "r": radius,
             "fuel": 0.0, "left": _stars(game, CLOUD_SHARE), "who": who}
    _clouds.append(cloud)
    return cloud


def _apply(game: dict, effect: str, who: dict | None, times: int = 1) -> None:
    """One effect, as often as the gift was sent (up to what the sky can take at once). Needs an app context."""
    times = max(1, min(times, MOST[effect]))
    now, cols, rows, scale = clock(), game["cols"], game["rows"], _scale(game)
    extra: dict = {"effect": effect, "times": times, "who": _card(who) if who else None}
    if effect == "spark":
        if who is None:
            who = {"username": "", "nickname": "", "lit": 0, "dark": 0}       # the streamer tries it: a spark without a name
        extra["sparks"] = [{"id": spark["id"], "nickname": spark["nickname"]} for spark in [_spark(game, who, SPARK_SECONDS) for _ in range(times)]]
    elif effect == "boost":
        _ship["boost_until"] = max(now, _ship["boost_until"]) + BOOST_SECONDS * times
    elif effect == "shower":
        want, changes, lines = _stars(game, SHARES["shower"]) * times, [], []
        streaks = 4 + times
        seen: set = set()
        for index in range(streaks):                      # every meteor falls from above the sky to below it, to the lower left
            x0 = _rng.uniform(0.15, 1.25) * cols
            x1 = x0 - rows * _rng.uniform(0.5, 0.9)
            length = math.hypot(x1 - x0, rows + 4)
            ux, uy = (x1 - x0) / length, (rows + 4) / length
            lines.append([round(x0, 1), -2, round(x1, 1), rows + 2])
            near = []                                     # the dark stars beside its path, in the order it passes them
            for cell in range(len(_sky)):
                if not _sky[cell] and cell not in seen:
                    px, py = cell % cols + 0.5 - x0, cell // cols + 2.5
                    if abs(px * uy - py * ux) <= 2.2 * scale:
                        near.append((px * ux + py * uy, cell))
            near.sort()
            for along, cell in near[:min(math.ceil(want / streaks), want - len(seen))]:
                seen.add(cell)
                changes.append((cell, index * 0.22 + along / length * 0.9))
        if len(seen) < want:                              # where the meteors fall the sky was lit already: their dust lights stars elsewhere
            rest = [cell for cell in range(len(_sky)) if not _sky[cell] and cell not in seen]
            changes += [(cell, _rng.uniform(0.4, 1.6)) for cell in _rng.sample(rest, min(len(rest), want - len(seen)))]
        extra["wave"] = _wave(game, "shower", changes, 1, who, 2.2, lines=lines)
        _marks["wave_until"] = now + 2.2
    elif effect == "supernova":
        changes, reach = _ring(game, _ship["x"], _ship["y"], _stars(game, SHARES["supernova"]) * times, 1, 2.2)
        extra["wave"] = _wave(game, "supernova", changes, 1, who, 2.6, x=round(_ship["x"], 2), y=round(_ship["y"], 2), r=round(reach, 1))
        _marks["wave_until"] = now + 2.6
    elif effect == "cloud":
        extra["clouds"] = [cloud["id"] for cloud in [_cloud(game, who) for _ in range(times)] if cloud]
    elif effect == "frost":
        _ship.update(frozen=min(ICE_MOST, _ship["frozen"] + ICE * times), thaw_at=now + THAW_SECONDS, vx=0.0, vy=0.0, goto=None)
    elif effect == "hole":
        lit = [cell for cell in range(len(_sky)) if _sky[cell]]
        if lit:
            centre = _rng.choice(lit)
            x, y = centre % cols + 0.5, centre // cols + 0.5
        else:
            x, y = _rng.uniform(0.2, 0.8) * cols, _rng.uniform(0.2, 0.8) * rows
        changes, reach = _ring(game, x, y, _stars(game, SHARES["hole"]) * times, 0, 3.4)
        extra["wave"] = _wave(game, "hole", changes, 0, who, 4.4, x=round(x, 2), y=round(y, 2), r=round(max(reach, 5 * scale), 1))
    elif effect in ("eclipse", "newmoon"):
        side, seconds = _rng.choice((-1, 1)), 5.0 if effect == "eclipse" else 4.0
        share = ECLIPSE_SHARE * times if effect == "eclipse" else 1.0
        changes = [(cell, (cell % cols / cols if side > 0 else 1 - cell % cols / cols) * seconds) for cell in range(len(_sky)) if _sky[cell] and (share >= 1 or _rng.random() < share)]
        extra["wave"] = _wave(game, effect, changes, 0, who, seconds + 0.6, side=side)
    _marks.update(dirty=True)
    _announce("effect", **extra)


def _short(game: dict, who: dict, support: str) -> None:
    """The short spark of a viewer who follows, shares, or gives less than the cheapest help costs."""
    sparks = [_spark(game, who, SUPPORT_SECONDS)] if support != "gift" or len(_sparks) < SHORT_MOST else []
    _marks.update(dirty=True)
    _announce("effect", effect="spark", times=1, who=_card(who), sparks=[{"id": spark["id"], "nickname": spark["nickname"]} for spark in sparks], support=support)


def _wanted(settings: dict, event: dict) -> tuple[str | None, int]:
    """Which effect a gift has and how many times: the one the streamer chose for it, or one by its worth; None if it does
    nothing here. A spark with no times is the short one. A gift that waited does what it did when it was sent."""
    if "effect" in event:
        return event["effect"], event["times"]
    effect = hosted.effect_of(settings, EFFECTS, event.get("gift"))
    if effect:
        return effect, event["count"]
    if not settings["others"]:
        return None, 0
    effect, times = hosted.by_worth(settings, HELP, MOST, event["diamonds_total"])
    return effect or "spark", times


def _settle(settings: dict, game: dict, now: float) -> None:
    """Gifts that came while the last sky was lit do their work, one after another so that each is seen."""
    lit = 1 - game["dark"] / (game["cols"] * game["rows"])
    for index, one in enumerate(game["owed"]):
        if lit >= LIGHT_FIRST or _wanted(settings, one)[0] not in NEEDS_LIGHT:
            _marks["owed"] = now + OWED_SECONDS
            on_gift(game["owed"].pop(index))
            return


def on_gift(event: dict) -> None:
    """The gift does what the streamer set for it; while a lit sky is shown it waits for the next night. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        if not settings["enabled"]:
            return
        effect, times = _wanted(settings, event)
        if effect is None:
            return
        if game["phase"] != "play":
            kept = {**{key: event.get(key) for key in ("username", "nickname", "avatar_remote", "gift", "count", "diamonds_total")}, "effect": effect, "times": times}
            game["owed"] = (game["owed"] + [kept])[:OWED_MOST]
            _save()                                   # somebody paid for it
            _announce("kept", nickname=event.get("nickname") or event["username"])
            return
        if times:
            _apply(game, effect, _person(game, event), times)
        else:
            _short(game, _person(game, event), "gift")


def on_support(event: dict) -> None:
    """A follow or a share sends a short spark; a subscription makes the lantern bright."""
    with _lock:
        game = _load()
        if not config()["enabled"] or game["phase"] != "play":
            return
        who = _person(game, event)
        if event["type"] == "subscribe":
            _apply(game, "boost", who)
        else:
            _short(game, who, event["type"])


def on_like(event: dict) -> None:
    """Likes charge the flare."""
    with _lock:
        game = _load()
        if not config()["enabled"] or game["phase"] != "play":
            return
        _recent.append((clock(), event["count"]))
        if not game["flare"]:
            game["meter"] = min(1.0, game["meter"] + event["count"] / max(1, game["cost"]))
            if game["meter"] >= 1:
                game["flare"] = True
                _marks["full"] = clock()
                _announce("charged")
            _marks.update(dirty=True)


def on_chat(event: dict) -> bool:
    """The first message of a viewer in a night names a dark star after them. It is never a word of the game, so it is read and answered as always."""
    with _lock:
        game = _load()
        if not config()["enabled"] or game["phase"] != "play" or event["username"] in game["wished"] or len(game["named"]) >= NAMED_MOST or game["dark"] < 20:
            return False
        cols, rows = game["cols"], game["rows"]
        for _ in range(60):
            cx, cy = _rng.randrange(3, cols - 3), _rng.randrange(2, rows - 2)
            cell = cy * cols + cx
            if not _sky[cell] and str(cell) not in game["named"]:
                break
        else:
            return False
        game["wished"] = (game["wished"] + [event["username"]])[-3000:]
        game["named"][str(cell)] = {"username": event["username"], "nickname": event.get("nickname") or event["username"], "avatar": event.get("avatar_remote") or ""}
        _marks.update(dirty=True)
        emit("lamp_wish", {"cell": cell, "nickname": game["named"][str(cell)]["nickname"]})
        return False


# ── A night ──────────────────────────────────────────────────────────────────

def _dawn(settings: dict, game: dict) -> None:
    """Every star is lit: the best helpers earn coins, and the fastest night is the record."""
    best, first = _best(game, "lit"), as_int(settings["coins"], 50, 0)
    prizes = [first, first // 2, first // 4]
    for person, coins in zip(best, prizes):
        person["coins"] = coins
        if coins:
            economy.earn(person["username"], coins, "Lamplighter", person["nickname"], game["people"][person["username"]]["avatar"] or None)
    db.session.commit()
    seconds = round(game["elapsed"])
    record = not game["record"] or seconds < game["record"]
    if record:
        game["record"] = seconds
    game["nights"] += 1
    game["last"] = {"night": game["night"], "seconds": seconds, "record": record, "winners": best, "darkest": _best(game, "dark", 1), "helpers": sum(1 for person in game["people"].values() if person["lit"]),
                    "by_ship": game["by_ship"], "total": game["cols"] * game["rows"]}
    game.update(phase="lit", ends_at=clock() + PAUSE_SECONDS, named={})
    _sparks.clear()
    _clouds.clear()
    _ship.update(vx=0.0, vy=0.0, frozen=0, goto=None, boost_until=0.0)
    _save()
    _announce("lit")
    logger.info("Lamplighter night %s lit in %s seconds%s", game["night"], seconds, ", a record" if record else "")


def _begin(settings: dict, game: dict, night: int) -> None:
    """A dark sky. The record, the nights that were lit and the flare stay."""
    game.update(_night(settings, night))
    _marks["owed"] = clock() + OWED_SECONDS               # first everybody sees that the sky is dark
    _wake(game)
    _save()
    _announce("night")


def _move_ship(settings: dict, game: dict, now: float, dt: float) -> None:
    ship, bright = _ship, now < _ship["boost_until"]
    speed, rate, radius = game["cols"] / 8, as_int(settings["lantern"], 10, 1) * (BOOST_RATE if bright else 1), 3.2 * _scale(game) * (BOOST_WIDE if bright else 1)
    if ship["frozen"]:
        ship.update(vx=0.0, vy=0.0, mode="frozen")
        if now >= ship["thaw_at"] - 0.01:                 # left alone, the ship works itself free, slowly
            _crack(game, now)
    elif not _lent and ship["steer"] != (0.0, 0.0) and now - ship["steer_at"] <= STEER_SECONDS:
        sx, sy = ship["steer"]
        ship.update(x=ship["x"] + sx * speed * dt, y=ship["y"] + sy * speed * dt, vx=sx * speed, vy=sy * speed, mode="hand", manual_until=now + IDLE_SECONDS, goto=None, target=None)
    elif not _lent and ship["goto"]:
        ship["mode"] = "hand"
        if _fly(ship, ship["goto"][0], ship["goto"][1], speed, dt):
            ship.update(goto=None, manual_until=now + IDLE_SECONDS)
    elif not _lent and (now < ship["manual_until"] or not settings["autopilot"]):
        ship.update(vx=0.0, vy=0.0, mode="hand")
    else:
        ship["mode"] = "auto"
        _seek(game, ship, speed, rate, radius, dt, set(), named=True)
    ship["x"] = min(game["cols"] - 1.5, max(1.5, ship["x"]))          # the whole ship stays in the sky; its lantern reaches the edge
    ship["y"] = min(game["rows"] - 1.5, max(1.5, ship["y"]))
    if not ship["frozen"]:
        _burn(game, ship, rate, radius, dt, 1, None)


def _crack(game: dict, now: float) -> None:
    _ship["frozen"] = max(0, _ship["frozen"] - 1)
    _ship["thaw_at"] = now + THAW_SECONDS
    if not _ship["frozen"]:
        _ship.update(manual_until=0.0, mode="auto" if _lent or config()["autopilot"] else "hand")
        _announce("free")


def tick(now: float | None = None) -> None:
    """A tenth of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        dt, _marks["ticked"] = min(0.5, max(0.0, now - _marks["ticked"])) if _marks["ticked"] else TICK, now
        if not settings["enabled"]:
            return
        game["at"] = now
        if game["phase"] == "lit":
            if now >= game["ends_at"]:
                _begin(settings, game, game["night"] + 1)
            return
        game["elapsed"] += dt
        if game["owed"] and now >= _marks["owed"]:
            _settle(settings, game, now)
        scale = _scale(game)
        _move_ship(settings, game, now, dt)
        taken = {spark["target"][2] for spark in _sparks if spark["target"]}
        for spark in _sparks[:]:
            if now >= spark["until"]:
                _sparks.remove(spark)
                continue
            _seek(game, spark, game["cols"] / 6.5, SPARK_RATE, 2.4 * scale, dt, taken, named=False)
            _burn(game, spark, SPARK_RATE, 2.4 * scale, dt, 1, game["people"].get(spark["username"]))
        for cloud in _clouds[:]:
            cloud.update(x=cloud["x"] + cloud["vx"] * dt, y=cloud["y"] + cloud["vy"] * dt)
            cloud["left"] -= _burn(game, cloud, CLOUD_RATE, cloud["r"], dt, 0, cloud["who"]) if cloud["left"] > 0 else 0
            if cloud["x"] < -cloud["r"] - 1 or cloud["x"] > game["cols"] + cloud["r"] + 1:
                _clouds.remove(cloud)
        if game["flare"] and _ship["mode"] == "auto" and now - _marks["full"] >= FLARE_WAIT:
            _flare(game)                                  # nobody at the wheel: the flare goes off by itself
        if game["dark"] <= 0 and now >= _marks["wave_until"]:      # the wave that lit the last stars is played to its end first
            _tell(game, now)
            _dawn(settings, game)
            return
        if now - _marks["told"] >= TELL - 0.01:           # a hundredth early is on time: ten steps of a tenth are not exactly a second
            _tell(game, now)
        if now - _marks["beat"] >= 3:                     # the best helpers and the numbers beside the sky, for the pages and the dashboard
            _marks["beat"] = now
            _announce("beat")
        if now - _marks["priced"] >= 4:                   # how many likes charge the flare follows the pace of this chat
            _marks["priced"] = now
            while _recent and now - _recent[0][0] > 60:
                _recent.popleft()
            game["cost"] = max(FIRST_COST, round(sum(count for _at, count in _recent) * FLARE_MINUTES))
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()


def _go_on() -> None:
    """The game goes on where it was paused (see arcade.go_on), with the sparks, the bright lantern and the ice it had. Needs an app context."""
    with _lock:
        gap = arcade.go_on(_load(), clock(), TIMES) if config()["enabled"] else 0
        if gap:
            arcade.shift(_ship, ("boost_until", "thaw_at", "manual_until"), gap)
            arcade.shift(_marks, ("owed", "wave_until", "full"), gap)
            for spark in _sparks:
                spark["until"] += gap
            _announce("config")


def _watch() -> None:
    while True:
        time.sleep(TICK)
        if arcade.waits():
            continue
        try:
            with app.app_context():
                if not config()["enabled"]:
                    time.sleep(0.4)                       # a game that is off does not have to be looked at ten times a second
                _go_on()
                tick()
        except Exception:  # noqa: BLE001
            logger.exception("Lamplighter watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-lamp", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def _flare(game: dict) -> None:
    changes, reach = _ring(game, _ship["x"], _ship["y"], _stars(game, SHARES["flare"]), 1, 0.7)
    game.update(flare=False, meter=0.0)
    wave = _wave(game, "flare", changes, 1, None, 1.0, x=round(_ship["x"], 2), y=round(_ship["y"], 2), r=round(reach, 1))
    _marks["wave_until"] = clock() + 1.0
    _announce("effect", effect="flare", times=1, who=None, wave=wave)


def _playing() -> str | None:
    if not config()["enabled"]:
        return "The game is switched off."
    return None if _load()["phase"] == "play" else "The sky is lit. The next night starts in a moment."


def lend(on: bool) -> None:
    """The automatic mode has the wheel for as long as the control panel is open (cockpit.py). The switch of the streamer stays as it is, and nothing
    of this is stored. A key that was still held or a place that was clicked before does not count any more, neither now nor afterwards."""
    global _lent
    with _lock:
        _lent = bool(on)
        if _ship:
            _ship.update(goto=None, steer=(0.0, 0.0), manual_until=0.0)


def steer(data: dict) -> str | None:
    """A held key: the direction the ship flies in, each part between -1 and 1. (0, 0) lets go."""
    problem = _playing()
    if problem:
        return problem
    try:
        x, y = float(data.get("x") or 0), float(data.get("y") or 0)
    except (TypeError, ValueError):
        return "The direction is not a number."
    far = math.hypot(x, y)
    _ship.update(steer=(x / far, y / far) if far > 0.01 else (0.0, 0.0), steer_at=clock())
    if far > 0.01:
        _ship["goto"] = None
    return None


def goto(data: dict) -> str | None:
    """A click on the sky: the ship flies there."""
    problem = _playing()
    if problem:
        return problem
    game = _load()
    try:
        x, y = float(data.get("x")), float(data.get("y"))
    except (TypeError, ValueError):
        return "The place is not a number."
    if _ship["frozen"]:
        return "The ship is frozen."
    _ship.update(goto=(min(game["cols"] - 1.5, max(1.5, x)), min(game["rows"] - 1.5, max(1.5, y))), steer=(0.0, 0.0), target=None)
    return None


def flare(_data: dict) -> str | None:
    """Fire the flare the likes have charged."""
    problem = _playing()
    if problem:
        return problem
    game = _load()
    if not game["flare"]:
        return "The flare is not charged yet. Likes charge it."
    _flare(game)
    return None


def crack(_data: dict) -> str | None:
    """One blow against the ice around a frozen ship."""
    problem = _playing()
    if problem:
        return problem
    if not _ship["frozen"]:
        return "The ship is not frozen."
    _crack(_load(), clock())
    return None


def try_(data: dict) -> str | None:
    """The streamer tries one of the effects, without a gift: as themselves, or in the name of a made-up viewer."""
    problem = _playing()
    if problem:
        return problem
    effect, game = str(data.get("effect") or ""), _load()
    if effect not in EFFECTS:
        return "There is no such effect."
    username = str(data.get("username") or "").strip()[:60]       # the test buttons send it in the name of a made-up viewer
    _apply(game, effect, _person(game, {"username": username, "nickname": str(data.get("nickname") or username)[:80]}) if username else None)
    return None


def night(_data: dict) -> str | None:
    """Start a new night; the one that was running does not count."""
    game = _load()
    _begin(config(), game, game["night"] + 1)
    return None


def reset(_data: dict) -> str | None:
    """A new season: night one, no record."""
    global _game
    _game = {**_fresh(config()), "owed": _load()["owed"]}
    _wake(_game)
    _recent.clear()
    _save()
    _announce("night")
    return None


_ACTIONS = {"steer": steer, "goto": goto, "flare": flare, "crack": crack, "try": try_, "night": night, "reset": reset}
_QUIET = ("steer", "goto")                           # sent many times a second: the answer is short
_LIMITS = {"lantern": (2, 60), "coins": (0, 100000)}


@app.route("/api/lamp")
def api_lamp():
    return ok(state=public(), config=config())


@app.route("/api/lamp/config", methods=["POST"])
def api_lamp_config():
    data = body()
    with _lock:                                       # from the look at the settings on: two windows may give the same gift to two effects at the same moment
        current = config()
        changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
        changes.update({key: bool(data[key]) for key in ("autopilot", "others") if key in data})
        if data.get("sky") in SKIES:
            changes["sky"] = data["sky"]
        chosen, problem, about = hosted.chosen(data, current, EFFECTS, NAMES)
        if problem:
            return fail(problem, **about)
        changes.update(chosen)
        cfg_update("lamp", changes, DEFAULTS)
        stopped = arcade.only("lamp", changes)
        _go_on()
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/lamp/<action>", methods=["POST"])
def api_lamp_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok() if action in _QUIET else ok(state=public(), config=config())


arcade.register("lamp", "Lamplighter", DEFAULTS, lambda: _announce("config"), _go_on)
