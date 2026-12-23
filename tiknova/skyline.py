"""Skyline, the fifth full-page game and the calm one: chat builds a tower together.

Every like is a brick, and enough bricks are a floor. A gift is a floor of the
sender's own, with their name on it, at once. Every few floors chat votes
what the next special floor becomes by typing 1, 2 or 3. Now and then a storm
comes: it is announced, and whoever types the hold word braces the tower. The
more of the viewers who are building brace it, the fewer floors the storm
takes; a gifted floor and everything under it stays whatever happens. The
tower and its height record stay from stream to stream, and whoever laid the
bricks of a floor shares a few coins for it.

How many bricks a floor takes follows this chat, so a floor takes about the
time the streamer set, with three viewers or three thousand. One gift is one
floor, however big it is; a bigger gift is a finer floor.

The server decides everything; the page (templates/overlays/skyline.html) only
shows it. The game lives in memory and is written to the settings every few
seconds, so a restart of the app or of OBS loses nothing. Only the highest
floors are kept one by one: a tower may grow for weeks.
"""
import math
import random
import threading
import time
from collections import deque

from . import arcade, economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .rounds import plain
from .state import avatar_for

DEFAULTS = {
    **arcade.SWITCHES,
    "name": "",                     # the tower's name, shown next to the game's
    "floor_seconds": 40,            # about how long this chat's likes need for one floor
    "floor_coins": 20,              # coins shared by whoever laid the bricks of a floor
    "like_bricks": 1,
    "vote_every": 5,                # every so many floors of bricks, chat votes what the next one becomes
    "storm_minutes": 10,            # a storm every so many minutes; 0 = only when the streamer sends one
    "storm_floors": 3,              # floors a storm takes when nobody braces the tower
    "hold_word": "hold",
}
FLOOR_METRES = 10
KEPT = 40                           # the highest floors are kept one by one; what lies under them is only counted
FIRST_COST = 20                     # bricks for a floor before the chat's pace is known
CARRY = 0.5                         # at most this share of a floor is carried over when one is finished: no like finishes two
WARN_SECONDS = 30                   # a storm is announced this long before it comes
SENT_SECONDS = 20                   # a storm the streamer sends comes after this time
BRACE_SECONDS = 45                  # a viewer's hold counts for this long
ACTIVE_SECONDS = 180                # whoever did something in this time is building
BRACE_SHARE = 0.3                   # this share of the builders has to brace the tower to keep every floor
BRACES_MOST = 25                    # however big the chat is, never more than this many are needed
SUPPORT = {"follow": 0.25, "share": 0.15, "subscribe": 1.0}      # share of a floor
GIFT_FLOORS = ((1000, "Penthouse"), (100, "Sky pool"), (20, "Garden"), (0, "Lounge"))        # a bigger gift is a finer floor
THEMES = ("Greenhouse", "Cinema", "Observatory", "Library", "Arcade hall", "Aquarium", "Gym", "Café", "Music studio", "Gallery", "Workshop", "Planetarium",
          "Rooftop bar", "Bakery", "Radio station", "Dance hall")
BUILDERS_KEPT = 3000

TIMES = ("storm_at",)               # what the game has planned: it waits while the game is paused
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_recent: deque = deque()            # (time, bricks) of the last minute: the pace of this chat
_events: list[dict] = []            # what happened on the site since the pages were last told
_laid: dict = {}                    # bricks per viewer since then
_marks = {"dirty": False, "saved": 0.0, "priced": 0.0, "warned": False, "told": 0.0}


def _ballot() -> dict:
    return {"options": _rng.sample(THEMES, 3), "votes": {}}


def _fresh(record: int = 0) -> dict:
    return {"height": 0, "top": [], "anchor": 0, "bricks": 0.0, "cost": FIRST_COST, "makers": {}, "run": 0, "record": record, "builders": {}, "builder_count": 0,
            "vote": _ballot(), "storm_at": 0.0, "braces": {}, "seen": {}, "last_storm": None, "storms": 0}


def config() -> dict:
    return arcade.config("skyline", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("skyline_game", _fresh())
    return _game


def _save() -> None:
    cfg_set("skyline_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _recent.clear()
        _events.clear()
        _laid.clear()
        _marks.update(dirty=False, saved=0.0, priced=0.0, warned=False, told=0.0)


def _counts(game: dict) -> list[int]:
    votes = list(game["vote"]["votes"].values())
    return [votes.count(option) for option in range(3)]


def _need(game: dict, now: float) -> int:
    """How many viewers have to brace the tower so the storm takes nothing: a share of those who are building."""
    active = sum(1 for at in game["seen"].values() if now - at <= ACTIVE_SECONDS)
    return max(1, min(BRACES_MOST, math.ceil(active * BRACE_SHARE)))


def _braced(game: dict, now: float) -> int:
    return sum(1 for at in game["braces"].values() if now - at <= BRACE_SECONDS)


def _until_vote(settings: dict, game: dict) -> int:
    """How many floors of bricks are built before the voted one."""
    return max(0, as_int(settings["vote_every"], 5, 2) - 1 - game["run"])


def public() -> dict:
    """The game as its page and the dashboard see it. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        best = sorted(game["builders"].values(), key=lambda builder: builder["bricks"], reverse=True)[:5]
        return {
            "enabled": bool(settings["enabled"]), "name": str(settings["name"]), "height": game["height"], "metres": FLOOR_METRES, "floors": game["top"][-24:], "anchor": game["anchor"],
            "progress": round(min(1.0, game["bricks"] / max(1, game["cost"])), 3), "cost": game["cost"], "record": game["record"],
            "builders": game["builder_count"], "top_builders": [{"nickname": one["nickname"], "avatar_url": avatar_for(one["username"], one.get("avatar") or None), "bricks": int(one["bricks"])} for one in best],
            "vote": {"options": list(game["vote"]["options"]), "counts": _counts(game), "in": _until_vote(settings, game)},
            "storm": {"in": round(max(0.0, game["storm_at"] - now), 1) if game["storm_at"] else None, "braced": _braced(game, now), "need": _need(game, now),
                      "word": str(settings["hold_word"]), "floors": as_int(settings["storm_floors"], 3, 1), "warn": bool(game["storm_at"]) and game["storm_at"] - now <= WARN_SECONDS},
            "last_storm": game["last_storm"], "floor_coins": as_int(settings["floor_coins"], 0, 0),
            "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _flush() -> None:
    """Tell the pages what happened since the last time: bricks, new floors, votes and holds."""
    if not _events and not _laid:
        return
    game, now = _load(), clock()
    bricks = sorted(_laid.values(), key=lambda one: one["count"], reverse=True)[:12]
    emit("skyline_bricks", {"events": _events[:40], "bricks": bricks, "progress": round(min(1.0, game["bricks"] / max(1, game["cost"])), 3), "height": game["height"],
                            "counts": _counts(game), "braced": _braced(game, now), "need": _need(game, now), "builders": game["builder_count"]})
    _events.clear()
    _laid.clear()
    _marks["told"] = now


def _announce(event: str, **extra) -> None:
    _flush()                                              # what happened before stays before
    emit("skyline_updated", {"state": public(), "event": event, **extra})


# ── Building ─────────────────────────────────────────────────────────────────

def _builder(game: dict, event: dict) -> dict:
    """Whoever does something for the tower is one of its builders."""
    username, now = event["username"], clock()
    game["seen"][username] = now
    builder = game["builders"].get(username)
    if builder is None:
        builder = game["builders"][username] = {"username": username, "nickname": username, "avatar": "", "bricks": 0.0}
        game["builder_count"] += 1
        if len(game["builders"]) > BUILDERS_KEPT:         # a tower of weeks: the count stays, the smallest entries go
            keep = sorted(game["builders"].values(), key=lambda one: one["bricks"], reverse=True)[:BUILDERS_KEPT // 2]
            game["builders"] = {one["username"]: one for one in keep}
            game["builders"][username] = builder
    builder.update(nickname=event.get("nickname") or builder["nickname"], avatar=event.get("avatar_remote") or builder["avatar"])
    return builder


def _person(builder: dict) -> dict:
    return {"username": builder["username"], "nickname": builder["nickname"], "avatar_url": avatar_for(builder["username"], builder.get("avatar") or None)}


def _add_floor(game: dict, floor: dict) -> dict:
    game["height"] += 1
    floor["n"] = game["height"]
    game["top"].append(floor)
    del game["top"][:-KEPT]
    if game["height"] > game["record"]:
        floor["record"] = True
        game["record"] = game["height"]
    _marks.update(dirty=True)
    return floor


def _finish_floor(settings: dict, game: dict) -> None:
    """The bricks are enough: the next floor stands, and whoever laid them shares its coins."""
    makers = sorted(game["makers"].values(), key=lambda maker: maker["bricks"], reverse=True)[:10]
    pool, total, paid = as_int(settings["floor_coins"], 0, 0), sum(maker["bricks"] for maker in makers), []
    for maker in makers:
        coins = max(1, round(pool * maker["bricks"] / total)) if pool and total else 0
        if coins:
            economy.earn(maker["username"], coins, "Skyline", maker["nickname"], maker["avatar"] or None)
        paid.append(dict(_person(maker), coins=coins))
    db.session.commit()
    floor = {"kind": "plain", "name": None, "by": None}
    if _until_vote(settings, game) == 0:                  # this one is what chat voted for
        counts = _counts(game)
        winner = max(range(3), key=lambda option: (counts[option], _rng.random()))
        floor = {"kind": "voted", "name": game["vote"]["options"][winner], "by": None, "votes": counts[winner]}
        game.update(run=0, vote=_ballot())
    else:
        game["run"] += 1
    game["makers"] = {}
    _events.append({"kind": "floor", "floor": _add_floor(game, floor), "paid": paid[:3], "vote": {"options": list(game["vote"]["options"]), "in": _until_vote(settings, game)}})


def _lay(event: dict, bricks: float) -> None:
    """A viewer lays bricks. Needs an app context."""
    settings, game = config(), _load()
    if not settings["enabled"] or bricks <= 0:
        return
    builder = _builder(game, event)
    builder["bricks"] += bricks
    maker = game["makers"].setdefault(builder["username"], {"username": builder["username"], "nickname": builder["nickname"], "avatar": builder["avatar"], "bricks": 0.0})
    maker["bricks"] += bricks
    game["bricks"] += bricks
    _recent.append((clock(), bricks))
    shown = _laid.setdefault(builder["username"], dict(_person(builder), count=0))
    shown["count"] += int(math.ceil(bricks))
    if game["bricks"] >= game["cost"]:
        game["bricks"] = min(game["bricks"] - game["cost"], game["cost"] * CARRY)
        _finish_floor(settings, game)
    _marks.update(dirty=True)


def on_like(event: dict) -> None:
    with _lock:
        _lay(event, event["count"] * as_int(config()["like_bricks"], 1, 1))


def on_support(event: dict) -> None:
    with _lock:
        _lay(event, _load()["cost"] * SUPPORT[event["type"]])


def on_gift(event: dict) -> None:
    """A gift is a floor of the sender's own, at once. A storm never takes it, nor anything under it.
    Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        if not settings["enabled"]:
            return
        builder = _builder(game, event)
        coins = event["diamonds_total"]
        tier = next(index for index, (least, _name) in enumerate(GIFT_FLOORS) if coins >= least)
        floor = _add_floor(game, {"kind": "gift", "name": GIFT_FLOORS[tier][1], "by": builder["nickname"], "avatar_url": _person(builder)["avatar_url"], "tier": len(GIFT_FLOORS) - 1 - tier})
        game["anchor"] = game["height"]
        _events.append({"kind": "floor", "floor": floor, "paid": [], "gift": event["gift"], "count": event["count"], "coins": coins,
                        "vote": {"options": list(game["vote"]["options"]), "in": _until_vote(settings, game)}})


def on_chat(event: dict) -> bool:
    """1, 2 or 3 is a vote for the next special floor; the hold word braces the tower against the storm.
    Returns True if the message was one of them, so it is not read aloud or answered. Needs an app context."""
    with _lock:
        settings = config()
        if not settings["enabled"]:
            return False
        word = (event.get("message") or "").strip().lower().lstrip("!")
        game = _load()
        if plain(word) in ("1", "2", "3"):
            word = plain(word)
            builder = _builder(game, event)
            if game["vote"]["votes"].get(builder["username"]) != int(word) - 1:
                game["vote"]["votes"][builder["username"]] = int(word) - 1
                _events.append(dict(_person(builder), kind="vote", option=int(word) - 1))
                _marks.update(dirty=True)
            return True
        if str(settings["hold_word"]) in (word, plain(word)):
            builder = _builder(game, event)
            fresh = clock() - game["braces"].get(builder["username"], 0.0) > BRACE_SECONDS
            game["braces"][builder["username"]] = clock()
            if fresh and game["storm_at"]:
                _events.append(dict(_person(builder), kind="hold"))
            _marks.update(dirty=True)
            return True
        return False


# ── The storm ────────────────────────────────────────────────────────────────

def _plan(settings: dict, game: dict, now: float) -> None:
    every = as_int(settings["storm_minutes"], 10, 0) * 60
    game["storm_at"] = now + every if every else 0.0
    game["sent"] = False
    _marks["warned"] = False


def _storm(settings: dict, game: dict, now: float) -> None:
    """The storm is here: it takes floors unless enough builders hold the tower. Gifted floors and what is under them stay."""
    need, braced = _need(game, now), _braced(game, now)
    share = min(1.0, braced / need)
    lost = min(round(as_int(settings["storm_floors"], 3, 1) * (1 - share)), game["height"] - game["anchor"])
    lost = max(0, lost)
    if lost:
        game["height"] -= lost
        del game["top"][max(0, len(game["top"]) - lost):]
    game["last_storm"] = {"lost": lost, "held": lost == 0, "braced": braced, "need": need, "height": game["height"]}
    game["storms"] += 1
    game["braces"] = {}
    game["seen"] = {username: at for username, at in game["seen"].items() if now - at <= ACTIVE_SECONDS}
    _plan(settings, game, now)
    _save()
    _announce("storm")
    logger.info("Skyline: a storm took %s floors, %s of %s braced", lost, braced, need)


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        if not settings["enabled"]:
            return
        game["at"] = now
        every = as_int(settings["storm_minutes"], 10, 0) * 60
        if not game["storm_at"] and every and game["height"] - game["anchor"] >= 1:
            _plan(settings, game, now)                    # a tower with something to lose gets weather
            _marks.update(dirty=True)
        gap, _marks["ticked"] = now - _marks.get("ticked", 0.0), now
        if game["storm_at"] and not game.get("sent"):
            if now - game["storm_at"] > 5:                # the app or the game was off when it was due: a new one, with its warning
                _plan(settings, game, now)
                _marks.update(dirty=True)
            elif not any(now - at <= ACTIVE_SECONDS for at in game["seen"].values()):
                game["storm_at"] += min(1.0, max(0.0, gap))     # nobody builds, so nobody could hold the tower: the weather waits
                _marks.update(dirty=True)
        if game["storm_at"]:
            if now >= game["storm_at"]:
                _storm(settings, game, now)
            elif not _marks["warned"] and game["storm_at"] - now <= WARN_SECONDS:
                _marks["warned"] = True
                _announce("warning")
        if now - _marks["priced"] >= 4:                   # how many bricks a floor takes follows the pace of this chat
            _marks["priced"] = now
            while _recent and now - _recent[0][0] > 60:
                _recent.popleft()
            game["cost"] = max(FIRST_COST, round(sum(bricks for _at, bricks in _recent) * as_int(settings["floor_seconds"], 40, 5) / 60))
        _flush()
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()


def _go_on() -> None:
    """The game goes on where it was paused (see arcade.go_on); after a long time the storm that was on its way has
    passed, and the next one is planned. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        gap = arcade.go_on(game, clock(), TIMES) if settings["enabled"] else 0
        if gap >= arcade.GONE_SECONDS and game["storm_at"]:
            _plan(settings, game, clock())
        elif gap:
            arcade.shift(game, ("seen.*", "braces.*"), gap)      # whoever holds the tower still does
        if gap:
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
            logger.exception("Skyline watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-skyline", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def storm() -> str | None:
    """Send a storm: it is announced and comes a moment later."""
    game = _load()
    game.update(storm_at=clock() + SENT_SECONDS, sent=True)
    _marks.update(warned=True, dirty=True)
    _announce("warning")
    return None


def calm() -> str | None:
    """Call the next storm off; the one after it comes as planned."""
    game = _load()
    if not game["storm_at"]:
        return "No storm is on its way."
    _plan(config(), game, clock())
    _marks.update(dirty=True)
    _announce("calm")
    return None


def new() -> str | None:
    """A new tower from the ground. The record stays."""
    global _game
    _game = _fresh(_load()["record"])
    _recent.clear()
    _events.clear()
    _laid.clear()
    _save()
    _announce("new")
    return None


def reset() -> str | None:
    """A new tower and no record."""
    global _game
    _game = _fresh()
    _recent.clear()
    _events.clear()
    _laid.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"storm": storm, "calm": calm, "new": new, "reset": reset}
_LIMITS = {"floor_seconds": (5, 3600), "floor_coins": (0, 1000000), "like_bricks": (1, 1000), "vote_every": (2, 100), "storm_minutes": (0, 600), "storm_floors": (1, 100)}


@app.route("/api/skyline")
def api_skyline():
    return ok(state=public(), config=config())


@app.route("/api/skyline/config", methods=["POST"])
def api_skyline_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    if "hold_word" in data:
        changes["hold_word"] = arcade.word(data["hold_word"], DEFAULTS["hold_word"])
        if changes["hold_word"] in ("1", "2", "3"):
            return fail("1, 2 and 3 are the votes. Choose another word for holding the tower.")
    if "name" in data:
        changes["name"] = " ".join(str(data["name"]).split())[:30]
    with _lock:
        cfg_update("skyline", changes, DEFAULTS)
        stopped = arcade.only("skyline", changes)
        _go_on()
        if "storm_minutes" in changes and changes["storm_minutes"] != current["storm_minutes"]:
            _plan(config(), _load(), clock())             # the weather follows the new setting at once …
            _load()["at"] = clock()                       # … counted from now, also while the game is switched off
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/skyline/<action>", methods=["POST"])
def api_skyline_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action]()
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("skyline", "Skyline", DEFAULTS, lambda: _announce("config"), _go_on)
