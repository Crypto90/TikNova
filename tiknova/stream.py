"""Routes of the stream key generator."""
import json
import threading
import time

from flask import request

from .core import StreamConfig, app, body, db, fail, ok
from .stream_manager import stream_mgr

_lock = threading.Lock()
KEPT_FOR = 7 * 86400       # seconds after its start a stream is still there after a restart: a subathon lasts for days


def _load() -> dict:
    return {row.key: row.value for row in StreamConfig.query.all()}


def _save(values: dict) -> None:
    with _lock:                                       # two at once would both add the same new row
        for key, value in values.items():
            row = StreamConfig.query.filter_by(key=key).first()
            if row:
                row.value = value
            else:
                db.session.add(StreamConfig(key=key, value=value))
        db.session.commit()


def _keep_stream() -> None:
    """Remember the running stream (it is a secret like the token and stays out of every backup), so it can still be ended
    after a restart, and its key is there if OBS has to be set up again."""
    stream = stream_mgr.running_stream()
    _save({"live_stream": json.dumps(stream) if stream else ""})


def _find_stream() -> None:
    """After a restart: the stream an earlier run started and nobody ended."""
    if stream_mgr.stream_id:
        return
    try:
        stream = json.loads(_load().get("live_stream") or "{}")
        if stream.get("id") and time.time() - stream["since"] < KEPT_FOR:
            stream_mgr.go_on_with(stream)
    except (ValueError, KeyError, TypeError, AttributeError):
        pass


@app.route("/api/stream/token/local", methods=["POST"])      # not GET: a link on any website could open that
def api_stream_token_local():
    token = stream_mgr.get_local_token()
    if not token:
        return fail("No Streamlabs Desktop login was found on this computer.", 200)
    _save({"last_token": token})
    return ok(token=token)


@app.route("/api/stream/token/web", methods=["POST"])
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
    """With the saved login: a token in the address would be written down wherever addresses are."""
    return ok(categories=stream_mgr.search_categories(_load().get("last_token") or "", request.args.get("q", "")))


@app.route("/api/stream/generate", methods=["POST"])
def api_stream_generate():
    data = body()
    token = str(data.get("token") or "").strip()
    if not token:
        return fail("A Streamlabs token is needed.")
    result = stream_mgr.generate(token, str(data.get("title") or "Live from TikNova")[:200],
                                 str(data.get("category") or ""), "1" if data.get("mature_content") else "0")
    if not result.get("success"):
        return fail(f"TikTok did not start the stream: {result['error']}", 200)
    _keep_stream()
    return ok(url=result["url"], key=result["key"], since=stream_mgr.since)


@app.route("/api/stream/end", methods=["POST"])
def api_stream_end():
    """End the running stream. With {forget} it is only taken off the page, when TikTok refuses to end it."""
    _find_stream()
    if body().get("forget"):
        stream_mgr.forget()
    else:
        result, login = stream_mgr.stop(), _load().get("last_token")
        if not result["success"] and login and login != stream_mgr.token:      # signed in again meanwhile: the old login counts no more
            result = stream_mgr.stop(login)
        if not result["success"]:
            return fail(result["error"], 200)
    _keep_stream()
    return ok()


@app.route("/api/stream/status")
def api_stream_status():
    _find_stream()
    return ok(running=stream_mgr.running, url=stream_mgr.rtmp_url, key=stream_mgr.stream_key, since=stream_mgr.since)
