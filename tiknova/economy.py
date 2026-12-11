"""Viewers and their coins: how they earn, spend and send them, and their levels.

Every change of a balance goes through ``earn`` or ``spend``, which keep the
transaction log, the level and the overlays in step.
"""
import threading
import time

from flask import request

from . import goals
from .core import EconomyConfig, Transaction, Viewer, app, as_int, body, cfg_get, cfg_update, db, emit, fail, iso, now, ok
from .state import avatar_for, session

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
_level_listeners = []  # fn(username, nickname, level), set by modules that react to a new level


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


def viewer(username: str, nickname: str | None = None, avatar_url: str | None = None) -> Viewer:
    """Find or create the viewer row (not committed)."""
    row = Viewer.query.filter_by(username=username).first()
    if not row:
        row = Viewer(username=username, coins=0, watch_time=0, total_gifts_coins=0, total_likes=0, total_messages=0, total_earned=0)
        db.session.add(row)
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


def _announce(row: Viewer, delta: int, reason: str) -> None:
    emit("coins_changed", {"username": row.username, "nickname": row.nickname or row.username,
                           "avatar_url": avatar_for(row.username, row.avatar_url), "delta": delta, "reason": reason,
                           "coins": row.coins or 0, "currency": config().currency_name or "Coins"})
    mark_board_dirty()


def earn(username: str, amount: int, reason: str, nickname: str | None = None, avatar_url: str | None = None,
         subscriber: bool = False, counts_for_level: bool = True) -> int:
    """Give coins to a viewer. Subscribers get their bonus. Returns what was added. Not committed."""
    if amount <= 0 or not username:
        return 0
    settings = cfg_get("economy", EXTRA_DEFAULTS)
    if subscriber:
        amount *= max(1, as_int(settings.get("subscriber_multiplier"), 1, 1, 100))
    row = viewer(username, nickname, avatar_url)
    before = level_for(row.total_earned or 0, settings)
    row.coins = (row.coins or 0) + amount
    if counts_for_level:
        row.total_earned = (row.total_earned or 0) + amount
    _log(username, amount, reason)
    _announce(row, amount, reason)
    if counts_for_level:
        goals.add("points", amount)
    after = level_for(row.total_earned or 0, settings)
    if after > before:
        emit("level_up", {"username": username, "nickname": row.nickname or username, "level": after})
        for listener in _level_listeners:
            listener(username, row.nickname or username, after)
    return amount


def balance(username: str) -> int:
    row = Viewer.query.filter_by(username=username).first()
    return (row.coins or 0) if row else 0


def spend(username: str, amount: int, reason: str = "spent") -> bool:
    """Take coins if the viewer has enough. Not committed."""
    if amount <= 0:
        return True
    row = Viewer.query.filter_by(username=username).first()
    if not row or (row.coins or 0) < amount:
        return False
    row.coins -= amount
    _log(username, -amount, reason)
    _announce(row, -amount, reason)
    return True


def send(sender: str, receiver: str, amount: int) -> str | None:
    """Move coins from one viewer to another. Returns an error text or None. Not committed."""
    receiver = receiver.strip().lstrip("@")
    if amount <= 0:
        return "the amount must be above zero"
    if receiver.lower() == sender.lower():
        return "you cannot send coins to yourself"
    target = Viewer.query.filter(db.func.lower(Viewer.username) == receiver.lower()).first()
    if not target:
        return f"@{receiver} has not been seen in this chat yet"
    if not spend(sender, amount, f"sent to @{target.username}"):
        return "you do not have that many"
    earn(target.username, amount, f"from @{sender}", counts_for_level=False)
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
    """Once a minute: everyone active in the last five minutes earns watch time."""
    active = session.active_users(300)
    if not active:
        return
    per_minute = config().coins_per_minute or 0
    for chunk_start in range(0, len(active), 400):
        chunk = active[chunk_start:chunk_start + 400]
        for row in Viewer.query.filter(Viewer.username.in_(chunk)).all():
            row.watch_time = (row.watch_time or 0) + 1
            row.coins = (row.coins or 0) + per_minute
            row.total_earned = (row.total_earned or 0) + per_minute
    db.session.commit()
    if per_minute:
        mark_board_dirty()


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
        "coins": v.coins or 0,
        "level": level_for(v.total_earned or 0, settings),
        "total_earned": v.total_earned or 0,
        "watch_time": v.watch_time or 0,
        "total_gifts_coins": v.total_gifts_coins or 0,
        "total_likes": v.total_likes or 0,
        "total_messages": v.total_messages or 0,
    }


def leaderboard(kind: str, count: int) -> list[dict]:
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
    return ok(users=[_row(v, settings) for v in rows], total=total, currency=config_dict()["currency_name"])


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
    return ok(user=_row(row))


@app.route("/api/economy/transactions")
def api_economy_transactions():
    username = (request.args.get("username") or "").strip()
    query = Transaction.query
    if username:
        query = query.filter_by(username=username)
    rows = query.order_by(Transaction.id.desc()).limit(as_int(request.args.get("limit"), 100, 1, 500)).all()
    return ok(transactions=[{"id": t.id, "username": t.username, "delta": t.delta, "reason": t.reason, "created_at": iso(t.created_at)} for t in rows])


@app.route("/api/economy/halve", methods=["POST"])
def api_economy_halve():
    """Take a share of every balance away (levels stay), to keep old savings from ruling the ranking."""
    percent = as_int(body().get("percent"), 50, 1, 100)
    for row in Viewer.query.filter(Viewer.coins > 0).all():
        row.coins = int((row.coins or 0) * (100 - percent) / 100)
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
