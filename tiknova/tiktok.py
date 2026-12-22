"""The connection to TikTok LIVE.

Runs in its own thread, keeps trying while the streamer is offline, and turns
TikTok's messages into the app's own events. Nothing else in the app knows
about the TikTok library.
"""
import asyncio
import queue
import re
import threading

from flask import request

from . import chatbot, engine, integrations
from .core import VERSION, app, body, cfg_get, cfg_update, db, emit, fail, get_settings, logger, ok, role_counts
from .state import session

DEFAULTS = {"sign_api_key": ""}
RETRY_OFFLINE = 20
RETRY_ERROR = 30
RETRY_RATE_LIMIT = 300

_status_lock = threading.Lock()
_status = {"state": "idle", "error": "", "username": "", "room_id": None}
_generation = 0
_thread: threading.Thread | None = None
_loop: asyncio.AbstractEventLoop | None = None
_client = None
_last_room = None
_events: "queue.Queue[dict]" = queue.Queue()


def status() -> dict:
    with _status_lock:
        return dict(_status)


def _set(state: str, error: str = "", **extra) -> None:
    with _status_lock:
        _status.update(state=state, error=error, **extra)
        snapshot = dict(_status)
    engine.set_connected(state == "connected")
    emit("tiktok_status", snapshot, to="dashboard")


# ── Translating TikTok's messages ────────────────────────────────────────────


def _first_url(image) -> str:
    urls = getattr(image, "url_list", None) or []
    return urls[0] if urls else ""


def listed_viewers(event) -> list[dict]:
    """With the number of viewers TikTok names a few who are in the room, the ones at the top of its own viewer list. Some of them
    never write anything, so this is the only place where they show up."""
    found = {}
    for entry in [*(getattr(event, "ranks", None) or []), *(getattr(event, "seats", None) or [])]:
        person = _user_fields(getattr(entry, "user", None))
        if person["username"]:
            found.setdefault(person["username"], {key: person[key] for key in ("username", "nickname", "avatar_url")})
    return list(found.values())


def _user_fields(user, identity=None) -> dict:
    if user is None:
        return {"username": "", "nickname": "", "avatar_url": "", "roles": {}}
    username = getattr(user, "unique_id", None) or ""
    follow_info = getattr(user, "follow_info", None)
    roles = {
        "follower": bool(getattr(identity, "is_follower_of_anchor", False)
                         or (getattr(follow_info, "follow_status", 0) or 0) >= 1),
        "subscriber": bool(getattr(identity, "is_subscriber_of_anchor", False) or getattr(user, "is_subscribe", False)),
        "moderator": bool(getattr(identity, "is_moderator_of_anchor", False)),
    }
    if not roles["moderator"]:
        try:
            roles["moderator"] = bool(user.is_moderator)
        except Exception:  # noqa: BLE001 - badge data is not always present
            pass
    return {
        "username": username,
        "nickname": getattr(user, "nickname", "") or username,
        "avatar_url": _first_url(getattr(user, "avatar_thumb", None)),
        "roles": roles,
    }


def _queue(event_type: str, user=None, identity=None, **data) -> None:
    _events.put(engine.make_event(event_type, **_user_fields(user, identity), **data))


def gift_event_data(event) -> dict | None:
    """What a TikTok gift message is worth, or None while a streak is still
    running. TikTok sends one message per step of a streak; only the last one
    carries the final count, so counting the others would count gifts twice."""
    if getattr(event, "streaking", False):
        return None
    gift = getattr(event, "gift", None)
    return {
        "gift": getattr(gift, "name", "") or "Gift",
        "diamonds": int(getattr(gift, "diamond_count", 0) or 0),
        "count": max(1, int(getattr(event, "repeat_count", 1) or 1)),
        "gift_image": _first_url(getattr(gift, "image", None)),
    }


def _build_client(username: str):
    from TikTokLive import TikTokLiveClient
    from TikTokLive.client.web.web_settings import WebDefaults
    from TikTokLive.events import (CommentEvent, ConnectEvent, EmoteChatEvent, FollowEvent, GiftEvent, JoinEvent, LikeEvent,
                                   LiveEndEvent, RoomUserSeqEvent, ShareEvent, SubNotifyEvent)

    with app.app_context():
        key = (cfg_get("tiktok", DEFAULTS).get("sign_api_key") or "").strip()
    if key:
        WebDefaults.tiktok_sign_api_key = key
    client = TikTokLiveClient(unique_id=username)

    @client.on(ConnectEvent)
    async def on_connect(event):
        global _last_room
        room = getattr(event, "room_id", None)
        logger.info("Connected to TikTok LIVE: @%s (room %s)", username, room)
        if room != _last_room:
            _last_room = room
            session.reset()
            emit("stats", session.snapshot())
            with app.app_context():
                integrations.announce_live(username)
        _set("connected", room_id=room)

    @client.on(CommentEvent)
    async def on_comment(event):
        _queue("chat", event.user, getattr(event, "user_identity", None), message=event.comment or "")

    @client.on(GiftEvent)
    async def on_gift(event):
        data = gift_event_data(event)
        if data:
            _queue("gift", event.user, getattr(event, "user_identity", None), **data)

    @client.on(FollowEvent)
    async def on_follow(event):
        _queue("follow", event.user)

    @client.on(ShareEvent)
    async def on_share(event):
        _queue("share", event.user)

    @client.on(SubNotifyEvent)
    async def on_subscribe(event):
        _queue("subscribe", event.user)

    @client.on(EmoteChatEvent)
    async def on_emote(event):
        emotes = getattr(event, "emote_list", None) or []
        image = _first_url(getattr(emotes[0], "image", None)) if emotes else ""
        _queue("emote", event.user, getattr(event, "user_identity", None), emote_image=image)

    @client.on(LikeEvent)
    async def on_like(event):
        _queue("like", event.user, count=int(getattr(event, "count", 1) or 1), total=int(getattr(event, "total", 0) or 0))

    @client.on(JoinEvent)
    async def on_join(event):
        _queue("join", event.user)

    @client.on(RoomUserSeqEvent)
    async def on_viewers(event):
        _events.put(engine.make_event("viewer_count", count=int(getattr(event, "total", 0) or 0), listed=listed_viewers(event)))

    @client.on(LiveEndEvent)
    async def on_end(_event):
        logger.info("The TikTok stream ended")
        _set("offline", "The stream ended.")

    return client


def _describe(error: Exception) -> tuple[str, str, int]:
    """Map a library error to (state, message for the streamer, seconds until retry)."""
    name = error.__class__.__name__
    if name == "UserOfflineError":
        return "offline", "", RETRY_OFFLINE
    if name == "UserNotFoundError":
        return "error", "This TikTok username was not found. Check the spelling under Settings.", RETRY_ERROR * 2
    if name == "SignatureRateLimitError":
        return "error", "Too many connection attempts. Trying again in a few minutes.", RETRY_RATE_LIMIT
    if name == "AgeRestrictedError":
        return "error", "This stream is age-restricted, so TikTok does not allow reading it without a login.", RETRY_ERROR * 4
    if name == "WebcastBlockedError":
        return "error", "TikTok blocked the connection from this network. Trying again shortly.", RETRY_ERROR * 2
    if name in ("SignAPIError", "PremiumEndpointError", "UnexpectedSignatureError", "SignatureMissingTokensError"):
        return "error", "The signing service did not answer. Trying again shortly.", RETRY_ERROR * 2
    text = str(error).split("->")[-1].strip() or name
    return "error", text[:200], RETRY_ERROR


async def _session_loop(username: str, generation: int) -> None:
    global _client
    while generation == _generation:
        _set("connecting", username=username, room_id=None)
        wait = RETRY_OFFLINE
        client = None
        try:
            client = _build_client(username)
            _client = client
            await client.connect()
            if generation == _generation and status()["state"] == "connected":
                _set("offline", "The connection to TikTok was closed.")
        except Exception as error:  # noqa: BLE001 - every failure leads to a retry
            state, message, wait = _describe(error)
            if state == "error":
                logger.warning("TikTok connection failed: %s: %s", error.__class__.__name__, error)
            if generation == _generation:
                _set(state, message)
        finally:
            _client = None
            if client is not None:
                try:
                    await client.disconnect(close_client=True)
                except Exception:  # noqa: BLE001
                    pass
        waited = 0.0
        while waited < wait and generation == _generation:
            await asyncio.sleep(0.5)
            waited += 0.5


def _thread_main(username: str, generation: int) -> None:
    global _loop
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    _loop = loop
    try:
        loop.run_until_complete(_session_loop(username, generation))
    except Exception:  # noqa: BLE001
        logger.exception("TikTok thread stopped unexpectedly")
    finally:
        loop.close()


def disconnect() -> None:
    """Stop listening. Safe to call when nothing is connected."""
    global _generation, _thread
    _generation += 1
    client, loop, thread = _client, _loop, _thread
    if client is not None and loop is not None and not loop.is_closed():
        try:
            asyncio.run_coroutine_threadsafe(client.disconnect(), loop)
        except RuntimeError:
            pass
    if thread is not None and thread.is_alive() and thread is not threading.current_thread():
        thread.join(timeout=4)
    _thread = None
    _set("idle", username="", room_id=None)


_PROFILE_LINK = re.compile(r"tiktok\.com/@([^/?#\s]+)", re.IGNORECASE)


def clean_username(text: str) -> str:
    """The TikTok username the way TikTok itself writes it: without the @ and in
    small letters. TikTok shows "Crypto90" and "crypto90" as the same account, but
    a stream is only found under the small letters. A pasted profile link works too."""
    text = str(text or "").strip()
    link = _PROFILE_LINK.search(text)
    if link:
        text = link.group(1)
    return text.strip().lstrip("@").lower()[:60]


def connect(username: str) -> None:
    """(Re)start listening to ``username``."""
    global _generation, _thread
    username = clean_username(username)
    disconnect()
    if not username:
        return
    _generation += 1
    _thread = threading.Thread(target=_thread_main, args=(username, _generation), name="tiknova-tiktok", daemon=True)
    _thread.start()


def send_chat(text: str) -> None:
    """Post a message into the TikTok chat as the streamer. Needs a connected
    stream and the TikTok session from the chatbot settings."""
    client, loop = _client, _loop
    if client is None or loop is None or status()["state"] != "connected":
        raise RuntimeError("Not connected to a TikTok stream.")
    with app.app_context():
        config = chatbot.config()
    if not config.get("session_id"):
        raise RuntimeError("No TikTok session is set up.")
    client.web.set_session(config["session_id"], config.get("tt_target_idc") or None)
    future = asyncio.run_coroutine_threadsafe(client.send_room_chat(text[:150]), loop)
    result = future.result(timeout=15)
    code = result.get("code") if isinstance(result, dict) else None
    if code not in (None, 0, 200):
        raise RuntimeError(f"TikTok refused the message (code {code}).")


chatbot.set_sender(send_chat)


def _event_worker() -> None:
    while True:
        event = _events.get()
        engine.dispatch(event)


def start_background() -> None:
    threading.Thread(target=_event_worker, name="tiknova-events", daemon=True).start()
    with app.app_context():
        settings = get_settings()
        username = clean_username(settings.tiktok_username)
        if username != (settings.tiktok_username or ""):      # saved by an older version, with capitals or an @
            settings.tiktok_username = username
            db.session.commit()
    if username:
        connect(username)


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/status")
def api_status():
    current = status()
    return ok(
        version=VERSION,
        username=get_settings().tiktok_username or "",
        state=current["state"],
        connected=current["state"] == "connected",
        error=current["error"],
        stats=session.snapshot(),
        clients=role_counts(),
    )


@app.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    settings = get_settings()
    if request.method == "POST":
        data = body()
        if "theme" in data:
            settings.theme = str(data["theme"])[:50]
        if "sign_api_key" in data:
            cfg_update("tiktok", {"sign_api_key": str(data["sign_api_key"]).strip()[:200]}, DEFAULTS)
        reconnect = False
        if "tiktok_username" in data:
            username = clean_username(data["tiktok_username"])
            if any(ch.isspace() for ch in username):
                return fail("A TikTok username has no spaces.")
            reconnect = username != (settings.tiktok_username or "")
            settings.tiktok_username = username
        db.session.commit()
        if reconnect or data.get("reconnect"):
            connect(settings.tiktok_username or "")
    return ok(
        tiktok_username=settings.tiktok_username or "",
        theme=settings.theme or "modern",
        has_sign_api_key=bool(cfg_get("tiktok", DEFAULTS).get("sign_api_key")),
    )


@app.route("/api/tiktok/<action>", methods=["POST"])
def api_tiktok_action(action):
    if action == "connect":
        username = get_settings().tiktok_username
        if not username:
            return fail("Enter your TikTok username under Settings first.")
        connect(username)
    elif action == "disconnect":
        disconnect()
    else:
        return fail("Unknown action.", 404)
    return ok(state=status()["state"])
