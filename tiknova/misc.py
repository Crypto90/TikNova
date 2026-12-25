"""Small routes that belong to no bigger feature: chat log, app information, logs."""
import os
import platform
import threading
import time
import webbrowser
from importlib import metadata
from urllib.parse import urlencode

from flask import Response, request

from . import logbook, moderation, paths, translate
from .core import VERSION, ChatMessage, LiveEvent, Viewer, app, as_int, body, cfg_get, cfg_update, db, emit, fail, iso, ok
from .state import avatar_for

STARTED_AT = time.time()


# ── The Live page starts empty after "Clear" ────────────────────────────────
# Only the view: the chat log and the history keep everything. What was there is remembered by number, so it stays away
# after a reload and in every open window.

def live_view() -> dict:
    return cfg_get("live_view", {"chat": 0, "activity": 0})


@app.route("/api/live/clear", methods=["POST"])
def api_live_clear():
    what = body().get("what")
    if what not in ("chat", "activity"):
        return fail("Unknown list.")
    model = ChatMessage if what == "chat" else LiveEvent
    cfg_update("live_view", {what: db.session.query(db.func.max(model.id)).scalar() or 0})
    emit("live_cleared", {"what": what}, to="dashboard")
    return ok()


def pictures_of(usernames) -> dict[str, str]:
    """The newest picture link of these viewers. The logs do not repeat it in every row; rows of older versions still hold their own."""
    names = {name for name in usernames if name}
    return dict(db.session.query(Viewer.username, Viewer.avatar_url).filter(Viewer.username.in_(names), Viewer.avatar_url.isnot(None)).all())


@app.route("/api/chat")
def api_chat():
    page = as_int(request.args.get("page"), 1, 1)
    limit = as_int(request.args.get("limit"), 50, 1, 200)
    search = (request.args.get("search") or "").strip()
    before = as_int(request.args.get("before"), 0, 0)
    query = ChatMessage.query
    if request.args.get("live"):
        query = query.filter(ChatMessage.id > live_view()["chat"])
    if request.args.get("commands_only", "false").lower() == "true":
        query = query.filter_by(is_command=True)
    if search:
        like = f"%{search}%"
        query = query.filter(db.or_(ChatMessage.username.ilike(like), ChatMessage.nickname.ilike(like), ChatMessage.message.ilike(like),
                                    ChatMessage.translated.ilike(like)))
    total = query.count()
    if before:                                       # the ones before a message that is on the page: new chat meanwhile moves nothing
        query, page = query.filter(ChatMessage.id < before), 1
    rows = query.order_by(ChatMessage.id.desc()).offset((page - 1) * limit).limit(limit).all()
    pictures = pictures_of(row.username for row in rows)
    more = bool(rows) and query.filter(ChatMessage.id < rows[-1].id).first() is not None
    return ok(total=total, page=page, limit=limit, more=more, messages=[{
        "id": m.id, "username": m.username, "nickname": m.nickname or m.username,
        "avatar_url": avatar_for(m.username, pictures.get(m.username) or m.avatar_url), "message": m.message,
        "translated": m.translated or "", "language": m.language or "", "language_name": translate.name_of(m.language) if m.language else "",
        "is_command": bool(m.is_command), "created_at": iso(m.created_at),
    } for m in rows])


@app.route("/api/chat/clear", methods=["POST"])
def api_chat_clear():
    ChatMessage.query.delete()
    db.session.commit()
    cfg_update("live_view", {"chat": 0})             # SQLite counts from one again
    moderation.forget()
    logbook.shrink_soon()
    return ok()


@app.route("/api/logs")
def api_logs():
    try:
        with open(paths.LOG_FILE, "r", encoding="utf-8", errors="replace") as handle:
            lines = handle.readlines()[-300:]
        return ok(logs=lines, file=paths.LOG_FILE)
    except OSError as error:
        return fail(f"The log file could not be read: {error}")


@app.route("/api/open_url", methods=["POST"])
def api_open_url():
    url = str(body().get("url") or "")
    if not url.startswith(("http://", "https://")):
        return fail("Only web links can be opened.")
    webbrowser.open_new_tab(url)
    return ok()


def _quit_now() -> None:
    from . import pads, play, server, state, tiktok, updater   # late: server.py loads this module
    tiktok.shut_down()                             # first, because what was heard is still counted
    play.remember_all()
    state.finish()
    server.save_everything()
    pads.stop()                                    # its process uses the files of this copy
    updater.let_it_finish()
    os._exit(0)


@app.route("/api/app/quit", methods=["POST"])
def api_app_quit():
    """Close TikNova. Needed where it runs without a window of its own."""
    threading.Timer(0.4, _quit_now).start()        # after this answer has gone out
    return ok()


@app.route("/license")
def page_license():
    """The notice, the licence and the long licence texts of components, as shipped with this copy of the app."""
    parts = []
    for name in ("NOTICE.md", "LICENSE", "licences/LGPL-3.0.txt", "licences/GPL-3.0.txt", "licences/AGPL-3.0.txt"):
        try:
            with open(paths.resource(name), encoding="utf-8") as handle:
                parts.append(handle.read())
        except OSError:
            parts.append(f"{name} is missing from this copy. See https://github.com/Crypto90/TikNova")
    return Response(("\n\n" + "=" * 78 + "\n\n").join(parts), mimetype="text/plain")


SYSTEM = platform.platform()
REPORTS = "https://github.com/Crypto90/TikNova/issues/new"


def about_this_copy() -> str:
    """What somebody who is asked for help needs to know first: the version, the system and the libraries that TikTok and YouTube
    make outdated. Written into the log at every start."""
    parts = [f"TikNova {VERSION}" + ("" if paths.IS_FROZEN else " from source"), SYSTEM, "Python " + platform.python_version()]
    for name in ("TikTokLive", "yt-dlp", "edge-tts", "pywebview"):
        try:
            parts.append(f"{name} {metadata.version(name)}")
        except metadata.PackageNotFoundError:
            pass
    return ", ".join(parts)


@app.route("/api/app/report", methods=["POST"])
def api_app_report():
    """Open a new report on GitHub that already says what has to be known first. The log does not go along: names of viewers are in it."""
    form = f"What happened?\n\n\nWhat did you expect instead?\n\n\n---\n{about_this_copy()}"
    webbrowser.open_new_tab(REPORTS + "?" + urlencode({"body": form}))
    return ok()


@app.route("/api/app")
def api_app():
    return ok(version=VERSION, system=SYSTEM, data_dir=paths.DATA_DIR, started_at=STARTED_AT)
