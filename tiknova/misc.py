"""Small routes that belong to no bigger feature: chat log, translator, logs."""
import os
import threading
import time
import webbrowser

from flask import Response, request

from . import paths
from .core import VERSION, ChatMessage, app, as_int, body, db, fail, iso, ok
from .state import avatar_for

STARTED_AT = time.time()

_MYMEMORY_CODES = {
    "en": "en-GB", "de": "de-DE", "fr": "fr-FR", "es": "es-ES", "it": "it-IT", "ja": "ja-JP", "ru": "ru-RU",
    "ko": "ko-KR", "zh-cn": "zh-CN", "zh-tw": "zh-TW", "pt": "pt-PT", "nl": "nl-NL", "pl": "pl-PL", "tr": "tr-TR",
}


@app.route("/api/chat")
def api_chat():
    page = as_int(request.args.get("page"), 1, 1)
    limit = as_int(request.args.get("limit"), 50, 1, 200)
    search = (request.args.get("search") or "").strip()
    query = ChatMessage.query
    if request.args.get("commands_only", "false").lower() == "true":
        query = query.filter_by(is_command=True)
    if search:
        like = f"%{search}%"
        query = query.filter(db.or_(ChatMessage.username.ilike(like), ChatMessage.nickname.ilike(like), ChatMessage.message.ilike(like)))
    total = query.count()
    rows = query.order_by(ChatMessage.id.desc()).offset((page - 1) * limit).limit(limit).all()
    return ok(total=total, page=page, limit=limit, messages=[{
        "id": m.id, "username": m.username, "nickname": m.nickname or m.username,
        "avatar_url": avatar_for(m.username, m.avatar_url), "message": m.message,
        "is_command": bool(m.is_command), "created_at": iso(m.created_at),
    } for m in rows])


@app.route("/api/chat/clear", methods=["POST"])
def api_chat_clear():
    ChatMessage.query.delete()
    db.session.commit()
    return ok()


@app.route("/api/translate", methods=["POST"])
def api_translate():
    data = body()
    text = (data.get("text") or "").strip()
    source = (data.get("source") or "auto").lower()
    target = (data.get("target") or "en").lower()
    if not text:
        return fail("Type something to translate.")
    from deep_translator import GoogleTranslator, MyMemoryTranslator
    try:
        return ok(translated=GoogleTranslator(source=source, target=target).translate(text[:4500]))
    except Exception as first:  # noqa: BLE001 - try the second service
        try:
            translated = MyMemoryTranslator(source=_MYMEMORY_CODES.get(source, "en-GB"),
                                            target=_MYMEMORY_CODES.get(target, target)).translate(text[:500])
            return ok(translated=translated)
        except Exception as second:  # noqa: BLE001
            return fail(f"No translation service answered ({first.__class__.__name__}, {second.__class__.__name__}).", 502)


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
