"""Small routes that belong to no bigger feature: chat log, app information, logs."""
import os
import threading
import time
import webbrowser

from flask import Response, request

from . import paths, translate
from .core import VERSION, ChatMessage, LiveEvent, app, as_int, body, cfg_get, cfg_update, db, emit, fail, iso, ok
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


@app.route("/api/chat")
def api_chat():
    page = as_int(request.args.get("page"), 1, 1)
    limit = as_int(request.args.get("limit"), 50, 1, 200)
    search = (request.args.get("search") or "").strip()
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
    rows = query.order_by(ChatMessage.id.desc()).offset((page - 1) * limit).limit(limit).all()
    return ok(total=total, page=page, limit=limit, messages=[{
        "id": m.id, "username": m.username, "nickname": m.nickname or m.username,
        "avatar_url": avatar_for(m.username, m.avatar_url), "message": m.message,
        "translated": m.translated or "", "language": m.language or "", "language_name": translate.name_of(m.language) if m.language else "",
        "is_command": bool(m.is_command), "created_at": iso(m.created_at),
    } for m in rows])


@app.route("/api/chat/clear", methods=["POST"])
def api_chat_clear():
    ChatMessage.query.delete()
    db.session.commit()
    cfg_update("live_view", {"chat": 0})             # SQLite counts from one again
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
    os._exit(0)


@app.route("/api/app/quit", methods=["POST"])
def api_app_quit():
    """Close TikNova. Needed where it runs without a window of its own."""
    threading.Timer(0.4, _quit_now).start()        # after this answer has gone out
    return ok()


@app.route("/license")
def page_license():
    """The notice and the full licence text, as shipped with this copy of the app."""
    parts = []
    for name in ("NOTICE.md", "LICENSE"):
        try:
            with open(paths.resource(name), encoding="utf-8") as handle:
                parts.append(handle.read())
        except OSError:
            parts.append(f"{name} is missing from this copy. See https://github.com/Crypto90/TikNova")
    return Response(("\n\n" + "=" * 78 + "\n\n").join(parts), mimetype="text/plain")


@app.route("/api/app")
def api_app():
    return ok(version=VERSION, data_dir=paths.DATA_DIR, started_at=STARTED_AT)
