"""Gate Guard: viewers man a wall with five lanes while waves of creatures march on the gate.

A viewer types 1 to 5 and their defender stands on that lane of the wall. A defender shoots by itself every few
seconds at the creature that is closest on its lane, and every like of its viewer is a shot more. Creatures come
in waves: quick imps, goblins, heavy ogres, and a horned chief with every fifth wave. Whatever reaches the gate
damages it. A wave that is beaten pays the defenders who hit something; when the gate falls the game is over,
the number of waves held is the result, and the record stays from stream to stream.

The waves grow with the chat: the game measures how much the wall shot in the last wave and makes the next one
about as strong as that, a little stronger with every wave, so three viewers and three thousand both get a
fight they lose in the end. A gift is a bomb on its sender's lane; a big gift is a hero who holds that lane for
half a minute. The streamer can call the next wave early or repair the gate. The game waits while nobody stands
on the wall.

The server moves everything (four times a second) and tells the page where the creatures are twice a second;
the page (templates/overlays/guard.html) carries them on between two messages. The game reads the time from
``clock`` so a test can move it.
"""
import random
import threading
import time

from . import arcade, economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .state import avatar_for

DEFAULTS = {
    **arcade.SWITCHES,
    "reward": 10,                   # coins for every defender who hit something, for each wave that is beaten
    "hero_coins": 100,              # a gift worth at least this calls a hero
}
LANES = 5
GATE = 100                          # what the gate can take
FIRE_SECONDS = 2.5                  # a defender shoots by itself this often
LIKE_SHOTS_MOST = 12                # shots a defender can have waiting from likes
SHOTS_A_TICK = 2                    # of those, how many leave in a quarter of a second
BOMB = 30                           # what a gift's bomb takes from every creature on the lane
HERO_SECONDS, HERO_HIT = 30, 2      # how long a hero holds a lane, and what each of its shots takes (it shoots every tick)
SPAWN_SECONDS = 18                  # a wave's creatures appear over this time
REST_SECONDS = 9                    # between two waves
PAUSE_SECONDS = 14                  # a fallen gate is shown before the game can start again
CREATURES_MOST = 40
TELL_SECONDS = 0.5                  # how often the page is told where everything is
# The creatures: seconds to walk the lane, share of a wave's strength one of them carries, what it does to the gate.
KINDS = {"imp": {"walk": 10, "weight": 1, "bite": 5}, "goblin": {"walk": 15, "weight": 2, "bite": 8}, "ogre": {"walk": 23, "weight": 6, "bite": 16}, "chief": {"walk": 30, "weight": 22, "bite": 45}}

clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_marks = {"dirty": False, "saved": 0.0, "ticked": 0.0, "told": 0.0}
_shots: list = [0] * LANES          # shots per lane since the page was last told
_events: list = []                  # what happened since then: a creature fell, one reached the gate


def _fresh() -> dict:
    return {"game": 1, "phase": "idle", "wave": 0, "gate": GATE, "creatures": [], "to_spawn": [], "spawn_at": 0.0, "ends_at": 0.0, "defenders": {}, "heroes": {}, "next_id": 1,
            "dealt": 0.0, "wave_started": 0.0, "power": 0.0, "last": None, "record": 0, "kills": 0}


def config() -> dict:
    return arcade.config("guard", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("guard_game", _fresh())
        _game["heroes"] = {int(lane): until for lane, until in _game["heroes"].items()}      # the settings store text keys
    return _game


def _save() -> None:
    cfg_set("guard_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _events.clear()
        _shots[:] = [0] * LANES
        _marks.update(dirty=False, saved=0.0, ticked=0.0, told=0.0)


def _person(defender: dict) -> dict:
    return {"username": defender["username"], "nickname": defender["nickname"], "avatar_url": avatar_for(defender["username"], defender.get("avatar") or None)}


def public() -> dict:
    """The game as its page and the dashboard see it. Needs an app context."""
    with _lock:
        settings, game, now = config(), _load(), clock()
        wall = [[] for _ in range(LANES)]
        for defender in game["defenders"].values():
            wall[defender["lane"]].append(dict(_person(defender), hits=round(defender["hits"])))
        best = sorted(game["defenders"].values(), key=lambda one: one["hits"], reverse=True)[:5]
        return {
            "enabled": bool(settings["enabled"]), "game": game["game"], "phase": game["phase"], "wave": game["wave"], "gate": max(0, round(game["gate"])), "gate_most": GATE, "lanes": LANES,
            "creatures": [{"id": one["id"], "kind": one["kind"], "lane": one["lane"], "at": round(one["at"], 3), "hp": round(one["hp"], 1), "most": one["most"], "walk": KINDS[one["kind"]]["walk"]}
                          for one in game["creatures"]],
            "coming": len(game["to_spawn"]), "wall": [{"count": len(lane), "defenders": lane[:8]} for lane in wall], "heroes": [lane for lane, until in game["heroes"].items() if until > now],
            "defenders": len(game["defenders"]), "best": [dict(_person(one), hits=round(one["hits"])) for one in best if one["hits"]],
            "left": round(max(0.0, game["ends_at"] - now), 1) if game["phase"] in ("rest", "over") else 0, "last": game["last"], "record": game["record"], "kills": game["kills"],
            "reward": as_int(settings["reward"], 0, 0), "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _announce(event: str, **extra) -> None:
    emit("guard_updated", {"state": public(), "event": event, **extra})


def _tell(now: float) -> None:
    """Where everything is, for the page to carry on from."""
    game = _load()
    emit("guard_moves", {"creatures": [[one["id"], one["lane"], round(one["at"], 3), round(one["hp"], 1), one["kind"], one["most"]] for one in game["creatures"]], "gate": max(0, round(game["gate"])),
                         "shots": list(_shots), "events": _events[:40], "coming": len(game["to_spawn"])})
    _shots[:] = [0] * LANES
    _events.clear()
    _marks["told"] = now


# ── A wave ───────────────────────────────────────────────────────────────────

def _muster(game: dict) -> list[dict]:
    """The creatures of the next wave. Together they are about as strong as what the wall shot in the last wave, and a little
    stronger with every wave; a small chat gets a small wave."""
    wave = game["wave"]
    strength = max((8 + 4 * wave) * max(1, len(game["defenders"])), game["power"] * min(1.35, 0.8 + 0.03 * wave))      # never less than quiet defenders can just about stop
    kinds = ["imp"] * 4 + ["goblin"] * (3 + wave // 2) + ["ogre"] * (wave // 3)
    count = min(CREATURES_MOST - 6, 6 + wave * 2)
    troop = [_rng.choice(kinds) for _ in range(count)] + (["chief"] if wave % 5 == 0 else [])
    weight = sum(KINDS[kind]["weight"] for kind in troop)
    return [{"kind": kind, "hp": max(1, round(strength * KINDS[kind]["weight"] / weight, 1))} for kind in troop]


def _next_wave(game: dict, now: float) -> None:
    game["wave"] += 1
    troop = _muster(game)
    game.update(phase="wave", to_spawn=troop, spawn_at=now, wave_started=now, dealt=0.0)
    game["gap"] = SPAWN_SECONDS / max(1, len(troop))
    for defender in game["defenders"].values():
        defender["wave_hits"] = 0
    _marks.update(dirty=True)
    _announce("wave", size=len(troop), chief=any(one["kind"] == "chief" for one in troop))


def _hit(game: dict, lane: int, amount: float, defender: dict | None) -> bool:
    """A shot down a lane hits the creature that is closest to the gate there. Returns False if the lane is empty."""
    targets = [one for one in game["creatures"] if one["lane"] == lane]
    if not targets:
        return False
    target = min(targets, key=lambda one: one["at"])
    taken = min(target["hp"], amount)
    target["hp"] -= taken
    game["dealt"] += taken
    if defender:
        defender["hits"] += taken
        defender["wave_hits"] = defender.get("wave_hits", 0) + taken
    _shots[lane] += 1
    if target["hp"] <= 0:
        game["creatures"].remove(target)
        game["kills"] += 1
        _events.append({"what": "fell", "id": target["id"], "lane": lane, "at": round(target["at"], 3), "kind": target["kind"]})
    return True


def _beaten(settings: dict, game: dict, now: float) -> None:
    """The wave is gone: the defenders who hit something are paid, and the wall rests."""
    reward, paid = as_int(settings["reward"], 0, 0), 0
    if reward:
        for defender in game["defenders"].values():
            if defender.get("wave_hits"):
                economy.earn(defender["username"], reward, "Gate Guard", defender["nickname"], defender["avatar"] or None)
                paid += 1
        db.session.commit()
    took = max(8.0, now - game["wave_started"])
    game["power"] = game["dealt"] / took * 20              # what the wall shoots in twenty seconds
    game.update(phase="rest", ends_at=now + REST_SECONDS)
    _marks.update(dirty=True)
    _announce("beaten", paid=paid, coins=reward if paid else 0)


def _fallen(game: dict, now: float) -> None:
    held = game["wave"] - 1
    record = held > game["record"]
    if record:
        game["record"] = held
    best = sorted(game["defenders"].values(), key=lambda one: one["hits"], reverse=True)[:3]
    game["last"] = {"game": game["game"], "held": held, "record": record, "defenders": len(game["defenders"]), "kills": game["kills"], "best": [dict(_person(one), hits=round(one["hits"])) for one in best if one["hits"]]}
    game.update(phase="over", creatures=[], to_spawn=[], ends_at=now + PAUSE_SECONDS, gate=0)
    _save()
    _announce("fallen")
    logger.info("Gate Guard game %s: the gate held %s waves%s", game["game"], held, ", a record" if record else "")


def _defender(game: dict, event: dict, lane: int | None = None) -> dict:
    username = event["username"]
    defender = game["defenders"].get(username)
    if defender is None:
        defender = game["defenders"][username] = {"username": username, "nickname": username, "avatar": "", "lane": _rng.randrange(LANES) if lane is None else lane, "hits": 0.0,
                                                  "wave_hits": 0, "shots": 0, "fired": 0.0}
    if lane is not None:
        defender["lane"] = lane
    defender.update(nickname=event.get("nickname") or defender["nickname"], avatar=event.get("avatar_remote") or defender["avatar"])
    return defender


def on_chat(event: dict) -> bool:
    """A number from 1 to 5: the viewer's defender stands on that lane. Returns True if the message was one. Needs an app context."""
    with _lock:
        if not config()["enabled"]:
            return False
        word = (event.get("message") or "").strip().lstrip("!")
        if len(word) != 1 or word not in "12345":
            return False
        game, now = _load(), clock()
        if game["phase"] == "over":
            return True
        known = event["username"] in game["defenders"]
        defender = _defender(game, event, int(word) - 1)
        _marks.update(dirty=True)
        if game["phase"] == "idle":
            game.update(phase="rest", wave=0, gate=GATE, ends_at=now + 4, kills=0, power=0.0)      # the first defender wakes the wall
        _announce("post" if known else "join", **_person(defender), lane=defender["lane"])
        return True


def on_like(event: dict) -> None:
    """Every like of a defender's viewer is a shot more. Needs an app context."""
    with _lock:
        game = _load()
        defender = game["defenders"].get(event["username"])
        if config()["enabled"] and defender and game["phase"] == "wave":
            defender["shots"] = min(LIKE_SHOTS_MOST, defender["shots"] + event["count"])


def on_support(_event: dict) -> None:
    """Follows and shares change nothing in this game."""


def on_gift(event: dict) -> None:
    """A gift is a bomb on its sender's lane; a big gift calls a hero who holds that lane. Needs an app context."""
    with _lock:
        settings, game, now = config(), _load(), clock()
        if not settings["enabled"] or game["phase"] in ("idle", "over"):
            return
        defender = _defender(game, event)
        lane = defender["lane"]
        if event["diamonds_total"] >= as_int(settings["hero_coins"], 100, 1):
            game["heroes"][lane] = max(game["heroes"].get(lane, 0), now) + HERO_SECONDS
            what = "hero"
        else:
            for target in [one for one in game["creatures"] if one["lane"] == lane]:
                taken = min(target["hp"], BOMB)
                target["hp"] -= taken
                game["dealt"] += taken
                defender["hits"] += taken
                defender["wave_hits"] = defender.get("wave_hits", 0) + taken
                if target["hp"] <= 0:
                    game["creatures"].remove(target)
                    game["kills"] += 1
                    _events.append({"what": "fell", "id": target["id"], "lane": lane, "at": round(target["at"], 3), "kind": target["kind"]})
            what = "bomb"
        _marks.update(dirty=True)
        _announce("gift", what=what, lane=lane, **_person(defender), gift=event["gift"], count=event["count"])


def tick(now: float | None = None) -> None:
    """A quarter of a second passes: creatures walk, defenders shoot. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        passed = min(0.5, max(0.0, now - _marks["ticked"])) if _marks["ticked"] else 0.25
        _marks["ticked"] = now
        if not settings["enabled"]:
            return
        phase = game["phase"]
        if phase == "rest" and now >= game["ends_at"]:
            _next_wave(game, now)
        elif phase == "over" and now >= game["ends_at"]:
            game["game"] += 1
            game.update(phase="idle", wave=0, gate=GATE, defenders={}, heroes={}, creatures=[], to_spawn=[], kills=0, power=0.0)
            _save()
            _announce("idle")
        elif phase == "wave":
            while game["to_spawn"] and now >= game["spawn_at"] and len(game["creatures"]) < CREATURES_MOST:
                one = game["to_spawn"].pop(0)
                game["creatures"].append({"id": game["next_id"], "kind": one["kind"], "lane": _rng.randrange(LANES), "at": 1.0, "hp": one["hp"], "most": one["hp"]})
                game["next_id"] += 1
                game["spawn_at"] += game.get("gap", 1.0)
            for one in list(game["creatures"]):
                one["at"] -= passed / KINDS[one["kind"]]["walk"]
                if one["at"] <= 0:                        # it is at the gate
                    game["creatures"].remove(one)
                    game["gate"] -= KINDS[one["kind"]]["bite"]
                    _events.append({"what": "gate", "id": one["id"], "lane": one["lane"], "kind": one["kind"], "bite": KINDS[one["kind"]]["bite"]})
            for defender in game["defenders"].values():
                if now - defender["fired"] >= FIRE_SECONDS and _hit(game, defender["lane"], 1, defender):
                    defender["fired"] = now
                for _ in range(min(SHOTS_A_TICK, defender["shots"])):
                    if not _hit(game, defender["lane"], 1, defender):
                        break
                    defender["shots"] -= 1
            for lane, until in list(game["heroes"].items()):
                if until <= now:
                    del game["heroes"][lane]
                else:
                    _hit(game, lane, HERO_HIT, None)
            _marks.update(dirty=True)
            if game["gate"] <= 0:
                _tell(now)
                _fallen(game, now)
                return
            if not game["creatures"] and not game["to_spawn"]:
                _tell(now)
                _beaten(settings, game, now)
                return
        if game["phase"] == "wave" and now - _marks["told"] >= TELL_SECONDS:
            _tell(now)
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()


def _watch() -> None:
    while True:
        time.sleep(0.25)
        try:
            with app.app_context():
                tick()
        except Exception:  # noqa: BLE001
            logger.exception("Gate Guard watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-guard", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def wave(_data: dict) -> str | None:
    """Call the next wave now instead of waiting for the rest to end."""
    game = _load()
    if not config()["enabled"]:
        return "Switch the game on first."
    if game["phase"] == "idle":
        game.update(wave=0, gate=GATE, kills=0, power=0.0)
    elif game["phase"] != "rest":
        return "A wave is on its way already." if game["phase"] == "wave" else "The gate has fallen. A new game starts in a moment."
    _next_wave(game, clock())
    return None


def repair(_data: dict) -> str | None:
    """The streamer repairs the gate by a quarter."""
    game = _load()
    if game["phase"] in ("idle", "over"):
        return "There is nothing to repair right now."
    game["gate"] = min(GATE, game["gate"] + GATE // 4)
    _marks.update(dirty=True)
    _announce("repair")
    return None


def reset(_data: dict) -> str | None:
    """A new season: game one and no record."""
    global _game
    _game = _fresh()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"wave": wave, "repair": repair, "reset": reset}
_LIMITS = {"reward": (0, 100000), "hero_coins": (1, 1000000)}


@app.route("/api/guard")
def api_guard():
    return ok(state=public(), config=config())


@app.route("/api/guard/config", methods=["POST"])
def api_guard_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    with _lock:
        cfg_update("guard", changes, DEFAULTS)
        stopped = arcade.only("guard", changes)
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/guard/<action>", methods=["POST"])
def api_guard_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("guard", "Gate Guard", DEFAULTS, lambda: _announce("config"))
