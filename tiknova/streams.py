"""The streams so far: when each one was, what came of it and who did the most, to look back at and for a thank-you post.

The numbers of the running stream live in the session (state.py) and are gone with the next one, so they are written down
here every half a minute and when the stream ends. After a crash at most those seconds are missing. A test event in between
streams is none of this: only what TikNova counts while TikTok is connected is a stream.
"""
import json
import threading
import time

from . import moderation
from .core import StreamLog, app, as_int, body, db, fail, logger, ok
from .state import session

EVERY = 30                          # seconds
SHOWN = 200                         # how many the list goes back
BEST = {"gifters": ("user_diamonds", 10), "likers": ("user_likes", 3), "writers": ("user_messages", 3)}
COUNTED = ("likes", "messages", "gifts", "diamonds", "followers", "shares", "subscribers")

_lock = threading.Lock()
# open: there is a stream, and its end is not written down yet; fresh: it has just begun, and the session still has the numbers of the one before
_live = {"on": False, "open": False, "noted": 0.0, "fresh": False}


def set_live(value: bool) -> bool:
    """TikTok is connected, or not any more. Returns whether a stream has just ended and still has to be written down."""
    if value and not _live["on"]:
        _live.update(open=True, noted=time.time(), fresh=True)      # the numbers of the stream before may still stand there for a moment
    _live["on"] = value
    return _live["open"] and not value


def _best(source: str, count: int) -> list[dict]:
    from . import economy                            # it imports this module
    left_out = economy.made_up()
    with session.lock:
        people = sorted(getattr(session, source).items(), key=lambda item: item[1], reverse=True)[:count + 200]
        names = {username: (session.profiles.get(username) or {}).get("nickname") or username for username, _value in people}
    return [{"username": username, "nickname": names[username], "value": value} for username, value in people
            if value and username not in left_out and not moderation.is_ignored(username)][:count]


def note(due: bool = False) -> None:
    """Write down how the stream stands. With ``due`` only every half a minute. Needs an app context."""
    if not _live["open"] or (due and time.time() - _live["noted"] < EVERY):
        return
    with _lock:
        _live["noted"] = time.time()
        with session.lock:
            began, peak = int(session.began), session.peak_viewers
            numbers = {key: getattr(session, key) for key in COUNTED}
        if not peak and not any(numbers.values()):
            return                                   # nothing happened yet
        data = {**numbers, **{name: _best(*how) for name, how in BEST.items()}}
        row = StreamLog.query.filter_by(began=began).first()
        if row is None:
            row = StreamLog(began=began)
            db.session.add(row)
        row.ended, row.peak_viewers, row.data_json = max(began, int(time.time())), peak, json.dumps(data)
        db.session.commit()


def entered() -> None:
    """TikNova is about to begin with the numbers of a room. If one stream followed another without a visible end, the first one is
    written down now. Needs an app context."""
    if _live["open"] and not _live["fresh"]:
        note()
    _live["fresh"] = False


def finish() -> None:
    """The stream is over, and everything that was heard of it is counted (tiktok._event_worker). Needs an app context."""
    note()
    _live["open"] = _live["on"]                      # it may be back already


def forget(usernames: set[str] | None = None) -> None:
    """Take viewers out of the lists of the best, or everybody. The numbers of the streams stay. Needs an app context."""
    for row in StreamLog.query.all():
        data = _data(row)
        kept = {name: [one for one in data.get(name) or [] if usernames is not None and one["username"] not in usernames] for name in BEST}
        if any(len(kept[name]) != len(data.get(name) or []) for name in BEST):
            row.data_json = json.dumps({**data, **kept})
    db.session.commit()


def _data(row: StreamLog) -> dict:
    try:
        return json.loads(row.data_json or "{}")
    except ValueError:
        logger.warning("The summary of a stream could not be read (%s)", row.id)
        return {}


@app.route("/api/streams")
def api_streams():
    """The latest streams, the newest first. The one that is running now is in it as well."""
    note()
    rows = StreamLog.query.order_by(StreamLog.began.desc()).limit(SHOWN).all()
    running = int(session.began) if _live["on"] else 0
    return ok(streams=[{**dict.fromkeys(COUNTED, 0), **{name: [] for name in BEST}, **_data(row), "id": row.id, "began": row.began, "ended": row.ended,
                        "peak_viewers": row.peak_viewers or 0, "running": row.began == running} for row in rows])


@app.route("/api/streams/delete", methods=["POST"])
def api_streams_delete():
    row = db.session.get(StreamLog, as_int(body().get("id"), 0, 0))
    if not row:
        return fail("This stream is not in the list any more.", 404)
    db.session.delete(row)
    db.session.commit()
    return ok()
