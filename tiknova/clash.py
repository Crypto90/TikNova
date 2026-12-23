"""Star Clash, the second full-page game: four fleets fight over a galaxy map.

A viewer joins a fleet by typing its colour. From then on their likes give the
fleet power, a gift launches ships, and typing another fleet's colour is a
vote to attack that fleet. Power takes fields: free ones first, an enemy's
field costs twice as much. A round lasts as long as the streamer set; the
fleet with the most fields wins it, its best pilots share a reward, and the
map starts fresh. A table counts the rounds each fleet has won. A round in
which nobody did anything has no winner: its clock stops until somebody plays.

What a field costs follows how much power this chat really produces, so the
map moves at the same pace with three viewers or three thousand. A small
fleet gets more out of every like, so no fleet is out of the game by its size;
its size is how many of its pilots are playing, not how many ever joined.

The server decides everything; the page (templates/overlays/clash.html) only
shows it. The game lives in memory and is written to the settings every few
seconds, so a restart of the app or of OBS loses nothing.
"""
import random
import threading
import time
from collections import Counter, deque

from . import arcade, economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .rounds import plain
from .state import avatar_for

SIZE = 11                           # the map is 11 x 11 fields, every second row half a field to the right
COLOURS = ("#22d3ee", "#ec4899", "#8b5cf6", "#3b82f6")
FLEETS = len(COLOURS)
DEFAULTS = {
    **arcade.SWITCHES,
    "minutes": 10,                  # how long a round lasts
    "reward": 300,                  # coins the best pilots of the winning fleet share
    "storm_minutes": 0,             # an asteroid storm every so many minutes; 0 = only when the streamer sends one
    "like_power": 1, "coin_power": 10,
    "word_1": "cyan", "word_2": "pink", "word_3": "violet", "word_4": "blue",      # what viewers type to join; the colours themselves stay
}
HOMES = tuple(row * SIZE + col for col, row in ((1, 1), (SIZE - 2, 1), (1, SIZE - 2), (SIZE - 2, SIZE - 2)))
SUPPORT_POWER = {"follow": 50, "share": 30, "subscribe": 300}
PAUSE_SECONDS = 18                  # the winner is celebrated before the next round begins
FIRST_COST = 10                     # what a free field costs before the chat's pace is known
ENEMY_TIMES = 2                     # an enemy's field costs this many times a free one
UNDERDOG = 3.0                      # a like of the smallest fleet counts at most this many times
STORM_SHARE = 0.14                  # the part of the taken fields a storm sets free
BIGGEST = 15                        # the most fields one like, gift or follow can pay for: a huge gift is a big strike, not the whole map
SHOWN_PUSHES = 30
ACTIVE_SECONDS = 900                # a pilot who did something within this time is playing
PILOTS_MOST = 2000                  # pilots the game remembers; the one not seen for the longest time makes room
STEP_SECONDS = 1.8                  # a fleet takes at most one field in this time, so the map is always something to watch, never a flood

_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_soon = {"pause_until": 0.0, "next_storm": 0.0}
TIMES = ("ends_at",)                # what the game has planned: it waits while the game is paused
_steps = [0.0] * FLEETS             # when each fleet may take its next field
_recent: deque = deque()            # (time, power) of the last minute: the pace of this chat
_pending: list[dict] = []           # what viewers did since the pages were last told
_moves: list[dict] = []             # fields that changed hands since then
_marks = {"dirty": False, "saved": 0.0, "told": 0.0, "table": False, "priced": 0.0}


def _around(cell: int) -> list[int]:
    col, row = cell % SIZE, cell // SIZE
    shift = (0, 1) if row % 2 else (-1, 0)
    spots = [(col - 1, row), (col + 1, row)] + [(col + dx, row + dy) for dy in (-1, 1) for dx in shift]
    return [r * SIZE + c for c, r in spots if 0 <= c < SIZE and 0 <= r < SIZE]


NEIGHBOURS = tuple(tuple(_around(cell)) for cell in range(SIZE * SIZE))


def _fresh_cells() -> list[int]:
    """Every fleet starts with its base and the fields around it; the rest is free (-1)."""
    cells = [-1] * (SIZE * SIZE)
    for fleet, home in enumerate(HOMES):
        for cell in (home,) + NEIGHBOURS[home]:
            cells[cell] = fleet
    return cells


def _fresh() -> dict:
    return {"round": 1, "cells": _fresh_cells(), "ends_at": 0.0, "fleets": [{"energy": 0, "spent": 0, "wins": 0} for _ in COLOURS],
            "pilots": {}, "votes": {}, "cost": FIRST_COST, "last": None, "over": False}


def config() -> dict:
    return arcade.config("clash", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("clash_game", _fresh())
    return _game


def _save() -> None:
    game = _load()
    pilots = {name: {key: value for key, value in pilot.items() if key != "avatar"} for name, pilot in game["pilots"].items()}      # a picture's address is long, and the picture itself is on this computer
    cfg_set("clash_game", {**game, "pilots": pilots})
    _marks.update(dirty=False, saved=time.time())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _soon.update(pause_until=0.0, next_storm=0.0)
        _recent.clear(); _pending.clear(); _moves.clear()
        _steps[:] = [0.0] * FLEETS
        _marks.update(dirty=False, saved=0.0, told=0.0, table=False, priced=0.0)


def _words(settings: dict) -> list[str]:
    return [str(settings[f"word_{number}"]) for number in range(1, FLEETS + 1)]


def _counts(game: dict) -> list[int]:
    held = Counter(owner for owner in game["cells"] if owner >= 0)
    return [held[fleet] for fleet in range(FLEETS)]


def _members(game: dict) -> list[int]:
    """How many pilots of each fleet are playing: whoever joined in an earlier stream and is not here does not count."""
    now = time.time()
    crews = Counter(pilot["team"] for pilot in game["pilots"].values() if now - pilot.get("seen", 0) <= ACTIVE_SECONDS)
    return [crews[fleet] for fleet in range(FLEETS)]


def _wanted(game: dict, fleet: int) -> int | None:
    """The fleet its pilots voted to attack."""
    votes = Counter(target for username, target in game["votes"].items() if game["pilots"].get(username, {}).get("team") == fleet)
    return votes.most_common(1)[0][0] if votes else None


def _person(pilot: dict) -> dict:
    return {"username": pilot["username"], "nickname": pilot["nickname"], "avatar_url": avatar_for(pilot["username"], pilot.get("avatar") or None), "team": pilot["team"]}


def public() -> dict:
    """The game as its page and the dashboard see it. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, time.time())
        counts, members, words = _counts(game), _members(game), _words(settings)
        fleets = [{"word": words[fleet], "colour": COLOURS[fleet], "cells": counts[fleet], "members": members[fleet], "wins": game["fleets"][fleet]["wins"],
                   "ready": round(min(1.0, game["fleets"][fleet]["energy"] / max(1, game["cost"])), 2), "target": _wanted(game, fleet)} for fleet in range(FLEETS)]
        best = sorted(game["pilots"].values(), key=lambda pilot: pilot["power"], reverse=True)[:8]
        return {
            "enabled": bool(settings["enabled"]), "round": game["round"], "size": SIZE, "cells": list(game["cells"]), "homes": list(HOMES), "fleets": fleets,
            "pilots": [dict(_person(pilot), power=pilot["power"]) for pilot in best if pilot["power"]], "pilot_count": sum(members),
            "left": round(max(0.0, game["ends_at"] - now), 1) if game["ends_at"] else None, "seconds": as_int(settings["minutes"], 10, 1) * 60,
            "pause_left": round(max(0.0, _soon["pause_until"] - now), 1) if _soon["pause_until"] else 0, "last": game["last"],
            "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _flush(game: dict) -> None:
    """Tell the pages what happened since the last time: fields that changed hands and who pushed."""
    if not _moves and not _pending:
        return
    shown = sorted(_pending, key=lambda push: push["kind"] == "like")[:SHOWN_PUSHES]
    emit("clash_moves", {"captures": _moves[:80], "pushes": shown, "counts": _counts(game),
                         "ready": [round(min(1.0, fleet["energy"] / max(1, game["cost"])), 2) for fleet in game["fleets"]]})
    _moves.clear(); _pending.clear()


def _announce(event: str, **extra) -> None:
    _flush(_load())
    _marks.update(table=False, told=time.time())
    emit("clash_updated", {"state": public(), "event": event, **extra})


# ── What viewers do ──────────────────────────────────────────────────────────

def _begin(settings: dict, game: dict, now: float) -> None:
    game["ends_at"] = now + as_int(settings["minutes"], 10, 1) * 60
    _soon["next_storm"] = 0.0


def _join(settings: dict, game: dict, event: dict, fleet: int) -> dict:
    username, now = event["username"], time.time()
    if len(game["pilots"]) >= PILOTS_MOST:
        longest = sorted(game["pilots"].values(), key=lambda one: one.get("seen", 0))
        game["pilots"] = {one["username"]: one for one in longest[len(longest) - PILOTS_MOST + 1:]}
    pilot = game["pilots"][username] = {"username": username, "nickname": event.get("nickname") or username, "avatar": event.get("avatar_remote") or "", "team": fleet, "power": 0, "seen": now}
    if not game["ends_at"]:
        _begin(settings, game, now)                      # the round starts with its first pilot
    _marks.update(dirty=True)
    _announce("join", by=pilot["nickname"], team=fleet)
    return pilot


def _push(event: dict, power: int, kind: str, **extra) -> None:
    """A viewer gives their fleet power. Needs an app context."""
    settings, game, now = config(), _load(), time.time()
    if not settings["enabled"] or game["over"] or power <= 0:
        return
    pilot = game["pilots"].get(event["username"])
    if not pilot:
        if kind != "gift":
            return                                    # only pilots fight; a like before joining is just a like
        members = _members(game)
        pilot = _join(settings, game, event, members.index(min(members)))     # a gift signs its sender up, with the smallest fleet
    pilot["seen"] = now
    if not game["ends_at"]:
        _begin(settings, game, now)                   # the round was waiting for somebody who plays
        _announce("config")
    if kind == "like":
        members = _members(game)
        power = int(power * min(UNDERDOG, max(1.0, sum(members) / FLEETS / max(1, members[pilot["team"]]))))
    pilot.update(nickname=event.get("nickname") or pilot["nickname"], avatar=event.get("avatar_remote") or pilot.get("avatar", ""))
    pilot["power"] += power                           # what counts for the reward
    gain = min(power, game["cost"] * BIGGEST)
    game["fleets"][pilot["team"]]["energy"] += gain
    _recent.append((now, gain))
    _pending.append(dict(_person(pilot), kind=kind, power=power, **extra))
    if len(_pending) > 600:
        del _pending[:300]
    _marks.update(dirty=True, table=True)


def on_like(event: dict) -> None:
    with _lock:
        _push(event, event["count"] * as_int(config()["like_power"], 1, 1), "like")


def on_gift(event: dict) -> None:
    """A gift launches ships. While a winner is celebrated it is kept for the next round. Needs an app context."""
    with _lock:
        if config()["enabled"] and _load()["over"]:
            arcade.keep("clash", _load(), event, time.time())
            _save()
            return
        coins = event["diamonds_total"]
        _push(event, max(1, coins) * as_int(config()["coin_power"], 10, 1), "gift", gift=event["gift"], gift_image=event.get("gift_image") or "", count=event["count"], coins=coins)


def on_support(event: dict) -> None:
    with _lock:
        _push(event, SUPPORT_POWER[event["type"]], event["type"])


def on_chat(event: dict) -> bool:
    """A fleet's colour typed in chat: it joins that fleet, or (for a pilot of another fleet) votes to attack it.
    Returns True if the message was such a word, so it is not read aloud or answered. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        if not settings["enabled"]:
            return False
        word, words = (event.get("message") or "").strip().lower().lstrip("!"), _words(settings)
        word = word if word in words else plain(word)      # "cyan!" is the word too
        if word not in words:
            return False
        fleet, username = words.index(word), event["username"]
        pilot = game["pilots"].get(username)
        if pilot:
            pilot["seen"] = time.time()
        if _soon["pause_until"]:
            return True
        if not pilot:
            _join(settings, game, event, fleet)
        elif pilot["team"] != fleet and game["votes"].get(username) != fleet:
            game["votes"][username] = fleet
            _marks.update(dirty=True)
            _announce("vote", by=pilot["nickname"], team=pilot["team"], target=fleet)
        return True


# ── The map ──────────────────────────────────────────────────────────────────

def _frontier(game: dict, fleet: int) -> set[int]:
    cells, found = game["cells"], set()
    for cell, owner in enumerate(cells):
        if owner == fleet:
            found.update(other for other in NEIGHBOURS[cell] if cells[other] != fleet and other not in HOMES)
    return found


def _advance(game: dict, fleet: int) -> bool:
    """Take one field if the fleet can pay for it. The fleet its pilots voted against comes first, then free fields."""
    cells, side, cost = game["cells"], game["fleets"][fleet], game["cost"]
    if side["energy"] < cost:
        return False
    frontier = _frontier(game, fleet)
    if not frontier:
        return False
    wanted = _wanted(game, fleet)

    def rank(cell: int):
        owner = cells[cell]
        group = 0 if wanted is not None and owner == wanted else 1 if owner < 0 else 2
        return group, -sum(1 for other in NEIGHBOURS[cell] if cells[other] == fleet) - _rng.random() * 0.6     # fields that round the border off first

    cell = min(frontier, key=rank)
    price = cost * (ENEMY_TIMES if cells[cell] >= 0 else 1)
    if side["energy"] < price:
        return False                                  # it saves up for the field it wants
    side["energy"] -= price
    side["spent"] += price
    _moves.append({"cell": cell, "team": fleet, "was": cells[cell]})
    cells[cell] = fleet
    _marks.update(dirty=True, table=True)
    return True


def _played(game: dict) -> bool:
    """Whether anybody did something in this round."""
    return any(pilot["power"] for pilot in game["pilots"].values())


def _storm(game: dict) -> None:
    """Asteroids cross the map: some taken fields are free again."""
    taken = [cell for cell, owner in enumerate(game["cells"]) if owner >= 0 and cell not in HOMES]
    hit = _rng.sample(taken, min(len(taken), max(1, round(len(taken) * STORM_SHARE)))) if taken else []
    for cell in hit:
        game["cells"][cell] = -1
    _marks.update(dirty=True)
    _announce("storm", cells=hit)


def _finish(settings: dict, game: dict, now: float) -> None:
    """The round is over: the fleet with the most fields wins, and its best pilots share the reward."""
    counts, power = _counts(game), Counter()
    for pilot in game["pilots"].values():
        power[pilot["team"]] += pilot["power"]
    winner = max(range(FLEETS), key=lambda fleet: (power[fleet] > 0, counts[fleet], game["fleets"][fleet]["spent"], power[fleet], -fleet))      # equal fields: the fleet that did more; one in which nobody did anything never wins
    crew = sorted((pilot for pilot in game["pilots"].values() if pilot["team"] == winner and pilot["power"] > 0), key=lambda pilot: pilot["power"], reverse=True)
    paid, pool = crew[:10], as_int(settings["reward"], 0, 0)
    total = sum(pilot["power"] for pilot in paid)
    winners = []
    for pilot in paid:
        coins = max(1, round(pool * pilot["power"] / total)) if pool else 0
        if coins:
            economy.earn(pilot["username"], coins, "Star Clash", pilot["nickname"], pilot.get("avatar") or None)
        winners.append(dict(_person(pilot), power=pilot["power"], coins=coins))
    db.session.commit()
    game["fleets"][winner]["wins"] += 1
    game["last"] = {"round": game["round"], "winner": winner, "counts": counts, "crew": len(crew), "winners": winners[:5]}
    game["over"] = True                               # so a restart during the celebration does not end, and pay, the same round again
    _soon.update(pause_until=now + PAUSE_SECONDS, next_storm=0.0)
    _save()
    _announce("finished")
    logger.info("Star Clash round %s won by fleet %s with %s fields", game["round"], winner + 1, counts[winner])


def _next_round(settings: dict, game: dict, now: float) -> None:
    """A fresh map. Pilots stay with their fleet."""
    game.update(round=game["round"] + 1, cells=_fresh_cells(), ends_at=0.0, votes={}, over=False)
    for side in game["fleets"]:
        side.update(energy=0, spent=0)
    for pilot in game["pilots"].values():
        pilot["power"] = 0
    _soon.update(pause_until=0.0, next_storm=0.0)
    if game["pilots"]:
        _begin(settings, game, now)
    _save()
    _announce("round")


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or time.time()
        if not settings["enabled"]:
            return
        game["at"] = now
        if _soon["pause_until"] or game["over"]:
            if now >= _soon["pause_until"]:
                _next_round(settings, game, now)
            return
        if game["ends_at"] and now >= game["ends_at"]:
            if _played(game):
                _finish(settings, game, now)
                return
            game.update(ends_at=0.0, cells=_fresh_cells())      # nobody did anything: there is nothing to win, and the round waits for its first move, on a map no storm has touched
            _marks.update(dirty=True)
            _announce("config")
        gift = arcade.kept(game, now)                 # one that came while the last winner was celebrated
        if gift:
            on_gift(gift)
        order = list(range(FLEETS))
        _rng.shuffle(order)                           # no fleet always moves first
        for fleet in order:
            if now >= _steps[fleet] and _advance(game, fleet):
                _steps[fleet] = now + STEP_SECONDS * _rng.uniform(0.7, 1.3)
        every = as_int(settings["storm_minutes"], 0, 0) * 60
        if every and game["ends_at"]:
            if not _soon["next_storm"]:
                _soon["next_storm"] = now + every
            elif now >= _soon["next_storm"]:
                _soon["next_storm"] = now + every
                _storm(game)
        if now - _marks["priced"] >= 4:               # what a field costs follows the pace of this chat
            _marks["priced"] = now
            while _recent and now - _recent[0][0] > 60:
                _recent.popleft()
            saved = sum(side["energy"] for side in game["fleets"])
            game["cost"] = int(max(FIRST_COST, sum(power for _at, power in _recent) / 60 * 1.5, saved / 50))     # power the fleets have saved up counts too
        _flush(game)
        if _marks["table"] and now - _marks["told"] >= 2:
            _announce("tick")
        if now - _marks["saved"] >= (8 if _marks["dirty"] else 60):      # also in a quiet round, so that after a restart it goes on with the time it had left
            _save()


def _go_on() -> None:
    """The game goes on where it was paused (see arcade.go_on). Needs an app context."""
    with _lock:
        gap = arcade.go_on(_load(), time.time(), TIMES) if config()["enabled"] else 0
        if gap:
            arcade.shift(_soon, ("pause_until", "next_storm"), gap)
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
            logger.exception("Star Clash watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-clash", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def storm() -> str | None:
    if _soon["pause_until"]:
        return "The round is over. The next one starts in a moment."
    _storm(_load())
    return None


def finish() -> str | None:
    game = _load()
    if _soon["pause_until"]:
        return "The round is over. The next one starts in a moment."
    if not game["ends_at"]:
        return "No round is running yet. It starts with the first pilot."
    if not _played(game):
        return "Nobody has played in this round yet, so there is no winner."
    _finish(config(), game, time.time())
    return None


def reset() -> str | None:
    """A new season: empty fleets, no rounds won."""
    global _game
    _game = {**_fresh(), **arcade.owed(_load())}
    _soon.update(pause_until=0.0, next_storm=0.0)
    _recent.clear(); _pending.clear(); _moves.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"storm": storm, "finish": finish, "reset": reset}
_LIMITS = {"minutes": (1, 180), "reward": (0, 10000000), "storm_minutes": (0, 180), "like_power": (1, 1000), "coin_power": (1, 100000)}


@app.route("/api/clash")
def api_clash():
    return ok(state=public(), config=config())


@app.route("/api/clash/config", methods=["POST"])
def api_clash_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    for number in range(1, FLEETS + 1):
        key = f"word_{number}"
        if key in data:
            changes[key] = arcade.word(data[key], DEFAULTS[key])
    words = [changes.get(f"word_{number}", current[f"word_{number}"]) for number in range(1, FLEETS + 1)]
    if len(set(words)) < len(words):
        return fail("The four fleets need four different words.")
    with _lock:
        cfg_update("clash", changes, DEFAULTS)
        stopped = arcade.only("clash", changes)
        _go_on()
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/clash/<action>", methods=["POST"])
def api_clash_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action]()
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("clash", "Star Clash", DEFAULTS, lambda: _announce("config"), _go_on)
