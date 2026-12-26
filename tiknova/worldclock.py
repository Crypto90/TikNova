"""World clock: what time it is for the audiences a streamer wants to reach, and when to go live for them.

The page works out the times itself, because a browser knows every time zone and the summer time of every country
(static/js/worldclock.js). The server keeps what was chosen, and it remembers how many people watched in each hour of the
streamer's own real streams, so the advice gets better with time. TikTok does not say from which country viewers come.
"""
import re
import threading
import time
from datetime import datetime, timedelta, timezone

from .core import ChatMessage, app, body, cfg_get, cfg_update, db, emit, fail, logger, now, ok
from .state import session

DEFAULTS = {
    "places": [],          # [{"zone": "Europe/Berlin", "country": "DE", "main": True}]; main counts double
    "on_live": True,       # the clocks stand on the Live page as well
}
MOST_PLACES = 12
KEPT_DAYS = 365            # older streams say little about the audience of today
WARM_UP = 600              # seconds after the beginning of a stream that do not count: the room is still filling up
_ZONE = re.compile(r"[A-Za-z_]+(?:/[A-Za-z0-9_+\-]+){1,2}")
_COUNTRY = re.compile(r"[A-Z]{2}")


class ViewerHour(db.Model):
    """How many people watched in one hour in which the streamer was live."""
    id = db.Column(db.Integer, primary_key=True)
    hour = db.Column(db.DateTime, nullable=False, index=True)      # its beginning, UTC
    total = db.Column(db.Integer, default=0)                       # sum of the counts TikTok sent …
    counts = db.Column(db.Integer, default=0)                      # … and how many there were
    peak = db.Column(db.Integer, default=0)


_lock = threading.Lock()
_open = {"hour": None, "total": 0, "counts": 0, "peak": 0, "saved": 0.0}
SAVE_EVERY = 60


def forget() -> None:
    """Back to the start (used by the tests)."""
    with _lock:
        _open.update(hour=None, total=0, counts=0, peak=0, saved=0.0)


def _save() -> None:
    """Add what was collected to the hour it belongs to. Needs an app context and the lock."""
    if not _open["counts"]:
        return
    row = ViewerHour.query.filter_by(hour=_open["hour"]).first()
    if row is None:
        row = ViewerHour(hour=_open["hour"], total=0, counts=0, peak=0)
        db.session.add(row)
        ViewerHour.query.filter(ViewerHour.hour < now() - timedelta(days=KEPT_DAYS)).delete()
    row.total += _open["total"]
    row.counts += _open["counts"]
    row.peak = max(row.peak, _open["peak"])
    db.session.commit()
    _open.update(total=0, counts=0, peak=0, saved=time.time())


def note(viewers: int, simulated: bool = False) -> None:
    """TikTok said how many are watching. Made-up events from the test buttons do not count. Needs an app context."""
    if simulated or viewers <= 0 or time.time() - session.began < WARM_UP:
        return
    hour = now().replace(minute=0, second=0, microsecond=0)
    try:
        with _lock:
            if _open["hour"] != hour:
                _save()
                _open.update(hour=hour, saved=time.time())
            _open["total"] += viewers
            _open["counts"] += 1
            _open["peak"] = max(_open["peak"], viewers)
            if time.time() - _open["saved"] >= SAVE_EVERY:
                _save()
    except Exception:  # noqa: BLE001 - a statistic must never stand in the way of an event
        db.session.rollback()
        logger.exception("The viewers of this hour could not be stored")


def hours() -> list[dict]:
    """The streamer's own hours: when, how many watched on average, the most at once, and how much of the hour the stream ran. Five
    minutes before eight are no hour, so what is less than a third is left out."""
    rows = ViewerHour.query.filter(ViewerHour.counts > 0).order_by(ViewerHour.hour.asc()).all()
    full = sorted(row.counts for row in rows)[len(rows) * 3 // 4] if rows else 1      # TikTok sends a count every few seconds; three of four hours have at most so many
    return [{"at": int(row.hour.replace(tzinfo=timezone.utc).timestamp()), "viewers": round(row.total / row.counts, 1), "peak": row.peak, "share": round(min(1.0, row.counts / full), 2)}
            for row in rows if row.counts * 3 >= full]


def languages() -> list[dict]:
    """In which languages the chat of the last 90 days wrote, by viewers. Known only while chat translation is switched on."""
    since: datetime = now() - timedelta(days=90)
    count = db.func.count(db.distinct(ChatMessage.username))
    rows = (db.session.query(ChatMessage.language, count).filter(ChatMessage.language.isnot(None), ChatMessage.language != "", ChatMessage.created_at >= since)
            .group_by(ChatMessage.language).order_by(count.desc()).limit(6).all())
    return [{"language": language, "viewers": viewers} for language, viewers in rows]


def clean_places(value) -> list[dict]:
    """Only what looks like a country and a time zone, each once. Whether a zone exists is known to the browser that offers it."""
    places, seen = [], set()
    for item in value if isinstance(value, list) else []:
        zone, country = (str(item.get("zone") or ""), str(item.get("country") or "")) if isinstance(item, dict) else ("", "")
        if _ZONE.fullmatch(zone) and len(zone) < 64 and _COUNTRY.fullmatch(country) and (zone, country) not in seen:
            seen.add((zone, country))
            places.append({"zone": zone, "country": country, "main": bool(item.get("main"))})
    return places[:MOST_PLACES]


def config() -> dict:
    return cfg_get("worldclock", DEFAULTS)


@app.route("/api/worldclock")
def api_worldclock():
    with _lock:
        _save()
    return ok(config=config(), hours=hours(), languages=languages(), most=MOST_PLACES)


def _keep(changes: dict) -> dict:
    updated = cfg_update("worldclock", changes, DEFAULTS)
    emit("worldclock_updated", updated, to="dashboard")
    return updated


@app.route("/api/worldclock/place", methods=["POST"])
def api_worldclock_place():
    """One audience, {zone, country}: added with or without its star ({main}), or with {remove} taken away. So a phone need not send back
    a whole list that may have changed on the computer meanwhile."""
    data = body()
    wanted = clean_places([data])
    if not wanted:
        return fail("That time zone is not known.")
    place = wanted[0]
    with _lock:
        places = config()["places"]
        at = next((index for index, one in enumerate(places) if (one["zone"], one["country"]) == (place["zone"], place["country"])), None)
        if data.get("remove"):
            places = [one for index, one in enumerate(places) if index != at]
        elif at is not None:
            places = [*places[:at], place, *places[at + 1:]]
        elif len(places) >= MOST_PLACES:
            return fail("There is no room for another country. Remove one first.")
        else:
            places = [*places, place]
        return ok(config=_keep({"places": places}))


@app.route("/api/worldclock/config", methods=["POST"])
def api_worldclock_config():
    data, changes = body(), {}
    if "places" in data:
        wanted = clean_places(data["places"])
        if isinstance(data["places"], list) and data["places"] and not wanted:
            return fail("That time zone is not known.")
        changes["places"] = wanted
    if "on_live" in data:
        changes["on_live"] = bool(data["on_live"])
    return ok(config=_keep(changes))


@app.route("/api/worldclock/forget", methods=["POST"])
def api_worldclock_forget():
    """Forget the viewer numbers of past streams, for a streamer whose audience has changed."""
    with _lock:
        _open.update(total=0, counts=0, peak=0)
        ViewerHour.query.delete()
        db.session.commit()
    return ok(hours=[])
