"""Moon Pond: viewers fish in a pond at night and collect thirty creatures, from common to legendary.

A viewer types a word and their line is in the water. A while later something bites: mostly a common creature,
now and then an uncommon or a rare one, seldom an epic one, and once in a long while the Moon Whale. Every catch
is worth a few coins by its rarity and goes into the viewer's album, which stays from stream to stream; whoever
has all thirty is a master of the pond and gets a reward. A viewer who types "album" sees theirs on the stream.

The weather changes every few minutes, and each weather brings other creatures to the surface, so an album
cannot be filled in one evening. Likes fill a meter that calls a feeding frenzy: everything bites three times as
fast for half a minute. A gift is golden bait: its sender's next catch is at least a rare one, with a big gift at
least an epic one. The streamer can change the weather or call a frenzy.

The server decides what bites; the page (templates/overlays/pond.html) shows the pond, the floats and the
catches, and draws the creatures (each is a shape with its colours, see CREATURES). The game reads the time from
``clock`` so a test can move it.
"""
import random
import threading
import time
from collections import deque

from . import arcade, economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .state import avatar_for

DEFAULTS = {
    **arcade.SWITCHES,
    "cast_word": "cast",            # what a viewer types to fish
    "unit": 1,                      # coins a common catch is worth; rarer ones are multiples of it
    "album_reward": 500,            # coins for a full album, once
    "epic_coins": 100,              # a gift worth at least this is bait for an epic catch
}
RARITIES = ("common", "uncommon", "rare", "epic", "legendary")
ODDS = {"common": 600, "uncommon": 270, "rare": 100, "epic": 27, "legendary": 3}      # out of a thousand bites
WORTH = {"common": 1, "uncommon": 3, "rare": 10, "epic": 40, "legendary": 250}        # in units
# The thirty creatures: key, name, rarity, how the page draws it (a shape, body and fin colour, a pattern), and the weather it likes.
CREATURES = (
    ("minnow", "Pebble Minnow", "common", "fish", "#94a3b8", "#cbd5e1", "", "clear"), ("carp", "Reed Carp", "common", "fish", "#a3a380", "#d6ce93", "scales", "rain"),
    ("loach", "Mud Loach", "common", "eel", "#8d6e63", "#bcaaa4", "dots", "fog"), ("perch", "Pond Perch", "common", "fish", "#7cb342", "#ff7043", "stripes", "clear"),
    ("guppy", "Dusk Guppy", "common", "fish", "#7e57c2", "#f48fb1", "", "fog"), ("tadpole", "Lily Tadpole", "common", "round", "#558b2f", "#9ccc65", "", "rain"),
    ("dace", "Silver Dace", "common", "fish", "#cfd8dc", "#90a4ae", "", "clear"), ("snail", "Moss Snail", "common", "snail", "#6d8f4e", "#c5a880", "", "rain"),
    ("strider", "Water Strider", "common", "strider", "#455a64", "#90a4ae", "", "clear"), ("newt", "Night Newt", "common", "newt", "#37474f", "#ff8a65", "dots", "fog"),
    ("stickleback", "Brook Stickleback", "common", "fish", "#4db6ac", "#b2dfdb", "stripes", "rain"), ("shrimp", "Glass Shrimp", "common", "shrimp", "#b3e5fc", "#e1f5fe", "", "fog"),
    ("bass", "Lantern Bass", "uncommon", "fish", "#f9a825", "#fff176", "glow", "fog"), ("koi", "Moon Koi", "uncommon", "fish", "#fafafa", "#ef5350", "dots", "clear"),
    ("pike", "Striped Pike", "uncommon", "eel", "#689f38", "#dce775", "stripes", "rain"), ("crayfish", "Blue Crayfish", "uncommon", "crab", "#1e88e5", "#90caf9", "", "rain"),
    ("tetra", "Glow Tetra", "uncommon", "fish", "#00e5ff", "#f50057", "glow", "aurora"), ("eel", "Willow Eel", "uncommon", "eel", "#827717", "#c0ca33", "", "fog"),
    ("catfish", "Amber Catfish", "uncommon", "fish", "#ff8f00", "#ffe082", "whiskers", "rain"), ("trout", "Frost Trout", "uncommon", "fish", "#81d4fa", "#e1f5fe", "dots", "clear"),
    ("comet", "Comet Koi", "rare", "fish", "#ff7043", "#ffd54f", "glow", "aurora"), ("turtle", "Star Turtle", "rare", "turtle", "#2e7d32", "#fdd835", "dots", "clear"),
    ("betta", "Crystal Betta", "rare", "fish", "#e040fb", "#84ffff", "scales", "aurora"), ("sturgeon", "Midnight Sturgeon", "rare", "eel", "#1a237e", "#7986cb", "scales", "fog"),
    ("frog", "Opal Frog", "rare", "frog", "#80cbc4", "#f8bbd0", "dots", "rain"), ("ghost", "Ghost Carp", "rare", "fish", "#eceff1", "#b0bec5", "glow", "fog"),
    ("axolotl", "Aurora Axolotl", "epic", "axolotl", "#f48fb1", "#80deea", "glow", "aurora"), ("ray", "Nebula Ray", "epic", "ray", "#5e35b1", "#ea80fc", "dots", "aurora"),
    ("crab", "Sunken Crown Crab", "epic", "crab", "#d84315", "#ffd600", "crown", "rain"),
    ("whale", "The Moon Whale", "legendary", "whale", "#e8eaf6", "#b388ff", "glow", "aurora"),
)
KEYS = [creature[0] for creature in CREATURES]
BY_RARITY = {rarity: [creature for creature in CREATURES if creature[2] == rarity] for rarity in RARITIES}
WEATHERS = ("clear", "rain", "fog", "aurora")
WEATHER_SECONDS = 240               # the weather changes this often by itself
FAVOURED = 4                        # a creature bites this many times as often in the weather it likes
BITE_SECONDS = (7.0, 15.0)          # a bite comes after a time between these two
FRENZY_SECONDS, FRENZY_SPEED = 30, 3
LINES_MOST, ALBUMS_MOST = 300, 2000
FIRST_COST = 40                     # likes that fill the meter before the chat's pace is known
METER_MINUTES = 1.2                 # the meter takes about this long of the chat's liking
SUPPORT = {"follow": 0.25, "share": 0.15, "subscribe": 1.0}      # share of the meter
RECENT_KEPT = 8

clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_albums: dict | None = None
_recent: deque = deque()            # (time, likes) of the last minute: the pace of this chat
_marks = {"dirty": False, "saved": 0.0, "priced": 0.0}


def _fresh() -> dict:
    return {"weather": "clear", "weather_at": 0.0, "lines": {}, "bait": {}, "meter": 0.0, "cost": FIRST_COST, "frenzy_until": 0.0, "catches": 0, "recent": [], "masters": []}


def config() -> dict:
    return arcade.config("pond", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("pond_game", _fresh())
    return _game


def albums() -> dict:
    """Every viewer's album: {username: {"nickname", "avatar", "got": {creature: how often}, "seen"}}."""
    global _albums
    if _albums is None:
        _albums = cfg_get("pond_albums", {})
    return _albums


def _save() -> None:
    cfg_set("pond_game", _load())
    cfg_set("pond_albums", albums())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game, _albums
    with _lock:
        _game = _albums = None
        _recent.clear()
        _marks.update(dirty=False, saved=0.0, priced=0.0)


def _person(player: dict) -> dict:
    return {"username": player["username"], "nickname": player["nickname"], "avatar_url": avatar_for(player["username"], player.get("avatar") or None)}


def public() -> dict:
    """The pond as its page and the dashboard see it. Needs an app context."""
    with _lock:
        settings, game, now = config(), _load(), clock()
        best = sorted(albums().values(), key=lambda album: (len(album["got"]), sum(album["got"].values())), reverse=True)[:5]
        return {
            "enabled": bool(settings["enabled"]), "weather": game["weather"], "weather_left": round(max(0.0, game["weather_at"] - now), 1) if game["weather_at"] else WEATHER_SECONDS,
            "frenzy_left": round(max(0.0, game["frenzy_until"] - now), 1), "meter": round(min(1.0, game["meter"]), 3),
            "lines": [dict(_person(line), bait=line.get("bait", "")) for line in list(game["lines"].values())[:40]], "fishing": len(game["lines"]),
            "catches": game["catches"], "recent": game["recent"][-RECENT_KEPT:], "species": len(CREATURES),
            "creatures": [{"key": key, "name": name, "rarity": rarity, "shape": shape, "body": tint, "fin": fin, "pattern": pattern, "likes": likes}
                          for key, name, rarity, shape, tint, fin, pattern, likes in CREATURES],
            "best": [dict(_person(album), species=len(album["got"]), catches=sum(album["got"].values())) for album in best if album["got"]], "collectors": len(albums()),
            "masters": game["masters"][-5:], "cast_word": str(settings["cast_word"]), "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _announce(event: str, **extra) -> None:
    emit("pond_updated", {"state": public(), "event": event, **extra})


# ── Fishing ──────────────────────────────────────────────────────────────────

def bites(weather: str, least: str = "common") -> tuple:
    """The creature that bites: its rarity drawn by the odds (never less than ``least``), and of that rarity one of those there
    are, the ones that like this weather more often."""
    rarities = RARITIES[RARITIES.index(least):]
    rarity = _rng.choices(rarities, [ODDS[one] for one in rarities])[0]
    there = BY_RARITY[rarity]
    return _rng.choices(there, [FAVOURED if creature[7] == weather else 1 for creature in there])[0]


def _album(player: dict) -> dict:
    book = albums()
    album = book.get(player["username"])
    if album is None:
        if len(book) >= ALBUMS_MOST:                      # the album that was not looked at for longest makes room
            del book[min(book, key=lambda username: book[username].get("seen", 0))]
        album = book[player["username"]] = {"username": player["username"], "got": {}}
    album.update(nickname=player["nickname"], avatar=player.get("avatar") or album.get("avatar", ""), seen=clock())
    return album


def _catch(settings: dict, game: dict, line: dict) -> dict:
    """Something bites on a line: it goes into the viewer's album and is paid by its rarity."""
    key, name, rarity = bites(game["weather"], {"rare": "rare", "epic": "epic"}.get(line.get("bait", ""), "common"))[:3]
    album = _album(line)
    new = key not in album["got"]
    album["got"][key] = album["got"].get(key, 0) + 1
    coins = WORTH[rarity] * as_int(settings["unit"], 1, 1)
    economy.earn(line["username"], coins, "Moon Pond", line["nickname"], line.get("avatar") or None)
    full = new and len(album["got"]) == len(CREATURES)
    if full:
        reward = as_int(settings["album_reward"], 500, 0)
        if reward:
            economy.earn(line["username"], reward, "Moon Pond", line["nickname"], line.get("avatar") or None)
        game["masters"] = (game["masters"] + [{"nickname": line["nickname"], "username": line["username"]}])[-20:]
    game["catches"] += 1
    caught = {**_person(line), "key": key, "name": name, "rarity": rarity, "coins": coins, "new": new, "species": len(album["got"]), "full": full, "bait": line.get("bait", "")}
    game["recent"] = (game["recent"] + [{"nickname": line["nickname"], "key": key, "name": name, "rarity": rarity, "new": new}])[-RECENT_KEPT:]
    return caught


def on_chat(event: dict) -> bool:
    """The word that casts a line, or "album". Returns True if the message was one of them. Needs an app context."""
    with _lock:
        settings = config()
        if not settings["enabled"]:
            return False
        word = (event.get("message") or "").strip().lower().lstrip("!")
        game, now, username = _load(), clock(), event["username"]
        if word == "album":
            album = albums().get(username)
            emit("pond_album", {"username": username, "nickname": event.get("nickname") or username, "avatar_url": avatar_for(username, event.get("avatar_remote") or None),
                                "got": dict(album["got"]) if album else {}})
            return True
        if word != str(settings["cast_word"]):
            return False
        if username not in game["lines"] and len(game["lines"]) < LINES_MOST:
            speed = FRENZY_SPEED if game["frenzy_until"] > now else 1
            bait = game["bait"].pop(username, "")
            game["lines"][username] = {"username": username, "nickname": event.get("nickname") or username, "avatar": event.get("avatar_remote") or "", "bait": bait,
                                       "bites_at": now + _rng.uniform(*BITE_SECONDS) / speed}
            _marks.update(dirty=True)
            emit("pond_casts", {"fishing": len(game["lines"]), **_person(game["lines"][username]), "bait": bait})
        return True


def _fill(game: dict, share: float, now: float) -> None:
    """The meter that likes fill: when it is full, everything bites three times as fast for half a minute."""
    if game["frenzy_until"] > now:
        return
    game["meter"] = min(1.0, game["meter"] + share)
    _marks.update(dirty=True)
    if game["meter"] >= 1:
        _frenzy(game, now)


def _frenzy(game: dict, now: float) -> None:
    game.update(meter=0.0, frenzy_until=now + FRENZY_SECONDS)
    for line in game["lines"].values():
        line["bites_at"] = now + (line["bites_at"] - now) / FRENZY_SPEED       # the lines that are out bite sooner too
    _marks.update(dirty=True)
    _announce("frenzy", seconds=FRENZY_SECONDS)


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
    """A gift is golden bait: its sender's next catch is at least a rare one, with a big gift at least an epic one. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        if not settings["enabled"]:
            return
        username = event["username"]
        bait = "epic" if event["diamonds_total"] >= as_int(settings["epic_coins"], 100, 1) else "rare"
        line = game["lines"].get(username)
        if line and line.get("bait") != "epic":
            line["bait"] = bait                           # the line is out already: the bait goes onto it
        elif game["bait"].get(username) != "epic":
            game["bait"][username] = bait
        _marks.update(dirty=True)
        _announce("gift", bait=bait, username=username, nickname=event.get("nickname") or username, avatar_url=avatar_for(username, event.get("avatar_remote") or None),
                  gift=event["gift"], count=event["count"])


def tick(now: float | None = None) -> None:
    """A quarter of a second passes: lines whose time has come catch something. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        if not settings["enabled"]:
            return
        if not game["weather_at"]:
            game["weather_at"] = now + WEATHER_SECONDS
        elif now >= game["weather_at"]:
            _change_weather(game, now)
        if game["frenzy_until"] and game["frenzy_until"] <= now:
            game["frenzy_until"] = 0.0
            _announce("calm")
        due = [line for line in game["lines"].values() if line["bites_at"] <= now][:12]
        if due:
            caught = []
            for line in due:
                del game["lines"][line["username"]]
                caught.append(_catch(settings, game, line))
            db.session.commit()
            _marks.update(dirty=True)
            emit("pond_catches", {"catches": caught, "fishing": len(game["lines"]), "total": game["catches"]})
            _announce("caught")                           # the albums have grown: the lists on the page follow
            for one in caught:
                if one["rarity"] == "legendary" or one["full"]:
                    logger.info("Moon Pond: %s %s", one["nickname"], "has a full album" if one["full"] else "caught " + one["name"])
        if now - _marks["priced"] >= 4:                   # how many likes fill the meter follows the pace of this chat
            _marks["priced"] = now
            while _recent and now - _recent[0][0] > 60:
                _recent.popleft()
            game["cost"] = max(FIRST_COST, round(sum(count for _at, count in _recent) * METER_MINUTES))
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()


def _change_weather(game: dict, now: float, to: str | None = None) -> None:
    """Other weather: by chance (the aurora is seldom), or what the streamer chose."""
    others = [weather for weather in WEATHERS if weather != game["weather"]]
    game.update(weather=to or _rng.choices(others, [1 if weather == "aurora" else 3 for weather in others])[0], weather_at=now + WEATHER_SECONDS)
    _marks.update(dirty=True)
    _announce("weather")


def _watch() -> None:
    while True:
        time.sleep(0.25)
        try:
            with app.app_context():
                tick()
        except Exception:  # noqa: BLE001
            logger.exception("Moon Pond watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-pond", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def weather(data: dict) -> str | None:
    """Change the weather: to the one named, or to another one by chance."""
    wanted = str(data.get("weather") or "")
    if wanted and wanted not in WEATHERS:
        return "There is no such weather."
    _change_weather(_load(), clock(), wanted or None)
    return None


def frenzy(_data: dict) -> str | None:
    """Call a feeding frenzy."""
    if not config()["enabled"]:
        return "Switch the game on first."
    _frenzy(_load(), clock())
    return None


def empty(_data: dict) -> str | None:
    """Empty every album and start the pond afresh."""
    global _game, _albums
    _game, _albums = _fresh(), {}
    _recent.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"weather": weather, "frenzy": frenzy, "empty": empty}
_LIMITS = {"unit": (1, 1000), "album_reward": (0, 1000000), "epic_coins": (1, 1000000)}


@app.route("/api/pond")
def api_pond():
    return ok(state=public(), config=config())


@app.route("/api/pond/config", methods=["POST"])
def api_pond_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    if "cast_word" in data:
        changes["cast_word"] = arcade.word(data["cast_word"], DEFAULTS["cast_word"])
    with _lock:
        cfg_update("pond", changes, DEFAULTS)
        stopped = arcade.only("pond", changes)
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/pond/<action>", methods=["POST"])
def api_pond_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("pond", "Moon Pond", DEFAULTS, lambda: _announce("config"))
