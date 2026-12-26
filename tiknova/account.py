"""Whose stream TikNova listens to: the TikTok name under Settings, connecting and disconnecting, and how it stands with it.
The connection itself is in ``tiktok``."""
from flask import request

from . import tiktok
from .core import VERSION, app, body, cfg_get, cfg_update, db, fail, get_settings, ok, role_counts
from .state import session


def start_background() -> None:
    with app.app_context():
        settings = get_settings()
        username = tiktok.clean_username(settings.tiktok_username)
        if username != (settings.tiktok_username or ""):      # saved by an older version, with capitals or an @
            settings.tiktok_username = username
            db.session.commit()
    tiktok.start_background(username)


@app.route("/api/status")
def api_status():
    current = tiktok.status()
    return ok(
        version=VERSION,
        username=get_settings().tiktok_username or "",
        state=current["state"],
        connected=current["state"] in ("connected", "paused"),
        error=current["error"],
        waiting=tiktok.waiting(),
        stats=session.snapshot(),
        clients=role_counts(),
    )


@app.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    settings = get_settings()
    if request.method == "POST":
        data = body()
        if "theme" in data:
            settings.theme = str(data["theme"])[:50]
        if "sign_api_key" in data:
            cfg_update("tiktok", {"sign_api_key": str(data["sign_api_key"]).strip()[:200]}, tiktok.DEFAULTS)          # an empty one removes it
        if "guest_gifts" in data:
            cfg_update("tiktok", {"guest_gifts": bool(data["guest_gifts"])}, tiktok.DEFAULTS)
        reconnect = False
        if "tiktok_username" in data:
            username = tiktok.clean_username(data["tiktok_username"])
            if any(ch.isspace() for ch in username):
                return fail("A TikTok username has no spaces.")
            reconnect = username != (settings.tiktok_username or "")
            settings.tiktok_username = username
        db.session.commit()
        if reconnect or data.get("reconnect"):
            tiktok.connect(settings.tiktok_username or "")
    config = cfg_get("tiktok", tiktok.DEFAULTS)
    return ok(
        tiktok_username=settings.tiktok_username or "",
        theme=settings.theme or "modern",
        has_sign_api_key=bool(config["sign_api_key"]),
        guest_gifts=bool(config["guest_gifts"]),
    )


@app.route("/api/tiktok/<action>", methods=["POST"])
def api_tiktok_action(action):
    if action == "connect":
        username = get_settings().tiktok_username
        if not username:
            return fail("Enter your TikTok username under Settings first.")
        tiktok.connect(username)
    elif action == "disconnect":
        tiktok.disconnect()
    else:
        return fail("Unknown action.", 404)
    return ok(state=tiktok.status()["state"])
