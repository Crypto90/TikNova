"""Titan Raid, the first full-page game: everyone in chat fights one giant together.

A like is a small hit, a gift is a big attack, and three words typed in chat
are spells (fire, heal, shield). The Titan hits back: it knocks viewers out
until they type again, unless somebody raised the shield in time. When it
falls, the helpers share a reward and a stronger Titan appears. Its health
follows what this chat really deals, so a raid lasts about as long as the
streamer asked for, with three viewers or three thousand. No single gift fells
a Titan, however big it is, and one that comes while a fall is celebrated
strikes the next Titan.

The server decides everything; the page (templates/overlays/titan.html) only
shows it. The raid lives in memory and is written to the settings every few
seconds, so a restart of the app or of OBS loses nothing.
"""
import copy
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
    **arcade.SWITCHES,              # off until the streamer starts it: a game nobody set up takes no word out of chat and pays no coins
    "minutes": 30,                  # how long a Titan should last
    "like_damage": 1, "fire_damage": 25, "coin_damage": 10,
    "fire_word": "fire", "heal_word": "heal", "shield_word": "shield",
    "spell_cooldown": 20,           # seconds before the same viewer may cast again
    "attack_every": 45,             # seconds between two attacks of the Titan; 0 = it never hits back
    "rally_seconds": 20,
    "reward": 500,                  # coins the helpers share when a Titan falls
}
FIRST_HEALTH = 3000                 # the first Titan is small: it shows the whole loop within minutes
FRESH = {"level": 1, "health": FIRST_HEALTH, "max_health": FIRST_HEALTH, "dealt": 0, "paced": 0, "fought": 0.0, "early": 0, "helpers": {}, "out": {}, "fallen": 0, "last": None}
PACED_SHARE = 0.05                  # one hit counts at most this part of the Titan when the next one is sized: one huge gift is no measure of a chat
GIFT_SHARE = 0.3                    # the most one gift takes from a Titan: the raid is a fight together, not one blow
KEPT_SHARE = 0.5                    # the most all the gifts from the last celebration together take from the next one
GROWTH_MOST = 3.0                   # the next Titan is at most this many times as strong as the last: a minute of gifts is no measure of an evening
MEASURED_SECONDS = 60               # a Titan the streamer skips is only a measure of the chat after this long a fight
PAID_MOST = 300                     # helpers paid for one Titan
SUPPORT_DAMAGE = {"follow": 100, "share": 50, "subscribe": 500}
SPELLS = ("fire", "heal", "shield")
CHARGE_SECONDS = 6                  # the warning before the Titan strikes
SHIELD_SECONDS = 12
FALLEN_SECONDS = 14                 # the celebration before the next Titan appears
ACTIVE_SECONDS = 90                 # a viewer who hit within this time is in the raid
OUT_SECONDS = 120                   # a knocked-out viewer who never types gets up by themselves after this
STAGGER_COINS = 100                 # a gift worth this much interrupts the Titan's attack
KNOCKED_SHARE = 0.3                 # the part of the raid one strike knocks out
SHOWN_HITS = 40                     # hits sent to the pages per batch; the rest only counts
BLOCK_BONUS, HEAL_BONUS = 50, 10    # what raising the shield in time and healing a viewer are worth in the helpers' table

_lock = threading.RLock()
_rng = random.SystemRandom()
_raid: dict | None = None           # what is stored: see FRESH
TIMES = ("out.*.at",)               # what is planned in the stored raid …
SOON = ("rally_until", "shield_until", "charge_at", "next_attack", "fallen_until")      # … and in memory: it waits while the raid is paused
_soon = {"rally_until": 0.0, "shield_until": 0.0, "shield_by": "", "shield_user": "", "charge_at": 0.0, "next_attack": 0.0, "fallen_until": 0.0}
_seen: dict[str, float] = {}        # when each viewer last hit: who is in the raid right now
_spells: dict[str, float] = {}      # when each viewer may cast again
_recent: deque = deque()            # (time, damage) of the last minute, for "falls in about …"
_pending: list[dict] = []           # hits the pages have not been told about yet
_marks = {"dirty": False, "saved": 0.0, "told": 0.0, "changed": False, "table": False, "ticked": 0.0, "last_hit": 0.0}


def config() -> dict:
    return arcade.config("titan", DEFAULTS)


def _load() -> dict:
    """The raid. Needs an app context the first time."""
    global _raid
    if _raid is None:
        _raid = cfg_get("titan_raid", FRESH)
    return _raid


def _save() -> None:
    cfg_set("titan_raid", _load())
    _marks.update(dirty=False, saved=time.time())


def forget() -> None:
    """Drop everything kept in memory (tests, and after the stored raid was replaced by a backup)."""
    global _raid
    with _lock:
        _raid = None
        _soon.update(rally_until=0.0, shield_until=0.0, shield_by="", shield_user="", charge_at=0.0, next_attack=0.0, fallen_until=0.0)
        _seen.clear(); _spells.clear(); _recent.clear(); _pending.clear()
        _marks.update(dirty=False, saved=0.0, told=0.0, changed=False, table=False, ticked=0.0, last_hit=0.0)


def _phase(raid: dict) -> int:
    """1 calm, 2 angry, 3 enraged: the weaker the Titan, the faster it strikes."""
    left = raid["health"] / max(1, raid["max_health"])
    return 1 if left > 0.5 else 2 if left > 0.2 else 3


def _person(entry: dict) -> dict:
    return {"username": entry["username"], "nickname": entry["nickname"], "avatar_url": avatar_for(entry["username"], entry.get("avatar") or None)}


def _ranking(raid: dict) -> list[dict]:
    return sorted(raid["helpers"].values(), key=lambda helper: helper["damage"], reverse=True)


def public() -> dict:
    """The raid as the game page and the dashboard see it. Needs an app context."""
    with _lock:
        settings, raid = config(), _load()
        now = arcade.moment(settings, raid, time.time())
        while _recent and now - _recent[0][0] > 60:
            _recent.popleft()
        per_second = sum(damage for _at, damage in _recent) / 60
        ranking = _ranking(raid)
        return {
            "enabled": bool(settings["enabled"]), "level": raid["level"], "health": raid["health"], "max_health": raid["max_health"], "phase": _phase(raid),
            "helpers": [dict(_person(helper), damage=helper["damage"]) for helper in ranking[:8]], "helper_count": len(ranking),
            "raiders": sum(1 for at in _seen.values() if now - at <= ACTIVE_SECONDS),
            "out": [_person(entry) for entry in list(raid["out"].values())[:40]], "out_count": len(raid["out"]),
            "rally_left": round(max(0.0, _soon["rally_until"] - now), 1), "shield_left": round(max(0.0, _soon["shield_until"] - now), 1),
            "shield_by": _soon["shield_by"], "charge_left": round(max(0.0, _soon["charge_at"] - now), 1) if _soon["charge_at"] else 0,
            "fallen_left": round(max(0.0, _soon["fallen_until"] - now), 1) if _soon["fallen_until"] else 0,
            "eta": int(raid["health"] / per_second) if per_second > 0 and raid["fought"] >= 20 else None,     # no guess before the fight has a pace
            "last": raid["last"], "fallen": raid["fallen"],
            "words": {spell: settings[spell + "_word"] for spell in SPELLS}, "currency": economy.config_dict()["currency_name"], "server_time": now,
            "sound": arcade.sound(settings),
        }


def _announce(event: str, **extra) -> None:
    _flush()
    _marks.update(changed=False, table=False, told=time.time())
    emit("titan_updated", {"state": public(), "event": event, **extra})


def _flush() -> None:
    """Tell the pages about the hits since the last time: a few with their sender, the rest as one sum."""
    if not _pending:
        return
    raid = _load()
    shown = sorted(_pending, key=lambda hit: hit["kind"] == "like")[:SHOWN_HITS]     # gifts and spells are always shown
    emit("titan_hits", {"hits": shown, "more": len(_pending) - len(shown), "damage": sum(hit["damage"] for hit in _pending),
                        "health": raid["health"], "max_health": raid["max_health"], "phase": _phase(raid)})
    _pending.clear()


# ── Hits ─────────────────────────────────────────────────────────────────────

def _helper(raid: dict, event: dict) -> dict:
    username = event["username"]
    helper = raid["helpers"].setdefault(username, {"username": username, "nickname": username, "avatar": "", "damage": 0})
    helper.update(nickname=event.get("nickname") or helper["nickname"], avatar=event.get("avatar_remote") or helper["avatar"])
    _seen[username] = time.time()
    return helper


def _back(raid: dict, username: str) -> None:
    if raid["out"].pop(username, None):
        _marks.update(changed=True, dirty=True)


def _hit(event: dict, kind: str, damage: int, most: int = 0, **extra) -> int:
    """One blow against the Titan, of at most ``most`` if that is given. Returns what it took. Needs an app context."""
    settings, raid, now = config(), _load(), time.time()
    if not settings["enabled"] or _soon["fallen_until"] or damage <= 0:
        return 0
    username = event["username"]
    if username in raid["out"]:
        if kind == "like":
            return 0                                  # knocked out: taps do not count until this viewer types again
        _back(raid, username)                         # a gift, a follow or a spell brings its sender back
    rally = _soon["rally_until"] > now
    damage = min(raid["health"], damage * (2 if rally else 1), most or raid["health"])
    raid["health"] -= damage
    raid["dealt"] += damage
    raid["paced"] += min(damage, int(raid["max_health"] * PACED_SHARE))
    helper = _helper(raid, event)
    helper["damage"] += damage
    _recent.append((now, damage))
    _pending.append({"username": username, "nickname": helper["nickname"], "avatar_url": event.get("avatar_url") or avatar_for(username, helper["avatar"] or None),
                     "kind": kind, "damage": damage, "rally": rally, **extra})
    if len(_pending) > 600:                           # nobody is listening: keep the newest
        del _pending[:300]
    _marks.update(dirty=True, table=True, last_hit=now)
    if kind == "gift" and extra.get("coins", 0) >= STAGGER_COINS and _soon["charge_at"]:
        _soon.update(charge_at=0.0, next_attack=now + _pause(settings, raid))
        _announce("stagger", by=helper["nickname"])
    if raid["health"] <= 0:
        _fall(settings, raid, now)
    return damage


def on_like(event: dict) -> None:
    """Called by the event pipeline for every like. Needs an app context."""
    with _lock:
        _hit(event, "like", event["count"] * as_int(config()["like_damage"], 1, 1))


def on_gift(event: dict) -> None:
    """A gift is a big attack. While a fall is celebrated it is kept for the next Titan. Needs an app context."""
    with _lock:
        settings, raid, coins = config(), _load(), event["diamonds_total"]
        if settings["enabled"] and (_soon["fallen_until"] or raid["health"] <= 0):
            arcade.keep("titan", raid, event, time.time())
            _save()
            return
        most = max(1, int(raid["max_health"] * GIFT_SHARE))
        if event.get("kept_at"):
            left = int(raid["max_health"] * KEPT_SHARE) - raid["early"]
            most = max(1, min(most, left // (1 + len(raid.get("gifts", [])))))      # an equal part for this one and each that still waits, so all of them are a hit
        dealt = _hit(event, "gift", max(1, coins) * as_int(settings["coin_damage"], 10, 1), most=most, gift=event["gift"], gift_image=event.get("gift_image") or "",
                     count=event["count"], coins=coins)
        if event.get("kept_at"):
            raid["early"] += dealt


def on_support(event: dict) -> None:
    """A follow, a share or a subscription is a hit too."""
    with _lock:
        _hit(event, event["type"], SUPPORT_DAMAGE[event["type"]])


def on_chat(event: dict) -> bool:
    """Every chat message. Typing gets a knocked-out viewer back up, and the three spell words cast.
    Returns True if the message was a spell, so it is not read aloud or answered. Needs an app context."""
    with _lock:
        settings, raid = config(), _load()
        if not settings["enabled"]:
            return False
        username, word = event["username"], (event.get("message") or "").strip().lower().lstrip("!")
        spell = next((name for name in SPELLS if word and str(settings[name + "_word"]).lower() in (word, plain(word))), None)
        _back(raid, username)
        if not spell or _soon["fallen_until"]:
            return bool(spell)
        now = time.time()
        if _spells.get(username, 0) > now:
            return True                               # still recovering from the last spell
        _spells[username] = now + as_int(settings["spell_cooldown"], 20, 0)
        if spell == "fire":
            _hit(event, "fire", as_int(settings["fire_damage"], 25, 1))
            return True
        if spell == "heal":
            _heal(raid, _helper(raid, event))
        else:
            _raise_shield(_helper(raid, event), now)
        return True


def _heal(raid: dict, helper: dict) -> None:
    """Everybody who is knocked out gets back up."""
    revived = len(raid["out"])
    raid["out"].clear()
    helper["damage"] += HEAL_BONUS * revived
    _marks.update(dirty=True)
    _announce("heal", by=helper["nickname"], count=revived)


def _raise_shield(helper: dict, now: float) -> None:
    _soon.update(shield_until=now + SHIELD_SECONDS, shield_by=helper["nickname"], shield_user=helper["username"])
    _announce("shield", by=helper["nickname"])


TRICKS = ("rally", "heal", "shield", "strike")


def trick(what: str, event: dict) -> str:
    """What a rule in Actions & Events can do in the raid. Returns a note for the rule's log; a RuntimeError says why it could not be done."""
    with _lock:
        raid = _load()
        if not config()["enabled"]:
            raise RuntimeError("The Titan Raid is switched off.")
        if _soon["fallen_until"]:
            raise RuntimeError("There is no Titan to fight right now.")
        if what == "rally":
            problem = rally()
            if problem:
                raise RuntimeError(problem)
            return "Rally called"
        if what == "strike":
            strike_now()
            return "The Titan strikes"
        viewer = {"username": event.get("username") or "tiknova", "nickname": event.get("nickname") or event.get("username") or "TikNova",
                  "avatar_remote": event.get("avatar_remote")}
        if what == "heal":
            _heal(raid, _helper(raid, viewer))
            return "Raid healed"
        _raise_shield(_helper(raid, viewer), time.time())
        return "Shield raised"


# ── The Titan's turn ─────────────────────────────────────────────────────────

def _pause(settings: dict, raid: dict) -> float:
    """Seconds until the next attack: shorter as the Titan gets weaker, never quite regular."""
    return as_int(settings["attack_every"], 45, 0) * {1: 1.0, 2: 0.8, 3: 0.6}[_phase(raid)] * _rng.uniform(0.8, 1.2)


def _active(raid: dict, now: float) -> list[str]:
    return [username for username, at in _seen.items() if now - at <= ACTIVE_SECONDS and username not in raid["out"]]


def _charge(now: float) -> None:
    _soon["charge_at"] = now + CHARGE_SECONDS
    _announce("charge")


def _strike(settings: dict, raid: dict, now: float) -> None:
    _soon.update(charge_at=0.0, next_attack=now + _pause(settings, raid))
    if _soon["shield_until"] > now:
        blocker = raid["helpers"].get(_soon["shield_user"])
        if blocker:
            blocker["damage"] += BLOCK_BONUS
        by = _soon["shield_by"]
        _soon.update(shield_until=0.0, shield_by="", shield_user="")
        _marks.update(dirty=True)
        _announce("blocked", by=by)
        return
    active = _active(raid, now)
    victims = _rng.sample(active, min(len(active), max(1, math.ceil(len(active) * KNOCKED_SHARE)))) if active else []
    for username in victims:
        helper = raid["helpers"].get(username) or {"username": username, "nickname": username, "avatar": ""}
        raid["out"][username] = {"username": username, "nickname": helper["nickname"], "avatar": helper.get("avatar", ""), "at": now}
    _marks.update(dirty=True)
    _announce("strike", knocked=[_person(raid["out"][username]) for username in victims[:12]], count=len(victims))


def _fall(settings: dict, raid: dict, now: float) -> None:
    """The Titan is down: pay the helpers, celebrate, and let the next one come."""
    ranking, pool = _ranking(raid), as_int(settings["reward"], 0, 0)
    paid = ranking[:PAID_MOST]                        # everybody who helped, as the page promises
    total = sum(helper["damage"] for helper in paid) or 1
    winners = []
    for helper in paid:
        coins = max(1, round(pool * helper["damage"] / total)) if pool else 0
        if coins:
            economy.earn(helper["username"], coins, "Titan Raid", helper["nickname"], helper["avatar"] or None)
        winners.append(dict(_person(helper), damage=helper["damage"], coins=coins))
    db.session.commit()
    raid["last"] = {"level": raid["level"], "seconds": int(raid["fought"]), "helpers": len(ranking), "dealt": raid["dealt"], "winners": winners[:5]}
    raid["fallen"] += 1
    _soon.update(fallen_until=now + FALLEN_SECONDS, charge_at=0.0, shield_until=0.0, shield_by="", shield_user="", rally_until=0.0)
    _save()
    _announce("fallen")
    logger.info("Titan %s fell after %s s, %s helpers", raid["level"], int(raid["fought"]), len(ranking))


def _spawn(settings: dict, raid: dict, now: float) -> None:
    """The next Titan. It is as strong as this chat needs it to be for the time the streamer set."""
    if raid["dealt"] and (raid["health"] <= 0 or raid["fought"] >= MEASURED_SECONDS):
        per_second = raid["paced"] / max(30.0, raid["fought"])
        wanted = min(raid["max_health"] * GROWTH_MOST, per_second * as_int(settings["minutes"], 30, 1) * 60 * min(2.0, 1 + 0.05 * raid["level"]))
    else:
        wanted = raid["max_health"] * 1.25            # skipped by the streamer before anybody fought: a little stronger than the last
    health = max(FIRST_HEALTH, int(wanted))
    step = 10 ** max(0, len(str(health)) - 2)         # two leading digits: 128,431 becomes 120,000
    health = health // step * step
    raid.update(level=raid["level"] + 1, health=health, max_health=health, dealt=0, paced=0, fought=0.0, early=0, helpers={}, out={})
    _soon.update(fallen_until=0.0, charge_at=0.0, next_attack=0.0)
    _recent.clear()
    _save()
    _announce("spawn")


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, raid = config(), _load()
        now = now or time.time()
        passed, _marks["ticked"] = min(1.0, now - _marks["ticked"]) if _marks["ticked"] else 0.0, now
        if not settings["enabled"]:                   # paused: nothing strikes, falls or runs out
            _flush()
            if _marks["dirty"] and now - _marks["saved"] >= 8:
                _save()
            return
        raid["at"] = now
        if _soon["fallen_until"]:
            if now >= _soon["fallen_until"]:
                _spawn(settings, raid, now)
            return
        if raid["health"] <= 0:                       # the app was closed during the celebration
            _spawn(settings, raid, now)
            return
        gift = arcade.kept(raid, now)                 # one that came while the last fall was celebrated
        if gift:
            on_gift(gift)
            if _soon["fallen_until"]:
                return
        if now - _marks["last_hit"] <= 20:
            raid["fought"] += passed                  # only time somebody fought counts for the next Titan's strength
        for username in [name for name, entry in raid["out"].items() if now - entry["at"] > OUT_SECONDS]:
            _back(raid, username)
        if _soon["charge_at"]:
            if now >= _soon["charge_at"]:
                _strike(settings, raid, now)
        elif as_int(settings["attack_every"], 45, 0) and _active(raid, now):
            if not _soon["next_attack"]:
                _soon["next_attack"] = now + _pause(settings, raid)
            elif now >= _soon["next_attack"]:
                _charge(now)
        else:
            _soon["next_attack"] = 0.0                # nobody fights: the Titan waits
        _flush()
        if _marks["changed"] or (_marks["table"] and now - _marks["told"] >= 2):
            _announce("tick")                         # the helpers' table and who is back up
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()
        for book in (_seen, _spells):                 # forget viewers who left long ago
            if len(book) > 5000:
                for username in [name for name, at in book.items() if now - at > 600]:
                    del book[username]


def _go_on() -> None:
    """The raid goes on where it was paused (see arcade.go_on). Needs an app context."""
    with _lock:
        gap = arcade.go_on(_load(), time.time(), TIMES) if config()["enabled"] else 0
        if gap:
            arcade.shift(_soon, SOON, gap)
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
            logger.exception("Titan Raid watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-titan", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def rally() -> str | None:
    """Double every hit for a while. Returns what is in the way, if anything."""
    settings, now = config(), time.time()
    if _soon["fallen_until"]:
        return "There is no Titan to fight right now."
    if _soon["rally_until"] > now:
        return "The rally is still running."
    _soon["rally_until"] = now + as_int(settings["rally_seconds"], 20, 5)
    _announce("rally")
    return None


def strike_now() -> str | None:
    if _soon["fallen_until"]:
        return "There is no Titan to fight right now."
    if not _soon["charge_at"]:
        _charge(time.time())
    return None


def next_titan() -> str | None:
    _spawn(config(), _load(), time.time())
    return None


def reset() -> str | None:
    """Back to the first Titan."""
    global _raid
    _raid = {**copy.deepcopy(FRESH), **arcade.owed(_load())}
    _soon.update(rally_until=0.0, shield_until=0.0, shield_by="", shield_user="", charge_at=0.0, next_attack=0.0, fallen_until=0.0)
    _seen.clear(); _spells.clear(); _recent.clear(); _pending.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"rally": rally, "strike": strike_now, "next": next_titan, "reset": reset}
_LIMITS = {"minutes": (1, 600), "like_damage": (1, 1000), "fire_damage": (1, 100000), "coin_damage": (1, 100000), "spell_cooldown": (0, 3600),
           "attack_every": (0, 3600), "rally_seconds": (5, 600), "reward": (0, 10000000)}


@app.route("/api/titan")
def api_titan():
    return ok(state=public(), config=config())


@app.route("/api/titan/config", methods=["POST"])
def api_titan_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    for spell in SPELLS:
        key = spell + "_word"
        if key in data:
            changes[key] = arcade.word(data[key], DEFAULTS[key])
    words = [changes.get(spell + "_word", current[spell + "_word"]) for spell in SPELLS]
    if len(set(words)) < len(words):
        return fail("The three spell words have to be different.")
    with _lock:
        cfg_update("titan", changes, DEFAULTS)
        stopped = arcade.only("titan", changes)
        _go_on()
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/titan/<action>", methods=["POST"])
def api_titan_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action]()
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("titan", "Titan Raid", DEFAULTS, lambda: _announce("config"), _go_on)
