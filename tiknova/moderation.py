"""What has to go from the stream: a chat line, speech that is playing, or everything of one viewer.

The pages obey two events. "chat_removed" names chat lines by their number, viewers whose lines all go, or
everything: the Chat overlay, Stream Buddies and the chat lists of the dashboard and the dock follow it.
"audio_control" stops what the Alerts overlay (or the dashboard) is playing. An ignored viewer is turned away at the
start of the event pipeline (``engine._handle``), so nothing of theirs is shown, read aloud, answered or counted
anywhere. The list is kept from stream to stream.
"""
import itertools
import threading
from collections import OrderedDict, deque
from contextlib import contextmanager

from flask import request

from .core import ChatMessage, app, as_int, body, cfg_get, cfg_set, db, emit, fail, ok, whole_signs
from .state import lastx_all, lastx_set, session

REMEMBERED = 1000                                   # messages TikTok can still take back

_lock = threading.Lock()
_written: "OrderedDict[int, int]" = OrderedDict()   # TikTok's number of a chat message -> ours
_people: "OrderedDict[int, str]" = OrderedDict()    # TikTok's number of a viewer -> username
_off: "deque[int]" = deque(maxlen=200)              # the lines taken off last
_silenced: dict[str, tuple[int, int]] = {}          # viewers whose lines all went: when (a number of _order), and the newest chat line there was
_order = itertools.count(1)                         # what came first. A clock is too coarse for it: on Windows it stands still for 16 ms
_turns = {"now": 0}                                 # how often all speech was stopped
_asking = threading.local()                         # .event: whom the speech that is asked for at this moment is about


def forget(after: int = 0) -> None:
    """The chat lines with a number above ``after`` were deleted. Those numbers are given out again, so what is known about them
    here would be said of new messages."""
    with _lock:
        for key in [key for key, number in _written.items() if number > after]:
            del _written[key]
        kept = [number for number in _off if number <= after]
        _off.clear()
        _off.extend(kept)
        if after:
            _silenced.update({username: (when, min(newest, after)) for username, (when, newest) in _silenced.items()})
        else:
            _silenced.clear()


# ── Chat lines ───────────────────────────────────────────────────────────────


def take_off(ids: list[int] | None = None, usernames: list[str] | None = None, everything: bool = False) -> None:
    """Take chat lines off every page that shows them on stream. The chat log keeps them. Needs an app context."""
    ids, usernames = list(ids or []), list(usernames or [])
    newest = (db.session.query(db.func.max(ChatMessage.id)).scalar() or 0) if usernames else 0
    with _lock:
        _off.extend(ids)
        if len(_silenced) > REMEMBERED:
            _silenced.clear()
        _silenced.update(dict.fromkeys(usernames, (next(_order), newest)))
    emit("chat_removed", {"ids": ids, "usernames": usernames, "all": everything})
    last = lastx_all().get("commenter") or {}       # the label with the last comment
    said = [db.session.get(ChatMessage, number) for number in ids]
    if last.get("detail") and (last["username"] in usernames
                               or any(row and row.username == last["username"] and (row.message or "").startswith(last["detail"]) for row in said)):
        lastx_set("commenter", last["username"], last["nickname"])


def wrote(tiktok_id, tiktok_user, number: int, username: str) -> None:
    """Remember which of our chat messages is which of TikTok's, so that it can be found when TikTok deletes it."""
    with _lock:
        for memory, key, value in ((_written, tiktok_id, number), (_people, tiktok_user, username)):
            if key:
                memory[key] = value
                memory.move_to_end(key)
                if len(memory) > REMEMBERED:
                    memory.popitem(last=False)


def deleted_on_tiktok(messages: list, people: list) -> None:
    """A moderator deleted messages on TikTok, or all messages of a viewer. Needs an app context."""
    with _lock:
        ids = [_written[key] for key in messages if key in _written]
        usernames = [_people[key] for key in people if key in _people]
    if ids or usernames:
        take_off(ids, usernames)


@app.route("/api/chat/remove", methods=["POST"])
def api_chat_remove():
    """{id} takes one line off the stream, {all: true} empties the chat overlay."""
    data = body()
    number = as_int(data.get("id"), 0, 0)
    if not (number or data.get("all")):
        return fail("Choose a message first.")
    take_off([number] if number else [], everything=bool(data.get("all")))
    return ok()


# ── Ignored viewers ──────────────────────────────────────────────────────────


def ignored() -> dict[str, str]:
    """{username: the name the viewer had}. Needs an app context."""
    return cfg_get("ignored")


def is_ignored(username: str | None) -> bool:
    return bool(username) and username.lower() in ignored()


def ignore(username: str, nickname: str = "") -> None:
    """From now on nothing of this viewer reaches the app, and what is on stream of them goes. Needs an app context."""
    from . import giveaway, home, matches, shine, songs, wheel      # late: they speak, and speech asks here first
    wanted = username.lower()
    cfg_set("ignored", {**ignored(), wanted: nickname})
    with session.lock:
        names = {name for name in session.profiles if name.lower() == wanted} | {username, wanted}      # typed by hand it may be spelled differently
        for best in ("top_gift", "top_streak"):
            if (getattr(session, best) or {}).get("username") in names:
                setattr(session, best, None)
    for slot, entry in lastx_all().items():         # "last follower", "last gifter" …
        if entry["username"].lower() == wanted:
            lastx_set(slot, "", "")
    take_off(usernames=sorted(names))
    for feature in (giveaway, songs, wheel):
        feature.leave(names)
    for played in (home.game, shine.game):
        played.forget_viewers(names)
    matches.refresh()
    emit("gift_stats", session.gift_stats())
    emit("leaderboard_changed", {})


@app.route("/api/ignored", methods=["GET", "POST"])
def api_ignored():
    """The viewers TikNova ignores. POST {username, nickname} adds one, {username, remove: true} takes one off the list."""
    if request.method == "POST":
        data = body()
        username = str(data.get("username") or "").strip().lstrip("@")[:60]
        if not username:
            return fail("Enter the viewer's TikTok username.")
        if data.get("remove"):
            cfg_set("ignored", {name: shown for name, shown in ignored().items() if whole_signs(name) != username.lower()})
            emit("leaderboard_changed", {})
        else:
            ignore(username, " ".join(str(data.get("nickname") or "").split())[:80])
    return ok(viewers=[{"username": username, "nickname": nickname or username} for username, nickname in sorted(ignored().items())])


# ── Sounds and speech ────────────────────────────────────────────────────────
# Speech takes a moment to make. What is stopped, taken off or ignored in that moment is not sent to the pages at all.


def turn() -> int:
    """Speech carries this number from the moment it is asked for; "Stop all speech" starts the next one."""
    return _turns["now"]


def moment() -> dict:
    """What an event has to carry if speech about it is asked for later, in another thread."""
    return {"turn": turn(), "since": next(_order)}


@contextmanager
def about(event: dict):
    """Speech that is asked for in here reads or answers this event, and goes with its chat message or its viewer."""
    before = getattr(_asking, "event", None)
    now = moment()
    _asking.event = {"id": event.get("id") or 0, "username": event.get("username") or "", "turn": event.get("turn", now["turn"]), "since": event.get("since", now["since"])}
    try:
        yield
    finally:
        _asking.event = before


def asked_about() -> dict:
    return getattr(_asking, "event", None) or {"id": 0, "username": "", **moment()}


def gone(about: dict) -> bool:
    """Whether the chat line something is about was taken off meanwhile, or its viewer is ignored. ``about`` comes from ``asked_about``. Needs an app context."""
    with _lock:
        when, newest = _silenced.get(about["username"], (0, 0))
        taken = about["id"] in _off or about["since"] < when or 0 < about["id"] <= newest      # an old line can be asked for long after it went
    return taken or is_ignored(about["username"])


def may_speak(about: dict) -> bool:
    """Whether speech that was just made may still be heard. Needs an app context."""
    return about["turn"] == turn() and not gone(about)


@app.route("/api/audio/<what>", methods=["POST"])
def api_audio(what):
    """``skip`` ends the clip that plays, ``clear`` ends the speech that plays and drops the speech that waits."""
    if what not in ("skip", "clear"):
        return fail("Unknown action.", 404)
    if what == "clear":
        _turns["now"] += 1
    for role in ("alerts", "dashboard"):            # whichever of them plays
        emit("audio_control", {"do": what}, to=role)
    return ok()
