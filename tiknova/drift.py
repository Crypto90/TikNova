"""Nebula Drift: chat steers one ship through a canyon of asteroids, by majority.

The ship comes to a fork every few seconds. Each of the two ways says what it is (open space, an asteroid field,
a dense belt, a nebula nobody can look into, a wormhole, a repair dock …), how dangerous it is and how far it
takes the ship. Viewers type 1 for the left way and 2 for the right one, and the way with more votes is flown.
The safe way is short and the long way is dangerous, so the question at every fork is how much chat dares. A
crash costs one of the hull's three plates; when the last one is gone, the flight is over, everybody who steered
earns coins for the distance, and the next flight starts. The distance record stays from stream to stream.

Likes charge a shield that takes one crash. A gift repairs a plate, or charges the shield while no plate is missing; a
big gift is a jump: the next fork is flown without danger, and two of them make two forks safe. A gift that comes when
a flight is over is for the next flight. The streamer can take the wheel for one fork, or throw an asteroid field into
the way. With no votes the ship drifts where chance takes it, so the scene is alive in an empty chat too. The further
the ship is, the rougher the canyon gets.

The server decides everything; the page (templates/overlays/drift.html) only shows it. The game reads the time
from ``clock`` so a test can move it, lives in memory and is written to the settings every few seconds.
"""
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
    "vote_seconds": 12,             # how long chat has at a fork
    "coins": 2,                     # coins per light-year for everybody who steered, when the flight is over
    "jump_coins": 100,              # a gift worth at least this is a jump
}
HULL = 3                            # plates of the hull
FLY_SECONDS = 4.5                   # the ship flies the way it took before the next fork is in sight
PAUSE_SECONDS = 13                  # a finished flight is shown before the next one starts
FIRST_COST = 35                     # likes that charge the shield before the chat's pace is known
SHIELD_MINUTES = 1.0                # the shield takes about this long of the chat's liking
SUPPORT = {"follow": 0.25, "share": 0.15, "subscribe": 1.0}      # share of the shield
GIFT_CHARGE = 0.25                  # share of the shield for a gift that finds nothing to repair
METER_SECONDS = 0.5                 # the pages hear of the shield's meter at most this often
ROUGHER = 0.004                     # every light-year makes every way this much more dangerous …
ROUGHEST = 0.3                      # … up to this much
PAID_MOST, COINS_MOST = 300, 2000   # viewers paid for a flight, and what one of them can get
# The ways a fork can offer: its key, how likely a crash is, how many light-years it is, and what else it does.
WAYS = (
    {"key": "open", "risk": 0.05, "far": 1},
    {"key": "field", "risk": 0.3, "far": 3},
    {"key": "belt", "risk": 0.55, "far": 6},
    {"key": "nebula", "risk": None, "far": 4},             # nobody can look into it: the danger is drawn when it is flown
    {"key": "wormhole", "risk": 0.45, "far": 9},
    {"key": "comet", "risk": 0.18, "far": 2, "shield": 0.5},      # its tail charges the shield
    {"key": "dock", "risk": 0.0, "far": 0, "repair": 1},          # only offered while a plate is missing
    {"key": "storm", "risk": 0.7, "far": 8},
)
WAY = {way["key"]: way for way in WAYS}
VOTES = {"1": 0, "l": 0, "left": 0, "2": 1, "r": 1, "right": 1}      # the page asks for 1 and 2: numbers are the same in every language

TIMES = ("ends_at",)      # what the game has planned: it waits while the game is paused
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_recent: deque = deque()            # (time, likes) of the last minute: the pace of this chat
_marks = {"dirty": False, "saved": 0.0, "priced": 0.0, "told": 0.0, "meter": 0.0}


def _fork(game: dict) -> list[dict]:
    """Two different ways. One of them is always less dangerous than the other, and the more dangerous one goes further."""
    pool = [way for way in WAYS if way["key"] != "dock" or game["hull"] < HULL]
    for _ in range(50):
        first, second = _rng.sample(pool, 2)
        danger = [0.4 if way["risk"] is None else way["risk"] for way in (first, second)]
        if danger[0] != danger[1] and (danger[0] < danger[1]) == (first["far"] < second["far"] or first["key"] == "dock") and {first["key"], second["key"]} != set(game.get("before", [])):
            break
    ways = []
    for way in (first, second):
        risk = _rng.uniform(0.1, 0.7) if way["risk"] is None else way["risk"]
        risk = 0.0 if way["key"] == "dock" else min(0.9, risk + min(ROUGHEST, game["far"] * ROUGHER) + (0.25 if game["rough"] else 0))
        ways.append({"key": way["key"], "risk": round(risk, 3), "hidden": way["risk"] is None, "far": way["far"]})
    game["before"] = [way["key"] for way in ways]
    return ways


def _launch() -> dict:
    """A ship at the start of a flight."""
    return {"phase": "vote", "far": 0, "hull": HULL, "shield": False, "forks": 0, "votes": {}, "pilots": {}, "ends_at": 0.0, "took": None, "crashed": False, "jump": False,
            "rough": False, "wheel": None, "ways": [], "before": []}


def _fresh() -> dict:
    game = {"flight": 1, **_launch(), "meter": 0.0, "cost": FIRST_COST, "record": 0, "record_by": 0, "last": None, "flights": []}
    game["ways"] = _fork(game)
    return game


def config() -> dict:
    return arcade.config("drift", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("drift_game", _fresh())
        if not _game["record_by"]:
            _game["record"] = 0                           # an older version let a ship that nobody steered set the record
    return _game


def _save() -> None:
    cfg_set("drift_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _recent.clear()
        _marks.update(dirty=False, saved=0.0, priced=0.0, told=0.0, meter=0.0)


def _person(pilot: dict) -> dict:
    return {"username": pilot["username"], "nickname": pilot["nickname"], "avatar_url": avatar_for(pilot["username"], pilot.get("avatar") or None)}


def _counts(game: dict) -> list[int]:
    return [sum(1 for side in game["votes"].values() if side == way) for way in (0, 1)]


def public() -> dict:
    """The flight as its page and the dashboard see it: a nebula's danger only once it is flown. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        return {
            "enabled": bool(settings["enabled"]), "flight": game["flight"], "phase": game["phase"], "far": game["far"], "hull": game["hull"], "hull_most": HULL, "shield": game["shield"],
            "forks": game["forks"], "ways": [{"key": way["key"], "far": way["far"], "risk": None if way["hidden"] and game["phase"] == "vote" else way["risk"]} for way in game["ways"]],
            "votes": _counts(game), "voted": len(game["votes"]), "left": round(max(0.0, game["ends_at"] - now), 1) if game["phase"] in ("vote", "fly", "over") else 0,
            "seconds": as_int(settings["vote_seconds"], 12, 5), "took": game["took"], "crashed": game["crashed"], "jump": bool(game["jump"]), "rough": game["rough"], "wheel": game["wheel"],
            "meter": round(min(1.0, game["meter"]), 3), "pilots": len(game["pilots"]), "record": game["record"], "last": game["last"], "flights": game["flights"][-5:],
            "coins": as_int(settings["coins"], 2, 0), "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _announce(event: str, **extra) -> None:
    _marks.update(told=clock(), meter=_load()["meter"])
    emit("drift_updated", {"state": public(), "event": event, **extra})


# ── A flight ─────────────────────────────────────────────────────────────────

def _open_fork(settings: dict, game: dict) -> None:
    game.update(phase="vote", ways=_fork(game), votes={}, took=None, crashed=False, wheel=None, ends_at=clock() + as_int(settings["vote_seconds"], 12, 5))
    _marks.update(dirty=True)
    _announce("fork")


def _end(settings: dict, game: dict) -> None:
    """The last plate is gone: everybody who steered earns coins for the distance, and a record is a record."""
    rate, paid = as_int(settings["coins"], 2, 0), 0
    coins = min(COINS_MOST, game["far"] * rate)
    if coins:
        for pilot in list(game["pilots"].values())[:PAID_MOST]:
            economy.earn(pilot["username"], coins, "Nebula Drift", pilot["nickname"], pilot["avatar"] or None)
            paid += 1
        db.session.commit()
    record = bool(game["pilots"]) and game["far"] > game["record"]      # a ship that nobody steered sets no record
    if record:
        game.update(record=game["far"], record_by=len(game["pilots"]))
    game["last"] = {"flight": game["flight"], "far": game["far"], "forks": game["forks"], "pilots": len(game["pilots"]), "coins": coins if paid else 0, "paid": paid, "record": record}
    if game["pilots"]:
        game["flights"] = (game["flights"] + [{"flight": game["flight"], "far": game["far"]}])[-20:]
    game.update(phase="over", ends_at=clock() + PAUSE_SECONDS)
    _save()
    _announce("over")
    logger.info("Nebula Drift flight %s: %s light-years%s", game["flight"], game["far"], ", a record" if record else "")


def _fly(settings: dict, game: dict, side: int, by: str) -> None:
    """The ship takes a way: it may crash, and it gets further."""
    way = game["ways"][side]
    crashed = not game["jump"] and _rng.random() < way["risk"]
    shielded = crashed and game["shield"]
    if shielded:
        full = game["meter"] >= 1                         # gifts have charged the next one already
        game.update(shield=full, meter=0.0 if full else game["meter"])      # the shield takes the crash and is gone
    elif crashed:
        game["hull"] -= 1
    extra = WAY[way["key"]]
    if extra.get("repair") and not crashed:
        game["hull"] = min(HULL, game["hull"] + extra["repair"])
    if extra.get("shield") and not crashed:
        _charge(game, extra["shield"], quiet=True)
    game.update(phase="fly", far=game["far"] + way["far"], forks=game["forks"] + 1, took=side, crashed=crashed, jump=max(0, int(game["jump"]) - 1), rough=False, ends_at=clock() + FLY_SECONDS)
    for other in game["ways"]:
        other["hidden"] = False                           # now everybody sees what the nebula held
    _marks.update(dirty=True)
    _announce("flown", side=side, by=by, crashed=crashed, shielded=shielded, way=way["key"], far=way["far"])


def _pilot(game: dict, event: dict) -> dict:
    username = event["username"]
    pilot = game["pilots"].get(username)
    if pilot is None:
        pilot = game["pilots"][username] = {"username": username, "nickname": username, "avatar": ""}
    pilot.update(nickname=event.get("nickname") or pilot["nickname"], avatar=event.get("avatar_remote") or pilot["avatar"])
    return pilot


def on_chat(event: dict) -> bool:
    """A vote for the left or the right way. Returns True if the message was one. Needs an app context."""
    with _lock:
        if not config()["enabled"]:
            return False
        side = VOTES.get(plain(event.get("message")).lower())
        if side is None:
            return False
        game = _load()
        if game["phase"] == "vote" and event["username"] not in game["votes"]:
            pilot = _pilot(game, event)
            game["votes"][pilot["username"]] = side
            _marks.update(dirty=True)
            emit("drift_votes", {"votes": _counts(game), "voted": len(game["votes"]), "side": side, **_person(pilot)})
        return True


def _charge(game: dict, share: float, quiet: bool = False) -> None:
    """The shield's meter: when it is full, the shield is up until it takes a crash."""
    if game["shield"]:
        return
    game["meter"] = min(1.0, game["meter"] + share)
    _marks.update(dirty=True)
    if game["meter"] >= 1:
        game.update(meter=0.0, shield=True)
        if not quiet:
            _announce("shield")


def on_like(event: dict) -> None:
    with _lock:
        game = _load()
        if not config()["enabled"] or game["phase"] == "over":
            return
        _recent.append((clock(), event["count"]))
        _charge(game, event["count"] / max(1, game["cost"]))


def on_support(event: dict) -> None:
    with _lock:
        if config()["enabled"] and _load()["phase"] != "over":
            _charge(_load(), SUPPORT[event["type"]])


def on_gift(event: dict) -> None:
    """A gift repairs a plate of the hull, or charges the shield; a big gift is a jump past the danger of the next way.
    One that comes when the flight is over is for the next flight. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        if not settings["enabled"]:
            return
        if game["phase"] == "over":
            arcade.keep("drift", game, event, clock())
            _save()
            return
        pilot = _pilot(game, event)
        if event["diamonds_total"] >= as_int(settings["jump_coins"], 100, 1) and game["hull"] > 0:
            game["jump"] = int(game["jump"]) + 1          # so many of the next ways are safe
            what = "jump"
        elif game["hull"] < HULL:
            game["hull"] += 1
            what = "repair"
        else:
            what = "thanks"
            if game["shield"]:
                game["meter"] = min(1.0, game["meter"] + GIFT_CHARGE)      # for the shield after this one
            else:
                _charge(game, GIFT_CHARGE, quiet=True)
        _marks.update(dirty=True)
        _announce("gift", what=what, **_person(pilot), gift=event["gift"], count=event["count"])


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        if not settings["enabled"]:
            return
        game["at"] = now
        if not game["ends_at"]:                           # the game was just switched on: the fork gets its time
            game["ends_at"] = now + as_int(settings["vote_seconds"], 12, 5)
        if game["phase"] == "vote" and now >= game["ends_at"]:
            counts = _counts(game)
            if game["wheel"] is not None:
                _fly(settings, game, game["wheel"], "streamer")
            elif counts[0] == counts[1]:
                _fly(settings, game, _rng.randrange(2), "chance" if not sum(counts) else "tie")       # nobody steers, or chat cannot agree: the ship drifts
            else:
                _fly(settings, game, 0 if counts[0] > counts[1] else 1, "chat")
        elif game["phase"] == "fly" and now >= game["ends_at"]:
            if game["hull"] <= 0:
                _end(settings, game)
            else:
                _open_fork(settings, game)
        elif game["phase"] == "over" and now >= game["ends_at"]:
            game["flight"] += 1
            game.update(_launch())
            _open_fork(settings, game)
        gift = arcade.kept(game, now) if game["phase"] != "over" else None      # one that came when the last flight was over
        if gift:
            on_gift(gift)
        if game["meter"] != _marks["meter"] and now - _marks["told"] >= METER_SECONDS:      # likes charge the shield: everybody sees it move
            _marks.update(told=now, meter=game["meter"])
            emit("drift_meter", {"meter": round(min(1.0, game["meter"]), 3)})
        if now - _marks["priced"] >= 4:                   # how many likes charge the shield follows the pace of this chat
            _marks["priced"] = now
            while _recent and now - _recent[0][0] > 60:
                _recent.popleft()
            game["cost"] = max(FIRST_COST, round(sum(count for _at, count in _recent) * SHIELD_MINUTES))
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
            logger.exception("Nebula Drift watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-drift", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def wheel(data: dict) -> str | None:
    """The streamer takes the wheel for this fork: left or right, whatever chat votes."""
    game = _load()
    side = {"left": 0, "right": 1}.get(str(data.get("side") or ""))
    if side is None:
        return "Left or right?"
    if game["phase"] != "vote":
        return "There is no fork to decide right now."
    game["wheel"] = side
    _marks.update(dirty=True)
    _announce("wheel", side=side)
    return None


def asteroids(_data: dict) -> str | None:
    """An asteroid field in the way: both ways of the fork that is open, or of the next one, are more dangerous."""
    game = _load()
    if game["phase"] == "over":
        return "The flight is over."
    if game["rough"]:
        return "Asteroids are on their way already."
    game["rough"] = True
    if game["phase"] == "vote":
        for way in game["ways"]:
            if way["key"] != "dock":
                way["risk"] = round(min(0.9, way["risk"] + 0.25), 3)
    _marks.update(dirty=True)
    _announce("asteroids")
    return None


def new(_data: dict) -> str | None:
    """Start a new flight; the one that was running does not count."""
    settings, game = config(), _load()
    game["flight"] += 1
    game.update(_launch(), at=clock())                    # its first fork is planned from now, also while the game is switched off
    _open_fork(settings, game)
    return None


def reset(_data: dict) -> str | None:
    """A new season: flight one and no record."""
    global _game
    _game = {**_fresh(), **arcade.owed(_load())}
    _game["ends_at"] = clock() + as_int(config()["vote_seconds"], 12, 5)
    _recent.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"wheel": wheel, "asteroids": asteroids, "new": new, "reset": reset}
_LIMITS = {"vote_seconds": (5, 120), "coins": (0, 1000), "jump_coins": (1, 1000000)}


@app.route("/api/drift")
def api_drift():
    return ok(state=public(), config=config())


@app.route("/api/drift/config", methods=["POST"])
def api_drift_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    with _lock:
        cfg_update("drift", changes, DEFAULTS)
        stopped = arcade.only("drift", changes)
        _go_on()
        game = _load()
        if changes.get("enabled") and game["phase"] == "vote":
            game["ends_at"] = clock() + as_int(config()["vote_seconds"], 12, 5)       # a fork that waited while the game was off gets its full time
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/drift/<action>", methods=["POST"])
def api_drift_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("drift", "Nebula Drift", DEFAULTS, lambda: _announce("config"), _go_on)
