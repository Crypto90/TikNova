"""The event pipeline. Everything that happens on the stream passes through
``dispatch`` exactly once, whether it came from TikTok or from the simulator,
and from there reaches the log, the overlays, goals, timer, coins and rules.
"""
import itertools
import json
import threading
import time
from datetime import datetime, timedelta, timezone

from flask import request

from . import actions, arcade, badges, chatbot, clash, comet, drift, economy, emojis, eventfeed, games, gifts, giveaway, goals, guard, guess, home, island, lamp, logbook, matches, misc, moderation, pond, quiz, room, shine, skyline, songs, sprint, standstill, stardrop, streams, timer, titan, translate, treasure, tts, vault, versus, worldclock
from .core import ChatMessage, LiveEvent, Viewer, app, as_int, body, cfg_get, cfg_update, db, emit, fail, get_settings, iso, logger, now, ok
from .state import AVATAR_KEEP, TOP_KINDS, avatar_for, lastx_all, lastx_save, lastx_set, run_async, session, tidy_avatars

ARCADE = (titan, clash, comet, treasure, skyline, sprint, quiz, guess, vault, versus, island, drift, guard, stardrop, pond, lamp, shine.game, home.game)      # the full-page games: each gets every like, gift, follow and chat message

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
        "roles": {**{key: bool((roles or {}).get(key)) for key in ("follower", "subscriber", "moderator")},
                  "fan_level": as_int((roles or {}).get("fan_level"), 0, 0, 1000)},      # in the streamer's Fan Club, 0 = not a member
    }
    event.update(data)
    return event


def _public(event: dict) -> dict:
    """The event as overlays and the dashboard receive it."""
    public = {key: value for key, value in event.items() if key not in ("avatar_remote", "user_likes_before", "number", "certain")}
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
        room.touch()


def enter_stream(number) -> bool:
    """TikNova is connected to this stream. If it is another one than before, its numbers start from zero. Returns whether TikNova
    is in it for the first time, so whether it is news to anybody."""
    with _lock, app.app_context():
        streams.entered()
        waited = room.waits()
        other, first = room.enter(number)
        if other:
            matches.new_stream()
            goals.new_stream()
        elif waited:
            emit("live_restored", {}, to="dashboard")      # the likes in the Activity list come from these numbers, and a page that was filled before has none
        emit("stats", session.snapshot())
        emit("gift_stats", session.gift_stats())
        economy.mark_board_dirty()
        return first


def _let(feature, *args):
    """Let one feature see an event. When it fails, the others still get theirs, above all the alerts and the streamer's rules."""
    try:
        return feature(*args)
    except Exception:  # noqa: BLE001
        logger.exception("%s failed on an event", getattr(feature, "__module__", feature))
        db.session.rollback()
        return None


def _store(event: dict, data: dict | None = None) -> None:
    db.session.add(LiveEvent(event_type=event["type"], username=event["username"],
                             data_json=json.dumps(data or {})))


def _handle(event: dict) -> None:
    kind = event.get("type")
    if kind == "chat_deleted":                       # TikTok took messages back; it waits its turn behind the messages themselves
        moderation.deleted_on_tiktok(event.get("messages") or [], event.get("people") or [])
        return
    if kind == "match":                              # so do the steps of a match
        matches.heard(event["step"], event["streamer"])
        return
    if kind not in EVENT_TYPES or moderation.is_ignored(event.get("username")):
        return
    if kind == "viewer_count":
        with session.lock:
            session.viewers = max(0, as_int(event.get("count"), 0))
            session.peak_viewers = max(session.peak_viewers, session.viewers)
        session.note_listed(event.get("listed") or [])
        emit("viewer_update", {"viewer_count": session.viewers})
        _let(goals.set_value, "viewers", session.viewers)
        eventfeed.publish("viewers", {"count": session.viewers})
        worldclock.note(session.viewers, bool(event.get("simulated")))
        _stats_dirty.set()
        return

    _let(arcade.awake)
    event["number"] = next(_event_numbers)
    username = event["username"] or "viewer"
    event["username"] = username
    first_time = username not in session.profiles   # this viewer's first sign of life in this stream
    if first_time and Viewer.query.filter_by(username=username).first() is None:
        with session.lock:
            session.newcomers.add(username)         # nobody this channel knows from an earlier stream
        if event.get("simulated"):
            economy.note_test(username)
    if not event.get("simulated") and username in economy.made_up():
        economy.note_real(username)
        db.session.commit()
    if kind == "subscribe" or (event.get("roles") or {}).get("subscriber"):
        session.subscribers_seen.add(username)
    session.remember(username, event.get("nickname"), event.get("avatar_remote"))
    session.last_sign[username] = kind
    if not event.get("simulated"):                  # a test event is what its switches say
        event["roles"] = session.roles_of(username, event["roles"], bool(event.get("certain")))
    event["avatar_url"] = avatar_for(username, event.get("avatar_remote"), keep=kind != "join")      # most who come in never do anything
    nickname = event.get("nickname") or username
    spoken = False
    aside = kind == "gift" and bool(event.get("to_guest")) and not cfg_get("tiktok", {"guest_gifts": True})["guest_gifts"]      # a gift for a guest, if those are not to count

    if kind == "chat":
        message = emojis.shown(event.get("message")).strip()[:500]
        event["message"] = message
        is_command = message.startswith("!")
        event["badges"] = event.get("badges") or []
        row = ChatMessage(username=username, nickname=nickname, message=message, is_command=is_command, badges=badges.kept(event["badges"]))      # the picture is in Viewer
        db.session.add(row)
        viewer = economy.viewer(username, nickname, event["avatar_remote"])
        viewer.total_messages = (viewer.total_messages or 0) + 1
        db.session.commit()
        _let(economy.on_event, event)
        db.session.commit()
        with session.lock:
            session.messages += 1
            session.user_messages[username] = session.user_messages.get(username, 0) + 1
        moderation.wrote(event.pop("tiktok_id", 0), event.pop("tiktok_user", 0), row.id, username)
        event.update(id=row.id, is_command=is_command, created_at=iso(row.created_at))
        emit("chat_message", _public(event))
        _let(translate.on_chat, event)     # the translation follows by itself, as "chat_translated"
        _let(lastx_set, "commenter", username, nickname, message[:60])
        _let(timer.on_event, "chat", 1)
        cast = _let(games.on_message, event)                           # neither is a vote in the Chat Poll
        cast = any([_let(game.on_chat, event) for game in ARCADE]) or cast     # a word of a full-page game is neither read aloud nor answered
        cast = _let(giveaway.on_chat, event) or cast                   # nor is the word that enters a giveaway
        if is_command and not (cast or _let(songs.handle_chat, event) or _let(games.on_chat, event)):
            spoken = bool(_let(tts.handle_chat, event) or _let(chatbot.handle_chat, event))
        elif not is_command and not cast:
            spoken = bool(_let(tts.handle_chat, event))

    elif aside:
        count, diamonds = max(1, as_int(event.get("count"), 1)), max(0, as_int(event.get("diamonds"), 0))
        event.update(count=count, diamonds=diamonds, diamonds_total=count * diamonds, gift=str(event.get("gift") or "Gift")[:60])
        _store(event, {"gift": event["gift"], "diamonds": diamonds, "repeat_count": count, "gift_image": event.get("gift_image") or "", "to_guest": event["to_guest"], "aside": True})
        db.session.commit()                         # shown in the list, and that is all
        gifts.remember(event["gift"], event.get("gift_image") or "", diamonds)

    elif kind == "gift":
        count = max(1, as_int(event.get("count"), 1))
        diamonds = max(0, as_int(event.get("diamonds"), 0))
        total = diamonds * count
        event.update(count=count, diamonds=diamonds, diamonds_total=total, gift=str(event.get("gift") or "Gift")[:60])
        with session.lock:
            session.gifts += count
            session.diamonds += total
            session.user_diamonds[username] = session.user_diamonds.get(username, 0) + total
        _let(economy.on_gift, event)
        _store(event, {"gift": event["gift"], "diamonds": diamonds, "repeat_count": count, "gift_image": event.get("gift_image") or "",
                       "to_guest": event.get("to_guest")})
        db.session.commit()
        session.record_gift(event)
        if not event.get("simulated"):         # a made-up gift with a made-up price does not belong into the catalogue
            _let(gifts.remember, event["gift"], event.get("gift_image") or "", diamonds)
        emit("gift_stats", session.gift_stats())
        _let(goals.add, "gift", total)
        _let(timer.on_event, "gift", total, event["gift"], count)
        _let(games.on_gift, event)
        _let(giveaway.on_gift, event)
        for game in ARCADE:
            _let(game.on_gift, event)
        _let(lastx_set, "gifter", username, nickname, f"{count}x {event['gift']}")
        emit("gift_drop", {"gift": event["gift"], "image_url": event.get("gift_image") or "", "count": count,
                           "diamonds": diamonds, "diamonds_total": total, "username": username, "nickname": nickname,
                           "avatar_url": event["avatar_url"]})

    elif kind == "follow" and not event.get("simulated") and username in session.follows:
        _store(event, {"again": True})              # the button was pressed again: shown, and rules run with their pause per viewer, but no new follower
        db.session.commit()

    elif kind in ("follow", "share", "subscribe"):
        with session.lock:
            if kind == "follow":
                session.followers += 1
                if not event.get("simulated"):
                    session.follows.add(username)
            elif kind == "share":
                session.shares += 1
                session.user_shares[username] = session.user_shares.get(username, 0) + 1
            else:
                session.subscribers += 1
        economy.viewer(username, nickname, event["avatar_remote"])
        _store(event)
        db.session.commit()
        _let(economy.on_event, event)
        db.session.commit()
        _let(goals.add, kind, 1)
        _let(timer.on_event, kind, 1)
        for game in ARCADE:
            _let(game.on_support, event)
        _let(lastx_set, {"follow": "follower", "share": "sharer", "subscribe": "subscriber"}[kind], username, nickname)

    elif kind == "like":
        count = max(1, as_int(event.get("count"), 1))
        with session.lock:
            before = session.note_likes(username, count)
            economy.unsaved_likes[username] = economy.unsaved_likes.get(username, 0) + count
        event.update(count=count, user_likes_before=before, user_likes_after=before + count)
        grown, earlier = session.add_likes(count, as_int(event.get("total"), 0, 0), made_up=bool(event.get("simulated")))
        _let(economy.on_event, event)
        db.session.commit()
        _let(goals.add, "like", grown, earlier)
        _let(timer.on_event, "like", count)
        _let(games.on_like, event)
        _let(giveaway.on_like, event)
        for game in ARCADE:
            _let(game.on_like, event)
        economy.mark_board_dirty()

    if kind != "chat":
        for page in ("dashboard", "dock") if aside else (None,):      # None: every page, so the overlays in OBS react as well
            emit("live_event", _public(event), to=page)
    if kind in ("gift", "like"):
        economy.mark_board_dirty()
    event["spoken"] = spoken
    eventfeed.publish(kind, _public(event))
    if not aside:
        _let(actions.run, event)
    if first_time:
        _let(actions.run, dict(event, type="first_activity"))
    _stats_dirty.set()


# ── Housekeeping ─────────────────────────────────────────────────────────────

_connected = threading.Event()  # set while a TikTok stream is connected


def set_connected(value: bool, heard: bool | None = None) -> bool:
    """A stream goes on, or it is over. ``heard``: whether TikTok is connected at this moment. In a short gap the stream goes on,
    but the clocks of everything that viewers take part in wait. Returns whether a stream is over and has to be written down."""
    if value:
        _connected.set()
    else:
        _connected.clear()
    actions.set_live(value)
    games.set_live(value)
    heard = value if heard is None else heard
    standstill.set_live(heard)
    arcade.wait(value and not heard)
    return streams.set_live(value)


def save_likes() -> None:
    """Likes arrive far too often to write each one; store them in batches. Events go on meanwhile: the sum is done by the
    database, and between two batches others may write."""
    with session.lock:
        pending = list(economy.unsaved_likes.items())
        economy.unsaved_likes.clear()
        people = {username: dict(session.profiles.get(username) or {}) for username, _count in pending}
    for start in range(0, len(pending), 400):
        economy.add_likes([(username, people[username].get("nickname"), people[username].get("avatar_url"), count)
                           for username, count in pending[start:start + 400]])
        db.session.commit()


def _tidy_avatars() -> None:
    """Pictures of viewers who were not here for a long time go, except of those who still stand in a list of the best."""
    recent = now() - timedelta(seconds=AVATAR_KEEP)
    known = {name for (name,) in db.session.query(Viewer.username).filter(Viewer.last_seen >= recent) if name}
    for column in (Viewer.total_gifts_coins, Viewer.coins, Viewer.total_earned):
        known.update(name for (name,) in db.session.query(Viewer.username).order_by(column.desc()).limit(100) if name)
    gone = tidy_avatars(known)
    if gone:
        logger.info("%d old profile pictures deleted", gone)


def _housekeeping() -> None:
    next_tidy = time.time() + 180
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
                goals.settle()
                _let(matches.tick)
                room.save(due=True)
                streams.note(due=True)
                if time.time() >= next_tidy:
                    next_tidy = time.time() + 86400
                    run_async(_tidy_avatars)
                if time.time() - last_interval >= 5:
                    last_interval = time.time()
                    actions.tick_intervals()
                    lastx_save()
                if time.time() - last_flush >= 10:
                    last_flush = time.time()
                    save_likes()
                if time.time() - last_minute >= 60:
                    last_minute = time.time()
                    economy.prune_transactions()
                    if _connected.is_set():
                        economy.tick_watch_time()
        except Exception:  # noqa: BLE001
            logger.exception("Housekeeping failed")
            time.sleep(3)


def start_background() -> None:
    threading.Thread(target=_housekeeping, name="tiknova-housekeeping", daemon=True).start()


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/stats")
def api_stats():
    return ok(stats=session.snapshot(), lastx=lastx_all(), gifts=session.gift_stats(), match=matches.state())


@app.route("/api/stats/top")
def api_stats_top():
    """The viewers of this stream with what they did, for the Live page."""
    kind = request.args.get("by")
    if kind == "here":                               # who is in the stream at this moment, as far as TikTok lets anybody know
        return ok(by=kind, total=session.viewers, **session.here_now(as_int(request.args.get("limit"), 200, 1, 200)))
    if kind not in TOP_KINDS:
        return fail("Unknown ranking.")
    return ok(by=kind, viewers=session.ranking(kind, as_int(request.args.get("limit"), 20, 1, 100)))


def _data(row) -> dict:
    """What was stored with an event."""
    try:
        data = json.loads(row.data_json) if row.data_json else {}
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _known(usernames) -> tuple[dict[str, str], dict[str, str]]:
    """The names and the picture links of these viewers: as this stream knows them, else as they were stored."""
    wanted, names, pictures = sorted({username for username in usernames if username}), {}, {}
    for start in range(0, len(wanted), 400):
        for viewer in db.session.query(Viewer.username, Viewer.nickname, Viewer.avatar_url).filter(Viewer.username.in_(wanted[start:start + 400])):
            names[viewer.username], pictures[viewer.username] = viewer.nickname, viewer.avatar_url
    names.update({username: profile["nickname"] for username, profile in list(session.profiles.items()) if profile.get("nickname")})
    return names, pictures


def _of_this_stream(kind: str):
    """The stored events of one kind since the counters of this stream began, the newest first. Looks back only as far as it has to."""
    began = datetime.fromtimestamp(session.started_at, timezone.utc).replace(tzinfo=None)
    latest = LiveEvent.query.filter(LiveEvent.event_type == kind).order_by(LiveEvent.id.desc())
    before = latest.filter(LiveEvent.created_at < began).with_entities(LiveEvent.id).limit(1).scalar() or 0
    return latest.filter(LiveEvent.id > before)


LISTED = 300                    # rows a list of the Live page gets at most; the sums count everything


@app.route("/api/stats/gifts")
def api_stats_gifts():
    """The gifts of this stream for the Live page: one by one, by viewer and by gift. A gift for a guest that did not count is listed and
    marked, and stays out of everything else."""
    rows = [(row.username or "", _data(row), row.created_at) for row in _of_this_stream("gift").with_entities(LiveEvent.username, LiveEvent.data_json, LiveEvent.created_at)]
    names, pictures = _known(username for username, _gift, _at in rows)
    people = {}

    def person(username: str) -> dict:
        if username not in people:
            people[username] = {"username": username, "nickname": names.get(username) or username, "avatar_url": avatar_for(username, pictures.get(username))}
        return people[username]

    each, viewers, kinds = [], {}, {}
    for username, gift, at in rows:                  # the newest first, so a gift gets the latest picture TikTok named for it
        name, price, count, image = str(gift.get("gift") or "Gift"), as_int(gift.get("diamonds"), 0, 0), as_int(gift.get("repeat_count"), 1, 1), gift.get("gift_image") or ""
        if len(each) < LISTED:
            each.append({**person(username), "gift": name, "image_url": image, "count": count, "coins": price * count, "to_guest": gift.get("to_guest"),
                         "counted": not gift.get("aside"), "created_at": iso(at)})
        if gift.get("aside"):
            continue
        kind = kinds.setdefault((name, price), {"gift": name, "price": price, "image_url": "", "count": 0, "coins": 0, "from": {}})
        viewer = viewers.setdefault(username, {"count": 0, "coins": 0, "gifts": {}})
        for entry in (kind, viewer):
            entry["count"] += count
            entry["coins"] += price * count
        kind["image_url"] = kind["image_url"] or image
        kind["from"][username] = kind["from"].get(username, 0) + count
        viewer["gifts"][(name, price)] = viewer["gifts"].get((name, price), 0) + count

    def best(entries):
        return sorted(entries, key=lambda entry: (entry["coins"], entry["count"]), reverse=True)[:LISTED]
    by_gift = []
    for kind in best(kinds.values()):
        most = max(kind["from"], key=kind["from"].get)
        by_gift.append({**kind, "from": {**person(most), "count": kind["from"][most]}})
    by_viewer = []
    for viewer in best([{"username": username, **entry} for username, entry in viewers.items()]):
        given = sorted(viewer["gifts"].items(), key=lambda item: (item[0][1] * item[1], item[1]), reverse=True)
        by_viewer.append({**person(viewer["username"]), "count": viewer["count"], "coins": viewer["coins"],
                          "gifts": [{"gift": name, "image_url": kinds[(name, price)]["image_url"], "count": count} for (name, price), count in given]})
    return ok(gifts=sum(kind["count"] for kind in kinds.values()), coins=sum(kind["coins"] for kind in kinds.values()), viewers=len(viewers), entries=len(rows), kinds=len(kinds),
              each=each, by_viewer=by_viewer, by_gift=by_gift)


@app.route("/api/stats/followers")
def api_stats_followers():
    """Who followed in this stream, the newest first and everybody once: whoever presses the button again is no new follower."""
    followed = {}
    for row in _of_this_stream("follow"):
        if not _data(row).get("again"):
            followed[row.username or ""] = row       # going back in time, so the first time stays
    rows = sorted(followed.values(), key=lambda row: row.id, reverse=True)[:LISTED]
    names, pictures = _known(row.username for row in rows)
    return ok(total=len(followed), viewers=[{"username": row.username, "nickname": names.get(row.username) or row.username,
                                             "avatar_url": avatar_for(row.username, pictures.get(row.username)), "created_at": iso(row.created_at)} for row in rows])


@app.route("/api/stats/reset", methods=["POST"])
def api_stats_reset():
    room.let_go()
    session.start_over()
    emit("stats", session.snapshot())
    emit("gift_stats", session.gift_stats())
    economy.mark_board_dirty()
    return ok(stats=session.snapshot())


@app.route("/api/lastx")
def api_lastx():
    return ok(lastx=lastx_all())


TAPPERS = 40                    # as many likes and joins stand in the Activity list at most (live.js)


@app.route("/api/events")
def api_events():
    limit = as_int(request.args.get("limit"), 50, 1, 200)
    query, more = LiveEvent.query, {}
    if request.args.get("live"):                    # the Live page, which starts empty after "Clear"
        view = misc.live_view()
        query = query.filter(LiveEvent.id > (view["activity"] or 0))
        more = {"likes": session.tappers(TAPPERS, view["activity_at"]), "view": {name: view[name] for name in ("likes", "joins")}}      # likes are not stored one by one
    if kind := request.args.get("type"):
        if kind not in _STORED:
            return fail("Unknown event type.")
        query = query.filter(LiveEvent.event_type == kind)
    rows = query.order_by(LiveEvent.id.desc()).limit(limit).all()
    names, pictures = _known(row.username for row in rows)
    return ok(events=[{"id": row.id, "type": row.event_type, "username": row.username, "nickname": names.get(row.username) or row.username,
                       "avatar_url": avatar_for(row.username, pictures.get(row.username) or row.avatar_url), "data": _data(row), "created_at": iso(row.created_at)} for row in rows], **more)


@app.route("/api/events/clear", methods=["POST"])
def api_events_clear():
    LiveEvent.query.delete()
    db.session.commit()
    cfg_update("live_view", {"activity": 0})
    logbook.shrink_soon()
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
    if kind == "match":
        return ok() if matches.try_out(get_settings().tiktok_username) else fail("A real match is running.")
    if kind not in EVENT_TYPES:
        return fail("Unknown event type.")
    _sim_counter += 1
    username = str(data.get("username") or _SIM_NAMES[_sim_counter % len(_SIM_NAMES)])
    roles = {key: data.get(key) for key in ("follower", "subscriber", "moderator", "fan_level")}
    extra = {}
    if kind == "chat":
        extra["message"] = str(data.get("message") or "Hello from the simulator!")
        extra["badges"] = badges.made_up(data.get("level"), data.get("place"), str(data.get("team") or ""), bool(data.get("super_fan")))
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
