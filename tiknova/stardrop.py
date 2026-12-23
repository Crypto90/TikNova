"""Star Drop: a star falls through a field of bumpers into craters worth coins, with one jackpot.

A viewer types a number from 1 to 9 and their star drops from that chute. It bounces left or right off every row
of bumpers and lands in one of nine craters; each crater is worth some coins, and one of them holds the jackpot. That one
has a lid that is shut most of the time: a star that finds it shut rolls into the crater next to it.
Where a star lands is mostly decided by where it was dropped (it strays a crater or two), so the game is to look
where the good craters are and to pick the chute above them. The jackpot grows with every star and moves to
another crater when it is hit, and now and then all craters change places.

Drops are free: nobody stakes coins, so nobody can lose any. A viewer waits a few seconds between two stars.
Likes fill a meter that doubles every prize for half a minute. A gift makes its sender's next star a golden one,
which counts double and needs no waiting, and a combo of small gifts as many of them (up to five); a big gift is a shower of five stars. The streamer can start a bonus
round (every prize times three) or move the craters.

The server decides where a star lands the moment it is dropped and pays at once; the page
(templates/overlays/stardrop.html) plays the fall. The game reads the time from ``clock`` so a test can move it.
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
    "unit": 1,                      # coins the smallest crater is worth; the others are multiples of it
    "jackpot": 100,                 # what the jackpot starts at
    "grow": 2,                      # coins every star adds to the jackpot
    "cooldown": 12,                 # seconds a viewer waits between two stars
    "shower_coins": 100,            # a gift worth at least this is a shower of stars
}
CHUTES = 9
ROWS = 8                            # rows of bumpers a star bounces off
PRIZES = (1, 2, 3, 5, 8, 12, 5, 2)  # what the eight craters without the jackpot are worth, in units
DOUBLE_SECONDS = 30                 # how long a full meter doubles the prizes
BONUS_SECONDS, BONUS_TIMES = 45, 3  # the streamer's bonus round
SHUFFLE_SECONDS = 150               # the craters change places this often by themselves
SHOWER = 5                          # stars of a shower
GOLD_MOST, GOLD_KEPT = 5, 50        # golden stars a combo of small gifts brings at most, and how many can wait for a viewer
LID = 0.12                          # the jackpot's crater has a lid that is open this share of the time; a star that finds it shut rolls into the crater next to it
FIRST_COST = 40                     # likes that fill the meter before the chat's pace is known
METER_MINUTES = 1.2                 # the meter takes about this long of the chat's liking
SUPPORT = {"follow": 0.25, "share": 0.15, "subscribe": 1.0}      # share of the meter
WINNERS_KEPT, RECENT_KEPT = 200, 8

TIMES = ("double_until", "bonus_until", "shuffle_at")      # what the game has planned: it waits while the game is paused
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_recent: deque = deque()            # (time, likes) of the last minute: the pace of this chat
_last_drop: dict = {}               # username → when their last star fell
_marks = {"dirty": False, "saved": 0.0, "priced": 0.0}


def fall(chute: int) -> list[int]:
    """The way of a star from a chute: where it is after every row, in half craters (0 to 16). It bounces left or right off
    every bumper, and off the walls back in."""
    at, way = chute * 2, []
    for _ in range(ROWS):
        at += _rng.choice((-1, 1))
        at = 1 if at < 0 else 15 if at > 16 else at
        way.append(at)
    return way


def _craters() -> list:
    """Nine craters in a new order: eight prizes and the jackpot (None)."""
    craters = list(PRIZES) + [None]
    _rng.shuffle(craters)
    return craters


def _fresh(settings: dict | None = None) -> dict:
    return {"craters": _craters(), "jackpot": as_int((settings or DEFAULTS)["jackpot"], 100, 0), "drops": 0, "meter": 0.0, "cost": FIRST_COST, "double_until": 0.0, "bonus_until": 0.0,
            "shuffle_at": 0.0, "gold": {}, "winners": {}, "recent": [], "hits": 0, "last_hit": None}


def config() -> dict:
    return arcade.config("stardrop", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("stardrop_game", _fresh(config()))
    return _game


def _save() -> None:
    cfg_set("stardrop_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _recent.clear()
        _last_drop.clear()
        _marks.update(dirty=False, saved=0.0, priced=0.0)


def _person(player: dict) -> dict:
    return {"username": player["username"], "nickname": player["nickname"], "avatar_url": avatar_for(player["username"], player.get("avatar") or None)}


def _times(game: dict, now: float) -> int:
    """What every prize is multiplied by right now."""
    return (2 if game["double_until"] > now else 1) * (BONUS_TIMES if game["bonus_until"] > now else 1)


def public() -> dict:
    """The game as its page and the dashboard see it. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        unit = as_int(settings["unit"], 1, 1)
        best = sorted(game["winners"].values(), key=lambda entry: entry["coins"], reverse=True)[:5]
        return {
            "enabled": bool(settings["enabled"]), "chutes": CHUTES, "rows": ROWS, "craters": [None if prize is None else prize * unit for prize in game["craters"]], "jackpot": game["jackpot"],
            "times": _times(game, now), "double_left": round(max(0.0, game["double_until"] - now), 1), "bonus_left": round(max(0.0, game["bonus_until"] - now), 1),
            "meter": round(min(1.0, game["meter"]), 3), "drops": game["drops"], "hits": game["hits"], "last_hit": game["last_hit"], "recent": game["recent"][-RECENT_KEPT:],
            "best": [dict(_person(entry), coins=entry["coins"]) for entry in best], "cooldown": as_int(settings["cooldown"], 12, 0),
            "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _announce(event: str, **extra) -> None:
    emit("stardrop_updated", {"state": public(), "event": event, **extra})


# ── A star ───────────────────────────────────────────────────────────────────

def _player(event: dict) -> dict:
    return {"username": event["username"], "nickname": event.get("nickname") or event["username"], "avatar": event.get("avatar_remote") or ""}


def _drop(settings: dict, game: dict, player: dict, chute: int, gold: bool, now: float) -> dict:
    """A star falls: where it lands is decided here, and its prize is paid at once."""
    way = fall(chute)
    crater, rolled = way[-1] // 2, False
    if game["craters"][crater] is None and _rng.random() >= LID:
        crater, rolled = _rng.choice([side for side in (crater - 1, crater + 1) if 0 <= side < CHUTES]), True
    prize, jackpot = game["craters"][crater], False
    times = _times(game, now) * (2 if gold else 1)
    game["drops"] += 1
    if prize is None:                                     # the jackpot: it is won as it stands, then it starts again somewhere else
        jackpot, coins = True, game["jackpot"] * times    # "every prize", says the page while prizes are doubled
        game["hits"] += 1
        game["last_hit"] = {"nickname": player["nickname"], "coins": coins}
        game["jackpot"] = as_int(settings["jackpot"], 100, 0)
        game["craters"] = _craters()
        game["shuffle_at"] = now + SHUFFLE_SECONDS
    else:
        coins = prize * as_int(settings["unit"], 1, 1) * times
        game["jackpot"] += as_int(settings["grow"], 2, 0)
    if coins:
        economy.earn(player["username"], coins, "Star Drop", player["nickname"], player["avatar"] or None)
        entry = game["winners"].setdefault(player["username"], {"username": player["username"], "coins": 0})
        entry.update(nickname=player["nickname"], avatar=player["avatar"], coins=entry["coins"] + coins)
        if len(game["winners"]) > WINNERS_KEPT:
            keep = sorted(game["winners"].values(), key=lambda one: one["coins"], reverse=True)[:WINNERS_KEPT // 2]
            game["winners"] = {one["username"]: one for one in keep}
    star = {**_person(player), "chute": chute, "way": way, "crater": crater, "rolled": rolled, "coins": coins, "gold": gold, "jackpot": jackpot, "times": times}
    game["recent"] = (game["recent"] + [{"nickname": player["nickname"], "coins": coins, "jackpot": jackpot}])[-RECENT_KEPT:]
    _marks.update(dirty=True)
    return star


def on_chat(event: dict) -> bool:
    """A number from 1 to 9: the viewer's star drops from that chute. Returns True if the message was one. Needs an app context."""
    with _lock:
        settings = config()
        if not settings["enabled"]:
            return False
        word = plain(event.get("message"))
        if len(word) != 1 or word not in "123456789":
            return False
        game, now, username = _load(), clock(), event["username"]
        gold = bool(game["gold"].get(username))
        if not gold and now - _last_drop.get(username, 0) < as_int(settings["cooldown"], 12, 0):
            return True                                   # a chute all the same, but their last star is still too fresh
        if gold:
            game["gold"][username] -= 1
            if game["gold"][username] <= 0:
                del game["gold"][username]
        _last_drop[username] = now
        star = _drop(settings, game, _player(event), int(word) - 1, gold, now)
        db.session.commit()
        emit("stardrop_stars", {"stars": [star], "jackpot": game["jackpot"], "craters": public()["craters"] if star["jackpot"] else None})
        if star["jackpot"]:
            logger.info("Star Drop: %s hits the jackpot of %s", star["nickname"], star["coins"])
        return True


def _fill(game: dict, share: float, now: float) -> None:
    """The meter that likes fill: when it is full, every prize is doubled for half a minute."""
    if game["double_until"] > now:
        return
    game["meter"] = min(1.0, game["meter"] + share)
    _marks.update(dirty=True)
    if game["meter"] >= 1:
        game.update(meter=0.0, double_until=now + DOUBLE_SECONDS)
        _announce("double", seconds=DOUBLE_SECONDS)


def on_like(event: dict) -> None:
    with _lock:
        if not config()["enabled"]:
            return
        game, now = _load(), clock()
        _recent.append((now, event["count"]))
        _fill(game, event["count"] / max(1, game["cost"]), now)


def on_support(event: dict) -> None:
    with _lock:
        if config()["enabled"]:
            _fill(_load(), SUPPORT[event["type"]], clock())


def on_gift(event: dict) -> None:
    """A gift makes its sender's next star a golden one, a combo of small gifts the next few; a big gift is a shower of stars from chutes drawn by chance. Needs an app context."""
    with _lock:
        settings, game, now = config(), _load(), clock()
        if not settings["enabled"]:
            return
        player = _player(event)
        if event["diamonds_total"] >= as_int(settings["shower_coins"], 100, 1):
            stars = [_drop(settings, game, player, _rng.randrange(CHUTES), True, now) for _ in range(SHOWER)]
            db.session.commit()
            emit("stardrop_stars", {"stars": stars, "jackpot": game["jackpot"], "craters": public()["craters"] if any(star["jackpot"] for star in stars) else None})
            _announce("gift", what="shower", **_person(player), gift=event["gift"], count=event["count"])
        else:
            stars = min(GOLD_MOST, event["count"])
            game["gold"][player["username"]] = min(GOLD_KEPT, game["gold"].get(player["username"], 0) + stars)
            _marks.update(dirty=True)
            _announce("gift", what="gold", stars=stars, **_person(player), gift=event["gift"], count=event["count"])


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        if not settings["enabled"]:
            return
        game["at"] = now
        if not game["shuffle_at"]:
            game["shuffle_at"] = now + SHUFFLE_SECONDS
        elif now >= game["shuffle_at"]:                   # the craters change places, so no chute stays the best one
            game.update(craters=_craters(), shuffle_at=now + SHUFFLE_SECONDS)
            _marks.update(dirty=True)
            _announce("shuffle")
        for key in ("double_until", "bonus_until"):
            if game[key] and game[key] <= now:
                game[key] = 0.0
                _announce("calm")
        if now - _marks["priced"] >= 4:                   # how many likes fill the meter follows the pace of this chat
            _marks["priced"] = now
            while _recent and now - _recent[0][0] > 60:
                _recent.popleft()
            game["cost"] = max(FIRST_COST, round(sum(count for _at, count in _recent) * METER_MINUTES))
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
            logger.exception("Star Drop watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-stardrop", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def bonus(_data: dict) -> str | None:
    """A bonus round: every prize times three for a while."""
    if not config()["enabled"]:
        return "Switch the game on first."
    game = _load()
    game["bonus_until"] = clock() + BONUS_SECONDS
    _marks.update(dirty=True)
    _announce("bonus", seconds=BONUS_SECONDS)
    return None


def shuffle(_data: dict) -> str | None:
    """Move the craters now."""
    game = _load()
    game.update(craters=_craters(), shuffle_at=clock() + SHUFFLE_SECONDS)
    _marks.update(dirty=True)
    _announce("shuffle")
    return None


def reset(_data: dict) -> str | None:
    """The jackpot back to its start and the list of winners emptied."""
    global _game
    _game = {**_fresh(config()), "gold": _load()["gold"]}      # golden stars that were paid for still fall
    _recent.clear()
    _last_drop.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"bonus": bonus, "shuffle": shuffle, "reset": reset}
_LIMITS = {"unit": (1, 1000), "jackpot": (0, 1000000), "grow": (0, 1000), "cooldown": (0, 600), "shower_coins": (1, 1000000)}


@app.route("/api/stardrop")
def api_stardrop():
    return ok(state=public(), config=config())


@app.route("/api/stardrop/config", methods=["POST"])
def api_stardrop_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    with _lock:
        cfg_update("stardrop", changes, DEFAULTS)
        stopped = arcade.only("stardrop", changes)
        _go_on()
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/stardrop/<action>", methods=["POST"])
def api_stardrop_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("stardrop", "Star Drop", DEFAULTS, lambda: _announce("config"), _go_on)
