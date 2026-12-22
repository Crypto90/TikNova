"""The event pipeline. Everything that happens on the stream passes through
``dispatch`` exactly once, whether it came from TikTok or from the simulator,
and from there reaches the log, the overlays, goals, timer, coins and rules.
"""
import itertools
import json
import threading
import time

from flask import request

from . import actions, chatbot, clash, comet, drift, economy, eventfeed, games, gifts, giveaway, goals, guard, guess, island, lamp, pond, quiz, shine, skyline, songs, sprint, stardrop, timer, titan, translate, treasure, tts, vault, versus
from .core import ChatMessage, LiveEvent, Viewer, app, as_int, body, cfg_get, cfg_update, db, emit, fail, iso, logger, ok
from .state import TOP_KINDS, avatar_for, lastx_all, lastx_set, session

ARCADE = (titan, clash, comet, treasure, skyline, sprint, quiz, guess, vault, versus, island, drift, guard, stardrop, pond, lamp, shine.game)      # the full-page games: each gets every like, gift, follow and chat message

EVENT_TYPES = ("chat", "gift", "follow", "like", "share", "join", "subscribe", "emote", "viewer_count")
_STORED = ("gift", "follow", "share", "subscribe")  # kept in the event log

_lock = threading.RLock()
_event_numbers = itertools.count(1)   # tells the alerts overlay which alerts belong to one event
_stats_dirty = threading.Event()


def make_event(event_type: str, username: str = "", nickname: str = "", avatar_url: str = "",
               roles: dict | None = None, **data) -> dict:
    """Build an event in the one shape the whole app understands."""
    username = (username or "").strip().lstrip("@")[:60]
    event = {
        "type": event_type,
        "username": username,
        "nickname": (nickname or username)[:80],
        "avatar_remote": avatar_url or "",
        "roles": {key: bool((roles or {}).get(key)) for key in ("follower", "subscriber", "moderator")},
    }
    event.update(data)
    return event


def _public(event: dict) -> dict:
    """The event as overlays and the dashboard receive it."""
    public = {key: value for key, value in event.items() if key not in ("avatar_remote", "user_likes_before", "number")}
    public["at"] = time.time()
    return public


def dispatch(event: dict) -> None:
    """Process one event. Safe to call from any thread."""
    with _lock, app.app_context():
        try:
            _handle(event)
        except Exception:  # noqa: BLE001 - one bad event must not stop the stream of events
            logger.exception("Event %s could not be processed", event.get("type"))
            db.session.rollback()


def _store(event: dict, data: dict | None = None) -> None:
    db.session.add(LiveEvent(event_type=event["type"], username=event["username"],
                             avatar_url=event["avatar_remote"], data_json=json.dumps(data or {})))


def _handle(event: dict) -> None:
    kind = event.get("type")
    if kind not in EVENT_TYPES:
        return
    if kind == "viewer_count":
        with session.lock:
            session.viewers = max(0, as_int(event.get("count"), 0))
            session.peak_viewers = max(session.peak_viewers, session.viewers)
        session.note_listed(event.get("listed") or [])
        emit("viewer_update", {"viewer_count": session.viewers})
        goals.set_value("viewers", session.viewers)
        eventfeed.publish("viewers", {"count": session.viewers})
        _stats_dirty.set()
        return

    event["number"] = next(_event_numbers)
    username = event["username"] or "viewer"
    event["username"] = username
    first_time = username not in session.profiles   # this viewer's first sign of life in this stream
    if first_time and Viewer.query.filter_by(username=username).first() is None:
        with session.lock:
            session.newcomers.add(username)         # nobody this channel knows from an earlier stream
    session.remember(username, event.get("nickname"), event.get("avatar_remote"))
    session.last_sign[username] = kind
    event["avatar_url"] = avatar_for(username, event.get("avatar_remote"))
    nickname = event.get("nickname") or username
    spoken = False

    if kind == "chat":
        message = (event.get("message") or "").strip()[:500]
        event["message"] = message
        is_command = message.startswith("!")
        row = ChatMessage(username=username, nickname=nickname, avatar_url=event["avatar_remote"], message=message, is_command=is_command)
        db.session.add(row)
        viewer = economy.viewer(username, nickname, event["avatar_remote"])
        viewer.total_messages = (viewer.total_messages or 0) + 1
        economy.on_event(event)
        db.session.commit()
        with session.lock:
            session.messages += 1
            session.user_messages[username] = session.user_messages.get(username, 0) + 1
        event.update(id=row.id, is_command=is_command, created_at=iso(row.created_at))
        emit("chat_message", _public(event))
        translate.on_chat(event)           # the translation follows by itself, as "chat_translated"
        lastx_set("commenter", username, nickname, message[:60])
        timer.on_event("chat", 1)
        games.on_message(event)
        cast = any([game.on_chat(event) for game in ARCADE])     # a word of a full-page game is neither read aloud nor answered
        cast = giveaway.on_chat(event) or cast                   # nor is the word that enters a giveaway
        if is_command and not (cast or songs.handle_chat(event) or games.on_chat(event)):
            spoken = tts.handle_chat(event) or chatbot.handle_chat(event)
        elif not is_command and not cast:
            spoken = tts.handle_chat(event)

    elif kind == "gift":
        count = max(1, as_int(event.get("count"), 1))
        diamonds = max(0, as_int(event.get("diamonds"), 0))
        total = diamonds * count
        event.update(count=count, diamonds=diamonds, diamonds_total=total, gift=str(event.get("gift") or "Gift")[:60])
        with session.lock:
            session.gifts += count
            session.diamonds += total
            session.user_diamonds[username] = session.user_diamonds.get(username, 0) + total
        _store(event, {"gift": event["gift"], "diamonds": diamonds, "repeat_count": count, "gift_image": event.get("gift_image") or ""})
        economy.on_gift(event)
        db.session.commit()
        session.record_gift(event)
        gifts.remember(event["gift"], event.get("gift_image") or "", diamonds)
        emit("gift_stats", session.gift_stats())
        goals.add("gift", total)
        timer.on_event("gift", total, gift=event["gift"], count=count)
        games.on_gift(event)
        giveaway.on_gift(event)
        for game in ARCADE:
            game.on_gift(event)
        lastx_set("gifter", username, nickname, f"{count}x {event['gift']}")
        emit("gift_drop", {"gift": event["gift"], "image_url": event.get("gift_image") or "", "count": count,
                           "diamonds": diamonds, "diamonds_total": total, "username": username, "nickname": nickname,
                           "avatar_url": event["avatar_url"]})

    elif kind in ("follow", "share", "subscribe"):
        with session.lock:
            if kind == "follow":
                session.followers += 1
            elif kind == "share":
                session.shares += 1
                session.user_shares[username] = session.user_shares.get(username, 0) + 1
            else:
                session.subscribers += 1
        _store(event)
        economy.viewer(username, nickname, event["avatar_remote"])
        economy.on_event(event)
        db.session.commit()
        goals.add(kind, 1)
        timer.on_event(kind, 1)
        for game in ARCADE:
            game.on_support(event)
        lastx_set({"follow": "follower", "share": "sharer", "subscribe": "subscriber"}[kind], username, nickname)

    elif kind == "like":
        count = max(1, as_int(event.get("count"), 1))
        with session.lock:
            before = session.user_likes.get(username, 0)
            session.user_likes[username] = before + count
            session.likes = max(session.likes + count, as_int(event.get("total"), 0))
            _pending_likes[username] = _pending_likes.get(username, 0) + count
        event.update(count=count, user_likes_before=before, user_likes_after=before + count)
        goals.add("like", count)
        timer.on_event("like", count)
        games.on_like(event)
        giveaway.on_like(event)
        for game in ARCADE:
            game.on_like(event)
        economy.on_event(event)
        db.session.commit()
        economy.mark_board_dirty()

    if kind != "chat":
        emit("live_event", _public(event))
    if kind in ("gift", "like"):
        economy.mark_board_dirty()
    event["spoken"] = spoken
    eventfeed.publish(kind, _public(event))
    actions.run(event)
    if first_time:
        actions.run(dict(event, type="first_activity"))
    _stats_dirty.set()


# ── Housekeeping ─────────────────────────────────────────────────────────────

_pending_likes: dict[str, int] = {}
_connected = threading.Event()  # set while a TikTok stream is connected


def set_connected(value: bool) -> None:
    if value:
        _connected.set()
    else:
        _connected.clear()
    actions.set_live(value)
    games.set_live(value)


def _flush_likes() -> None:
    """Likes arrive far too often to write each one; store them in batches."""
    with session.lock:
        pending = dict(_pending_likes)
        _pending_likes.clear()
    if not pending:
        return
    for username, count in pending.items():
        profile = session.profiles.get(username, {})
        viewer = economy.viewer(username, profile.get("nickname"), profile.get("avatar_url"))
        viewer.total_likes = (viewer.total_likes or 0) + count
    db.session.commit()


def _housekeeping() -> None:
    last_minute = time.time()
    last_flush = time.time()
    last_interval = time.time()
    while True:
        time.sleep(1)
        try:
            with app.app_context():
                if _stats_dirty.is_set():
                    _stats_dirty.clear()
                    emit("stats", session.snapshot())
                economy.flush_board()
                if time.time() - last_interval >= 5:
                    last_interval = time.time()
                    actions.tick_intervals()
                if time.time() - last_flush >= 10:
                    last_flush = time.time()
                    with _lock:
                        _flush_likes()
                if time.time() - last_minute >= 60:
                    last_minute = time.time()
                    economy.prune_transactions()
                    if _connected.is_set():
                        with _lock:
                            economy.tick_watch_time()
        except Exception:  # noqa: BLE001
            logger.exception("Housekeeping failed")
            time.sleep(3)


def start_background() -> None:
    threading.Thread(target=_housekeeping, name="tiknova-housekeeping", daemon=True).start()


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/stats")
def api_stats():
    return ok(stats=session.snapshot(), lastx=lastx_all(), gifts=session.gift_stats())


@app.route("/api/stats/top")
def api_stats_top():
    """The viewers of this stream with what they did, for the Live page."""
    kind = request.args.get("by")
    if kind == "here":                               # who is in the stream at this moment, as far as TikTok lets anybody know
        return ok(by=kind, total=session.viewers, **session.here_now(as_int(request.args.get("limit"), 200, 1, 200)))
    if kind not in TOP_KINDS:
        return fail("Unknown ranking.")
    return ok(by=kind, viewers=session.ranking(kind, as_int(request.args.get("limit"), 20, 1, 100)))


@app.route("/api/stats/reset", methods=["POST"])
def api_stats_reset():
    newcomers = set(session.newcomers)
    session.reset()
    session.newcomers.update(newcomers)              # whoever was new a minute ago has not become a regular by this
    emit("stats", session.snapshot())
    emit("gift_stats", session.gift_stats())
    economy.mark_board_dirty()
    return ok(stats=session.snapshot())


@app.route("/api/lastx")
def api_lastx():
    return ok(lastx=lastx_all())


@app.route("/api/events")
def api_events():
    limit = as_int(request.args.get("limit"), 50, 1, 200)
    query = LiveEvent.query
    if request.args.get("live"):                    # the Live page, which starts empty after "Clear"
        query = query.filter(LiveEvent.id > (cfg_get("live_view").get("activity") or 0))
    rows = query.order_by(LiveEvent.id.desc()).limit(limit).all()
    names = dict(db.session.query(Viewer.username, Viewer.nickname).filter(Viewer.username.in_({row.username for row in rows if row.username})).all())
    names.update({username: profile["nickname"] for username, profile in list(session.profiles.items()) if profile.get("nickname")})
    result = []
    for row in rows:
        try:
            data = json.loads(row.data_json) if row.data_json else {}
        except ValueError:
            data = {}
        result.append({"id": row.id, "type": row.event_type, "username": row.username, "nickname": names.get(row.username) or row.username,
                       "avatar_url": avatar_for(row.username, row.avatar_url), "data": data, "created_at": iso(row.created_at)})
    return ok(events=result)


@app.route("/api/events/clear", methods=["POST"])
def api_events_clear():
    LiveEvent.query.delete()
    db.session.commit()
    cfg_update("live_view", {"activity": 0})
    return ok()


_SIM_NAMES = ("nova_fan", "stream_queen", "pixel_pete", "luna.live", "max_power", "cozy_cat", "night_owl", "gg_wp")
_sim_counter = 0


@app.route("/api/simulate", methods=["POST"])
def api_simulate():
    """Send a made-up event through the real pipeline, to test every overlay and rule
    without being live."""
    global _sim_counter
    data = body()
    kind = data.get("type")
    if kind not in EVENT_TYPES:
        return fail("Unknown event type.")
    _sim_counter += 1
    username = str(data.get("username") or _SIM_NAMES[_sim_counter % len(_SIM_NAMES)])
    roles = {key: bool(data.get(key)) for key in ("follower", "subscriber", "moderator")}
    extra = {}
    if kind == "chat":
        extra["message"] = str(data.get("message") or "Hello from the simulator!")
    elif kind == "gift":
        extra.update(gift=str(data.get("gift") or "Rose"), diamonds=as_int(data.get("diamonds"), 1, 0),
                     count=as_int(data.get("count"), 1, 1, 100000), gift_image=str(data.get("gift_image") or ""))
    elif kind == "like":
        extra.update(count=as_int(data.get("count"), 15, 1, 100000))
    elif kind == "emote":
        extra.update(emote_image=str(data.get("emote_image") or ""))
    elif kind == "viewer_count":
        extra.update(count=as_int(data.get("count"), 42, 0))
    event = make_event(kind, username, str(data.get("nickname") or username.replace("_", " ").title()), roles=roles, **extra)
    event["simulated"] = True
    dispatch(event)
    return ok()
