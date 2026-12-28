"""What TikNova remembers about the stream it listens to.

A connection to TikTok comes and goes: it drops, the streamer connects again,
TikNova restarts or updates itself in the middle of a live. This module knows
which stream it was, which messages were already counted, which gift combos
are still open and how far the numbers had come, and writes that down, so all
of it goes on where it was.
"""
import json
import os
import threading
import time
from collections import deque

from . import paths
from .core import logger
from .state import Session, session

FILE = os.path.join(paths.DATA_DIR, "stream.json")
SAVE_SECONDS = 30
COMBO_SECONDS = 5            # after a combo was counted it is written down this soon
MESSAGES = 4000              # numbers of the latest messages of each group below; TikTok repeats a handful after a new connection
APART = ("FollowEvent", "SubNotifyEvent", "CommentEvent", "GiftEvent")      # each of these has a list of its own, all others share one: a large LIVE brings thousands of likes and joins a minute, and they must not push a gift out of it
ROOMS = 20

_lock = threading.RLock()
_file_lock = threading.Lock()
_room = ""                                  # the number of the stream; TikTok gives every live a new one
_rooms: deque[str] = deque(maxlen=ROOMS)    # the latest streams, so none is announced twice
_known: dict[str, dict[str, None]] = {kind: {} for kind in ("", *APART)}      # "GiftEvent 73…" in the order they came, the oldest first
_kept: dict | None = None                   # the numbers of the stream before a restart, until it is clear that it goes on
_changed = False
_saved_at = 0.0


class Combos:
    """TikTok sends a message for every step of a gift combo and marks the last one, which is when the gift counts. If that last
    message never comes, because the connection drops or the live ends, what was seen until then counts."""
    WAIT = 10.0              # seconds without a new step
    KEEP = 900.0             # how long a counted combo is remembered, so a late last message only adds what is new

    def __init__(self):
        self.open: dict[str, dict] = {}

    def step(self, key: str, grouped: bool, count: int, running: bool, event: dict) -> list[dict]:
        """One message of a combo. ``event`` is the gift as the app understands it; returned are the gifts to count now, each with
        its amount. ``grouped`` says that the key belongs to this one combo; without it a smaller number begins the next."""
        with _lock:
            entry, booked = self.open.get(key), []
            if entry and not grouped and (entry["over"] or count < entry["count"]):
                booked, entry = self._book(entry), None
            if entry is None:
                entry = self.open[key] = {"count": 0, "booked": 0, "over": False}
            entry.update(event=event, count=max(entry["count"], count), over=entry["over"] or not running, at=time.time())
            return booked + (self._book(entry) if entry["over"] else [])

    @staticmethod
    def _book(entry: dict) -> list[dict]:
        global _saved_at
        more = entry["count"] - entry["booked"]
        entry["booked"] = entry["count"]
        if more > 0:                    # soon, or a power cut in between would count these again
            _saved_at = min(_saved_at, time.time() - SAVE_SECONDS + COMBO_SECONDS)
        return [dict(entry["event"], count=more)] if more > 0 else []

    def late(self, everything: bool = False) -> list[dict]:
        """The combos whose last message did not come."""
        now, booked = time.time(), []
        with _lock:
            for key, entry in list(self.open.items()):
                if now - entry["at"] >= self.KEEP:              # counted long ago, or left open by a TikNova that broke off yesterday
                    del self.open[key]
                elif everything or now - entry["at"] >= self.WAIT:
                    booked += self._book(entry)
        return booked


combos = Combos()


def late_combos(everything: bool = False) -> list[dict]:
    """The gifts of combos whose last message did not come. After a restart they wait until it is clear which stream this is,
    or the numbers that are read back then would be without them."""
    with _lock:
        return [] if _kept else combos.late(everything)


def seen(message: str) -> bool:
    """Whether this message, its kind and its number, was here before. Remembers it."""
    global _changed
    with _lock:
        kind = message.partition(" ")[0]
        latest = _known[kind if kind in APART else ""]
        if message in latest:
            return True
        latest[message] = None
        while len(latest) > MESSAGES:
            del latest[next(iter(latest))]
        _changed = True
        return False


def enter(room: str) -> tuple[bool, bool]:
    """TikNova is connected to this stream. Returns whether it is another one than before, so that everything starts from zero, and
    whether TikNova is in it for the first time."""
    global _room, _kept, _changed
    room = str(room)
    with _lock:
        other, first = room != _room, room not in _rooms
        kept, _kept = _kept, None
        _room, _changed = room, True
        if first:
            _rooms.append(room)
    if other:
        session.reset()
    elif kept:
        try:
            session.restore(kept)
        except (TypeError, ValueError, AttributeError):
            logger.exception("The numbers of this stream could not be read back")
            session.reset()
    save()
    return other, first


def touch() -> None:
    """Something was counted."""
    global _changed
    _changed = True


def load() -> None:
    """At the start of TikNova: read what the last run knew."""
    global _room, _kept, _changed
    try:
        with open(FILE, encoding="utf-8") as handle:
            data = json.load(handle)
        with _lock:
            _room = str(data["room"])
            _rooms.extend(str(room) for room in data["rooms"])
            for message in data["messages"]:
                seen(str(message))
            combos.open.update(data["combos"])
            _kept, _changed = data["session"], False
    except FileNotFoundError:
        pass
    except (OSError, ValueError, KeyError, TypeError) as error:
        logger.warning("What was known about the last stream could not be read: %s", error)


def save(due: bool = False) -> bool:
    """Write it down. With ``due`` only if the last time is long enough ago and something changed."""
    global _changed, _saved_at
    with _lock:
        if not _room or (due and (not _changed or time.time() - _saved_at < SAVE_SECONDS)):
            return False
        _changed, _saved_at = False, time.time()
        # Gifts come last: an older version reads all of it as one list and keeps the end.
        data = {"room": _room, "rooms": list(_rooms), "messages": [message for latest in _known.values() for message in latest], "session": _kept or session.saved(),
                "combos": {key: dict(entry) for key, entry in combos.open.items()}}
    try:
        with _file_lock:
            with open(FILE + ".part", "w", encoding="utf-8") as handle:
                handle.write(json.dumps(data))           # in one piece: json.dump() writes bit by bit and takes ten times as long
            os.replace(FILE + ".part", FILE)
        return True
    except OSError as error:
        logger.warning("The numbers of this stream could not be saved: %s", error)
        return False


def waits() -> bool:
    """Whether the numbers from before a restart are still to be read back."""
    with _lock:
        return bool(_kept)


def let_go() -> None:
    """The numbers from before a restart are not wanted back: the streamer has set the counters to zero or forgotten all viewers."""
    global _kept, _changed
    with _lock:
        _kept, _changed = None, True


def leave_out(usernames: set[str]) -> None:
    """The streamer has forgotten these viewers: they do not come back with the numbers from before a restart."""
    global _kept, _changed
    with _lock:
        if _kept:
            before = Session()
            before.restore(_kept)
            before.forget(usernames)
            _kept, _changed = before.saved(), True


def forget() -> None:
    """As if TikNova had never been in a stream (for tests)."""
    global _room, _kept, _changed, _saved_at
    with _lock:
        _room, _kept, _changed, _saved_at = "", None, False, 0.0
        _rooms.clear(); combos.open.clear()
        for latest in _known.values():
            latest.clear()
    if os.path.exists(FILE):
        os.unlink(FILE)
