"""Giveaway: viewers type a word in chat to enter, and when the entries are closed the app draws the winners.

The streamer says what there is to win and which word enters. A viewer who types the word is in, once, if the
giveaway is for them: everyone, followers or subscribers, from a level or a watch time on, not blocked, not a
winner of the last few giveaways, and able to pay the price if there is one. The entries close when the countdown
ends, when the streamer closes them, or when the giveaway is full.

Every entrant has one ticket. The streamer can give extra tickets to subscribers and followers, per level, and for
likes or gift coins sent while the giveaway is open; a cap keeps one viewer from holding most of the chances.
(Tickets for gifts are off unless the streamer switches them on: paying for a chance to win is a lottery in many
countries.)

The draw is made here, so every screen shows the same winners. The page shows the pool as a galaxy in which every
entrant is a star, brighter for more tickets; at the draw the stars go dark until the winner's is left, which works
for a dozen entrants and for thousands. A winner is shown after that and
then has a while to write something in chat; if they do not, somebody else is drawn by itself. When all winners
are settled, a prize in viewer coins is paid out, a rule of the streamer's can run, and the giveaway goes into
the history, where the streamer ticks off what was handed over.

The giveaway lives in memory and is written to the settings every few seconds, an entry that was paid for at once, so a
restart loses nothing. While nobody can answer (TikTok not connected, TikNova closed) its clocks stand still, see standstill.py.
"""
import csv
import io
import random
import re
import threading
import time

from . import chatbot, economy, i18n, standstill
from .core import Viewer, app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, get_settings, iso, logger, notify, now, ok, under_the_name
from .state import avatar_for

DEFAULTS = {
    "prize": "",                    # what there is to win, in the streamer's words
    "prize_coins": 0,               # viewer coins each winner gets by themselves; 0 = the streamer hands the prize over
    "word": "!win",                 # what a viewer types to enter
    "who": "everyone",              # everyone | followers | subscribers | fan_club
    "fan_level": 1,                 # for "fan_club": from which level
    "min_level": 0,                 # viewer level needed, 0 = any
    "min_minutes": 0,               # minutes watched needed, 0 = any
    "skip_moderators": True,
    "skip_winners": 0,              # winners of this many earlier giveaways stay out
    "blocked": "",                  # names that never take part
    "price": 0,                     # viewer coins an entry costs
    "most": 0,                      # most entrants; 0 = no limit
    "extra_subscriber": 0,          # extra tickets for a subscriber
    "extra_follower": 0,            # extra tickets for a follower
    "extra_level": 0,               # extra tickets per level above the first
    "likes_ticket": 0,              # likes sent during the giveaway for one extra ticket; 0 = off
    "gift_ticket": 0,               # gift coins sent during the giveaway for one extra ticket; 0 = off
    "tickets_most": 10,             # no viewer holds more tickets than this
    "minutes": 5,                   # the entries close by themselves after this many minutes; 0 = the streamer closes them
    "draw_itself": False,           # draw as soon as the entries close
    "winners": 1,
    "claim_seconds": 60,            # a winner writes in chat within this time, or somebody else is drawn; 0 = no answer needed
    "announce": True,               # the chatbot says what happens
    "remind_minutes": 2,            # how often the chatbot reminds chat of the word; 0 = never
    "speak": False,                 # read the chatbot's lines aloud
    "mod_commands": True,           # moderators may type !giveaway open, close and draw
    "rule_id": 0,                   # a rule to run for every winner
    "sound": True,
    "volume": 70,
}
WHO = ("everyone", "followers", "subscribers", "fan_club")
REEL_SECONDS = 6                    # how long the page takes to show one winner
POOL_MOST = 2000                    # stars the page draws; a bigger giveaway shows this many of its entrants
NAMED_MOST = 40                     # up to this many entrants, every star carries its viewer's name
LATEST = 12                         # entrants the page shows by name
HISTORY_MOST = 200
SETTLED = ("confirmed", "missed", "replaced")
EMPTY_SECONDS = 15                  # an automatic giveaway nobody entered leaves the screen after this
LINE_MOST = 150                     # a longer message is cut off in TikTok's chat (tiktok.send_chat)

clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_marks = {"dirty": False, "saved": 0.0}
_paid: dict = {}                     # whoever paid to enter since the last save
_watched = standstill.Watch()


def config() -> dict:
    return cfg_get("giveaway", DEFAULTS)


def _fresh() -> dict:
    return {"number": 0, "phase": "idle", "prize": "", "prize_coins": 0, "word": "", "opened_at": 0.0, "ends_at": 0.0, "paused": 0.0,
            "entrants": {}, "support": {}, "refused": {}, "turned": {}, "winners": [], "called": False, "reminded": 0.0, "closed_at": 0.0,
            **standstill.fresh()}


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("giveaway_game", _fresh())
        late = cfg_get("giveaway_paid")                # TikNova ended without a chance to save: whoever paid in the last seconds is in
        if late:
            if late["number"] == _game["number"] and _game["phase"] in ("open", "closed"):
                _game["entrants"].update({name: entrant for name, entrant in late["entrants"].items() if name not in _game["entrants"]})
            _paid.update(late["entrants"])             # the next save takes them off this list
            _marks["dirty"] = True
        _give_places(_game)
    return _game


def _give_places(game: dict) -> None:
    """Every winner stands for one prize: its ``place``. A giveaway stored by an older version does not say so; there the winners
    drawn later stood in for the ones who were out, in this order."""
    if all("place" in winner for winner in game["winners"]):
        return
    first = min(config()["winners"], len(game["winners"]))
    out = [place for place, winner in enumerate(game["winners"][:first]) if winner["status"] in ("missed", "replaced")]
    for index, winner in enumerate(game["winners"]):
        if index < first:
            winner["place"] = index
            continue
        winner["place"] = out.pop(0) if out else index
        if winner["status"] in ("missed", "replaced"):
            out.append(winner["place"])


def _save() -> None:
    cfg_set("giveaway_game", _load())
    _marks.update(dirty=False, saved=clock())
    if _paid:
        _paid.clear()
        cfg_set("giveaway_paid", {})


def _note_paid(game: dict, entrant: dict) -> None:
    """Whoever has paid is in, whatever happens to the app in the next seconds. Only the latest ones are written: with thousands
    of entrants the whole giveaway takes too long to be written for each of them."""
    _paid[entrant["username"]] = entrant
    cfg_set("giveaway_paid", {"number": game["number"], "entrants": _paid})


def save_changes() -> None:
    """Write down what has changed since the last time. Needs an app context."""
    with _lock:
        if _marks["dirty"]:
            _save()


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _marks.update(dirty=False, saved=0.0)
        _paid.clear()
        _watched.forget()
        standstill.forget()


def history() -> list[dict]:
    return cfg_get("giveaway_history", {"list": []})["list"]


def presets() -> dict:
    return cfg_get("giveaway_presets", {"saved": {}})["saved"]


# ── Who is in, and with how many tickets ────────────────────────────────────

def word_of(value) -> str:
    """The word that enters: one word in small letters. An exclamation mark in front stays."""
    return "".join(str(value or "").strip().lower().split())[:24] or DEFAULTS["word"]


def _names(text) -> set[str]:
    return {name.strip().lstrip("@").lower() for name in str(text or "").replace(",", "\n").split() if name.strip().lstrip("@")}


def _earlier_winners(count: int) -> set[str]:
    return {winner["username"] for entry in history()[:max(0, count)] for winner in entry["winners"] if winner["status"] == "confirmed"}


def _standing(username: str) -> tuple[int, int]:
    """A viewer's level and the minutes they have watched."""
    row = Viewer.query.filter_by(username=username).first()
    return (economy.level_for(row.total_earned or 0), row.watch_time or 0) if row else (1, 0)


def tickets(settings: dict, entrant: dict, support: list | None = None) -> int:
    likes, coins = support or (0, 0)
    count = 1 + (settings["extra_subscriber"] if entrant.get("subscriber") else 0) + (settings["extra_follower"] if entrant.get("follower") else 0)
    count += settings["extra_level"] * max(0, entrant.get("level", 1) - 1)
    if settings["likes_ticket"] > 0:
        count += likes // settings["likes_ticket"]
    if settings["gift_ticket"] > 0:
        count += coins // settings["gift_ticket"]
    return max(1, min(count, max(1, settings["tickets_most"])))


def _why_not(settings: dict, game: dict, event: dict, level: int, minutes: int) -> str | None:
    """Why this viewer cannot enter, as a short word the dashboard counts; None if they can."""
    username, roles = event["username"], event.get("roles") or {}
    if username.lower() in _names(settings["blocked"]) or username.lower() == (get_settings().tiktok_username or "").lower():
        return "blocked"
    if settings["skip_moderators"] and roles.get("moderator"):
        return "moderator"
    if settings["who"] == "subscribers" and not roles.get("subscriber"):
        return "subscribers"
    if settings["who"] == "fan_club" and as_int(roles.get("fan_level")) < settings["fan_level"]:
        return "fan_club"
    if settings["who"] == "followers" and not (roles.get("follower") or roles.get("subscriber")):
        return "followers"
    if level < settings["min_level"]:
        return "level"
    if minutes < settings["min_minutes"]:
        return "minutes"
    if settings["skip_winners"] and username in _earlier_winners(settings["skip_winners"]):
        return "winner"
    if settings["most"] and len(game["entrants"]) >= settings["most"]:
        return "full"
    if settings["price"] and economy.balance(username) < settings["price"]:
        return "coins"
    return None


def _person(entrant: dict) -> dict:
    return {"username": entrant["username"], "nickname": entrant["nickname"], "avatar_url": avatar_for(entrant["username"], entrant.get("avatar") or None)}


def _odds(settings: dict, game: dict) -> dict:
    """Every entrant's tickets, and all tickets together."""
    held = {name: tickets(settings, entrant, game["support"].get(name)) for name, entrant in game["entrants"].items()}
    return {"held": held, "all": sum(held.values())}


# ── What the pages are told ─────────────────────────────────────────────────

def terms(settings: dict) -> dict:
    """What an entry costs and whom the giveaway is for, for everybody to see before they type the word."""
    return {"price": settings["price"], "currency": economy.config_dict()["currency_name"], "who": settings["who"], "level": settings["min_level"] if settings["min_level"] > 1 else 0,
            "minutes": settings["min_minutes"]}


def _terms_said(settings: dict) -> str:
    """The same for the chatbot, one short sentence each. The price comes first."""
    given = terms(settings)
    said = []
    if given["price"]:
        said.append(i18n.said("Entering costs {price} {currency}.", price=given["price"], currency=given["currency"]))
    if given["who"] == "followers":
        said.append(i18n.said("Only followers can enter."))
    elif given["who"] == "subscribers":
        said.append(i18n.said("Only subscribers can enter."))
    elif given["who"] == "fan_club":
        said.append(i18n.said("Only members of the Fan Club can enter."))
    if given["level"]:
        said.append(i18n.said("You need level {level}.", level=given["level"]))
    if given["minutes"]:
        said.append(i18n.said("You need {minutes} min of watch time.", minutes=given["minutes"]))
    return " ".join(said)


def _stand_in(game: dict, winner: dict) -> dict | None:
    """Whoever was drawn in place of this winner and is still in."""
    return next((other for other in game["winners"] if other is not winner and other["place"] == winner["place"] and other["status"] not in ("missed", "replaced")), None)


def _choices(game: dict, winner: dict) -> dict:
    """What the streamer can do about a winner: say they are here, draw somebody else. One prize never gets two winners."""
    stand_in = _stand_in(game, winner)
    return {"here": winner["status"] == "waiting" or (winner["status"] == "missed" and not (stand_in and stand_in["status"] == "confirmed")),
            "again": winner["status"] != "replaced" and not stand_in}


def public() -> dict:
    with _lock:
        settings, game, real = config(), _load(), clock()
        at = standstill.now_of(game, real)
        latest = sorted(game["entrants"].values(), key=lambda entrant: entrant["at"])[-LATEST:]
        left = None
        if game["phase"] == "open" and game["ends_at"]:
            left = game["paused"] if game["paused"] else max(0.0, game["ends_at"] - at)
        return {
            "phase": game["phase"], "number": game["number"], "prize": game["prize"], "prize_coins": game["prize_coins"], "word": game["word"] or word_of(settings["word"]),
            "count": len(game["entrants"]), "latest": [_person(entrant) for entrant in reversed(latest)], "left": left, "paused": bool(game["paused"]),
            "refused": dict(game["refused"]), "claim_seconds": settings["claim_seconds"], "held": bool(game["still"]),
            "terms": terms(settings), "paid_out": bool(game["prize_coins"]) and any(winner["paid"] for winner in game["winners"]),
            "span": max(0.0, game["ends_at"] - game["opened_at"]) if game["ends_at"] else 0.0, "sound": {"on": settings["sound"], "volume": settings["volume"]},
            "winners": [{**_person(winner), "status": winner["status"], "left": max(0.0, winner["until"] - at) if winner["status"] == "waiting" else 0,
                         "shows_in": max(0.0, winner["reveal_at"] - real), "chance": winner["chance"], **_choices(game, winner)} for winner in game["winners"]],
        }


def _announce(event: str, **extra) -> None:
    emit("giveaway_updated", {"state": public(), "event": event, **extra})


def _say(kind: str, game: dict, settings: dict, winner: dict | None = None) -> None:
    """What the chatbot tells chat, in the language of the audience."""
    if not settings["announce"]:
        return
    values = {"prize": game["prize"], "word": game["word"], "count": len(game["entrants"]), "winner": (winner or {}).get("nickname", ""), "seconds": settings["claim_seconds"]}
    text = {
        "open": i18n.said("A giveaway has started: {prize}. Type {word} to enter.", **values),
        "remind": i18n.said("Type {word} to win: {prize}. {count} are in so far.", **values),
        "last": i18n.said("Last call: type {word} now to enter.", **values),
        "closed": i18n.said("The entries are closed. {count} viewers are in.", **values),
        "drawn": i18n.said("{winner} was drawn. Write something in chat within {seconds} seconds to win.", **values),
        "won": i18n.said("{winner} wins: {prize}", **values),
        "missed": i18n.said("{winner} did not answer in time. Somebody else is drawn.", **values),
        "cancelled": i18n.said("The giveaway was cancelled.", **values),
    }[kind]
    rules = _terms_said(settings) if kind in ("open", "remind") else ""
    if rules and len(text) + 1 + len(rules) <= LINE_MOST:
        text, rules = text + " " + rules, ""
    for line in filter(None, (text, rules)):           # what does not fit into one message is a message of its own
        _tell_chat(line, settings)


def _tell_chat(text: str, settings: dict) -> None:
    try:
        chatbot.say(text, speak=settings["speak"])
    except Exception:  # noqa: BLE001 - a giveaway goes on when a line cannot be said
        logger.exception("The chatbot could not announce the giveaway")


# ── Entering ────────────────────────────────────────────────────────────────

def on_chat(event: dict) -> bool:
    """A chat message. True if it was a word of the giveaway (the chatbot and the speech then leave it alone)."""
    with _lock:
        settings, game = config(), _load()
        username, message = event["username"], (event.get("message") or "").strip()
        first = message.lower().split()[:1]
        if settings["mod_commands"] and first == ["!giveaway"] and (event.get("roles") or {}).get("moderator"):
            action = (message.lower().split()[1:2] or [""])[0]
            problem = _ACTIONS[action]({}) if action in BY_RULE else None
            if problem:                                # said where the moderator and the streamer look
                notify(problem, "error")
                if settings["announce"]:
                    _tell_chat(i18n.said(problem), settings)
            return True
        if game["phase"] in ("draw", "claim"):
            for winner in game["winners"]:
                if winner["username"] == username and winner["status"] == "waiting":
                    _confirm(game, settings, winner)
                    break
        if game["phase"] in ("closed", "draw", "claim"):       # typed too late; a word that is ordinary speech counts only when it stands alone
            return first == [game["word"]] and (game["word"].startswith("!") or message.lower() == game["word"])
        if game["phase"] != "open" or first != [game["word"]]:
            return False
        if username in game["entrants"]:
            return True
        level, minutes = _standing(username)
        reason = _why_not(settings, game, event, level, minutes)
        if reason:
            if reason not in game["turned"].setdefault(username, []):          # viewers are counted, not how often they tried
                game["turned"][username].append(reason)
                game["refused"][reason] = game["refused"].get(reason, 0) + 1
                _marks["dirty"] = True
            emit("giveaway_refused", {"username": username, "nickname": event.get("nickname") or username, "reason": reason, "refused": dict(game["refused"])})
            return True
        paid = 0
        if settings["price"]:
            if not economy.spend(username, settings["price"], "giveaway"):
                return True
            db.session.commit()
            paid = settings["price"]
        roles = event.get("roles") or {}
        entrant = {"username": username, "nickname": event.get("nickname") or username, "avatar": event.get("avatar_remote") or "", "at": clock(),
                   "follower": bool(roles.get("follower") or roles.get("subscriber")), "subscriber": bool(roles.get("subscriber")), "level": level, "paid": paid}
        game["entrants"][username] = entrant
        _marks["dirty"] = True
        if paid:
            _note_paid(game, entrant)
        emit("giveaway_entered", {"entrant": _person(entrant), "count": len(game["entrants"])})
        if settings["most"] and len(game["entrants"]) >= settings["most"]:
            _close(game, settings)
        return True


def _support(event: dict, slot: int, amount: int) -> None:
    with _lock:
        game = _load()
        if game["phase"] == "open" and amount > 0:
            game["support"].setdefault(event["username"], [0, 0])[slot] += amount
            _marks["dirty"] = True


def on_like(event: dict) -> None:
    _support(event, 0, as_int(event.get("count"), 1))


def on_gift(event: dict) -> None:
    _support(event, 1, as_int(event.get("diamonds_total"), 0))


# ── Closing, drawing, settling ──────────────────────────────────────────────

def _close(game: dict, settings: dict, tell: bool = True) -> None:
    game.update(phase="closed", ends_at=0.0, paused=0.0, closed_at=clock())
    _save()
    if tell:
        _say("closed", game, settings)
    _announce("closed")
    if settings["draw_itself"] and game["entrants"]:
        draw({})


def _pick(game: dict, settings: dict, place: int = 0) -> dict | None:
    """Draw one entrant who is not a winner yet, for one of the prizes; more tickets, more chance."""
    taken = {winner["username"] for winner in game["winners"]}
    odds = _odds(settings, game)
    pool = [(name, held) for name, held in odds["held"].items() if name not in taken]
    if not pool:
        return None
    at = _rng.random() * sum(held for _name, held in pool)
    chosen = pool[-1][0]
    for name, held in pool:
        at -= held
        if at < 0:
            chosen = name
            break
    entrant = game["entrants"][chosen]
    return {"username": chosen, "nickname": entrant["nickname"], "avatar": entrant.get("avatar") or "", "status": "drawn", "reveal_at": 0.0, "until": 0.0, "place": place,
            "tickets": odds["held"][chosen], "chance": round(odds["held"][chosen] / max(1, odds["all"]) * 100, 2), "paid": False}


def _reel(game: dict) -> list[dict]:
    """Some entrants for the page's animation: the names that rush past before a winner stands still."""
    names = list(game["entrants"])
    return [_person(game["entrants"][name]) for name in _rng.sample(names, min(24, len(names)))]


def draw(_data: dict) -> str | None:
    """Draw the winners. Open entries are closed first."""
    settings, game = config(), _load()
    if game["phase"] not in ("open", "closed"):
        return "There is nothing to draw right now."
    if not game["entrants"]:
        return "Nobody has entered yet."
    game.update(phase="draw", ends_at=0.0, paused=0.0, winners=[])
    at = clock()
    for index in range(min(settings["winners"], len(game["entrants"]))):
        winner = _pick(game, settings, index)
        winner["reveal_at"] = at + REEL_SECONDS * (index + 1)
        game["winners"].append(winner)
    _save()
    _announce("draw", reel=_reel(game), seconds=REEL_SECONDS)
    return None


def _confirm(game: dict, settings: dict, winner: dict) -> None:
    winner.update(status="confirmed", until=0.0)
    _say("won", game, settings, winner)
    _marks["dirty"] = True
    _announce("confirmed", username=winner["username"])
    _settle(game, settings)


def _replace(game: dict, settings: dict, out: dict) -> bool:
    """Somebody else is drawn in place of a winner who is out. False if nobody is left."""
    winner = _pick(game, settings, out["place"])
    if not winner:
        return False
    winner["reveal_at"] = clock() + REEL_SECONDS
    game["winners"].append(winner)
    game["phase"] = "draw"
    _announce("redraw", reel=_reel(game), seconds=REEL_SECONDS)
    return True


def _settle(game: dict, settings: dict) -> None:
    """When every winner is settled the giveaway is over: prizes in coins are paid, the rule runs, the history gets its line."""
    if not game["winners"] or any(winner["status"] not in SETTLED for winner in game["winners"]):
        return
    from . import actions  # late: the rules know this module too
    game["phase"] = "done"
    for winner in game["winners"]:
        if winner["status"] != "confirmed" or winner["paid"]:
            continue
        winner["paid"] = True
        if game["prize_coins"]:
            economy.earn(winner["username"], game["prize_coins"], "giveaway", winner["nickname"], counts_for_level=False)
        if settings["rule_id"]:
            actions.run_rule(settings["rule_id"], {"type": "giveaway", "username": winner["username"], "nickname": winner["nickname"],
                                                   "avatar_url": avatar_for(winner["username"], winner["avatar"] or None), "message": game["prize"]})
    db.session.commit()
    entry = {"number": game["number"], "at": iso(now()), "prize": game["prize"], "prize_coins": game["prize_coins"], "entrants": len(game["entrants"]),
             "winners": [{"username": winner["username"], "nickname": winner["nickname"], "status": winner["status"]} for winner in game["winners"]]}
    earlier = history()
    handed = next((old.get("handed", False) for old in earlier if old["number"] == game["number"]), False)
    cfg_set("giveaway_history", {"list": ([{**entry, "handed": handed}] + [old for old in earlier if old["number"] != game["number"]])[:HISTORY_MOST]})
    _save()
    _announce("done")


def _move_on(game: dict, seconds: float) -> None:
    """The moments of a giveaway that has stood still. When a winner is shown is not one of them: that needs no answer."""
    for key in ("opened_at", "ends_at", "reminded"):
        if game[key]:
            game[key] += seconds
    for winner in game["winners"]:
        if winner["until"]:
            winner["until"] += seconds


def tick(at: float | None = None) -> None:
    """Half a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        at = at or clock()
        _watched.look(at, running=game["phase"] in ("open", "draw", "claim"))
        moved = _watched.move(game) if game["phase"] != "idle" else None
        if moved is not None:
            _move_on(game, moved)
            _save()
            _announce("clock")
        if game["phase"] == "closed" and settings["draw_itself"] and not game["entrants"] and at - game["closed_at"] >= EMPTY_SECONDS:
            game["phase"] = "idle"                     # nobody entered and nobody has to decide anything: the empty card leaves the stream
            _save()
            _announce("cleared")
        elif game["phase"] == "open" and not game["paused"] and not game["still"]:
            left = game["ends_at"] - at if game["ends_at"] else None
            if left is not None and left <= 0:
                _close(game, settings)
            else:
                if left is not None and left <= 60 and not game["called"] and game["ends_at"] - game["opened_at"] > 90:
                    game["called"] = True
                    _say("last", game, settings)
                    _announce("last")
                every = settings["remind_minutes"] * 60
                if every and at - game["reminded"] >= every and (left is None or left > 75):
                    game["reminded"] = at
                    _say("remind", game, settings)
        elif game["phase"] in ("draw", "claim"):
            changed = False
            for winner in list(game["winners"]):
                if winner["status"] == "drawn" and at >= winner["reveal_at"]:
                    changed = True
                    if settings["claim_seconds"] > 0:
                        winner.update(status="waiting", until=standstill.now_of(game, at) + settings["claim_seconds"])
                        _say("drawn", game, settings, winner)
                    else:
                        winner["status"] = "confirmed"
                        _say("won", game, settings, winner)
                elif winner["status"] == "waiting" and not game["still"] and at >= winner["until"]:
                    changed = True
                    winner["status"] = "missed"
                    _say("missed", game, settings, winner)
                    _replace(game, settings, winner)
            if changed:
                if any(winner["status"] == "waiting" for winner in game["winners"]) and not any(winner["status"] == "drawn" for winner in game["winners"]):
                    game["phase"] = "claim"
                _marks["dirty"] = True
                _announce("winners")
                _settle(game, settings)
        if _marks["dirty"] and at - _marks["saved"] >= 5:
            _save()


def _watch() -> None:
    while True:
        time.sleep(0.5)
        try:
            with app.app_context():
                tick()
        except Exception:  # noqa: BLE001
            logger.exception("Giveaway watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-giveaway", daemon=True).start()


# ── What the streamer can do ────────────────────────────────────────────────

def open_(_data: dict) -> str | None:
    """Start a giveaway with the settings as they are."""
    settings, game = config(), _load()
    if game["phase"] in ("open", "draw", "claim"):
        return "A giveaway is running already."
    if game["phase"] == "closed" and game["entrants"]:
        return "Draw the winners or cancel this giveaway first."
    at = clock()
    _watched.look(at)
    fresh = _fresh()
    fresh.update(number=game["number"] + 1, phase="open", prize=settings["prize"].strip() or i18n.said("A surprise"), prize_coins=settings["prize_coins"],
                 word=word_of(settings["word"]), opened_at=at, ends_at=at + settings["minutes"] * 60 if settings["minutes"] else 0.0, reminded=at)
    game.clear()
    game.update(fresh)
    _save()
    _say("open", game, settings)
    _announce("open")
    return None


def close(_data: dict) -> str | None:
    """Close the entries now."""
    settings, game = config(), _load()
    if game["phase"] != "open":
        return "No entries are open."
    _close(game, settings)
    return None


def more(data: dict) -> str | None:
    """More time to enter. Closed entries that were not drawn yet open again."""
    game = _load()
    seconds = as_int(data.get("seconds"), 60, 10, 3600)
    if game["phase"] == "closed":
        game.update(phase="open", ends_at=standstill.now_of(game, clock()) + seconds, called=False)
    elif game["phase"] == "open" and game["paused"]:
        game["paused"] += seconds
    elif game["phase"] == "open" and game["ends_at"]:
        game.update(ends_at=game["ends_at"] + seconds, called=False)
    else:
        return "There is no countdown to add time to."
    _save()
    _announce("more")
    return None


def pause(_data: dict) -> str | None:
    """Stop the countdown, or let it run again. Viewers can enter all the while."""
    game = _load()
    if game["phase"] != "open" or not (game["ends_at"] or game["paused"]):
        return "There is no countdown to pause."
    if game["paused"]:
        game.update(ends_at=standstill.now_of(game, clock()) + game["paused"], paused=0.0)
    else:
        game.update(paused=max(1.0, game["ends_at"] - standstill.now_of(game, clock())))
    _save()
    _announce("pause")
    return None


def redraw(data: dict) -> str | None:
    """A winner is out, and somebody else is drawn in their place."""
    settings, game = config(), _load()
    winner = next((entry for entry in game["winners"] if entry["username"] == str(data.get("username") or "") and entry["status"] != "replaced"), None)
    if game["phase"] not in ("draw", "claim", "done") or not winner:
        return "That winner cannot be drawn again."
    if _stand_in(game, winner):
        return "Somebody else was drawn in their place already."
    before = dict(winner)
    winner.update(status="replaced", until=0.0)
    if not _replace(game, settings, winner):
        winner.update(before)
        return "Nobody else has entered."
    _take_back(game, winner)
    db.session.commit()
    _save()
    return None


def _take_back(game: dict, winner: dict) -> None:
    """A winner who is out after all gives back the coins they were paid, as far as they still have them. Not committed."""
    if winner["paid"] and game["prize_coins"]:
        economy.spend(winner["username"], min(game["prize_coins"], economy.balance(winner["username"])), "giveaway")
    winner["paid"] = False


def confirm(data: dict) -> str | None:
    """The streamer says a winner is there, without a chat message."""
    settings, game = config(), _load()
    winner = next((entry for entry in game["winners"] if entry["username"] == str(data.get("username") or "") and entry["status"] in ("waiting", "missed")), None)
    if game["phase"] not in ("draw", "claim", "done") or not winner:
        return "That winner cannot be confirmed."
    stand_in = _stand_in(game, winner)
    if stand_in and stand_in["status"] == "confirmed":
        return "Somebody else has won in their place already."
    if stand_in:                                       # one prize, one winner: whoever was drawn in the meantime steps back
        game["winners"].remove(stand_in)
        if not any(entry["status"] == "drawn" for entry in game["winners"]):
            game["phase"] = "claim"                    # the draw on show was theirs: the others who have to answer are to be seen again
    _confirm(game, settings, winner)
    return None


def _refund(entrant: dict) -> None:
    if entrant.get("paid"):
        economy.earn(entrant["username"], entrant["paid"], "giveaway", entrant["nickname"], counts_for_level=False)
        entrant["paid"] = 0


def remove(data: dict) -> str | None:
    """Take an entrant out. What they paid to enter goes back to them."""
    game = _load()
    entrant = game["entrants"].get(str(data.get("username") or ""))
    if game["phase"] not in ("open", "closed") or not entrant:
        return "That viewer is not in the giveaway."
    _refund(entrant)
    db.session.commit()
    del game["entrants"][entrant["username"]]
    _save()
    _announce("removed")
    return None


def leave(usernames) -> None:
    """These viewers are ignored from now on. One who entered is taken out while nobody is drawn yet; a winner cannot answer any more."""
    with _lock:
        for username in usernames:
            remove({"username": username})


def cancel(_data: dict) -> str | None:
    """End the giveaway without winners. What viewers paid to enter goes back to them, and so do prizes that were paid out
    before a winner was drawn again."""
    settings, game = config(), _load()
    if game["phase"] in ("idle", "done"):
        return "No giveaway is running."
    earlier = [entry for entry in history() if entry["number"] != game["number"]]
    if len(earlier) < len(history()):                  # it was over once, and a winner was being drawn again
        for winner in game["winners"]:
            _take_back(game, winner)
        db.session.commit()
        cfg_set("giveaway_history", {"list": earlier})
    for entrant in game["entrants"].values():
        _refund(entrant)
    db.session.commit()
    game.update(phase="idle", entrants={}, support={}, winners=[], ends_at=0.0, paused=0.0)
    _save()
    _say("cancelled", game, settings)
    _announce("cancelled")
    return None


def clear(_data: dict) -> str | None:
    """Take the finished giveaway off the screen."""
    game = _load()
    if game["phase"] != "done":
        return "There is no finished giveaway to clear."
    game.update(phase="idle", entrants={}, support={}, winners=[])
    _save()
    _announce("cleared")
    return None


_ACTIONS = {"open": open_, "close": close, "more": more, "pause": pause, "draw": draw, "redraw": redraw, "confirm": confirm, "remove": remove,
            "cancel": cancel, "clear": clear}
BY_RULE = ("open", "close", "draw")          # what a rule can do, and with it a hotkey, a Stream Deck button and the dock


def by_rule(action: str) -> str:
    """One of the streamer's rules opens the giveaway, closes its entries or draws."""
    with _lock:
        problem = _ACTIONS[action]({})
    if problem:
        raise RuntimeError(problem)
    return {"open": "Giveaway opened", "close": "Entries closed", "draw": "Winners drawn"}[action]


_NUMBERS = {"prize_coins": (0, 1_000_000_000), "fan_level": (1, 1000), "min_level": (0, 999), "min_minutes": (0, 100_000), "skip_winners": (0, 50), "price": (0, 1_000_000_000),
            "most": (0, 100_000), "extra_subscriber": (0, 50), "extra_follower": (0, 50), "extra_level": (0, 10), "likes_ticket": (0, 1_000_000),
            "gift_ticket": (0, 1_000_000), "tickets_most": (1, 1000), "minutes": (0, 240), "winners": (1, 50), "claim_seconds": (0, 600),
            "remind_minutes": (0, 60), "rule_id": (0, 2_000_000_000), "volume": (0, 100)}
_SWITCHES = ("skip_moderators", "draw_itself", "announce", "speak", "mod_commands", "sound")


def _changes(data: dict, current: dict) -> dict:
    changes = {key: as_int(data[key], current[key], low, high) for key, (low, high) in _NUMBERS.items() if key in data}
    changes.update({key: bool(data[key]) for key in _SWITCHES if key in data})
    if "prize" in data:
        changes["prize"] = str(data["prize"]).strip()[:120]
    if "word" in data:
        changes["word"] = word_of(data["word"])
    if "blocked" in data:
        changes["blocked"] = str(data["blocked"])[:4000]
    if data.get("who") in WHO:
        changes["who"] = data["who"]
    return changes


def _entrants() -> list[dict]:
    settings, game = config(), _load()
    odds = _odds(settings, game)
    return [{**_person(entrant), "tickets": odds["held"][name], "chance": round(odds["held"][name] / max(1, odds["all"]) * 100, 2),
             "follower": entrant["follower"], "subscriber": entrant["subscriber"], "level": entrant["level"]}
            for name, entrant in sorted(game["entrants"].items(), key=lambda item: item[1]["at"])]


@app.route("/api/giveaway")
def api_giveaway():
    shown = config()
    if under_the_name():
        shown.pop("blocked")                            # who may not win is nothing an overlay needs
    return ok(state=public(), config=shown)


@app.route("/api/giveaway/config", methods=["POST"])
def api_giveaway_config():
    with _lock:
        cfg_update("giveaway", _changes(body(), config()), DEFAULTS)
        _announce("config")
        return ok(state=public(), config=config())


@app.route("/api/giveaway/entrants")
def api_giveaway_entrants():
    with _lock:
        return ok(entrants=_entrants())


@app.route("/api/giveaway/pool")
def api_giveaway_pool():
    """Everybody in the pool with their tickets, for the page's galaxy: [username, tickets], and the name too while
    the pool is small enough to write names next to the stars. Winners are always among them."""
    with _lock:
        settings, game = config(), _load()
        held = _odds(settings, game)["held"]
        names = [winner["username"] for winner in game["winners"] if winner["username"] in held]
        names += [name for name in held if name not in names][:max(0, POOL_MOST - len(names))]
        named = len(held) <= NAMED_MOST
        return ok(stars=[[name, held[name]] + ([game["entrants"][name]["nickname"]] if named else []) for name in names], all=len(held))


@app.route("/api/giveaway/history")
def api_giveaway_history():
    return ok(history=history())


@app.route("/api/giveaway/history/<int:number>", methods=["POST"])
def api_giveaway_handed(number):
    with _lock:
        entries = history()
        entry = next((old for old in entries if old["number"] == number), None)
        if not entry:
            return fail("That giveaway is not in the history.", 404)
        entry["handed"] = bool(body().get("handed"))
        cfg_set("giveaway_history", {"list": entries})
        return ok(history=entries)


def _cell(text) -> str:
    """A name or a prize as a cell of a spreadsheet: always read as text, also when it starts like a formula. Some spreadsheets
    begin a new cell at a semicolon, and pass over blanks and quotation marks in front."""
    return re.sub(r"(^|[;\t\r\n\"])( *[=+\-@])", r"\1'\2", str(text))


@app.route("/api/giveaway/history.csv")
def api_giveaway_export():
    sheet = io.StringIO()
    rows = csv.writer(sheet)
    rows.writerow(["giveaway", "date", "prize", "entrants", "winner", "username", "status", "handed over"])
    for entry in history():
        for winner in entry["winners"]:
            rows.writerow([entry["number"], entry["at"], _cell(entry["prize"]), entry["entrants"], _cell(winner["nickname"]), _cell(winner["username"]), winner["status"],
                           "yes" if entry.get("handed") else "no"])
    text = sheet.getvalue().encode("utf-8-sig")        # the mark in front makes spreadsheets read names with accents right
    return app.response_class(text, mimetype="text/csv", headers={"Content-Disposition": "attachment; filename=tiknova-giveaways.csv"})


@app.route("/api/giveaway/presets", methods=["GET", "POST"])
def api_giveaway_presets():
    from flask import request
    with _lock:
        saved = presets()
        if request.method == "POST":
            data = body()
            name = str(data.get("name") or "").strip()[:60]
            if not name:
                return fail("Give the preset a name.")
            if data.get("remove"):
                saved.pop(name, None)
            elif data.get("load"):
                if name not in saved:
                    return fail("There is no preset with that name.", 404)
                cfg_update("giveaway", _changes(saved[name], config()), DEFAULTS)
                _announce("config")
            else:
                saved[name] = {key: value for key, value in config().items() if key in DEFAULTS}
            cfg_set("giveaway_presets", {"saved": saved})
        return ok(presets=sorted(saved), config=config(), state=public())


@app.route("/api/giveaway/<action>", methods=["POST"])
def api_giveaway_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())
