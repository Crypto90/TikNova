"""Comet Run, the third full-page game: short races on a track that is new every time.

A viewer types the join word and a comet with their name lines up. When the
line-up time is over, the race starts. A comet that nobody helps needs the
time the streamer set for the track; likes are its boost, a small gift is a
shield, and a big gift lays a trap in front of the leader. The first three
earn coins, the winner goes on the list of champions, and the next race lines
up. Whoever did something in a race stays lined up for the next one; whoever
only watched types the word again. A gift that comes too late for a race is a
shield for the next one.

However many likes arrive, a comet has one top speed; a trapped comet is safe
for a while; the comets at the back are pulled along. So a race stays a race
with three viewers or three thousand. Where few viewers play, computer comets
fill the grid. They win no coins.

The server decides everything; the page (templates/overlays/comet.html) only
shows it. The game lives in memory and is written to the settings every few
seconds, so a restart of the app or of OBS loses nothing.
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
    "seconds": 120,                 # about how long a comet needs for the track when nobody boosts it
    "lobby_seconds": 45,            # the time to line up before a race
    "reward": 100,                  # coins for the winner; the second gets half of it, the third a quarter
    "boost_likes": 4,               # likes that keep a comet boosting for one second
    "trap_coins": 20,               # a gift worth at least this lays a trap for the leader; a smaller one is a shield
    "max_racers": 20,               # viewers in one race; whoever comes later races next time
    "rivals": 4,                    # computer comets fill the grid up to this many comets; 0 = none
    "join_word": "join",
    "host": "",                     # the streamer's own comet races under this name; empty = the streamer does not race
}
PALETTE = 12                        # colours the page has for comets
LANES = 5
BOOST = 0.7                         # a boosting comet is this much faster
FUEL_MOST = 3.0                     # seconds of boost a comet can store: more likes than that are not more speed
TURBO = 0.45                        # a boost pad, a follow or a fresh shield: this much faster on top
PAD_SECONDS = 1.6
GIFT_TURBO_SECONDS = 1.5
STUN_SECONDS = 2.6                  # how long a trapped comet tumbles
SAFE_SECONDS = 7.0                  # after that no trap can stop it for this long
SHIELD_LEAST, SHIELD_MOST = 8, 20   # a shield lasts 8 seconds plus one per coin, at most 20
HEAD_START_SECONDS = 10             # a gift before the start: the comet starts with a shield, and a second gift makes it last twice as long
DRAFT, DRAFT_REACH = 0.12, 0.25     # the comets at the back are pulled along: up to this much faster, a quarter of the track behind
COUNTDOWN = 4.0                     # three, two, one, go
FINISH_SECONDS = 8                  # the race closes this long after the winner crossed the line
PAUSE_SECONDS = 14                  # the podium
TRAP_AHEAD = 0.035                  # a trap lies this far in front of the leader
TRAPS_MOST = 3
MOVE_SECONDS = 0.5                  # the pages hear where the comets are this often
SUPPORT = {"follow": 3.0, "share": 2.0, "subscribe": 6.0}      # seconds of tailwind
RIVALS = ("Vega", "Orion", "Lyra", "Altair", "Rigel", "Sirius", "Castor", "Mira", "Deneb", "Atlas", "Nyx", "Kepler")
HOST = "@host"                      # no viewer can have a name with an @ in it
CHAMPIONS_KEPT = 30

# What the game has planned: it waits while the game is paused.
TIMES = ("lobby_until", "starts_at", "won_at", "pause_until", *("racers.*." + name for name in ("turbo_until", "shield_until", "stun_until", "safe_until", "pace_until")))
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_events: list[dict] = []            # what happened on the track since the pages were last told
_marks = {"dirty": False, "saved": 0.0, "ticked": 0.0, "moved": 0.0}


def _track() -> dict:
    """A new track. The page draws its bends from the seed; the boost pads lie where the server says."""
    spots = _rng.choice(((0.3, 0.68), (0.22, 0.5, 0.78), (0.18, 0.44, 0.7)))
    return {"seed": _rng.randrange(1, 2 ** 31), "pads": [round(spot + _rng.uniform(-0.05, 0.05), 3) for spot in spots]}


def _fresh() -> dict:
    return {"race": 1, "phase": "lobby", **_track(), "lobby_until": 0.0, "starts_at": 0.0, "won_at": 0.0, "pause_until": 0.0,
            "racers": {}, "waiting": {}, "traps": [], "order": [], "trap_id": 0, "last": None, "champions": {}}


def config() -> dict:
    return arcade.config("comet", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("comet_game", _fresh())
    return _game


def _save() -> None:
    cfg_set("comet_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _events.clear()
        _marks.update(dirty=False, saved=0.0, ticked=0.0, moved=0.0)


def _comet(game: dict, username: str, nickname: str, avatar: str = "", **flags) -> dict:
    """A comet on the grid. Its colour and its lane come from its place in the line."""
    place = len(game["racers"])
    racer = {"username": username, "nickname": nickname, "avatar": avatar, "colour": place % PALETTE, "lane": place % LANES, "p": 0.0, "fuel": 0.0,
             "turbo_until": 0.0, "shield_until": 0.0, "stun_until": 0.0, "safe_until": 0.0, "pace": 1.0, "pace_until": 0.0, "done": None,
             "active": False, "head_start": False, "bot": False, "host": False, **flags}
    game["racers"][username] = racer
    return racer


def _person(racer: dict) -> dict:
    drawn = racer.get("bot") or racer.get("host")          # a computer comet and the streamer's own have no profile picture
    return {"username": racer["username"], "nickname": racer["nickname"], "avatar_url": "" if drawn else avatar_for(racer["username"], racer.get("avatar") or None),
            "colour": racer.get("colour", 0), "bot": bool(racer.get("bot")), "host": bool(racer.get("host"))}


def _ranking(game: dict) -> list[dict]:
    """Who is in front: the comets that crossed the line in their order, then the others by how far they are."""
    crossed = {username: place for place, username in enumerate(game["order"])}
    return sorted(game["racers"].values(), key=lambda racer: (crossed.get(racer["username"], len(crossed)), -racer["p"]))


def _front(game: dict) -> float:
    return max((racer["p"] for racer in game["racers"].values()), default=0.0)


def _speed(racer: dict, front: float, now: float) -> float:
    """How many times its plain speed a comet has right now."""
    if racer["done"] is not None or now < racer["stun_until"]:
        return 0.0
    pulled = DRAFT * min(1.0, max(0.0, front - racer["p"]) / DRAFT_REACH)
    return racer["pace"] * (1 + (BOOST if racer["fuel"] > 0 else 0)) + (TURBO if now < racer["turbo_until"] else 0) + pulled


def public() -> dict:
    """The game as its page and the dashboard see it. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        phase, front = game["phase"], _front(game)
        racers = [dict(_person(racer), lane=racer["lane"], p=round(racer["p"], 4), speed=round(_speed(racer, front, now), 3) if phase == "race" and now >= game["starts_at"] else 0,
                       place=place + 1, done=racer["done"], shield=round(max(0.0, racer["shield_until"] - now), 1), stun=round(max(0.0, racer["stun_until"] - now), 1),
                       ready=bool(racer["head_start"])) for place, racer in enumerate(_ranking(game))]
        best = sorted(game["champions"].values(), key=lambda entry: entry["wins"], reverse=True)[:5]
        return {
            "enabled": bool(settings["enabled"]), "race": game["race"], "phase": phase, "seed": game["seed"], "pads": list(game["pads"]),
            "seconds": as_int(settings["seconds"], 120, 20), "racers": racers, "waiting": len(game["waiting"]),
            "traps": [{"id": trap["id"], "at": trap["at"]} for trap in game["traps"]],
            "lobby_left": round(max(0.0, game["lobby_until"] - now), 1) if phase == "lobby" and game["lobby_until"] else None,
            "starts_in": round(max(0.0, game["starts_at"] - now), 2) if phase == "race" else 0,
            "elapsed": round(max(0.0, now - game["starts_at"]), 1) if phase == "race" else 0,
            "closing": round(max(0.0, game["won_at"] + FINISH_SECONDS - now), 1) if phase == "race" and game["won_at"] else None,
            "pause_left": round(max(0.0, game["pause_until"] - now), 1) if phase == "results" else 0,
            "reward": as_int(settings["reward"], 0, 0), "join_word": str(settings["join_word"]), "host": str(settings["host"]), "last": game["last"],
            "champions": [{"nickname": entry["nickname"], "avatar_url": "" if entry.get("host") else avatar_for(entry["username"], entry.get("avatar") or None), "wins": entry["wins"]} for entry in best],
            "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": clock(),
        }


def _flush(game: dict, now: float, force: bool = False) -> None:
    """Tell the pages where the comets are and what happened on the track since the last time."""
    if not force and not _events and now - _marks["moved"] < MOVE_SECONDS:
        return
    _marks["moved"] = now
    front, told, boosted = _front(game), [], set()
    for event in _events:
        if event["kind"] == "boost":                      # one spark for a comet, however many likes arrived
            if event["username"] in boosted:
                continue
            boosted.add(event["username"])
        told.append(event)
    emit("comet_moves", {"t": now, "at": {racer["username"]: [round(racer["p"], 4), round(_speed(racer, front, now), 3)] for racer in game["racers"].values()}, "events": told[:60]})
    _events.clear()


def _announce(event: str, **extra) -> None:
    game = _load()
    if _events and game["phase"] == "race":
        _flush(game, clock(), force=True)                 # what happened before stays before
    emit("comet_updated", {"state": public(), "event": event, **extra})


# ── What viewers do ──────────────────────────────────────────────────────────

def _limit(settings: dict) -> int:
    return as_int(settings["max_racers"], 20, 2, 40)


def _here(settings: dict, game: dict, racer: dict) -> None:
    """The viewer of a comet did something. If only a gift had kept their place in the line-up (see _go_on), its time runs from now."""
    racer["active"] = True
    if game["phase"] == "lobby" and not game["lobby_until"]:
        game["lobby_until"] = clock() + as_int(settings["lobby_seconds"], 45, 5)
        _announce("join", by=racer["nickname"], colour=racer["colour"])


def _sign_up(settings: dict, game: dict, event: dict) -> dict | None:
    """A viewer wants to race: onto the grid while a race lines up and there is room, otherwise into the next race.
    Returns their comet if they are on the grid."""
    username, now = event["username"], clock()
    nickname, avatar = event.get("nickname") or username, event.get("avatar_remote") or ""
    racer = game["racers"].get(username)
    if racer:
        racer.update(nickname=nickname, avatar=avatar or racer["avatar"])
        _here(settings, game, racer)                      # asking again keeps the place for the next race
        return racer
    if username in game["waiting"]:
        return None
    _marks.update(dirty=True)
    if game["phase"] == "lobby" and len(game["racers"]) < _limit(settings):
        racer = _comet(game, username, nickname, avatar, active=True)
        if not game["lobby_until"]:
            game["lobby_until"] = now + as_int(settings["lobby_seconds"], 45, 5)      # the line-up time runs from the first comet
        _announce("join", by=nickname, colour=racer["colour"])
        return racer
    game["waiting"][username] = {"username": username, "nickname": nickname, "avatar": avatar, "head_start": False}
    _announce("queued", by=nickname)
    return None


def on_chat(event: dict) -> bool:
    """The join word typed in chat. Returns True if the message was that word, so it is not read aloud or answered.
    Needs an app context."""
    with _lock:
        settings = config()
        word = (event.get("message") or "").strip().lower().lstrip("!")
        if not settings["enabled"] or str(settings["join_word"]) not in (word, plain(word)):
            return False
        _sign_up(settings, _load(), event)
        return True


def on_like(event: dict) -> None:
    """Likes are boost for the viewer's own comet. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        racer = game["racers"].get(event["username"])
        if not settings["enabled"] or not racer or racer["done"] is not None:
            return
        _here(settings, game, racer)
        _marks.update(dirty=True)
        if game["phase"] != "race":
            return
        racer["fuel"] = min(FUEL_MOST, racer["fuel"] + event["count"] / as_int(settings["boost_likes"], 4, 1))
        _events.append({"kind": "boost", "username": racer["username"]})


def _lay_trap(game: dict, event: dict, gift: dict) -> bool:
    """A trap in front of the comet that leads, the sender's own comet aside. False if there is nobody left to trap."""
    rivals = [racer for racer in game["racers"].values() if racer["done"] is None and racer["username"] != event["username"]]
    if not rivals:
        return False
    leader = max(rivals, key=lambda racer: racer["p"])
    game["trap_id"] += 1
    trap = {"id": game["trap_id"], "at": round(min(0.992, leader["p"] + TRAP_AHEAD), 4), "by": event["username"], "by_name": event.get("nickname") or event["username"]}
    game["traps"].append(trap)
    gone = [old["id"] for old in game["traps"][:-TRAPS_MOST]]
    del game["traps"][:-TRAPS_MOST]
    _events.append({"kind": "trap", "id": trap["id"], "at": trap["at"], "gone": gone, "username": event["username"], "nickname": trap["by_name"],
                    "avatar_url": avatar_for(event["username"], event.get("avatar_remote") or None), "target": leader["nickname"], **gift})
    return True


def _head_start(place: dict, event: dict, gift: dict) -> None:
    """A gift that is too early or too late for a race: this comet starts the next one with a shield."""
    place["head_start"] = int(place["head_start"]) + 1
    _announce("ready", by=event.get("nickname") or event["username"], **gift)


def on_gift(event: dict) -> None:
    """A small gift is a shield for the sender's comet, a big one lays a trap for the leader as well.
    A gift from somebody who does not race signs them up. Needs an app context."""
    with _lock:
        settings, game, now = config(), _load(), clock()
        if not settings["enabled"]:
            return
        username, coins = event["username"], event["diamonds_total"]
        racer = game["racers"].get(username) or _sign_up(settings, game, event)
        gift = {"gift": event["gift"], "gift_image": event.get("gift_image") or "", "count": event["count"], "coins": coins}
        _marks.update(dirty=True)
        if racer:
            _here(settings, game, racer)
        if game["phase"] != "race":
            _head_start(racer or game["waiting"][username], event, gift)
            if game["phase"] == "results":
                arcade.thank("comet", event)
            _save()
            return
        big = coins >= as_int(settings["trap_coins"], 20, 1) and _lay_trap(game, event, gift)
        if racer and racer["done"] is None:
            seconds = min(SHIELD_MOST, SHIELD_LEAST + coins)
            racer["shield_until"] = max(racer["shield_until"], now + seconds)
            racer["turbo_until"] = max(racer["turbo_until"], now + GIFT_TURBO_SECONDS)
            _events.append(dict(_person(racer), kind="shield", seconds=seconds, quiet=big, **gift))
        else:
            _head_start(racer or game["waiting"][username], event, gift)      # through the finish already, or not in this race: next time


def on_support(event: dict) -> None:
    """A follow, a share or a subscription is a tailwind for the viewer's comet. Needs an app context."""
    with _lock:
        settings, game, now = config(), _load(), clock()
        racer = game["racers"].get(event["username"])
        if not settings["enabled"] or not racer or racer["done"] is not None:
            return
        _here(settings, game, racer)
        _marks.update(dirty=True)
        if game["phase"] != "race":
            return
        racer["turbo_until"] = max(racer["turbo_until"], now) + SUPPORT[event["type"]]
        _events.append(dict(_person(racer), kind="turbo", type=event["type"]))


# ── The race ─────────────────────────────────────────────────────────────────

def _start(settings: dict, game: dict, now: float) -> None:
    """The grid is closed: the streamer's comet and the computer comets take the free places, and the lights count down."""
    racers = game["racers"]
    host = str(settings["host"]).strip()
    if host and HOST not in racers:
        _comet(game, HOST, host, host=True, active=True)
    names = [name for name in RIVALS]
    _rng.shuffle(names)
    while len(racers) < as_int(settings["rivals"], 4, 0, len(RIVALS)) and names:
        name = names.pop()
        _comet(game, "@" + name.lower(), name, bot=True, skill=round(_rng.uniform(0.08, 0.2), 3))     # how often it boosts
    game.update(phase="race", starts_at=now + COUNTDOWN, won_at=0.0, lobby_until=0.0, order=[], traps=[])
    for racer in racers.values():
        racer.update(p=0.0, fuel=0.0, done=None, turbo_until=0.0, stun_until=0.0, safe_until=0.0)
        racer["shield_until"] = game["starts_at"] + min(SHIELD_MOST, HEAD_START_SECONDS * int(racer["head_start"])) if racer["head_start"] else 0.0
        racer["head_start"] = False
    _marks.update(ticked=now)
    _save()
    _announce("start")
    logger.info("Comet Run race %s starts with %s comets", game["race"], len(racers))


def _cross(game: dict, racer: dict, before: float, now: float) -> None:
    """What lies on the piece of track a comet just covered: boost pads and traps."""
    for pad in game["pads"]:
        if before < pad <= racer["p"]:
            racer["turbo_until"] = max(racer["turbo_until"], now + PAD_SECONDS)
            _events.append({"kind": "pad", "username": racer["username"]})
    for trap in list(game["traps"]):
        if not before < trap["at"] <= racer["p"] or trap["by"] == racer["username"]:
            continue                                      # nobody falls into their own trap
        if now < racer["shield_until"]:
            racer["shield_until"] = 0.0                   # the shield takes it and breaks
            game["traps"].remove(trap)
            _events.append(dict(_person(racer), kind="blocked", trap=trap["id"]))
        elif now >= racer["safe_until"]:
            racer.update(p=trap["at"], fuel=0.0, turbo_until=0.0, stun_until=now + STUN_SECONDS, safe_until=now + STUN_SECONDS + SAFE_SECONDS)
            game["traps"].remove(trap)
            _events.append(dict(_person(racer), kind="trapped", trap=trap["id"], by=trap["by_name"], seconds=STUN_SECONDS))
            return                                        # it stops here


def _run(settings: dict, game: dict, now: float, passed: float) -> None:
    """A moment of the race passes for every comet."""
    plain, front = 1.0 / as_int(settings["seconds"], 120, 20), _front(game)
    for racer in game["racers"].values():
        if racer["done"] is not None:
            continue
        if racer["bot"] and racer["fuel"] <= 0 and _rng.random() < racer.get("skill", 0.1) * passed:
            racer["fuel"] = _rng.uniform(1.2, FUEL_MOST)  # a computer comet boosts now and then, like a viewer who taps along
        if now >= racer["pace_until"]:
            racer.update(pace=_rng.uniform(0.94, 1.06), pace_until=now + _rng.uniform(3, 6))      # no two comets fly quite alike
        before = racer["p"]
        racer["p"] = min(1.0, before + plain * _speed(racer, front, now) * passed)
        racer["fuel"] = max(0.0, racer["fuel"] - passed)
        if racer["p"] > before:
            _cross(game, racer, before, now)
        if racer["p"] >= 1.0:
            racer["done"] = round(now - game["starts_at"], 2)
            game["order"].append(racer["username"])
            game["won_at"] = game["won_at"] or now
            _events.append(dict(_person(racer), kind="finish", place=len(game["order"]), time=racer["done"]))
    _marks.update(dirty=True)


def _finish(settings: dict, game: dict, now: float) -> None:
    """The race is over: the first three earn coins and the winner goes on the list of champions."""
    ranking, reward, results = _ranking(game), as_int(settings["reward"], 0, 0), []
    for place, racer in enumerate(ranking):
        coins = 0
        if place < 3 and reward and not racer["bot"] and not racer["host"]:
            coins = max(1, reward >> place)               # the prize, half of it, a quarter of it
            economy.earn(racer["username"], coins, "Comet Run", racer["nickname"], racer["avatar"] or None)
        if place < 5:
            results.append(dict(_person(racer), place=place + 1, time=racer["done"], coins=coins))
    db.session.commit()
    winner = ranking[0] if ranking else None
    if winner and not winner["bot"]:
        entry = game["champions"].setdefault(winner["username"], {"username": winner["username"], "wins": 0})
        entry.update(nickname=winner["nickname"], avatar=winner["avatar"], host=winner["host"], wins=entry["wins"] + 1)
        if len(game["champions"]) > CHAMPIONS_KEPT:
            keep = sorted(game["champions"].values(), key=lambda one: one["wins"], reverse=True)[:CHAMPIONS_KEPT]
            game["champions"] = {one["username"]: one for one in keep}
    game["last"] = {"race": game["race"], "comets": len(ranking), "viewers": sum(1 for racer in ranking if not racer["bot"] and not racer["host"]), "results": results}
    game.update(phase="results", pause_until=now + PAUSE_SECONDS, traps=[])
    _save()
    _announce("finished")
    if winner:
        logger.info("Comet Run race %s won by %s", game["race"], winner["nickname"])


def _line_up(settings: dict, game: dict, now: float) -> None:
    """The next race lines up on a new track: first whoever waited, then whoever did something in the last race."""
    stayed = [racer for racer in game["racers"].values() if racer["active"] and not racer["bot"] and not racer["host"]]
    queue = list(game["waiting"].values()) + [{"username": racer["username"], "nickname": racer["nickname"], "avatar": racer["avatar"], "head_start": racer["head_start"]} for racer in stayed]
    limit = _limit(settings)
    game.update(race=game["race"] + 1, phase="lobby", **_track(), starts_at=0.0, won_at=0.0, pause_until=0.0, lobby_until=0.0, traps=[], order=[], racers={})
    game["waiting"] = {person["username"]: person for person in queue[limit:]}
    for person in queue[:limit]:
        _comet(game, person["username"], person["nickname"], person["avatar"], head_start=person.get("head_start") or False, active=person["username"] not in {racer["username"] for racer in stayed})
    if game["racers"]:
        game["lobby_until"] = now + as_int(settings["lobby_seconds"], 45, 5)
    _save()
    _announce("lobby")


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        passed = min(0.5, max(0.0, now - _marks["ticked"])) if _marks["ticked"] else 0.25     # after a pause of the app the race goes on, it does not jump
        _marks["ticked"] = now
        if not settings["enabled"]:
            return
        phase, game["at"] = game["phase"], now
        if phase == "results":
            if now >= game["pause_until"]:
                _line_up(settings, game, now)
            return
        if phase == "lobby":
            if game["racers"] and game["lobby_until"] and now >= game["lobby_until"]:
                _start(settings, game, now)
        elif now >= game["starts_at"]:
            _run(settings, game, now, passed)
            flying = any(racer["done"] is None for racer in game["racers"].values())
            limit = game["starts_at"] + as_int(settings["seconds"], 120, 20) * 1.5 + 15
            if not flying or (game["won_at"] and now >= game["won_at"] + FINISH_SECONDS) or now >= limit:
                _flush(game, now, force=True)
                _finish(settings, game, now)
                return
            _flush(game, now)
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()


def _go_on() -> None:
    """The game goes on where it was paused (see arcade.go_on). After a long time whoever was racing is not here any
    more: then a new race lines up, and only whoever sent a gift for it keeps a place. Needs an app context."""
    with _lock:
        game = _load()
        gap = arcade.go_on(game, clock(), TIMES) if config()["enabled"] else 0
        if not gap:
            return
        if gap >= arcade.GONE_SECONDS:
            paid, limit = [person for person in (*game["racers"].values(), *game["waiting"].values()) if person["head_start"]], _limit(config())
            game.update(race=game["race"] + (game["phase"] == "results"), phase="lobby", **_track(), lobby_until=0.0, starts_at=0.0, won_at=0.0, pause_until=0.0, traps=[], order=[], racers={}, waiting={})
            for person in paid[:limit]:
                _comet(game, person["username"], person["nickname"], person["avatar"], head_start=person["head_start"])
            game["waiting"] = {person["username"]: {key: person[key] for key in ("username", "nickname", "avatar", "head_start")} for person in paid[limit:]}
            _save()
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
            logger.exception("Comet Run watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-comet", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def start() -> str | None:
    settings, game = config(), _load()
    if game["phase"] == "race":
        return "A race is running already."
    if game["phase"] == "results":
        return "The next race lines up in a moment."
    if not game["racers"] and not str(settings["host"]).strip():
        return "No comet is lined up yet. Viewers type the join word first."
    _start(settings, game, clock())
    return None


def finish() -> str | None:
    game = _load()
    if game["phase"] != "race":
        return "No race is running."
    _finish(config(), game, clock())
    return None


def boost() -> str | None:
    """The streamer's own comet boosts."""
    game = _load()
    racer = game["racers"].get(HOST)
    if game["phase"] != "race" or not racer or racer["done"] is not None:
        return "Your comet is not in a race right now. Give it a name in the Arcade tab and it lines up for the next race."
    racer["fuel"] = min(FUEL_MOST, racer["fuel"] + 1.5)
    _events.append({"kind": "boost", "username": HOST})
    return None


def reset() -> str | None:
    """A new season: an empty grid and no champions."""
    global _game
    before = _load()
    paid = [person for person in (*before["racers"].values(), *before["waiting"].values()) if person["head_start"]]
    _game = _fresh()
    for person in paid[:_limit(config())]:                # whoever sent a gift for the next race keeps the shield it promised
        _comet(_game, person["username"], person["nickname"], person["avatar"], head_start=person["head_start"])
    _events.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"start": start, "finish": finish, "boost": boost, "reset": reset}
_LIMITS = {"seconds": (20, 900), "lobby_seconds": (5, 600), "reward": (0, 10000000), "boost_likes": (1, 100), "trap_coins": (1, 100000),
           "max_racers": (2, 40), "rivals": (0, len(RIVALS))}


@app.route("/api/comet")
def api_comet():
    return ok(state=public(), config=config())


@app.route("/api/comet/config", methods=["POST"])
def api_comet_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    if "join_word" in data:
        changes["join_word"] = arcade.word(data["join_word"], DEFAULTS["join_word"])
    if "host" in data:
        changes["host"] = " ".join(str(data["host"]).replace("@", "").split())[:24]
    with _lock:
        cfg_update("comet", changes, DEFAULTS)
        stopped = arcade.only("comet", changes)
        _go_on()
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/comet/<action>", methods=["POST"])
def api_comet_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action]()
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("comet", "Comet Run", DEFAULTS, lambda: _announce("config"), _go_on)
