"""Viewers and their coins: how they earn, spend and send them, and their levels.

Every change of a balance goes through ``earn`` or ``spend``, which keep the
transaction log, the level and the overlays in step. The sum itself is done by
the database ("ten more than there is"), never here: rules, games and events
change balances at the same moment, and a sum done in Python would write over
what somebody else added meanwhile.
"""
import threading
import time

from flask import request
from sqlalchemy.dialects.sqlite import insert

from . import goals, i18n, logbook, moderation, room, streams
from .core import (ChatMessage, EconomyConfig, LiveEvent, Transaction, Viewer, app, as_int, body, cfg_get, cfg_update, db, emit, fail, iso,
                   now, ok)
from .state import avatar_for, forget_avatars, lastx_forget, run_async, session

EXTRA_DEFAULTS = {
    "coins_per_follow": 0,
    "coins_per_share": 0,
    "coins_per_100_likes": 0,
    "coins_per_message": 0,
    "subscriber_multiplier": 1,   # subscribers earn this many times as much
    "level_points": 100,          # coins needed for level 2
    "level_factor": 150,          # each further level needs this many percent of the one before
    "announce_levels": False,     # let the chatbot announce a new level
}
MAX_TRANSACTIONS = 5000

_board_lock = threading.Lock()
_board_dirty = False
_like_buckets: dict[str, int] = {}
unsaved_likes: dict[str, int] = {}     # likes of the last seconds, stored in batches by the event pipeline
_level_listeners = []  # fn(people) with people = [(username, nickname, level)], set by modules that react to a new level
_made_up: set[str] | None = None   # who was only ever seen in test events, see note_test()
LEVEL_UPS_SHOWN = 3    # more new levels at the same moment than this are not shown one by one


def config() -> EconomyConfig:
    row = EconomyConfig.query.first()
    if not row:
        row = EconomyConfig()
        db.session.add(row)
        db.session.commit()
    return row


def config_dict() -> dict:
    row = config()
    data = {
        "currency_name": row.currency_name or "Coins",
        "coins_per_minute": row.coins_per_minute or 0,
        "coins_per_gift_diamond": row.coins_per_gift_diamond or 0,
    }
    data.update(cfg_get("economy", EXTRA_DEFAULTS))
    return data


def level_for(total_earned: int, settings: dict | None = None) -> int:
    """The level reached with this many coins earned in total. Level 1 is the start;
    every level needs more than the one before."""
    settings = settings or cfg_get("economy", EXTRA_DEFAULTS)
    need = max(1, as_int(settings.get("level_points"), 100, 1))
    factor = max(100, as_int(settings.get("level_factor"), 150, 100)) / 100
    level, left = 1, max(0, total_earned or 0)
    while left >= need and level < 999:
        left -= need
        level += 1
        need = max(1, int(need * factor))
    return level


def on_level_up(listener) -> None:
    _level_listeners.append(listener)


def _blank(username: str) -> dict:
    """The values of a viewer seen for the first time."""
    return {"username": username, "coins": 0, "watch_time": 0, "total_gifts_coins": 0, "total_likes": 0, "total_messages": 0, "total_earned": 0,
            "made_up": username in made_up()}


def viewer(username: str, nickname: str | None = None, avatar_url: str | None = None) -> Viewer:
    """Find or create the viewer row (not committed). Two rules may greet the same newcomer at the same moment, so whoever
    comes second finds the row of the first."""
    row = Viewer.query.filter_by(username=username).first()
    if not row:
        db.session.execute(insert(Viewer).values(_blank(username)).on_conflict_do_nothing())
        row = Viewer.query.filter_by(username=username).first()
    if nickname:
        row.nickname = nickname
    if avatar_url:
        row.avatar_url = avatar_url
    row.last_seen = now()
    return row


def mark_board_dirty() -> None:
    global _board_dirty
    with _board_lock:
        _board_dirty = True


def flush_board() -> None:
    """Tell leaderboards to refresh, at most once per call (the caller throttles)."""
    global _board_dirty
    with _board_lock:
        if not _board_dirty:
            return
        _board_dirty = False
    emit("leaderboard_changed", {})


def _log(username: str, delta: int, reason: str) -> None:
    db.session.add(Transaction(username=username, delta=delta, reason=reason[:80]))


def why(reason: str, code: str) -> str:
    """What coins came or went for, for people to read in the language ``code``. What is not known here is the name of a game."""
    if reason.startswith("back: ") or reason.endswith(" given back"):
        return i18n.t("coins given back", code)
    if reason.startswith('rule "'):
        return reason[6:-1]                           # as the streamer called it
    for start, text in (("sent to @", i18n.t("to @{name}", code)), ("from @", i18n.t("from @{name}", code))):
        if reason.startswith(start):
            return text.replace("{name}", reason[len(start):])
    known = {
        "gift": i18n.t("for a gift", code), "follow": i18n.t("for following", code), "like": i18n.t("for likes", code), "share": i18n.t("for sharing", code),
        "chat": i18n.t("for chatting", code), "rule": i18n.t("a reward", code), "wheel": i18n.t("Wheel of Fortune", code), "wheel prize": i18n.t("Wheel of Fortune", code),
        "points drop": i18n.t("Points Drop", code), "giveaway": i18n.t("Giveaway", code), "set by the streamer": i18n.t("from the streamer", code),
        "spent": i18n.t("a chat command", code), "song request": i18n.t("a song request", code), "text-to-speech": i18n.t("Text-to-Speech", code),
    }
    return known.get(reason) or i18n.t(reason, code)


def _announce(row: Viewer, delta: int, reason: str) -> None:
    if moderation.is_ignored(row.username):           # gets back what was paid, but not on the stream
        return
    emit("coins_changed", {"username": row.username, "nickname": row.nickname or row.username,
                           "avatar_url": avatar_for(row.username, row.avatar_url), "delta": delta, "reason": reason, "why": why(reason, i18n.audience()),
                           "coins": row.coins or 0, "currency": config().currency_name or "Coins"})
    mark_board_dirty()


def _more(column, amount: int):
    """``column`` with ``amount`` added, worked out by the database. Old rows may have nothing in it."""
    return db.func.coalesce(column, 0) + amount


def _subscriber_factor(settings: dict) -> int:
    return max(1, as_int(settings.get("subscriber_multiplier"), 1, 1, 100))


def _tell_levels(people: list[tuple[str, str, int]]) -> None:
    """Somebody reached a new level. When many do in the same minute, only a few get the big show."""
    for username, nickname, level in people[:LEVEL_UPS_SHOWN]:
        emit("level_up", {"username": username, "nickname": nickname, "level": level})
    if people:
        for listener in _level_listeners:
            listener(people)


def earn(username: str, amount: int, reason: str, nickname: str | None = None, avatar_url: str | None = None,
         subscriber: bool = False, counts_for_level: bool = True) -> int:
    """Give coins to a viewer. Subscribers get their bonus. Returns what was added. Not committed."""
    if amount <= 0 or not username:
        return 0
    settings = cfg_get("economy", EXTRA_DEFAULTS)
    if subscriber:
        amount *= _subscriber_factor(settings)
    row = viewer(username, nickname, avatar_url)
    row.coins = _more(Viewer.coins, amount)
    if counts_for_level:
        row.total_earned = _more(Viewer.total_earned, amount)
    db.session.flush()                                # done now, and nobody else writes before this is committed
    _log(username, amount, reason)
    _announce(row, amount, reason)
    if counts_for_level:
        goals.later("points", amount)
        level = level_for(row.total_earned, settings)
        if level > level_for(row.total_earned - amount, settings):
            run_async(_tell_levels, [(username, row.nickname or username, level)])      # the chatbot stores what it says, and this is not to be stored yet
    return amount


def add_likes(people: list[tuple[str, str | None, str | None, int]]) -> None:
    """Add likes to many viewers in one go, given as (username, nickname, avatar, likes). Whoever is new is created. Not committed."""
    rows = [dict(_blank(username), nickname=nickname, avatar_url=avatar, total_likes=likes, last_seen=now()) for username, nickname, avatar, likes in people]
    added = insert(Viewer)
    db.session.execute(added.on_conflict_do_update(index_elements=["username"], set_={
        "total_likes": _more(Viewer.total_likes, added.excluded.total_likes), "last_seen": added.excluded.last_seen,
        "nickname": db.func.coalesce(added.excluded.nickname, Viewer.nickname), "avatar_url": db.func.coalesce(db.func.nullif(added.excluded.avatar_url, ""), Viewer.avatar_url)}), rows)


def balance(username: str) -> int:
    return db.session.query(Viewer.coins).filter_by(username=username).scalar() or 0


def spend(username: str, amount: int, reason: str = "spent") -> bool:
    """Take coins if the viewer has enough. Not committed."""
    if amount <= 0:
        return True
    enough = Viewer.query.filter(Viewer.username == username, Viewer.coins >= amount)
    if not enough.count() or not enough.update({Viewer.coins: Viewer.coins - amount}, synchronize_session=False):
        return False                                  # the second look is the one that counts: somebody may have been quicker
    row = Viewer.query.filter_by(username=username).populate_existing().first()
    _log(username, -amount, reason)
    _announce(row, -amount, reason)
    return True


def take(username: str, amount: int, reason: str) -> int:
    """Take coins, or whatever is left of them. Returns how many. Not committed."""
    for _ in range(5):                                # again if the viewer spent some in between
        some = min(amount, balance(username))
        if some <= 0 or spend(username, some, reason):
            return max(0, some)
    return 0


def _plain(name: str) -> str:
    return " ".join(name.lower().split()).lstrip("@").rstrip(" .,;:!?")


def find_viewer(words: list[str]) -> tuple[str, str | None]:
    """Whom somebody means who typed these words: the name the overlays show, which may be several words, or a TikTok username.
    Returns (username, None) or ("", why nobody was found). A shown name counts only if one viewer of this stream has it."""
    with session.lock:
        shown = [(username, _plain(profile["nickname"])) for username, profile in session.profiles.items()]
    for count in range(len(words), 0, -1):                         # the longest name first: "Luna Star" is not the viewer @luna
        name = _plain(" ".join(words[:count]))
        if count == 1:
            known = Viewer.query.filter(db.func.lower(Viewer.username) == name).first()
            username = known.username if known else next((username for username, _nickname in shown if username.lower() == name), None)
            if username:
                return username, None
        found = [username for username, nickname in shown if name and nickname == name]
        if len(found) == 1:
            return found[0], None
        if found:
            return "", i18n.said("More than one viewer is called {name}. Use the @username.", name=" ".join(words[:count]))
    return "", i18n.said("{name} has not been seen in this chat yet.", name="@" + words[0])


def send(sender: str, receiver: str, amount: int) -> str | None:
    """Move coins from one viewer to another, both given by username. Returns an error text or None. Not committed."""
    if amount <= 0:
        return i18n.said("The amount must be above zero.")
    if receiver.lower() == sender.lower():
        return i18n.said("You cannot send coins to yourself.")
    if not spend(sender, amount, f"sent to @{receiver}"):
        return i18n.said("You do not have that many.")
    earn(receiver, amount, f"from @{sender}", counts_for_level=False)
    return None


def on_gift(event: dict) -> None:
    diamonds = event.get("diamonds_total", 0)
    row = viewer(event["username"], event.get("nickname"), event.get("avatar_remote"))
    row.total_gifts_coins = (row.total_gifts_coins or 0) + diamonds
    earn(event["username"], diamonds * (config().coins_per_gift_diamond or 0), "gift", event.get("nickname"),
         event.get("avatar_remote"), subscriber=bool((event.get("roles") or {}).get("subscriber")))
    mark_board_dirty()


def on_event(event: dict) -> None:
    """Coins for following, sharing, liking and chatting, as set up. Not committed."""
    settings = cfg_get("economy", EXTRA_DEFAULTS)
    kind, username = event["type"], event["username"]
    amount = 0
    if kind == "follow":
        amount = settings["coins_per_follow"]
    elif kind == "share":
        amount = settings["coins_per_share"]
    elif kind == "chat":
        amount = settings["coins_per_message"]
    elif kind == "like" and settings["coins_per_100_likes"]:
        bucket = _like_buckets.get(username, 0) + event.get("count", 1)
        hundreds, _like_buckets[username] = divmod(bucket, 100)
        amount = settings["coins_per_100_likes"] * hundreds
    if amount > 0:
        earn(username, amount, kind, event.get("nickname"), event.get("avatar_remote"),
             subscriber=bool((event.get("roles") or {}).get("subscriber")))


def tick_watch_time() -> None:
    """Once a minute: everyone active in the last five minutes earns watch time. The coins are left out of the coin log,
    which a busy stream would fill with nothing else."""
    active = session.active_users(300)
    if not active:
        return
    per_minute = config().coins_per_minute or 0
    settings = cfg_get("economy", EXTRA_DEFAULTS)
    subscribers = session.subscribers_here()
    earned, risen = 0, []
    for amount, usernames in ((per_minute, [name for name in active if name not in subscribers]),
                              (per_minute * _subscriber_factor(settings), [name for name in active if name in subscribers])):
        for start in range(0, len(usernames), 400):
            here = Viewer.username.in_(usernames[start:start + 400])
            Viewer.query.filter(here).update({Viewer.watch_time: _more(Viewer.watch_time, 1), Viewer.coins: _more(Viewer.coins, amount),
                                              Viewer.total_earned: _more(Viewer.total_earned, amount)}, synchronize_session=False)
            rows = db.session.query(Viewer.username, Viewer.nickname, Viewer.total_earned).filter(here).all() if amount else []
            db.session.commit()                       # in between, others get their turn
            earned += amount * len(rows)
            for username, nickname, total in rows:
                level = level_for(total, settings)
                if level > level_for(total - amount, settings):
                    risen.append((username, nickname or username, level))
    if earned:
        goals.add("points", earned)
        _tell_levels(sorted(risen, key=lambda person: -person[2]))
        db.session.commit()
        mark_board_dirty()


# ── Viewers who are only a test ──────────────────────────────────────────────
# "Test events" sends its made-up viewers through the real pipeline, so they get coins, levels and a place in the
# rankings. Whoever was never seen in a real stream is marked, so they can be taken out again before going live.


def made_up() -> set[str]:
    """The names that only test events have used so far. Needs an app context on first use."""
    global _made_up
    if _made_up is None:
        _made_up = {username for (username,) in db.session.query(Viewer.username).filter_by(made_up=True)}
    return _made_up


def note_test(username: str) -> None:
    """Something is tried out with this name. Unless this channel knows somebody who is called so, it is only a test. Needs an app context."""
    if Viewer.query.filter_by(username=username).first() is None:
        made_up().add(username)


def note_real(username: str) -> None:
    """Somebody with the name of a test viewer is really there. Not committed."""
    if username in made_up():
        made_up().discard(username)
        Viewer.query.filter_by(username=username).update({"made_up": False}, synchronize_session=False)


def forget_viewers(usernames: set[str]) -> None:
    """Take viewers out of everything TikNova stored about them and out of this stream's numbers. They start again from zero
    when they come back. Needs an app context."""
    from . import games, giveaway, home, shine, songs, wheel       # they import this module
    names = sorted(usernames)
    for feature in (giveaway, songs, wheel):          # what they paid for something still to come goes back first, and then with them
        feature.leave(usernames)
    for played in (home.game, shine.game):
        played.forget_viewers(usernames)
    for start in range(0, len(names), 400):
        some = names[start:start + 400]
        for table in (Viewer, Transaction, ChatMessage, LiveEvent):
            table.query.filter(table.username.in_(some)).delete(synchronize_session=False)
    # When the newest rows went, SQLite gives their numbers out again: what remembers a row by its number must not mean the next one.
    newest = {what: db.session.query(db.func.max(table.id)).scalar() or 0 for what, table in (("chat", ChatMessage), ("activity", LiveEvent))}
    db.session.commit()
    cleared = cfg_get("live_view")
    cfg_update("live_view", {what: min(cleared.get(what) or 0, number) for what, number in newest.items()})
    moderation.forget(after=newest["chat"])
    session.forget(usernames)
    room.leave_out(usernames)
    games.forget_viewers(usernames)
    streams.forget(usernames)
    lastx_forget(usernames)
    for username in usernames:
        _like_buckets.pop(username, None)
        unsaved_likes.pop(username, None)
    mark_board_dirty()
    emit("stats", session.snapshot())
    emit("gift_stats", session.gift_stats())


def rank_of(username: str) -> int:
    """Place of a viewer in the coin ranking, 0 if unknown."""
    row = Viewer.query.filter_by(username=username).first()
    if not row:
        return 0
    return Viewer.query.filter(Viewer.coins > (row.coins or 0)).count() + 1


def prune_transactions() -> None:
    count = Transaction.query.count()
    if count > MAX_TRANSACTIONS:
        cutoff = Transaction.query.order_by(Transaction.id.desc()).offset(MAX_TRANSACTIONS).first()
        if cutoff:
            Transaction.query.filter(Transaction.id <= cutoff.id).delete()
            db.session.commit()


def _row(v: Viewer, settings: dict | None = None) -> dict:
    return {
        "username": v.username,
        "nickname": v.nickname or v.username,
        "avatar_url": avatar_for(v.username, v.avatar_url),
        "made_up": bool(v.made_up),
        "coins": v.coins or 0,
        "level": level_for(v.total_earned or 0, settings),
        "total_earned": v.total_earned or 0,
        "watch_time": v.watch_time or 0,
        "total_gifts_coins": v.total_gifts_coins or 0,
        "total_likes": v.total_likes or 0,
        "total_messages": v.total_messages or 0,
    }


def leaderboard(kind: str, count: int) -> list[dict]:
    """The best viewers of one kind. Ignored ones are left out: the overlay shows names on stream."""
    away = moderation.ignored()
    return [row for row in _best(kind, count + len(away)) if row["username"].lower() not in away][:count]


def _best(kind: str, count: int) -> list[dict]:
    if kind in ("gifters", "likers"):
        return session.top(kind, count)
    if kind == "likeathon":
        from . import games
        return games.likeathon_top(count)
    column = {"alltime_gifters": Viewer.total_gifts_coins, "level": Viewer.total_earned}.get(kind, Viewer.coins)
    rows = Viewer.query.filter(column > 0).order_by(column.desc()).limit(count).all()
    settings = cfg_get("economy", EXTRA_DEFAULTS)
    return [{"username": v.username, "nickname": v.nickname or v.username, "avatar_url": avatar_for(v.username, v.avatar_url),
             "value": level_for(v.total_earned or 0, settings) if kind == "level" else getattr(v, column.key) or 0} for v in rows]


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/economy/config", methods=["GET", "POST"])
def api_economy_config():
    if request.method == "POST":
        data = body()
        row = config()
        if "currency_name" in data:
            row.currency_name = str(data["currency_name"]).strip()[:30] or "Coins"
        if "coins_per_minute" in data:
            row.coins_per_minute = as_int(data["coins_per_minute"], 1, 0, 100000)
        if "coins_per_gift_diamond" in data:
            row.coins_per_gift_diamond = as_int(data["coins_per_gift_diamond"], 1, 0, 100000)
        db.session.commit()
        changes = {}
        for key in ("coins_per_follow", "coins_per_share", "coins_per_100_likes", "coins_per_message"):
            if key in data:
                changes[key] = as_int(data[key], 0, 0, 100000)
        if "subscriber_multiplier" in data:
            changes["subscriber_multiplier"] = as_int(data["subscriber_multiplier"], 1, 1, 100)
        if "level_points" in data:
            changes["level_points"] = as_int(data["level_points"], 100, 1, 10_000_000)
        if "level_factor" in data:
            changes["level_factor"] = as_int(data["level_factor"], 150, 100, 1000)
        if "announce_levels" in data:
            changes["announce_levels"] = bool(data["announce_levels"])
        if changes:
            cfg_update("economy", changes, EXTRA_DEFAULTS)
        mark_board_dirty()
    return ok(config=config_dict())


@app.route("/api/economy/users")
def api_economy_users():
    search = (request.args.get("search") or "").strip().lower()
    sort = request.args.get("sort", "coins")
    column = {
        "coins": Viewer.coins, "watch_time": Viewer.watch_time, "gifts": Viewer.total_gifts_coins, "level": Viewer.total_earned,
        "likes": Viewer.total_likes, "messages": Viewer.total_messages, "recent": Viewer.last_seen,
    }.get(sort, Viewer.coins)
    query = Viewer.query
    if search:
        like = f"%{search}%"
        query = query.filter(db.or_(db.func.lower(Viewer.username).like(like), db.func.lower(Viewer.nickname).like(like)))
    total = query.count()
    rows = query.order_by(column.desc().nullslast()).limit(as_int(request.args.get("limit"), 100, 1, 500)).all()
    settings = cfg_get("economy", EXTRA_DEFAULTS)
    return ok(users=[_row(v, settings) for v in rows], total=total, tests=Viewer.query.filter_by(made_up=True).count(),
              currency=config_dict()["currency_name"])


@app.route("/api/economy/users/forget", methods=["POST"])
def api_economy_forget():
    """Remove one viewer (``username``) or all who were only made up for a test (``tests``)."""
    data = body()
    if data.get("tests"):
        usernames = {username for (username,) in db.session.query(Viewer.username).filter_by(made_up=True)}
    else:
        usernames = {username for (username,) in db.session.query(Viewer.username).filter_by(username=str(data.get("username") or ""))}
        if not usernames:
            return fail("Viewer not found.", 404)
    forget_viewers(usernames)
    return ok(removed=len(usernames))


@app.route("/api/economy/users/<username>/coins", methods=["POST"])
def api_economy_adjust(username):
    data = body()
    row = Viewer.query.filter_by(username=username).first()
    if not row:
        return fail("Viewer not found.", 404)
    if "set" in data:
        target = as_int(data["set"], 0, 0, 2_000_000_000)
        delta = target - (row.coins or 0)
    else:
        delta = max(-(row.coins or 0), as_int(data.get("delta"), 0, -2_000_000_000, 2_000_000_000))
    if delta > 0:
        earn(username, delta, "set by the streamer", counts_for_level=bool(data.get("counts_for_level")))
    elif delta < 0:
        spend(username, -delta, "set by the streamer")
    db.session.commit()
    return ok(user=_row(Viewer.query.filter_by(username=username).populate_existing().first()))


@app.route("/api/economy/transactions")
def api_economy_transactions():
    username = (request.args.get("username") or "").strip()
    query = Transaction.query
    if username:
        query = query.filter_by(username=username)
    rows = query.order_by(Transaction.id.desc()).limit(as_int(request.args.get("limit"), 100, 1, 500)).all()
    return ok(transactions=[{"id": t.id, "username": t.username, "delta": t.delta, "reason": t.reason, "why": why(t.reason, i18n.language()), "created_at": iso(t.created_at)} for t in rows])


@app.route("/api/economy/halve", methods=["POST"])
def api_economy_halve():
    """Take a share of every balance away (levels stay), to keep old savings from ruling the ranking."""
    percent = as_int(body().get("percent"), 50, 1, 100)
    Viewer.query.filter(Viewer.coins > 0).update({Viewer.coins: db.cast(Viewer.coins * (100 - percent) / 100, db.Integer)}, synchronize_session=False)
    db.session.add(Transaction(username="*", delta=0, reason=f"all balances reduced by {percent}%"))
    db.session.commit()
    mark_board_dirty()
    return ok()


@app.route("/api/economy/reset", methods=["POST"])
def api_economy_reset():
    """Set every balance to zero, or with ``everything`` forget all viewers."""
    if body().get("everything"):
        Viewer.query.delete()
        Transaction.query.delete()
        streams.forget()
        run_async(forget_avatars)
        if not logbook._live():
            session.reset()                         # who was in the last stream; one that is running goes on
            room.combos.open.clear()
            emit("stats", session.snapshot())
        room.let_go()
    else:
        Viewer.query.update({Viewer.coins: 0})
        db.session.add(Transaction(username="*", delta=0, reason="all balances set to zero"))
    db.session.commit()
    mark_board_dirty()
    return ok()


@app.route("/api/leaderboard")
def api_leaderboard():
    kind = request.args.get("kind", "gifters")
    if kind not in ("gifters", "likers", "coins", "alltime_gifters", "level", "likeathon"):
        kind = "gifters"
    count = as_int(request.args.get("count"), 5, 1, 50)
    return ok(kind=kind, rows=leaderboard(kind, count), currency=config_dict()["currency_name"], server_time=time.time())
