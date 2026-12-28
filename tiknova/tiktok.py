"""The connection to TikTok LIVE.

Runs in its own thread, keeps trying while the streamer is offline, and turns
TikTok's messages into the app's own events. Nothing else in the app knows
about the TikTok library. What has to outlive a connection (which stream it is,
what was counted already) is kept in ``room``.

The library finds the LIVE. Its messages come from TikTok's own page of it if that can be read here (``livepage``), else over a connection the
library makes itself, which the service EulerStream has to sign.
"""
import asyncio
import queue
import re
import threading
import time
from collections import deque
from email.utils import parsedate_to_datetime

from flask import request

from . import badges, engine, gifts, integrations, livepage, logbook, matches, room, standstill, streams
from .core import VERSION, app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, get_settings, logger, ok, role_counts
from .state import run_async, session

DEFAULTS = {"guest_gifts": True, "own_page": livepage.WANTED}
RETRY_OFFLINE = 20
RETRY_ERROR = 30
RETRY_RATE_LIMIT = 300         # too many connections, and the signing service does not say how long to wait
RETRY_DAY = 3600               # it says hours: then it is asked once an hour, because this network may have another address by then
RETRY_MOST = 120               # an error that keeps coming back is asked about less and less often, up to this …
RETRY_SIGNED = 300             # … and up to this if every try asks the signing service, which lets everybody connect only so often an hour
AFTER_DROP = (2, 5, 15, 30)    # a live connection that breaks is taken up again quickly
STEADY = 60                    # a connection that held this long counts as a good one
BRIEF = 10                     # one that broke before this was hung up on: that is no bad line, and every new try counts at the signing service
SILENCE = 240                  # a live says something every few seconds; after this the connection is taken for dead …
SILENCE_PER_HOUR = 3           # … but a very quiet room must not use up the few connections an hour allows
SIGN_TIMEOUT = 30
DROPPED = "The connection to TikTok dropped. TikNova connects again."
IN_MINUTES = {                 # what the streamer reads instead when the next try is more than a minute away
    DROPPED: "The connection to TikTok dropped. The next try follows by itself in {0} min.",
    "TikTok blocked the connection from this network. Trying again shortly.": "TikTok blocked the connection from this network. The next try follows by itself in {0} min.",
    "The signing service refused the connection. Trying again shortly.": "The signing service refused the connection. The next try follows by itself in {0} min.",
    "The signing service did not answer. Trying again shortly.": "The signing service did not answer. The next try follows by itself in {0} min.",
    "TikTok cannot be reached. Check your internet connection; TikNova keeps trying.": "TikTok cannot be reached. Check your internet connection. The next try follows by itself in {0} min.",
    "TikTok sent an answer TikNova cannot read. This mostly passes by itself; TikNova keeps trying.": "TikTok sent an answer TikNova cannot read. The next try follows by itself in {0} min.",
    "TikNova could not connect to TikTok and keeps trying. The details are under App Logs.": "TikNova could not connect to TikTok. The details are under App Logs. The next try follows by itself in {0} min.",
}
LATE = 3.0                     # an event that waited longer than this is worth a line in the log
LINKS = ("Link", "Battle", "Cohost")      # in the name of every message about streamers who are connected with each other

_status_lock = threading.Lock()
_status = {"state": "idle", "error": "", "username": "", "room_id": None, "way": ""}      # way: where the messages come from, "page" or "service", "" while none come
_switch = threading.RLock()                  # one connect or disconnect at a time
_listener: "Listener | None" = None
_events: "queue.Queue[tuple[float, dict]]" = queue.Queue()


def status() -> dict:
    with _status_lock:
        return dict(_status)


def page_failed() -> str:
    """Why TikTok's own page brought no messages the last time or stopped, in a word for the log and for reports. "" if nothing was wrong with it."""
    listener = _listener
    return listener.page.why if listener else ""


def _set(state: str, error: str = "", live: bool = False, by: "Listener | None" = None, **extra) -> None:
    """Say where the connection stands. ``live`` lets timed rules and watch time go on over a short gap. What a listener says
    that was stopped meanwhile does not count."""
    with _status_lock:
        if by is not None and by.stopped:
            return
        _status.update(state=state, error=error, **extra)
        snapshot = dict(_status)
    heard = state in ("connected", "paused")
    if engine.set_connected(live or heard, heard):
        _put({"type": "over"})                         # behind the events that still wait: they belong to this stream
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


def _badges(user) -> dict[str, int]:
    """The badges beside a viewer's name: what each stands for, in the library's words, and its level (0 if it has none)."""
    found = {}
    for badge in getattr(user, "badge_list", None) or []:
        scene = getattr(getattr(badge, "scene_type", None), "name", None)
        if scene:
            found[scene] = max(found.get(scene, 0), as_int(getattr(getattr(badge, "privilege_log_extra", None), "level", None)))
    return found


def _roles(user, identity) -> dict:
    """What a viewer is to this channel. The library's own ``user.is_moderator`` looks at fields that are not in the messages."""
    badges = _badges(user)
    return {
        "follower": bool(getattr(identity, "is_follower_of_anchor", False)
                         or (getattr(getattr(user, "follow_info", None), "follow_status", 0) or 0) >= 1),
        "subscriber": bool(getattr(identity, "is_subscriber_of_anchor", False) or getattr(user, "is_subscribe", False)
                           or getattr(getattr(user, "subscribe_info", None), "is_subscribed_to_anchor", False)
                           or "SUBSCRIBER" in badges or "NEW_SUBSCRIBER" in badges),
        "moderator": bool(getattr(identity, "is_moderator_of_anchor", False)
                          or getattr(getattr(user, "user_attr", None), "is_admin", False) or "ADMIN" in badges),
        "fan_level": max(as_int(getattr(getattr(user, "fans_club_info", None), "fans_level", None)), badges.get("FANS", 0), int("FANS" in badges)),      # who has the badge is in the club
    }


def _name(user) -> str:
    """The @name. TikTok calls it display_id; the library adds unique_id to most of its messages."""
    return getattr(user, "unique_id", None) or getattr(user, "display_id", None) or ""


def _met(user) -> None:
    """In a match people are only named by their number, so TikNova remembers who is who."""
    matches.met(getattr(user, "id", 0), _name(user), getattr(user, "nickname", ""), _first_url(getattr(user, "avatar_thumb", None)))


def _user_fields(user, identity=None) -> dict:
    if user is None:
        return {"username": "", "nickname": "", "avatar_url": "", "roles": {}}
    _met(user)
    username = _name(user)
    return {
        "username": username,
        "nickname": getattr(user, "nickname", "") or username,
        "avatar_url": _first_url(getattr(user, "avatar_thumb", None)),
        "roles": _roles(user, identity),
    }


def _event(kind: str, source, **data) -> dict:
    """A message of TikTok as the app's own event. With chat messages and gifts TikTok says who the viewer is to the streamer;
    ``certain`` tells the pipeline that it did."""
    identity = getattr(source, "user_identity", None)
    return engine.make_event(kind, **_user_fields(source.user, identity), certain=identity is not None, **data)


def gift_event_data(event) -> dict:
    """What a TikTok gift message is worth."""
    gift = getattr(event, "gift", None)
    return {
        "gift": getattr(gift, "name", "") or "Gift",
        "diamonds": int(getattr(gift, "diamond_count", 0) or 0),
        "count": max(1, int(getattr(event, "repeat_count", 1) or 1)),
        "gift_image": _first_url(getattr(gift, "image", None)),
    }


def chat_numbers(event) -> dict:
    """TikTok's own numbers of a chat message and its writer, by which a deletion names them."""
    return {"tiktok_id": int(getattr(getattr(event, "common", None), "msg_id", 0) or 0), "tiktok_user": int(getattr(event.user, "id", 0) or 0)}


def deletion(event) -> dict:
    """A moderator deleted messages on TikTok, or everything a viewer wrote."""
    return engine.make_event("chat_deleted", messages=[int(number) for number in getattr(event, "delete_msg_ids", None) or []],
                             people=[int(number) for number in getattr(event, "delete_user_ids", None) or []])


def _guest(event, streamer: str) -> dict | None:
    """The guest a gift was for, or None if it was for the streamer."""
    to = getattr(event, "to_user", None)
    username = _name(to).lower()
    return {"username": username, "nickname": to.nickname or username} if username and username != streamer else None


def _put(*events: dict) -> None:
    for event in events:
        _events.put((time.monotonic(), event))


# ── Listening to one account ─────────────────────────────────────────────────


class Listener:
    """Listens to one account until it is stopped, over as many connections as that takes, in a thread of its own. Once it is
    stopped nothing it still hears counts, even if closing the connection takes a while."""

    def __init__(self, username: str):
        self.username = username
        self.stopped = False
        self.client = None
        self.ended = False                       # TikTok said that the live is over
        self.connected_at = 0.0                  # when this connection began, 0 while there is none
        self.lost_at = 0.0                       # when a live connection broke, 0 while nothing is missing
        self.gap = False                         # that was a moment ago, so the stream counts as going on
        self.heard_at = 0.0
        self.drops = self.failures = 0
        self.brief = 0                           # so many connections in a row were hung up on within seconds
        self.spent = False                       # this try has asked the signing service, so it counts there
        self.wasted = 0                          # so many tries in a row did and brought no connection
        self.way = ""                            # where the messages of this connection come from: "page" or "service"
        self.signer_rests, self.signer_said = 0.0, None      # until when the service does not want to be asked, and what it said
        self.renewed: deque[float] = deque()     # when a silent connection was given up
        self.woke = 0.0                          # when the computer last woke up: what was silent since before that had no chance to speak
        self.links: set[str] = set()             # the kinds of messages between streamers that came in this stream
        self.loop = asyncio.new_event_loop()
        self.page = livepage.Page(username, self.loop)
        self.task = self.loop.create_task(self._run())
        self.leaving = None
        self.thread = threading.Thread(target=self._main, name="tiknova-tiktok", daemon=True)

    def _main(self) -> None:
        asyncio.set_event_loop(self.loop)
        try:
            self.loop.run_until_complete(self.task)
        except asyncio.CancelledError:
            pass
        except Exception:  # noqa: BLE001
            logger.exception("TikTok thread stopped unexpectedly")
        finally:
            left = asyncio.all_tasks(self.loop)
            for task in left:
                task.cancel()
            self.loop.run_until_complete(asyncio.gather(*left, return_exceptions=True))
            self.loop.run_until_complete(self.loop.shutdown_asyncgens())
            self.loop.close()

    def stop(self, wait: float = 4) -> None:
        with _status_lock:
            self.stopped = True
        try:
            self.loop.call_soon_threadsafe(self._leave)
        except RuntimeError:                     # it has come to its end by itself
            pass
        self.thread.join(timeout=wait)

    def _leave(self) -> None:
        if self.client is not None and self.client.connected:
            self.leaving = asyncio.ensure_future(self.client.disconnect())   # an open connection is closed in a proper way,
        else:
            self.task.cancel()                                               # one that is still being made is given up

    def tell(self, state: str, error: str = "", **extra) -> None:
        self.gap = bool(self.lost_at) and state != "offline" and time.time() - self.lost_at < STEADY
        _set(state, error, live=self.gap, by=self, username=self.username, **extra)

    async def _run(self) -> None:
        try:
            await self._listen()
        finally:
            self.page.close()

    async def _listen(self) -> None:
        watch = asyncio.ensure_future(self._watch())
        self.tell("connecting", room_id=None)    # said once: while the streamer is offline the checks in between change nothing
        while not self.stopped:
            error, self.client, self.ended, self.connected_at, self.spent, self.way = None, None, False, 0.0, False, ""
            try:
                self.client = _build_client(self)
                connection = await self.client.start()
                await connection                 # until it closes
            except Exception as problem:  # noqa: BLE001 - every failure leads to a retry
                error = problem
            finally:
                await _close(self.client)
            if self.stopped:
                break
            state, message, wait = self._what_now(error)
            if state == "offline":
                self.page.close()                # after a drop its program stays, and only loads the page again
            self.tell(state, message, room_id=None, way="")
            await asyncio.sleep(wait)
        watch.cancel()

    def _what_now(self, error: Exception | None) -> tuple[str, str, float]:
        """After a connection is over or did not come about: (state, message for the streamer, seconds until the next try)."""
        if self.ended:
            self.connected_at, self.lost_at, self.drops, self.brief, self.failures, self.wasted = 0.0, 0.0, 0, 0, 0, 0
            return "offline", "The stream ended.", RETRY_OFFLINE
        if self.connected_at:
            now = time.time()
            held = now - self.connected_at
            logger.info("The connection to TikTok dropped: %s", error or "closed by TikTok")
            if held >= STEADY:
                self.drops = 0
            self.brief = self.brief + 1 if held < BRIEF else 0
            self.lost_at, self.connected_at = now, 0.0
            wait = self._soon()
            if self.brief <= len(AFTER_DROP):    # also on a line that breaks every half minute: what gets through in between counts
                return "connecting", DROPPED, wait
            wait = min(AFTER_DROP[-1] * 2 ** (self.brief - len(AFTER_DROP)), RETRY_SIGNED)
            if livepage.here():
                self.page.soon(wait)
            return "error", _in_minutes(DROPPED, wait), wait
        state, message, wait = _describe(error)
        if state == "offline":
            self.lost_at, self.drops, self.brief, self.failures, self.wasted = 0.0, 0, 0, 0, 0
            return state, message, wait
        logger.warning("TikTok connection failed: %s: %s%s", error.__class__.__name__, error, f" ({error.__cause__!r})" if error.__cause__ else "")
        page = livepage.here()                   # it is tried again soon as long as the service does not help either, whatever its rest
        if self.lost_at and self.drops < len(AFTER_DROP) and wait <= RETRY_ERROR * 2 and not _is_limit(error):      # who is told to wait waits
            wait = self._soon()
            if self.spent and page:
                self.page.soon(wait)
            return "connecting", message if _is_network(error) else DROPPED, wait      # a name that was found a moment ago is not misspelt
        self.failures += 1
        if self.spent:                           # also when the service only stays silent, or this network lets nothing through to TikTok's socket
            self.wasted += 1
            wait = max(wait, min(wait * 2 ** (self.wasted - 1), RETRY_SIGNED))
        elif not _is_network(error):
            wait = max(wait, min(wait * 2 ** (self.failures - 1), RETRY_MOST))
        if page and _is_limit(error):            # the service is left alone for as long as it says, the page is not
            now = time.monotonic()
            if self.spent:
                self.signer_rests, self.signer_said = now + wait, error
            wait = min(max(self.signer_rests - now, AFTER_DROP[0]), RETRY_SIGNED)
        if page and (self.spent or _is_limit(error)):
            self.page.soon(wait)
        return state, _too_often(wait) if _is_limit(error) else _in_minutes(message, wait), wait

    def _soon(self) -> float:
        wait = AFTER_DROP[min(self.drops, len(AFTER_DROP) - 1)]
        self.drops += 1
        return wait

    async def _watch(self) -> None:
        """Once a second: count gift combos whose last message did not come, end a gap that is not short any more, and give up a
        connection that went silent."""
        looked = time.time()
        while True:
            await asyncio.sleep(1)
            _put(*room.late_combos())
            now = time.time()
            if now - looked > standstill.SILENT:
                self.woke = now
            looked = now
            if self.gap and now - self.lost_at >= STEADY:        # the next try may be many minutes away
                last = status()
                self.tell(last["state"], last["error"])
            while self.renewed and now - self.renewed[0] > 3600:
                self.renewed.popleft()
            if self.connected_at and now - self.heard_at > SILENCE:
                self._silent(now)

    def _silent(self, now: float) -> None:
        """Nothing came for minutes: the other way is next. So often an hour, because the service may be asked for that, or whenever the page is next anyway."""
        slept, page = self.heard_at < self.woke, self.way == "page"
        if len(self.renewed) >= SILENCE_PER_HOUR and not (slept if page else self.page.due(self.page.room)):
            return
        logger.info("Nothing came from TikTok for %d seconds%s. Connecting again.", now - self.heard_at, ", the computer was asleep" if slept else "")
        if not (page and slept):
            self.renewed.append(now)
        self.heard_at = now
        if not page:
            self.page.soon(0)                    # a connection of the service that stays silent does not help, so the page rests no longer
        elif not slept:                          # perhaps the messages only do not come through there. A page that was asleep has done nothing wrong
            self.page.rest("silent")
        self.leaving = asyncio.ensure_future(self.client.disconnect())

    # ── What TikTok says ─────────────────────────────────────────────────────

    def on_connect(self, message) -> None:
        logger.info("Connected to TikTok LIVE: @%s (room %s, %s)", self.username, message.room_id, "TikTok's own page" if self.way == "page" else "signed by the service")
        self.connected_at = self.heard_at = time.time()
        self.lost_at, self.failures, self.wasted = 0.0, 0, 0
        _put({"type": "room", "room": message.room_id, "streamer": self.username})      # in line with the events, so none is counted for the wrong stream
        self.tell("connected", room_id=message.room_id, way=self.way)
        if gifts.list_is_due():
            asyncio.ensure_future(self._learn_gifts())

    async def _learn_gifts(self) -> None:
        """TikTok's own list of gifts, so there can be a rule for one that nobody has sent yet. Nothing depends on it."""
        try:
            run_async(gifts.learn, await self.client.web.fetch_gift_list())
        except Exception as error:  # noqa: BLE001
            logger.info("TikTok's gift list did not come: %r", error.__cause__ or error)

    def on_gift(self, message) -> None:
        event = _event("gift", message, **gift_event_data(message))
        _met(message.to_user)                    # mostly the streamer
        guest = _guest(message, self.username)
        if guest:
            event["to_guest"] = guest
        if getattr(message.gift, "type", 0) != 1:          # only this type is sent in combos, see GiftEvent.streaking
            _put(event)
            return
        combo = "|".join(str(part) for part in (event["username"], message.gift_id, guest and guest["username"], message.group_id))
        _put(*room.combos.step(combo, bool(message.group_id), event["count"], message.streaking, event))

    def on_support(self, kind: str, message, **roles) -> None:
        """A join, a follow or a share. The library tells a follow or a share by the text that comes with a message; one without
        a viewer is something else."""
        if _name(message.user):
            event = _event(kind, message)
            event["roles"].update(roles)
            _put(event)

    def on_match(self, read, message) -> None:
        step = read(message)
        if step:
            _put(engine.make_event("match", step=step, streamer=self.username))

    def link(self, kind: str) -> None:
        """Write down which kinds of messages between streamers TikTok sends, each once a stream and never who is in them. An
        invitation to a match was in none of the streams that were looked at; if one ever comes, this is where it shows."""
        kind = f"{self.client.room_id} {kind}"
        if kind not in self.links and len(self.links) < 200:
            self.links.add(kind)
            logger.info("A message between streamers came from TikTok, of the kind %s", kind.partition(" ")[2])

    def on_end(self, _message) -> None:
        logger.info("The TikTok stream ended")
        self.ended = True
        _put(*room.late_combos(everything=True))
        self.tell("offline", "The stream ended.", way="")


def _without_key(client) -> None:
    """The signing service is asked by nobody in particular. Left to itself the library shows a key wherever it finds one, in SIGN_API_KEY for
    example, and does not check who answers, although the address of the messages and the gifts comes from there."""
    import httpx
    from EulerApiSdk import Client

    async def readable(response) -> None:
        """The library stumbles over a refusal (429) that does not say how many are left, and then nobody learns that it was one."""
        if response.status_code == 429 and not response.headers.get("RateLimit-Remaining", "").isdecimal():
            response.headers["RateLimit-Remaining"] = "0"
    signer = client.web.signer
    signer._sdk_client = Client(base_url=signer._base_url, headers={"User-Agent": signer._sdk_client._headers["User-Agent"]}, timeout=httpx.Timeout(SIGN_TIMEOUT),
                                verify_ssl=True, httpx_args={"event_hooks": {"response": [readable]}})


def _build_client(listener: Listener):
    from TikTokLive import TikTokLiveClient
    from TikTokLive.events import (CommentEvent, ConnectEvent, EmoteChatEvent, FollowEvent, GiftEvent, ImDeleteEvent, JoinEvent, LikeEvent, LinkEvent, LinkLayerEvent,
                                   LinkMicArmiesEvent, LinkMicBattleEvent, LinkMicBattleItemCardEvent, LinkmicBattleTaskEvent, LinkMicBattlePunishFinishEvent, LinkMicMethodEvent,
                                   LiveEndEvent, LiveIntroEvent, LivePauseEvent, LiveUnpauseEvent, RoomUserSeqEvent, ShareEvent, SubNotifyEvent, WebsocketResponseEvent)
    from TikTokLive.proto import ProtoMessageFetchResult

    client = TikTokLiveClient(unique_id=listener.username)
    _without_key(client)
    sign = client.web.fetch_signed_websocket

    async def signed(*how, **more):
        """Where the library asks for its signed connection. By now it knows the number of the LIVE and that it is on, and it reads ``client._ws``
        right after this: the one private name of it that is used here (app.py --self-test looks whether it is still what we think)."""
        page = listener.page
        if time.monotonic() < listener.signer_rests:
            page.soon(0)                         # a rest of the page puts the service first, and that one is not to be asked: nobody would listen
        if page.due(client.room_id):
            if await page.begin(client.room_id):
                client._ws, listener.way = page.socket(), "page"
                return ProtoMessageFetchResult(is_first=True)      # the library makes its one ConnectEvent out of it
            logger.info("TikTok's page brought no messages (%s). The LIVE is read the way it was before.", page.why)
        page.close()                             # nothing of the page runs on beside the library, also not while it rests
        if time.monotonic() < listener.signer_rests:
            raise listener.signer_said.with_traceback(None)      # else every try would hang its frames, and with them its client, onto the same error
        listener.spent, listener.way = True, "service"
        return await sign(*how, **more)
    client.web.fetch_signed_websocket = signed

    def emote(message) -> None:
        emotes = message.emote_list or []
        _put(_event("emote", message, emote_image=_first_url(getattr(emotes[0], "image", None)) if emotes else ""))

    def subscribe(message) -> None:
        event = _event("subscribe", message)
        event["roles"]["subscriber"] = True
        _put(event)

    hears = {
        ConnectEvent: listener.on_connect,
        CommentEvent: lambda message: _put(_event("chat", message, message=message.comment or "", badges=badges.of(message.user), **chat_numbers(message))),
        ImDeleteEvent: lambda message: _put(deletion(message)),
        GiftEvent: listener.on_gift,
        LikeEvent: lambda message: _put(_event("like", message, count=int(message.count or 1), total=int(message.total or 0))),
        FollowEvent: lambda message: listener.on_support("follow", message, follower=True),
        ShareEvent: lambda message: listener.on_support("share", message),
        JoinEvent: lambda message: listener.on_support("join", message),
        SubNotifyEvent: subscribe,
        EmoteChatEvent: emote,
        RoomUserSeqEvent: lambda message: _put(engine.make_event("viewer_count", count=int(message.total or 0), listed=listed_viewers(message))),
        LivePauseEvent: lambda message: listener.tell("paused", room_id=client.room_id),
        LiveUnpauseEvent: lambda message: listener.tell("connected", room_id=client.room_id),
        LiveEndEvent: listener.on_end,
        LiveIntroEvent: lambda message: _met(message.user),
    }
    match = {LinkMicBattleEvent: matches.read_battle, LinkMicArmiesEvent: matches.read_points, LinkmicBattleTaskEvent: matches.read_task,
             LinkMicBattleItemCardEvent: matches.read_card, LinkMicBattlePunishFinishEvent: matches.read_end}
    hears.update({kind: lambda message, read=read: listener.on_match(read, message) for kind, read in match.items()})

    states = (LivePauseEvent, LiveUnpauseEvent, LiveEndEvent, LiveIntroEvent, *match)      # repeated, they still say how it stands: paused before the drop is paused after it

    def hearing(kind, take):
        def heard(message) -> None:          # not a coroutine: so everything is taken in the order it came
            if listener.stopped:
                return
            try:
                matches.said_at(getattr(getattr(message, "common", None), "create_time", 0))
                number = getattr(getattr(message, "common", None), "msg_id", 0)
                if number and kind not in states and room.seen(f"{kind.__name__} {number}"):
                    return                   # after a new connection TikTok repeats the latest messages
                take(message)
            except Exception:  # noqa: BLE001 - one message that cannot be read must not end the connection
                logger.exception("A %s of TikTok could not be read", kind.__name__)
        return heard

    latest = {"frame": None}

    def anything(message) -> None:
        listener.heard_at = time.time()
        for one in message.raw.messages if message.raw is not latest["frame"] else ():      # it comes once for each of the messages in it
            if any(word in one.method for word in LINKS):
                listener.link(one.method)
        latest["frame"] = message.raw

    def between(field: str):
        """What a message between streamers is about, which its name alone does not say."""
        return lambda message: listener.link(f"{message.__class__.__name__} {getattr(getattr(message, field), 'name', None) or getattr(message, field)}")

    client.add_listener(WebsocketResponseEvent, anything)
    for kind, take in hears.items():
        client.add_listener(kind, hearing(kind, take))
    for kind, field in ((LinkMicBattleEvent, "action"), (LinkLayerEvent, "message_type"), (LinkEvent, "message_type"), (LinkMicMethodEvent, "message_type")):
        client.add_listener(kind, hearing(kind, between(field)))
    return client


async def _close(client) -> None:
    """Let go of a client: the connection and both of its web clients."""
    if client is None:
        return
    try:
        await asyncio.wait_for(client.disconnect(), 15)
    except (Exception, asyncio.CancelledError):  # noqa: BLE001 - also raised by the client itself when it was given up half-way
        pass
    try:
        await client.web.close()
        if client.web.signer.sdk_client._async_client is not None:
            await client.web.signer.client.aclose()
    except Exception:  # noqa: BLE001
        pass


# ── The list of gifts without a LIVE ─────────────────────────────────────────


def _list_client():
    """A client that asks for nothing but TikTok's list of gifts. The list is the same for every account, so the streamer's name stays here."""
    from TikTokLive import TikTokLiveClient
    client = TikTokLiveClient(unique_id="tiktok")
    _without_key(client)
    return client


async def _gift_list():
    client = _list_client()
    try:
        return await asyncio.wait_for(client.web.fetch_gift_list(), SIGN_TIMEOUT)
    finally:
        await _close(client)


_reading: dict = {}                  # "stop": ends the request for the list that is under way


async def _read_list():
    loop, task = asyncio.get_running_loop(), asyncio.current_task()
    _reading["stop"] = lambda: loop.call_soon_threadsafe(task.cancel)
    try:
        return await _gift_list()
    finally:
        _reading.clear()


def fetch_gifts() -> None:
    """TikTok's list of gifts for a streamer who chooses gifts before the LIVE. Without it there are the prices of ``gifts.KNOWN``. Needs an app context."""
    try:
        found = asyncio.run(_read_list())
    except (Exception, asyncio.CancelledError) as error:  # noqa: BLE001 - nothing depends on it, and it is asked for again
        logger.info("TikTok's gift list did not come: %r", error.__cause__ or error)
        return
    gifts.learn(found)


# ── What went wrong, in words ────────────────────────────────────────────────


def _is_network(error: Exception | None) -> bool:
    import httpx
    return isinstance(error, (httpx.TransportError, OSError, asyncio.TimeoutError))


def _is_limit(error: Exception | None) -> bool:
    from TikTokLive.client.errors import SignatureRateLimitError
    return isinstance(error, SignatureRateLimitError)


def _now_there(headers) -> float:
    """What time it was for whoever sent this answer. The clock of this computer may be hours off."""
    try:
        return parsedate_to_datetime(headers["Date"]).timestamp()
    except (KeyError, TypeError, ValueError, OverflowError, OSError):
        return time.time()


def _rate_limit_wait(error) -> int:
    """How long the signing service asks to wait. The library documents RateLimit-Reset as a moment; elsewhere it is a number of
    seconds, so both are understood."""
    headers = getattr(getattr(error, "response", None), "headers", None) or {}
    for name in ("Retry-After", "RateLimit-Reset"):
        seconds = as_int(headers.get(name))
        if seconds > 1_000_000_000:
            seconds -= int(_now_there(headers))
        if seconds > 3600:
            return RETRY_DAY
        if seconds > 0:
            return max(5, seconds + 1)
    return RETRY_RATE_LIMIT


def _too_often(wait: float) -> str:
    return f"Too many connections to TikTok in a short time. The next try follows by itself in {max(1, round(wait / 60))} min."


def _in_minutes(message: str, wait: float) -> str:
    """"Shortly" is not true any more when the next try is minutes away, so the sentence says how many. One that promises nothing stays."""
    return IN_MINUTES[message].format(round(wait / 60)) if wait > 60 and message in IN_MINUTES else message


def _describe(error: Exception) -> tuple[str, str, float]:
    """Map a library error to (state, message for the streamer, seconds until retry). What it does not know gets one general
    sentence; the log has the rest."""
    from TikTokLive.client import errors

    name = error.__class__.__name__
    if isinstance(error, errors.UserOfflineError):
        return "offline", "", RETRY_OFFLINE
    if isinstance(error, errors.UserNotFoundError):
        return "error", "This TikTok username was not found. Check the spelling under Settings.", RETRY_ERROR * 2
    if _is_limit(error):
        wait = _rate_limit_wait(error)
        return "error", _too_often(wait), wait
    if isinstance(error, errors.AgeRestrictedError):
        return "error", "This stream is age-restricted, so TikTok does not allow reading it without a login.", RETRY_ERROR * 4
    if isinstance(error, errors.WebcastBlockedError):
        return "error", "TikTok blocked the connection from this network. Trying again shortly.", RETRY_ERROR * 2
    if isinstance(error, errors.SignAPIError):
        if getattr(error.response, "status_code", 0) in (401, 403) or isinstance(error, errors.PremiumEndpointError):
            return "error", "The signing service refused the connection. Trying again shortly.", RETRY_ERROR * 2
        return "error", "The signing service did not answer. Trying again shortly.", RETRY_ERROR * 2
    if _is_network(error):
        return "error", "TikTok cannot be reached. Check your internet connection; TikNova keeps trying.", RETRY_ERROR
    if isinstance(error, (ValueError, KeyError)) or name in ("FailedParseRoomIdError", "MissingRoomIdInResponse"):
        return "error", "TikTok sent an answer TikNova cannot read. This mostly passes by itself; TikNova keeps trying.", RETRY_ERROR
    return "error", "TikNova could not connect to TikTok and keeps trying. The details are under App Logs.", RETRY_ERROR


# ── Connect and disconnect ───────────────────────────────────────────────────


def _stop(wait: float = 4) -> None:
    global _listener
    listener, _listener = _listener, None
    if listener is not None:
        listener.stop(wait)
    _put(*room.late_combos(everything=True))


def disconnect() -> None:
    """Stop listening. Safe to call when nothing is connected."""
    with _switch:
        _stop()
        _set("idle", username="", room_id=None, way="")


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
    global _listener
    username = clean_username(username)
    with _switch:
        disconnect()
        if username:
            _listener = Listener(username)
            _listener.thread.start()


def shut_down(wait: float = 3) -> None:
    """TikNova closes: what was heard is still counted, and where the stream stands is written down."""
    try:
        if stop := _reading.get("stop"):              # the window is gone already: nobody waits half a minute for a list of gifts
            stop()
    except RuntimeError:                              # it came in this moment
        pass
    try:
        if _switch.acquire(timeout=1):
            try:
                _stop(wait=1)
            finally:
                _switch.release()
        until = time.monotonic() + wait
        while _events.unfinished_tasks and time.monotonic() < until:
            time.sleep(0.02)
        room.save()
    except Exception:  # noqa: BLE001 - whatever it is, TikNova has to close
        logger.exception("The stream could not be written down")
    livepage.shut_down()                              # last: nothing listens any more, and an update must not find its program running


# ── From the connection into the pipeline ────────────────────────────────────

_delay = {"told": 0.0, "slowest": 0.0, "kind": ""}


def _watch_delay(waited: float, took: float, kind: str) -> None:
    """When events have to wait, say so in the log, once a minute, with the one that held the others up longest."""
    if took > _delay["slowest"]:
        _delay.update(slowest=took, kind=kind)
    now = time.monotonic()
    if waited > LATE and now - _delay["told"] > 60:
        logger.warning("TikNova is behind: an event from TikTok waited %.1f seconds, %d more are in line. The slowest one lately was a %s with %.1f seconds.",
                       waited, _events.qsize(), _delay["kind"], _delay["slowest"])
        _delay.update(told=now, slowest=0.0)


def _enter(event: dict) -> None:
    if engine.enter_stream(event["room"]):
        run_async(integrations.announce_live, event["streamer"])


def _event_worker() -> None:
    while True:
        queued, event = _events.get()
        started = time.monotonic()
        try:
            if event["type"] == "room":
                _enter(event)
            elif event["type"] == "over":
                with app.app_context():
                    streams.finish()
                    matches.away()
            else:
                engine.dispatch(event)
        except Exception:  # noqa: BLE001
            logger.exception("An event of TikTok could not be taken in")
        finally:
            _watch_delay(started - queued, time.monotonic() - started, event["type"])
            _events.task_done()


def _forget_key() -> None:
    """Up to TikNova 2.5.2 and VacuumAdventure 1.0.3 a streamer could enter a key of their own for the signing service. It is not used any longer, so
    it does not stay on the computer either: what was taken out can be read in the file of the database until that is written anew. Needs an app context."""
    stored = cfg_get("tiktok")
    if stored.pop("sign_api_key", None) is not None:
        cfg_set("tiktok", stored)
        logbook.shrink_soon()


def start_background() -> None:
    room.load()
    threading.Thread(target=_event_worker, name="tiknova-events", daemon=True).start()
    with app.app_context():
        _forget_key()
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
        connected=current["state"] in ("connected", "paused"),
        error=current["error"],
        way=current["way"],
        waiting=_events.qsize(),
        stats=session.snapshot(),
        clients=role_counts(),
    )


@app.route("/api/gifts/refresh", methods=["POST"])
def api_gifts_refresh():
    """The streamer looks at gifts: ask TikTok for its list if the one here is old. "gift_catalog" tells the dashboard when it is there."""
    due = gifts.list_is_due(clicked=True)
    if due:
        run_async(fetch_gifts)
    return ok(asked=due)


@app.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    settings = get_settings()
    if request.method == "POST":
        data = body()
        if "theme" in data:
            settings.theme = str(data["theme"])[:50]
        if "guest_gifts" in data:
            cfg_update("tiktok", {"guest_gifts": bool(data["guest_gifts"])}, DEFAULTS)
        reconnect = False
        if "own_page" in data and bool(data["own_page"]) != livepage.wanted():
            cfg_update("tiktok", {"own_page": bool(data["own_page"])}, DEFAULTS)
            reconnect = _listener is not None      # at once, but not for somebody who has disconnected
        if "tiktok_username" in data:
            username = clean_username(data["tiktok_username"])
            if any(ch.isspace() for ch in username):
                return fail("A TikTok username has no spaces.")
            reconnect = reconnect or username != (settings.tiktok_username or "")
            settings.tiktok_username = username
        db.session.commit()
        if reconnect or data.get("reconnect"):
            connect(settings.tiktok_username or "")
    config = cfg_get("tiktok", DEFAULTS)
    return ok(
        tiktok_username=settings.tiktok_username or "",
        theme=settings.theme or "modern",
        guest_gifts=bool(config["guest_gifts"]),
        own_page=bool(config["own_page"]),
        page_here=livepage.possible(),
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
