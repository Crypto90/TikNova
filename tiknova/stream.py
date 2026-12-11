"""Routes of the stream key generator."""
from flask import request

from .core import StreamConfig, app, body, db, fail, ok
from .stream_manager import stream_mgr


def _load() -> dict:
    return {row.key: row.value for row in StreamConfig.query.all()}


def _save(values: dict) -> None:
    for key, value in values.items():
        row = StreamConfig.query.filter_by(key=key).first()
        if row:
            row.value = value
        else:
            db.session.add(StreamConfig(key=key, value=value))
    db.session.commit()


@app.route("/api/stream/token/local")
def api_stream_token_local():
    token = stream_mgr.get_local_token()
    if not token:
        return fail("No Streamlabs Desktop login was found on this computer.", 200)
    _save({"last_token": token})
    return ok(token=token)


@app.route("/api/stream/token/web")
def api_stream_token_web():
    token = stream_mgr.get_web_token()
    if not token:
        return fail("The Streamlabs login was cancelled or timed out.", 200)
    _save({"last_token": token})
    return ok(token=token)


@app.route("/api/stream/token/saved", methods=["GET", "POST"])
def api_stream_token_saved():
    if request.method == "POST":
        _save({"last_token": str(body().get("token") or "").strip()})
        return ok()
    return ok(token=_load().get("last_token", ""))


@app.route("/api/stream/settings", methods=["GET", "POST"])
def api_stream_settings():
    if request.method == "POST":
        data = body()
        updates = {}
        if "title" in data:
            updates["last_title"] = str(data["title"])[:200]
        if "category" in data:
            updates["last_category"] = str(data["category"])[:200]
        if "category_id" in data:
            updates["last_category_id"] = str(data["category_id"])[:100]
        if "mature" in data:
            updates["last_mature"] = "true" if data["mature"] else "false"
        if updates:
            _save(updates)
        return ok()
    stored = _load()
    return ok(title=stored.get("last_title", "My Awesome TikTok Stream!"), category=stored.get("last_category", ""),
              category_id=stored.get("last_category_id", ""), mature=stored.get("last_mature", "false") == "true")


@app.route("/api/stream/info", methods=["POST"])
def api_stream_info():
    token = str(body().get("token") or "").strip()
    if not token:
        return fail("A Streamlabs token is needed.")
    info = stream_mgr.get_account_info(token)
    if not isinstance(info, dict) or info.get("error") or not info.get("user"):
        return fail("Streamlabs did not accept this token. Load it again.", 200)
    status = (info.get("application_status") or {}).get("status", "Unknown")
    return ok(username=(info.get("user") or {}).get("username", "Unknown"), status=status, can_be_live=bool(info.get("can_be_live")))


@app.route("/api/stream/category/search")
def api_stream_category_search():
    return ok(categories=stream_mgr.search_categories(request.args.get("token", ""), request.args.get("q", "")))


@app.route("/api/stream/generate", methods=["POST"])
def api_stream_generate():
    data = body()
    token = str(data.get("token") or "").strip()
    if not token:
        return fail("A Streamlabs token is needed.")
    result = stream_mgr.generate(token, str(data.get("title") or "Live from TikNova")[:200],
                                 str(data.get("category") or ""), "1" if data.get("mature_content") else "0")
    if not result.get("success"):
        return fail(f"TikTok did not start the stream: {str(result.get('error', 'unknown error'))[:300]}", 200)
    return ok(url=result["url"], key=result["key"])


@app.route("/api/stream/end", methods=["POST"])
def api_stream_end():
    result = stream_mgr.stop()
    if not result.get("success"):
        return fail(result.get("error") or "The stream could not be ended.", 200)
    return ok()


@app.route("/api/stream/status")
def api_stream_status():
    return ok(running=stream_mgr.running, url=stream_mgr.rtmp_url, key=stream_mgr.stream_key)
