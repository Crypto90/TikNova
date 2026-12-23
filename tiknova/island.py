"""Last Island: a knock-out with one winner.

Viewers join by typing a word. Then wave after wave comes: before each one, everybody who is still in picks an
island by typing its letter, and nobody sees what the others picked. When the time is up, the fullest island
goes under and takes everybody on it along. So the art is to be where the others are not. The islands get fewer
as the castaways do, and the last one standing wins; the last three earn coins. When more than three go under
together at the end, they share what the last three would have got.

A lifebelt saves its owner once: they swim to another island instead of going under. A viewer's own likes earn them
one lifebelt a game, a gift is a lifebelt at once, and a big gift brings a viewer who is out back in, once a game and
not in the final. So a gift buys a second chance, never the win. A gift is also a way to join: while the game waits it
opens the next line-up, and one that can change nothing in the game that is running (its sender did not join, is out,
or has all the lifebelts there are) is a lifebelt in the next one. Where few viewers play, drifters (the computer's
castaways) fill the islands; they pick by chance and win no coins. The streamer can send the wave early, or throw a
lifebelt to the viewer who went under last.

The server decides everything; the page (templates/overlays/island.html) only shows it. The game reads the time
from ``clock`` so a test can move it, lives in memory and is written to the settings every few seconds.
"""
import random
import threading
import time

from . import arcade, economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .rounds import plain
from .state import avatar_for

DEFAULTS = {
    **arcade.SWITCHES,
    "join_word": "join",            # what a viewer types to play the next game
    "lobby_seconds": 40,            # how long the game collects castaways once the first one has joined
    "pick_seconds": 14,             # how long everybody has to pick an island before a wave
    "reward": 100,                  # coins for the last one standing; the one before gets half, the one before that a quarter
    "belt_likes": 40,               # a viewer's own likes that earn them a lifebelt, once a game
    "comeback_coins": 100,          # a gift worth at least this brings a viewer who is out back in
    "drifters": 6,                  # the computer fills the game up to this many castaways; 0 = viewers only
}
LETTERS = "ABCD"
SHOW_SECONDS = 7                    # a wave and what it took is shown before the next pick starts
PAUSE_SECONDS = 14                  # the podium
BELTS_MOST = 2                      # lifebelts a castaway can hold
PLAYERS_MOST = 400
DRIFTER_NAMES = ("Coral", "Drift", "Pebble", "Kelp", "Marlin", "Reef", "Dune", "Gull")
CHAMPIONS_KEPT = 30

TIMES = ("ends_at",)      # what the game has planned: it waits while the game is paused
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_marks = {"dirty": False, "saved": 0.0}


def islands_for(alive: int) -> int:
    """How many islands there are for so many castaways: fewer as the game goes on, two at the end."""
    return 4 if alive > 8 else 3 if alive > 3 else 2


def _fresh() -> dict:
    return {"game": 1, "phase": "idle", "wave": 0, "islands": 4, "players": {}, "ends_at": 0.0, "sunk": None, "lost": [], "saved": [], "counts": [], "order": [],
            "stopped": False, "last": None, "champions": {}}


def config() -> dict:
    return arcade.config("island", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("island_game", _fresh())
    return _game


def _save() -> None:
    cfg_set("island_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _marks.update(dirty=False, saved=0.0)


def _person(player: dict) -> dict:
    return {"username": player["username"], "nickname": player["nickname"], "drifter": bool(player.get("drifter")),
            "avatar_url": "" if player.get("drifter") else avatar_for(player["username"], player.get("avatar") or None)}


def _alive(game: dict) -> list[dict]:
    return [player for player in game["players"].values() if player["alive"]]


def public() -> dict:
    """The game as its page and the dashboard see it. Who picked which island is only told once the wave has come. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        shown = game["phase"] in ("wave", "podium")
        alive = _alive(game)
        viewers = [player for player in alive if not player.get("drifter")]      # drifters choose when the wave comes: nobody has to wait for them
        best = sorted(game["champions"].values(), key=lambda entry: entry["wins"], reverse=True)[:5]
        return {
            "enabled": bool(settings["enabled"]), "game": game["game"], "phase": game["phase"], "wave": game["wave"], "islands": game["islands"],
            "left": round(max(0.0, game["ends_at"] - now), 1) if game["phase"] in ("lobby", "pick", "wave", "podium") else 0,
            "seconds": as_int(settings["lobby_seconds"], 40, 5) if game["phase"] == "lobby" else as_int(settings["pick_seconds"], 14, 5),
            "players": [dict(_person(player), alive=player["alive"], belts=player["belts"], picked=player["pick"] is not None,
                             island=player["island"] if shown or game["phase"] == "pick" and game["wave"] > 0 else None,      # where they stood after the last wave
                             pick=player["pick"] if shown else None) for player in list(game["players"].values())[:120]],
            "alive": len(alive), "joined": len(game["players"]), "viewers": len(viewers), "picked": sum(1 for player in viewers if player["pick"] is not None),
            "sunk": game["sunk"] if shown else None, "counts": list(game["counts"]) if shown else [], "lost": list(game["lost"]) if shown else [], "saved": list(game["saved"]) if shown else [],
            "last": game["last"], "champions": [dict(_person(entry), wins=entry["wins"]) for entry in best],
            "join_word": str(settings["join_word"]), "reward": as_int(settings["reward"], 0, 0), "belt_likes": as_int(settings["belt_likes"], 40, 1),
            "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _announce(event: str, **extra) -> None:
    emit("island_updated", {"state": public(), "event": event, **extra})


# ── A game ───────────────────────────────────────────────────────────────────

def _castaway(game: dict, event: dict) -> dict | None:
    """The viewer as a castaway of this game; None if the game is full."""
    username = event["username"]
    player = game["players"].get(username)
    if player is None:
        if len(game["players"]) >= PLAYERS_MOST:
            return None
        player = game["players"][username] = {"username": username, "nickname": username, "avatar": "", "alive": True, "island": None, "pick": None, "belts": 0, "likes": 0,
                                              "earned": False, "back": False, "out": 0}
    player.update(nickname=event.get("nickname") or player["nickname"], avatar=event.get("avatar_remote") or player["avatar"])
    return player


def _join(settings: dict, game: dict, event: dict) -> dict | None:
    """The viewer lines up for the next game; the first one opens the line-up. None if the game is full."""
    if game["phase"] == "idle":
        game.update(phase="lobby", stopped=False, wave=0, order=[], players={}, ends_at=clock() + as_int(settings["lobby_seconds"], 40, 5))
    player = _castaway(game, event)
    if player:
        _marks.update(dirty=True)
        _announce("join", **_person(player))
    return player


def _start_pick(settings: dict, game: dict) -> None:
    """Everybody picks an island for the next wave."""
    alive = _alive(game)
    game.update(phase="pick", wave=game["wave"] + 1, islands=islands_for(len(alive)), ends_at=clock() + as_int(settings["pick_seconds"], 14, 5), sunk=None, lost=[], saved=[], counts=[])
    for player in alive:
        player["pick"] = None
        if player["island"] is not None and player["island"] >= game["islands"]:
            player["island"] = None                       # their island is gone: they stand in the water until they pick
    _marks.update(dirty=True)
    _announce("pick")


def _begin(settings: dict, game: dict) -> None:
    """The line-up is over: drifters fill the islands, and the first wave is announced."""
    wanted = as_int(settings["drifters"], 6, 0, 8)
    for name in DRIFTER_NAMES[:max(0, wanted - len(game["players"]))]:
        game["players"]["~" + name.lower()] = {"username": "~" + name.lower(), "nickname": name, "avatar": "", "alive": True, "island": None, "pick": None, "belts": 0, "likes": 0,
                                               "earned": True, "back": True, "out": 0, "drifter": True}
    if len(game["players"]) < 2:
        game.update(phase="idle", players={}, wave=0)     # nobody to play against, and no drifters wanted: the game waits
        _announce("alone")
        return
    game["wave"] = 0
    _start_pick(settings, game)


def _finish(settings: dict, game: dict, winners: list[dict]) -> None:
    """One castaway is left (or the last ones went under together): the last three are paid."""
    reward, order = as_int(settings["reward"], 0, 0), [player for player in game["order"] if player["username"] not in {winner["username"] for winner in winners}]
    podium = [(winner, 0) for winner in winners] + [(player, place) for place, player in enumerate(reversed(order[-2:]), 1)]
    listed, share, viewers = [], None, sum(1 for winner in winners if not winner.get("drifter"))
    if len(winners) > 3:                                  # too many for three places: all viewers get the same, and more than three of them share the three prizes
        podium = [(winner, 0) for winner in sorted(winners, key=lambda winner: bool(winner.get("drifter")))]
        share = reward if viewers <= 3 else max(1, sum(reward >> place for place in range(3)) // viewers)
    for player, place in podium if share is not None else podium[:3]:
        coins = (max(1, reward >> place) if share is None else share) if reward and not player.get("drifter") else 0
        if coins:
            economy.earn(player["username"], coins, "Last Island", player["nickname"], player["avatar"] or None)
        listed.append(dict(_person(player), coins=coins, place=place + 1))
    db.session.commit()
    for winner in winners:
        if not winner.get("drifter"):
            entry = game["champions"].setdefault(winner["username"], {"username": winner["username"], "wins": 0})
            entry.update(nickname=winner["nickname"], avatar=winner["avatar"], wins=entry["wins"] + 1)
    if len(game["champions"]) > CHAMPIONS_KEPT:
        keep = sorted(game["champions"].values(), key=lambda one: one["wins"], reverse=True)[:CHAMPIONS_KEPT]
        game["champions"] = {one["username"]: one for one in keep}
    game["last"] = {"game": game["game"], "waves": game["wave"], "castaways": len(game["players"]), "winners": listed[:3], "more": max(0, viewers - 3)}
    game.update(phase="podium", ends_at=clock() + PAUSE_SECONDS)
    _save()
    _announce("podium")
    logger.info("Last Island game %s: %s", game["game"], ", ".join(winner["nickname"] for winner in winners) + " left standing")


def _wave(settings: dict, game: dict) -> None:
    """The wave comes: whoever did not pick is washed onto an island by chance, and the fullest island goes under."""
    alive = _alive(game)
    for player in alive:
        if player["pick"] is None:
            player["pick"] = _rng.randrange(game["islands"]) if player.get("drifter") or player["island"] is None else player["island"]      # who says nothing stays where they are
        player["island"] = player["pick"]
    counts = [sum(1 for player in alive if player["island"] == island) for island in range(game["islands"])]
    sunk = _rng.choice([island for island, count in enumerate(counts) if count == max(counts)])       # among equally full islands the sea chooses
    lost, saved = [], []
    for player in alive:
        if player["island"] != sunk:
            continue
        if player["belts"] > 0:
            player["belts"] -= 1                          # the lifebelt carries them to another island
            player["island"] = _rng.choice([island for island in range(game["islands"]) if island != sunk])
            saved.append(player["username"])
        else:
            player.update(alive=False, out=game["wave"])
            game["order"].append({"username": player["username"], "nickname": player["nickname"], "avatar": player["avatar"], "drifter": bool(player.get("drifter"))})
            lost.append(player["username"])
    game.update(phase="wave", sunk=sunk, counts=counts, lost=lost, saved=saved, ends_at=clock() + SHOW_SECONDS)
    _marks.update(dirty=True)
    _announce("wave")


def _after_wave(settings: dict, game: dict) -> None:
    alive = _alive(game)
    if len(alive) == 1:
        _finish(settings, game, alive)
    elif not alive:                                       # the last ones went under together: they share the island's fame
        last = [game["players"][username] for username in game["lost"]]
        game["order"] = [player for player in game["order"] if player["username"] not in set(game["lost"])]
        _finish(settings, game, last)
    else:
        _start_pick(settings, game)


def on_chat(event: dict) -> bool:
    """The join word, or the letter of an island. Returns True if the message was one of them. Needs an app context."""
    with _lock:
        settings = config()
        if not settings["enabled"]:
            return False
        game = _load()
        word = (event.get("message") or "").strip().lower().lstrip("!")
        if str(settings["join_word"]) in (word, plain(word)):
            if game["phase"] in ("idle", "lobby"):
                _join(settings, game, event)
            return True
        word = plain(word)
        if len(word) != 1 or word.upper() not in LETTERS:
            return False
        player = game["players"].get(event["username"])
        if game["phase"] == "pick" and player and player["alive"] and player["pick"] is None and LETTERS.index(word.upper()) < game["islands"]:
            player["pick"] = LETTERS.index(word.upper())
            _marks.update(dirty=True)
            emit("island_picks", {"picked": sum(1 for one in _alive(game) if one["pick"] is not None), "alive": len(_alive(game)), **_person(player)})
        return bool(player) or game["phase"] in ("pick", "wave")      # a letter from somebody who plays, or while islands are being picked, is no chat message


def _belt(game: dict, player: dict) -> bool:
    if player["belts"] >= BELTS_MOST:
        return False
    player["belts"] += 1
    _marks.update(dirty=True)
    return True


def on_like(event: dict) -> None:
    """A castaway's own likes earn them one lifebelt a game. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        player = game["players"].get(event["username"])
        if not settings["enabled"] or not player or not player["alive"] or player["earned"] or game["phase"] in ("idle", "podium"):
            return
        player["likes"] += event["count"]
        _marks.update(dirty=True)
        if player["likes"] >= as_int(settings["belt_likes"], 40, 1):
            player["earned"] = True
            if _belt(game, player):
                _announce("belt", **_person(player), by="likes")


def on_support(_event: dict) -> None:
    """Follows and shares change nothing in this game."""


def _has_use(game: dict, gift: dict) -> bool:
    """Whether a gift that was kept can be a lifebelt now. It does not open the line-up when the streamer has just ended the game."""
    player = game["players"].get(gift["username"])
    if player is None:
        return (game["phase"] == "lobby" or game["phase"] == "idle" and not game["stopped"]) and len(game["players"]) < PLAYERS_MOST
    return game["phase"] != "podium" and player["alive"] and player["belts"] < BELTS_MOST


def on_gift(event: dict) -> None:
    """A gift is a lifebelt; a big gift brings a viewer who is out back in, once a game and not in the final. One that
    can do neither right now is kept for the next chance. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        if not settings["enabled"]:
            return
        player = game["players"].get(event["username"])
        if player is None and game["phase"] in ("idle", "lobby"):
            player = _join(settings, game, event)         # a gift is a way to join, and the lifebelt comes with it
        if player and player["alive"] and game["phase"] != "podium" and _belt(game, player):
            _announce("belt", **_person(player), by="gift", gift=event["gift"], count=event["count"])
        elif (player and not player["alive"] and event["diamonds_total"] >= as_int(settings["comeback_coins"], 100, 1) and not player["back"] and len(_alive(game)) > 2
              and game["phase"] in ("pick", "wave")):
            player.update(alive=True, back=True, island=None, pick=None)
            game["order"] = [one for one in game["order"] if one["username"] != player["username"]]
            _marks.update(dirty=True)
            _announce("back", **_person(player), gift=event["gift"], count=event["count"])
        else:
            arcade.keep("island", game, event, clock())
            _save()


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        if not settings["enabled"]:
            return
        game["at"] = now
        gift = arcade.kept(game, now, lambda one: _has_use(game, one))
        if gift:
            on_gift(gift)
        phase = game["phase"]
        if phase == "lobby" and now >= game["ends_at"]:
            _begin(settings, game)
        elif phase == "pick":
            viewers = [player for player in _alive(game) if not player.get("drifter")]
            opened = game["ends_at"] - as_int(settings["pick_seconds"], 14, 5)
            if now >= game["ends_at"] or (viewers and all(player["pick"] is not None for player in viewers) and now >= opened + 3):
                _wave(settings, game)                     # the time is up, or every viewer has picked and three seconds have passed
        elif phase == "wave" and now >= game["ends_at"]:
            _after_wave(settings, game)
        elif phase == "podium" and now >= game["ends_at"]:
            game["game"] += 1
            game.update(phase="idle", players={}, wave=0, order=[], sunk=None, lost=[], saved=[], counts=[])
            _save()
            _announce("idle")
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()


def _go_on() -> None:
    """The game goes on where it was paused (see arcade.go_on). After a long time whoever was playing is not here any
    more, and the game waits for new castaways. Needs an app context."""
    with _lock:
        game = _load()
        gap = arcade.go_on(game, clock(), TIMES) if config()["enabled"] else 0
        if gap >= arcade.GONE_SECONDS and game["phase"] != "idle":
            game.update(phase="idle", players={}, wave=0, order=[], sunk=None, lost=[], saved=[], counts=[])
            _save()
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
            logger.exception("Last Island watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-island", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def start(_data: dict) -> str | None:
    """Open the line-up, or end it and begin at once."""
    settings, game = config(), _load()
    if not settings["enabled"]:
        return "Switch the game on first."
    if game["phase"] == "idle":
        game.update(phase="lobby", stopped=False, players={}, wave=0, order=[], ends_at=clock() + as_int(settings["lobby_seconds"], 40, 5))
        _announce("lobby")
    elif game["phase"] == "lobby":
        _begin(settings, game)
    else:
        return "A game is running already."
    return None


def wave(_data: dict) -> str | None:
    """The streamer sends the wave now: whoever has not picked yet is too late."""
    game = _load()
    if game["phase"] != "pick":
        return "No wave is waiting."
    _wave(config(), game)
    return None


def rescue(_data: dict) -> str | None:
    """A lifebelt from the streamer for the viewer who went under last: they are back in."""
    game = _load()
    out = [player for player in game["order"] if not player.get("drifter")]
    if game["phase"] not in ("pick", "wave") or not out:
        return "Nobody to rescue right now."
    player = game["players"][out[-1]["username"]]
    player.update(alive=True, island=None, pick=None)
    game["order"] = [one for one in game["order"] if one["username"] != player["username"]]
    _marks.update(dirty=True)
    _announce("back", **_person(player), by="streamer")
    return None


def stop(_data: dict) -> str | None:
    """End the game without a winner."""
    game = _load()
    if game["phase"] == "idle":
        return "No game is running."
    game.update(phase="idle", stopped=True, players={}, wave=0, order=[], sunk=None, lost=[], saved=[], counts=[])
    _save()
    _announce("stopped")
    return None


def reset(_data: dict) -> str | None:
    """A new season: game one and no champions."""
    global _game
    _game = {**_fresh(), "stopped": True, **arcade.owed(_load())}
    _save()
    _announce("reset")
    return None


_ACTIONS = {"start": start, "wave": wave, "rescue": rescue, "stop": stop, "reset": reset}
_LIMITS = {"lobby_seconds": (5, 600), "pick_seconds": (5, 120), "reward": (0, 10000000), "belt_likes": (1, 100000), "comeback_coins": (1, 1000000), "drifters": (0, 8)}


@app.route("/api/island")
def api_island():
    return ok(state=public(), config=config())


@app.route("/api/island/config", methods=["POST"])
def api_island_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    if "join_word" in data:
        changes["join_word"] = arcade.word(data["join_word"], DEFAULTS["join_word"])
    with _lock:
        cfg_update("island", changes, DEFAULTS)
        stopped = arcade.only("island", changes)
        _go_on()
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/island/<action>", methods=["POST"])
def api_island_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("island", "Last Island", DEFAULTS, lambda: _announce("config"), _go_on)
