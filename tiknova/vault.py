"""Vault: chat cracks a code together.

A vault is locked with a code of a few digits. A viewer types a code in chat, and the vault answers how many of
its digits are right and in the right place, and how many are right but in the wrong place. Every answer stays
on the screen for everybody, so chat works the code out together, attempt by attempt. The attempts of a vault
are counted: when they are used up it stays shut, shows its code, and a new vault comes. Likes fill a meter that
adds an attempt; a gift shows one digit of the code (at most half of them: no gift opens a vault by itself), then
adds an attempt, and one the vault has no more use for counts at the next vault. The vault answers one code after
another: those typed meanwhile wait in a short row that everybody sees.
Whoever types the right code cracks the vault and gets the reward; everybody who helped with an attempt gets a
share.

The vaults get harder as chat gets better: a cracked vault raises the level, one that stayed shut lowers it. A
level is the shape of its code (LEVELS): how many digits, out of how many, with or without repeats. The streamer
can lock a vault with a code of their own.

The server decides everything; the page (templates/overlays/vault.html) only shows it. The vault lives in memory
and is written to the settings every few seconds, so a restart of the app or of OBS loses nothing.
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
    "reward": 100,                  # coins for whoever cracks a vault of the first level; higher levels pay more
    "helper_share": 10,             # per cent of the reward for everybody else who tried a code at that vault
    "cooldown": 8,                  # seconds a viewer waits between two codes of their own
    "level": 1,                     # where a new season starts
}
LEVELS = (                          # digits of the code, the highest digit, whether a digit can come twice, attempts
    (3, 5, False, 8), (4, 5, False, 9), (4, 6, False, 10), (4, 6, True, 10), (4, 8, True, 11), (5, 6, True, 12), (5, 8, True, 12), (5, 9, True, 13), (6, 9, True, 14))
ATTEMPTS = {3: 8, 4: 10, 5: 12, 6: 14}      # for a code the streamer chose
STEP_SECONDS = 2.0                  # the vault takes one code at a time: its answer is on the screen before the next
PAUSE_SECONDS = 13                  # an open or a shut vault is shown before the next one comes
QUEUE_MOST = 5                      # codes that wait for their answer, one of a viewer
EXTRA_MOST = 6                      # attempts likes can add to one vault
OWED_MOST, OWED_SECONDS = 20, 1.5   # gifts kept for the next vault, and the time between two of them there
FIRST_COST = 25                     # likes for an attempt before the chat's pace is known
METER_MINUTES = 0.8                 # the meter takes about this long of the chat's liking
SUPPORT = {"follow": 0.25, "share": 0.15, "subscribe": 1.0}      # share of the meter
TRIES_SHOWN, HELPERS_PAID, CHAMPIONS_KEPT = 10, 30, 30

TIMES = ("pause_until", "step_until", "owed_at")      # what the game has planned: it waits while the game is paused
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_recent: deque = deque()            # (time, likes) of the last minute: the pace of this chat
_last_try: dict = {}                # username → when their last code was taken
_marks = {"dirty": False, "saved": 0.0, "priced": 0.0}


def judge(code: list[int], guess: list[int]) -> tuple[int, int]:
    """What the vault says to a code: digits right and in their place, and digits right but somewhere else."""
    exact = sum(1 for mine, theirs in zip(code, guess) if mine == theirs)
    shared = sum(min(code.count(digit), guess.count(digit)) for digit in set(guess))
    return exact, shared - exact


def read(text, digits: int, top: int) -> list[int] | None:
    """A code typed in chat: so many digits, none higher than the vault has. Spaces between them and signs around them are fine."""
    word = "".join(plain(text).split())
    if len(word) != digits or not word.isdigit() or not word.isascii():
        return None
    code = [int(sign) for sign in word]
    return code if all(1 <= digit <= top for digit in code) else None


def _shape(level: int) -> dict:
    digits, top, repeats, attempts = LEVELS[max(1, min(len(LEVELS), level)) - 1]
    return {"digits": digits, "top": top, "repeats": repeats, "attempts": attempts}


def _lock_up(level: int, code: list[int] | None = None, by: str = "") -> dict:
    """A vault that is shut: with a code drawn by chance for its level, or with the streamer's."""
    shape = _shape(level)
    if code:
        shape = {"digits": len(code), "top": max(shape["top"], max(code)), "repeats": shape["repeats"] or len(set(code)) < len(code), "attempts": ATTEMPTS[len(code)]}
    else:
        code = [_rng.randint(1, shape["top"]) for _ in range(shape["digits"])] if shape["repeats"] else _rng.sample(range(1, shape["top"] + 1), shape["digits"])
    return {**shape, "code": code, "tries": [], "queue": [], "left": shape["attempts"], "extra": 0, "shown": [], "helpers": {}, "phase": "open", "pause_until": 0.0, "step_until": 0.0, "set_by": by}


def _fresh(settings: dict | None = None) -> dict:
    level = as_int((settings or DEFAULTS)["level"], 1, 1, len(LEVELS))
    return {"vault": 1, "level": level, **_lock_up(level), "meter": 0.0, "cost": FIRST_COST, "last": None, "cracked": 0, "champions": {}, "owed": [], "owed_at": 0.0}


def config() -> dict:
    return arcade.config("vault", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("vault_game", _fresh(config()))
    return _game


def _save() -> None:
    cfg_set("vault_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _recent.clear()
        _last_try.clear()
        _marks.update(dirty=False, saved=0.0, priced=0.0)


def _person(player: dict) -> dict:
    return {"username": player["username"], "nickname": player["nickname"], "avatar_url": avatar_for(player["username"], player.get("avatar") or None)}


def _prize(settings: dict, level: int) -> int:
    """What a vault of a level is worth: a quarter more with every level."""
    return round(as_int(settings["reward"], 0, 0) * (1 + (level - 1) / 4))


def public() -> dict:
    """The vault as its page and the dashboard see it: the code only once it is open or given up. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        over = game["phase"] != "open"
        best = sorted(game["champions"].values(), key=lambda entry: entry["wins"], reverse=True)[:5]
        return {
            "enabled": bool(settings["enabled"]), "vault": game["vault"], "level": game["level"], "levels": len(LEVELS), "phase": game["phase"],
            "digits": game["digits"], "top": game["top"], "repeats": game["repeats"], "attempts": game["attempts"] + game["extra"], "left": game["left"],
            "tries": [dict(_person(one), guess=one["guess"], exact=one["exact"], near=one["near"]) for one in game["tries"][-TRIES_SHOWN:]], "tried": len(game["tries"]),
            "waiting": [dict(_person(one), guess=one["guess"]) for one in game["queue"]] if not over else [],
            "shown": {str(place): game["code"][place] for place in game["shown"]}, "code": list(game["code"]) if over else None,
            "meter": round(min(1.0, game["meter"]), 3), "can_add": game["extra"] < EXTRA_MOST, "helpers": len(game["helpers"]),
            "pause_left": round(max(0.0, game["pause_until"] - now), 1) if over else 0, "last": game["last"], "cracked": game["cracked"], "set_by": game["set_by"],
            "champions": [dict(_person(entry), wins=entry["wins"]) for entry in best], "reward": _prize(settings, game["level"]),
            "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _announce(event: str, **extra) -> None:
    emit("vault_updated", {"state": public(), "event": event, **extra})


# ── A vault opens, or stays shut ─────────────────────────────────────────────

def _helper(game: dict, event: dict) -> dict:
    username = event["username"]
    helper = game["helpers"].get(username)
    if helper is None:
        helper = game["helpers"][username] = {"username": username, "nickname": username, "avatar": ""}
    helper.update(nickname=event.get("nickname") or helper["nickname"], avatar=event.get("avatar_remote") or helper["avatar"])
    return helper


def _end(settings: dict, game: dict, cracker: dict | None, event: str) -> None:
    """The vault is open, or its attempts are used up: the code is shown, and whoever helped is paid if it is open."""
    prize, now = _prize(settings, game["level"]), clock()
    share = max(1, prize * as_int(settings["helper_share"], 10, 0, 100) // 100) if prize and as_int(settings["helper_share"], 10, 0, 100) else 0
    paid = 0
    if cracker:
        if prize:
            economy.earn(cracker["username"], prize, "Vault", cracker["nickname"], cracker["avatar"] or None)
        for helper in list(game["helpers"].values())[:HELPERS_PAID]:
            if helper["username"] != cracker["username"] and share:
                economy.earn(helper["username"], share, "Vault", helper["nickname"], helper["avatar"] or None)
                paid += 1
        entry = game["champions"].setdefault(cracker["username"], {"username": cracker["username"], "wins": 0})
        entry.update(nickname=cracker["nickname"], avatar=cracker["avatar"], wins=entry["wins"] + 1)
        if len(game["champions"]) > CHAMPIONS_KEPT:
            keep = sorted(game["champions"].values(), key=lambda one: one["wins"], reverse=True)[:CHAMPIONS_KEPT]
            game["champions"] = {one["username"]: one for one in keep}
        game["cracked"] += 1
    db.session.commit()
    game["last"] = {"vault": game["vault"], "level": game["level"], "code": list(game["code"]), "cracker": dict(_person(cracker), coins=prize) if cracker else None,
                    "tried": len(game["tries"]), "helpers": len(game["helpers"]), "share": share if cracker else 0, "paid": paid, "set_by": game["set_by"]}
    game.update(phase="cracked" if cracker else "shut", pause_until=now + PAUSE_SECONDS)
    _save()
    _announce(event)
    logger.info("Vault %s (level %s): %s", game["vault"], game["level"], "cracked by " + cracker["nickname"] if cracker else "stayed shut")


def _next_vault(game: dict, code: list[int] | None = None, by: str = "") -> None:
    """The next vault: a level up after an open one, a level down after one that stayed shut."""
    if game["phase"] == "cracked":
        game["level"] = min(len(LEVELS), game["level"] + 1)
    elif game["phase"] == "shut" and not game["set_by"]:
        game["level"] = max(1, game["level"] - 1)
    game["vault"] += 1
    game.update(_lock_up(game["level"], code, by), owed_at=clock() + OWED_SECONDS)      # first everybody reads which vault this is
    _last_try.clear()
    _save()
    _announce("vault")


def on_chat(event: dict) -> bool:
    """A code typed in chat. Returns True if the message was one, so it is not read aloud or answered. Needs an app context."""
    with _lock:
        settings = config()
        if not settings["enabled"]:
            return False
        game, now = _load(), clock()
        guess = read(event.get("message"), game["digits"], game["top"])
        if guess is None:
            return False
        username = event["username"]
        if game["phase"] != "open" or now - _last_try.get(username, 0) < as_int(settings["cooldown"], 8, 0):
            return True                                   # a code all the same, but the vault is not taking one from them now
        if any(one["guess"] == guess for one in game["tries"] + game["queue"]):
            return True                                   # that code was tried, or is about to be: no attempt is wasted on it
        if len(game["queue"]) >= QUEUE_MOST or any(one["username"] == username for one in game["queue"]):
            return True
        game["queue"].append({"username": username, "nickname": event.get("nickname") or username, "avatar": event.get("avatar_remote") or "", "guess": guess})
        _last_try[username] = now
        _marks.update(dirty=True)
        if len(game["queue"]) > 1 or now < game["step_until"]:
            _announce("queued", **_person(game["queue"][-1]), guess=guess)       # the answer to the last one is still on the screen
        else:
            _answer(settings, game, now)
        return True


def _answer(settings: dict, game: dict, now: float) -> None:
    """The vault answers the code that has waited longest."""
    one = game["queue"].pop(0)
    helper, guess = _helper(game, {"username": one["username"], "nickname": one["nickname"], "avatar_remote": one["avatar"]}), one["guess"]
    exact, near = judge(game["code"], guess)
    game["tries"].append({**helper, "guess": guess, "exact": exact, "near": near})
    game["left"] -= 1
    game["step_until"] = now + STEP_SECONDS
    _marks.update(dirty=True)
    if exact == game["digits"]:
        _end(settings, game, helper, "cracked")
    elif game["left"] <= 0:
        _end(settings, game, None, "shut")
    else:
        _announce("try", **_person(helper), guess=guess, exact=exact, near=near)


def _fill(game: dict, share: float) -> None:
    """The meter that likes fill: when it is full, the vault gets one more attempt."""
    game["meter"] = min(1.0, game["meter"] + share)
    _marks.update(dirty=True)
    if game["meter"] >= 1 and game["extra"] < EXTRA_MOST and game["phase"] == "open":
        game["meter"] = 0.0
        game["extra"] += 1
        game["left"] += 1
        _announce("extra")


def on_like(event: dict) -> None:
    with _lock:
        game = _load()
        if not config()["enabled"] or game["phase"] != "open":
            return
        _recent.append((clock(), event["count"]))
        _fill(game, event["count"] / max(1, game["cost"]))


def on_support(event: dict) -> None:
    with _lock:
        if config()["enabled"] and _load()["phase"] == "open":
            _fill(_load(), SUPPORT[event["type"]])


def _has_use(game: dict) -> bool:
    """Whether a gift can do something for this vault: show a digit, or add an attempt."""
    return game["phase"] == "open" and (len(game["shown"]) < game["digits"] // 2 or game["extra"] < EXTRA_MOST)


def on_gift(event: dict) -> None:
    """A gift shows one digit of the code, at most half of them; after that it adds an attempt instead. One that comes when the vault is
    over, or has all it can get, is kept for the next vault. Needs an app context."""
    with _lock:
        game = _load()
        if not config()["enabled"]:
            return
        if not _has_use(game):
            kept = len(game["owed"]) < OWED_MOST
            if kept:
                game["owed"].append({key: event.get(key) for key in ("username", "nickname", "avatar_remote", "gift", "count")})
                _save()                               # somebody paid for it
            _announce("gift", username=event["username"], nickname=event.get("nickname") or event["username"], avatar_url=avatar_for(event["username"], event.get("avatar_remote") or None),
                      gift=event["gift"], count=event["count"], what="next" if kept else "thanks")
            return
        helper = _helper(game, event)
        hidden = [place for place in range(game["digits"]) if place not in game["shown"]]
        if len(game["shown"]) < game["digits"] // 2:
            place = _rng.choice(hidden)
            game["shown"].append(place)
            what = {"what": "digit", "place": place, "digit": game["code"][place]}
        else:
            game["extra"] += 1
            game["left"] += 1
            what = {"what": "attempt"}
        _marks.update(dirty=True)
        _announce("gift", **_person(helper), gift=event["gift"], count=event["count"], **what)


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        if not settings["enabled"]:
            return
        game["at"] = now
        if game["phase"] != "open":
            if now >= game["pause_until"]:
                _next_vault(game)
            return
        if game["queue"] and now >= game["step_until"]:
            _answer(settings, game, now)
            if game["phase"] != "open":
                return
        if game["owed"] and now >= game["owed_at"] and _has_use(game):      # gifts of the last vault, one after another so that each is seen
            game["owed_at"] = now + OWED_SECONDS
            on_gift(game["owed"].pop(0))
        if now - _marks["priced"] >= 4:                   # how many likes an attempt costs follows the pace of this chat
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
            logger.exception("Vault watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-vault", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def new(_data: dict) -> str | None:
    """A new vault now, of the same level: the old one is not counted as cracked or shut."""
    game = _load()
    game.update(phase="skipped", set_by=game["set_by"])
    _next_vault(game)
    return None


def hide(data: dict) -> str | None:
    """The streamer locks a new vault with a code of their own: three to six digits from 1 to 9."""
    code = read(data.get("code"), len("".join(plain(data.get("code")).split())), 9)
    if code is None or not 3 <= len(code) <= 6:
        return "A code has three to six digits from 1 to 9."
    game = _load()
    game["phase"] = "skipped"
    _next_vault(game, code, str(data.get("by") or "").strip()[:40] or "streamer")
    return None


def show(_data: dict) -> str | None:
    """Give up: the vault shows its code and stays shut."""
    game = _load()
    if game["phase"] != "open":
        return "This vault is over already."
    _end(config(), game, None, "shut")
    return None


def extra(_data: dict) -> str | None:
    """One more attempt, from the streamer."""
    game = _load()
    if game["phase"] != "open":
        return "This vault is over already."
    game["left"] += 1
    game["extra"] += 1
    _marks.update(dirty=True)
    _announce("extra")
    return None


def reset(_data: dict) -> str | None:
    """A new season: the first vault, the starting level, no champions."""
    global _game
    _game = {**_fresh(config()), "owed": _load()["owed"]}      # gifts that were thanked for count at the first vault
    _recent.clear()
    _last_try.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"new": new, "hide": hide, "show": show, "extra": extra, "reset": reset}
_LIMITS = {"reward": (0, 10000000), "helper_share": (0, 100), "cooldown": (0, 600), "level": (1, len(LEVELS))}


@app.route("/api/vault")
def api_vault():
    return ok(state=public(), config=config())


@app.route("/api/vault/config", methods=["POST"])
def api_vault_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    with _lock:
        cfg_update("vault", changes, DEFAULTS)
        stopped = arcade.only("vault", changes)
        _go_on()
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/vault/<action>", methods=["POST"])
def api_vault_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("vault", "Vault", DEFAULTS, lambda: _announce("config"), _go_on)
