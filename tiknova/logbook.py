"""How long the chat and the events of the streams are kept, and giving the disk its space back.

Both logs grow with every stream and are kept until the streamer says otherwise: by clearing them, or by a limit in days
(Settings). SQLite keeps the space of deleted rows inside its file and fills it with new ones; giving it back means writing the
whole file again, and nobody can store anything meanwhile. So that happens only after the streamer cleared something or chose a
limit, and never during a live."""
import os
import threading
import time
from datetime import timedelta

from flask import request
from sqlalchemy import text

from . import paths
from .core import ChatMessage, LiveEvent, app, as_int, body, cfg_get, cfg_update, db, fail, logger, now, ok

DEFAULTS = {"days": 0}                     # 0: for good
CHOICES = (0, 30, 90, 365)
BATCH = 1000                               # rows deleted in one go: whoever stores something waits for one of these at most
CHECK_EVERY = 600                          # seconds
_cleared = threading.Event()


def _live() -> bool:
    from . import engine, tiktok
    return engine._connected.is_set() or tiktok.status()["state"] in ("connected", "paused")      # also in a short gap of the connection


def prune() -> int:
    """Delete what is older than the streamer wants to keep. Returns how many rows went. Needs an app context."""
    days, gone = as_int(cfg_get("logbook", DEFAULTS)["days"], 0, 0), 0
    if not days:
        return 0
    for model in (ChatMessage, LiveEvent):
        # The newest row stays: in an empty table SQLite counts from one again, and the Live page remembers by number what it has cleared.
        newest = db.session.query(db.func.max(model.id)).scalar() or 0
        old = db.session.query(model.id).filter(model.created_at < now() - timedelta(days=days), model.id < newest).order_by(model.id).limit(BATCH)
        while ids := [row.id for row in old]:
            model.query.filter(model.id.in_(ids)).delete(synchronize_session=False)
            db.session.commit()
            gone += len(ids)
            time.sleep(0.02)                       # SQLite does not queue who wants to write: without a gap an event of a live could wait until it is given up
    if gone:
        logger.info("%s chat messages and events older than %s days were deleted", gone, days)
    return gone


def shrink_soon() -> None:
    """The streamer cleared a log or wants less of it: give the space back as soon as no stream is running."""
    _cleared.set()


def shrink() -> bool:
    """Write the database without its empty space, if something was cleared and no stream is running. Needs an app context."""
    if not _cleared.is_set() or _live():
        return False
    _cleared.clear()                               # before, so that a log cleared meanwhile is not forgotten
    db.session.remove()
    try:
        with db.engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
            connection.execute(text("VACUUM"))
            connection.execute(text("PRAGMA wal_checkpoint(TRUNCATE)"))
    except Exception:
        _cleared.set()
        raise
    return True


def _watch() -> None:
    while True:
        try:
            with app.app_context():
                prune()
                shrink()
        except Exception as error:  # noqa: BLE001 - somebody else is storing something, or the disk is full
            logger.warning("The logs could not be tidied up: %s", error)
            time.sleep(CHECK_EVERY)                # not again and again: writing the whole file is work
        if _cleared.wait(CHECK_EVERY):
            time.sleep(60 if _live() else 5)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-logbook", daemon=True).start()


@app.route("/api/logbook", methods=["GET", "POST"])
def api_logbook():
    if request.method == "POST":
        days = as_int(body().get("days"), -1)
        if days not in CHOICES:
            return fail("Choose one of the offered times.")
        cfg_update("logbook", {"days": days}, DEFAULTS)
        if days:
            shrink_soon()                          # the streamer asked for a smaller log, so do not wait for the next look
    size = sum(os.path.getsize(path) for path in (paths.DB_FILE, paths.DB_FILE + "-wal") if os.path.exists(path))
    return ok(days=cfg_get("logbook", DEFAULTS)["days"], choices=CHOICES, megabytes=round(size / 1e6, 1))
