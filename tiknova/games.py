"""Viewer games: Gift Battle, Coin Match, Win Goal, Likeathon, Points Drop, Penalty Battle and the Chat Poll.

Each game keeps its settings and its current score in one stored record, so
a restart of the app or of OBS never loses a running game. The server decides
every outcome; overlays only show it.
"""
import math
import random
import threading
import time

from . import economy
from .core import app, as_int, body, cfg_get, cfg_set, emit, fail, logger, ok
from .state import avatar_for, session

DEFAULTS = {
    "battle": {
        "title": "Gift Battle", "left_gift": "Rose", "left_label": "Team Rose", "left_color": "#f43f5e",
        "right_gift": "TikTok", "right_label": "Team TikTok", "right_color": "#22d3ee",
        "target": 100, "count": "coins",  # coins | gifts
        "running": False, "left": 0, "right": 0, "winner": "",
    },
    "coinmatch": {
        "title": "Coin Match", "seconds": 120, "min_gift": 1, "snipe_seconds": 10, "places": 5,
        "running": False, "ends_at": 0.0, "bids": {}, "winner": None,
    },
    "wingoal": {"title": "Wins", "wins": 0, "target": 10},
    "likeathon": {"enabled": True, "percent": 10, "every": 10},
    "pointsdrop": {
        "amount": 50, "pieces": 5, "seconds": 30, "auto_minutes": 0, "command": "!get",
        "running": False, "ends_at": 0.0, "left": 0, "winners": [],
    },
    "penalty": {
        "title": "Penalty Battle", "min_coins": 1, "running": False,
        "scores": {}, "keeper": None, "goals": 0, "saves": 0,
    },
    "poll": {
        "question": "What should we do next?", "options": ["Keep playing", "Something new"], "seconds": 60,
        "running": False, "ends_at": 0.0, "votes": {}, "winner": None,
    },
}
_lock = threading.RLock()
_rng = random.SystemRandom()
_likeathon: dict[str, float] = {}
_live = threading.Event()
_last_auto_drop = time.time()


def set_live(value: bool) -> None:
    if value:
        _live.set()
    else:
        _live.clear()


def _load(game: str) -> dict:
    return cfg_get("game_" + game, DEFAULTS[game])


def public(game: str) -> dict:
    """The game as overlays and the dashboard see it."""
    with _lock:
        data = _load(game)
        if game == "coinmatch":
            ranking = sorted(data["bids"].values(), key=lambda b: b["coins"], reverse=True)
            data = dict(data, ranking=[dict(b, avatar_url=avatar_for(b["username"], b.get("avatar_url"))) for b in ranking[:20]],
                        remaining=max(0.0, data["ends_at"] - time.time()) if data["running"] else 0, server_time=time.time())
            data.pop("bids")
        elif game == "pointsdrop":
            data = dict(data, remaining=max(0.0, data["ends_at"] - time.time()) if data["running"] else 0, server_time=time.time(),
                        currency=economy.config_dict()["currency_name"])
        elif game == "penalty":
            ranking = sorted(data["scores"].values(), key=lambda s: (s["goals"], -s["shots"]), reverse=True)
            data = dict(data, ranking=[dict(s, avatar_url=avatar_for(s["username"], s.get("avatar_url"))) for s in ranking[:10]])
            data.pop("scores")
        elif game == "likeathon":
            data = dict(data, ranking=likeathon_top(10))
        elif game == "poll":
            counts = [0] * len(data["options"])
            for choice in data["votes"].values():
                if 0 <= choice < len(counts):
                    counts[choice] += 1
            timed = data["running"] and data["ends_at"]
            data = dict(data, counts=counts, total=sum(counts), remaining=max(0.0, data["ends_at"] - time.time()) if timed else 0,
                        server_time=time.time())
            data.pop("votes")
        return data


def _store(game: str, data: dict, event: str = "", **extra) -> dict:
    cfg_set("game_" + game, data)
    state = public(game)
    emit("game_updated", {"game": game, "state": state, "event": event, **extra})
    return state


# ── Gift Battle ──────────────────────────────────────────────────────────────


def battle_action(action: str, data: dict) -> dict:
    with _lock:
        game = _load("battle")
        if action == "config":
            for key in ("title", "left_gift", "left_label", "right_gift", "right_label"):
                if key in data:
                    game[key] = str(data[key]).strip()[:60]
            for key in ("left_color", "right_color"):
                if isinstance(data.get(key), str) and len(data[key]) == 7 and data[key].startswith("#"):
                    game[key] = data[key]
            if "target" in data:
                game["target"] = as_int(data["target"], 100, 1, 100_000_000)
            if data.get("count") in ("coins", "gifts"):
                game["count"] = data["count"]
        elif action == "start":
            game.update(running=True, left=0, right=0, winner="")
        elif action == "stop":
            game["running"] = False
        elif action == "reset":
            game.update(running=False, left=0, right=0, winner="")
        return _store("battle", game, action)


def _battle_gift(event: dict) -> None:
    game = _load("battle")
    if not game["running"]:
        return
    name = event["gift"].lower()
    side = "left" if name == game["left_gift"].lower() else "right" if name == game["right_gift"].lower() else None
    if not side:
        return
    game[side] += event["diamonds_total"] if game["count"] == "coins" else event["count"]
    finished = game[side] >= game["target"]
    if finished:
        game.update(running=False, winner=side)
        logger.info("Gift Battle won by %s", game[side + "_label"])
    _store("battle", game, "won" if finished else "score")


# ── Coin Match ───────────────────────────────────────────────────────────────


def coinmatch_action(action: str, data: dict) -> dict:
    with _lock:
        game = _load("coinmatch")
        if action == "config":
            if "title" in data:
                game["title"] = str(data["title"]).strip()[:60] or "Coin Match"
            for key, low, high in (("seconds", 10, 7200), ("min_gift", 1, 1_000_000), ("snipe_seconds", 0, 300), ("places", 1, 10)):
                if key in data:
                    game[key] = as_int(data[key], DEFAULTS["coinmatch"][key], low, high)
        elif action == "start":
            game.update(running=True, ends_at=time.time() + game["seconds"], bids={}, winner=None)
        elif action == "stop":
            _finish_coinmatch(game)
            return public("coinmatch")
        elif action == "reset":
            game.update(running=False, ends_at=0.0, bids={}, winner=None)
        return _store("coinmatch", game, action)


def _finish_coinmatch(game: dict) -> None:
    ranking = sorted(game["bids"].values(), key=lambda b: b["coins"], reverse=True)
    game.update(running=False, ends_at=0.0, winner=ranking[0] if ranking else None)
    _store("coinmatch", game, "ended")
    if ranking:
        logger.info("Coin Match won by @%s with %s coins", ranking[0]["username"], ranking[0]["coins"])


def _coinmatch_gift(event: dict) -> None:
    game = _load("coinmatch")
    if not game["running"] or event["diamonds_total"] < game["min_gift"]:
        return
    bid = game["bids"].setdefault(event["username"], {"username": event["username"], "nickname": event.get("nickname") or event["username"],
                                                      "avatar_url": event.get("avatar_remote") or "", "coins": 0})
    bid["coins"] += event["diamonds_total"]
    bid["nickname"] = event.get("nickname") or bid["nickname"]
    remaining = game["ends_at"] - time.time()
    if game["snipe_seconds"] and remaining < game["snipe_seconds"]:
        game["ends_at"] = time.time() + game["snipe_seconds"]  # a late bid keeps the match open a little longer
    _store("coinmatch", game, "bid")


# ── Win Goal ─────────────────────────────────────────────────────────────────


def wingoal_action(action: str, data: dict) -> dict:
    with _lock:
        game = _load("wingoal")
        if action == "config":
            if "title" in data:
                game["title"] = str(data["title"]).strip()[:40] or "Wins"
            if "target" in data:
                game["target"] = as_int(data["target"], 10, 0, 100000)
            if "wins" in data:
                game["wins"] = as_int(data["wins"], 0, 0, 100000)
        elif action == "add":
            game["wins"] = max(0, game["wins"] + as_int(data.get("amount"), 1, -1000, 1000))
        elif action == "reset":
            game["wins"] = 0
        reached = action == "add" and game["target"] and game["wins"] == game["target"]
        return _store("wingoal", game, "reached" if reached else action)


# ── Likeathon ────────────────────────────────────────────────────────────────
# A like ranking that melts: every few seconds each score loses a share, so
# viewers have to keep tapping to stay on top.


def likeathon_action(action: str, data: dict) -> dict:
    with _lock:
        game = _load("likeathon")
        if action == "config":
            if "enabled" in data:
                game["enabled"] = bool(data["enabled"])
            if "percent" in data:
                game["percent"] = as_int(data["percent"], 10, 1, 90)
            if "every" in data:
                game["every"] = as_int(data["every"], 10, 2, 300)
        elif action == "reset":
            _likeathon.clear()
        economy.mark_board_dirty()
        return _store("likeathon", game, action)


def likeathon_top(count: int) -> list[dict]:
    with _lock:
        ranked = sorted(_likeathon.items(), key=lambda item: item[1], reverse=True)[:count]
    rows = []
    for username, score in ranked:
        profile = session.profiles.get(username, {})
        rows.append({"username": username, "nickname": profile.get("nickname") or username,
                     "avatar_url": avatar_for(username, profile.get("avatar_url")), "value": int(round(score))})
    return rows


def on_like(event: dict) -> None:
    if not _load("likeathon")["enabled"]:
        return
    with _lock:
        _likeathon[event["username"]] = _likeathon.get(event["username"], 0.0) + event.get("count", 1)
    economy.mark_board_dirty()


def _melt_likeathon(percent: int) -> None:
    with _lock:
        if not _likeathon:
            return
        keep = (100 - percent) / 100
        for username in list(_likeathon):
            _likeathon[username] *= keep
            if _likeathon[username] < 1:
                del _likeathon[username]
    economy.mark_board_dirty()


# ── Points Drop ──────────────────────────────────────────────────────────────
# Coins fall onto the stream; the first viewers to type the command catch them.


def pointsdrop_action(action: str, data: dict) -> dict:
    with _lock:
        game = _load("pointsdrop")
        if action == "config":
            for key, low, high in (("amount", 1, 1_000_000), ("pieces", 1, 100), ("seconds", 5, 600), ("auto_minutes", 0, 600)):
                if key in data:
                    game[key] = as_int(data[key], DEFAULTS["pointsdrop"][key], low, high)
            if "command" in data:
                command = str(data["command"]).strip().split(" ")[0][:20].lower()
                game["command"] = command if command.startswith("!") and len(command) > 1 else "!get"
        elif action == "start":
            game.update(running=True, ends_at=time.time() + game["seconds"], left=game["pieces"], winners=[])
        elif action in ("stop", "reset"):
            game.update(running=False, ends_at=0.0, left=0)
            if action == "reset":
                game["winners"] = []
        return _store("pointsdrop", game, action)


def _catch_drop(event: dict) -> bool:
    game = _load("pointsdrop")
    message = (event.get("message") or "").strip().lower()
    if not message or message.split()[0] != game["command"]:
        return False
    if not game["running"] or game["left"] <= 0:
        return True
    username = event["username"]
    if any(w["username"] == username for w in game["winners"]):
        return True  # one piece per viewer
    economy.earn(username, game["amount"], "points drop", event.get("nickname"), event.get("avatar_remote"))
    from .core import db
    db.session.commit()
    game["left"] -= 1
    game["winners"].append({"username": username, "nickname": event.get("nickname") or username})
    if game["left"] <= 0:
        game.update(running=False, ends_at=0.0)
    _store("pointsdrop", game, "catch", caught_by=event.get("nickname") or username)
    return True


# ── Penalty Battle ───────────────────────────────────────────────────────────
# Every gift is a penalty kick. Bigger gifts score more often. A viewer can
# stand in goal by typing !keeper.


def penalty_action(action: str, data: dict) -> dict:
    with _lock:
        game = _load("penalty")
        if action == "config":
            if "title" in data:
                game["title"] = str(data["title"]).strip()[:40] or "Penalty Battle"
            if "min_coins" in data:
                game["min_coins"] = as_int(data["min_coins"], 1, 1, 1_000_000)
        elif action == "start":
            game["running"] = True
        elif action == "stop":
            game["running"] = False
        elif action == "reset":
            game.update(running=False, scores={}, keeper=None, goals=0, saves=0)
        elif action == "free_goal":
            game["keeper"] = None
        return _store("penalty", game, action)


def goal_chance(coins: int) -> float:
    """How likely a kick scores: 45 % for one coin, rising to 90 % for the biggest gifts."""
    return max(0.35, min(0.9, 0.4 + 0.18 * math.log10(max(1, coins) + 1)))


def _penalty_gift(event: dict) -> None:
    game = _load("penalty")
    if not game["running"] or event["diamonds_total"] < game["min_coins"]:
        return
    scored = _rng.random() < goal_chance(event["diamonds_total"])
    corner = _rng.choice(("left", "centre", "right"))
    dive = _rng.choice([c for c in ("left", "centre", "right") if c != corner]) if scored else corner
    entry = game["scores"].setdefault(event["username"], {"username": event["username"], "nickname": event.get("nickname") or event["username"],
                                                          "avatar_url": event.get("avatar_remote") or "", "goals": 0, "shots": 0})
    entry["shots"] += 1
    if scored:
        entry["goals"] += 1
        game["goals"] += 1
    else:
        game["saves"] += 1
        if game["keeper"]:
            game["keeper"]["saves"] += 1
    shot = {"username": event["username"], "nickname": entry["nickname"], "avatar_url": event.get("avatar_url") or "", "goal": scored,
            "corner": corner, "dive": dive, "gift": event["gift"], "gift_image": event.get("gift_image") or ""}
    _store("penalty", game, "shot", shot=shot)


def _claim_goal(event: dict) -> bool:
    message = (event.get("message") or "").strip().lower()
    if message.split()[:1] != ["!keeper"]:
        return False
    game = _load("penalty")
    if game["running"] and not game["keeper"]:
        game["keeper"] = {"username": event["username"], "nickname": event.get("nickname") or event["username"], "saves": 0}
        _store("penalty", game, "keeper")
    return True


# ── Chat Poll ────────────────────────────────────────────────────────────────
# Viewers vote by typing the number of an option. One vote each; typing
# another number moves the vote.


def poll_action(action: str, data: dict) -> dict:
    with _lock:
        game = _load("poll")
        if action == "config":
            if "question" in data:
                game["question"] = " ".join(str(data["question"]).split())[:120] or DEFAULTS["poll"]["question"]
            if isinstance(data.get("options"), list):
                options = [" ".join(str(option).split())[:40] for option in data["options"]]
                options = [option for option in options if option][:6]
                if len(options) >= 2 and options != game["options"]:
                    game.update(options=options, votes={}, winner=None)
            if "seconds" in data:
                game["seconds"] = as_int(data["seconds"], 60, 0, 3600)
        elif action == "start":
            game.update(running=True, ends_at=time.time() + game["seconds"] if game["seconds"] else 0.0, votes={}, winner=None)
        elif action == "stop":
            _finish_poll(game)
            return public("poll")
        elif action == "reset":
            game.update(running=False, ends_at=0.0, votes={}, winner=None)
        return _store("poll", game, action)


def _finish_poll(game: dict) -> None:
    counts = [0] * len(game["options"])
    for choice in game["votes"].values():
        if 0 <= choice < len(counts):
            counts[choice] += 1
    best = max(counts) if counts else 0
    leaders = [index for index, count in enumerate(counts) if count == best]
    game.update(running=False, ends_at=0.0, winner=leaders[0] if best and len(leaders) == 1 else None)  # a tie has no winner
    _store("poll", game, "ended")


def on_message(event: dict) -> None:
    """Every chat message: a lone number is a vote while a poll runs. Needs an app context."""
    message = (event.get("message") or "").strip()
    if not (len(message) == 1 and message.isdigit()):
        return
    with _lock:
        game = _load("poll")
        choice = int(message) - 1
        if not game["running"] or not 0 <= choice < len(game["options"]) or game["votes"].get(event["username"]) == choice:
            return
        game["votes"][event["username"]] = choice
        _store("poll", game, "vote", choice=choice)


# ── Wiring ───────────────────────────────────────────────────────────────────


def on_gift(event: dict) -> None:
    """Called by the event pipeline for every finished gift. Needs an app context."""
    with _lock:
        _battle_gift(event)
        _coinmatch_gift(event)
        _penalty_gift(event)


def on_chat(event: dict) -> bool:
    """Game commands typed in chat. Returns True if the message was one."""
    with _lock:
        return _catch_drop(event) or _claim_goal(event)


def _watch() -> None:
    global _last_auto_drop
    last_melt = time.time()
    while True:
        time.sleep(0.25)
        try:
            with app.app_context(), _lock:
                now = time.time()
                match = _load("coinmatch")
                if match["running"] and now >= match["ends_at"]:
                    _finish_coinmatch(match)
                drop = _load("pointsdrop")
                if drop["running"] and now >= drop["ends_at"]:
                    drop.update(running=False, ends_at=0.0, left=0)
                    _store("pointsdrop", drop, "ended")
                elif not drop["running"] and drop["auto_minutes"] and _live.is_set() and now - _last_auto_drop >= drop["auto_minutes"] * 60:
                    _last_auto_drop = now
                    pointsdrop_action("start", {})
                poll = _load("poll")
                if poll["running"] and poll["ends_at"] and now >= poll["ends_at"]:
                    _finish_poll(poll)
                melt = _load("likeathon")
                if now - last_melt >= melt["every"]:
                    last_melt = now
                    if melt["enabled"]:
                        _melt_likeathon(melt["percent"])
        except Exception:  # noqa: BLE001
            logger.exception("Game watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-games", daemon=True).start()


_ACTIONS = {"battle": battle_action, "coinmatch": coinmatch_action, "wingoal": wingoal_action,
            "likeathon": likeathon_action, "pointsdrop": pointsdrop_action, "penalty": penalty_action, "poll": poll_action}


@app.route("/api/games")
def api_games():
    return ok(games={name: public(name) for name in DEFAULTS})


@app.route("/api/games/<game>", methods=["GET"])
def api_game(game):
    if game not in DEFAULTS:
        return fail("Unknown game.", 404)
    return ok(game=game, state=public(game))


@app.route("/api/games/<game>/<action>", methods=["POST"])
def api_game_action(game, action):
    if game not in _ACTIONS or action not in ("config", "start", "stop", "reset", "add", "free_goal"):
        return fail("Unknown game or action.", 404)
    return ok(game=game, state=_ACTIONS[game](action, body()))
