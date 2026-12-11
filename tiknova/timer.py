"""The subathon timer. The server owns the time; overlays only draw it.

While the timer runs the server stores the moment it ends, so a reload or a
second overlay always shows the same value. Events add time while it runs.
"""
import json
import os
import threading
import time

from . import paths
from .core import app, as_int, body, cfg_get, cfg_set, emit, logger, ok

DEFAULTS = {
    "remaining": 3600.0,     # seconds left while paused
    "running": False,
    "ends_at": 0.0,          # epoch seconds, only meaningful while running
    "default_seconds": 3600,
    "max_seconds": 0,        # 0 = no cap
    "theme": "cyan",
    "add_follow": 30,
    "add_share": 0,
    "add_subscribe": 0,
    "add_coin": 1,
    "add_likes_100": 0,
    "add_message": 0,        # seconds per chat message
    "multiplier": 1,         # boost: time added by viewers is multiplied by this
    "on_end_rule": 0,        # a rule to run when the timer reaches zero
    "hide_done": False,      # hide the overlay once the timer is over
    "gift_times": [],        # [{"gift": "Rose", "seconds": 10}] - overrides the per-coin time for that gift
}
_CONFIG_KEYS = ("default_seconds", "max_seconds", "add_follow", "add_share", "add_subscribe", "add_coin", "add_likes_100", "add_message")
THEMES = ("cyan", "red", "gold", "clean")

_lock = threading.RLock()
_like_bucket = 0
_migrated = False


def _load() -> dict:
    global _migrated
    config = cfg_get("timer", DEFAULTS)
    if not _migrated:
        _migrated = True
        legacy = os.path.join(paths.DATA_DIR, "timer.json")
        if not cfg_get("timer") and os.path.isfile(legacy):
            try:
                with open(legacy, "r", encoding="utf-8") as handle:
                    old = json.load(handle)
                config["remaining"] = float(old.get("seconds_remaining", 3600))
                config["add_follow"] = as_int(old.get("add_per_follow"), 30, 0)
                config["add_coin"] = as_int(old.get("add_per_coin"), 5, 0)
                cfg_set("timer", config)
            except (OSError, ValueError):
                pass
    return config


def _remaining(config: dict) -> float:
    if config["running"]:
        return max(0.0, config["ends_at"] - time.time())
    return max(0.0, float(config["remaining"]))


def state() -> dict:
    with _lock:
        config = _load()
        public = {key: config[key] for key in _CONFIG_KEYS}
        public["gift_times"] = list(config.get("gift_times") or [])
        public.update(multiplier=config["multiplier"], on_end_rule=config["on_end_rule"], hide_done=bool(config["hide_done"]))
        public.update({
            "running": bool(config["running"]),
            "remaining": round(_remaining(config), 2),
            "ends_at": config["ends_at"] if config["running"] else 0,
            "server_time": time.time(),
            "theme": config["theme"],
        })
        return public


def _store(config: dict, added: float = 0.0) -> dict:
    cfg_set("timer", config)
    public = state()
    public["added"] = round(added, 2)
    emit("timer_updated", public)
    return public


def start() -> dict:
    with _lock:
        config = _load()
        if not config["running"]:
            left = _remaining(config) or float(config["default_seconds"])
            config.update(running=True, ends_at=time.time() + left, remaining=left)
        return _store(config)


def pause() -> dict:
    with _lock:
        config = _load()
        if config["running"]:
            config.update(remaining=_remaining(config), running=False, ends_at=0.0)
        return _store(config)


def reset() -> dict:
    with _lock:
        config = _load()
        config.update(remaining=float(config["default_seconds"]), running=False, ends_at=0.0)
        return _store(config)


def add(seconds: float) -> dict:
    """Add (or with a negative value remove) time, running or paused."""
    with _lock:
        config = _load()
        left = max(0.0, _remaining(config) + seconds)
        cap = as_int(config.get("max_seconds"), 0, 0)
        if cap:
            left = min(left, float(cap))
        if config["running"]:
            config["ends_at"] = time.time() + left
        config["remaining"] = left
        return _store(config, added=seconds)


def configure(data: dict) -> dict:
    with _lock:
        config = _load()
        for key in _CONFIG_KEYS:
            if key in data:
                config[key] = as_int(data[key], DEFAULTS[key], 0, 7 * 24 * 3600)
        if data.get("theme") in THEMES:
            config["theme"] = data["theme"]
        if "multiplier" in data:
            config["multiplier"] = as_int(data["multiplier"], 1, 1, 100)
        if "on_end_rule" in data:
            config["on_end_rule"] = as_int(data["on_end_rule"], 0, 0)
        if "hide_done" in data:
            config["hide_done"] = bool(data["hide_done"])
        if isinstance(data.get("gift_times"), list):
            cleaned = []
            for item in data["gift_times"][:50]:
                gift = str((item or {}).get("gift") or "").strip()[:60] if isinstance(item, dict) else ""
                if gift:
                    cleaned.append({"gift": gift, "seconds": as_int(item.get("seconds"), 0, -86400, 86400)})
            config["gift_times"] = cleaned
        config["default_seconds"] = max(1, config["default_seconds"])
        return _store(config)


def on_event(event_type: str, amount: int = 1, gift: str = "", count: int = 1) -> None:
    """Called by the event pipeline. Time is only added while the timer runs."""
    global _like_bucket
    with _lock:
        config = _load()
        if not config["running"]:
            return
        seconds = 0
        if event_type == "follow":
            seconds = config["add_follow"]
        elif event_type == "share":
            seconds = config["add_share"]
        elif event_type == "subscribe":
            seconds = config["add_subscribe"]
        elif event_type == "chat":
            seconds = config["add_message"]
        elif event_type == "gift":
            special = next((g for g in config.get("gift_times") or [] if g["gift"].lower() == gift.lower()), None)
            seconds = special["seconds"] * count if special else config["add_coin"] * amount
        elif event_type == "like" and config["add_likes_100"]:
            _like_bucket += amount
            hundreds, _like_bucket = divmod(_like_bucket, 100)
            seconds = config["add_likes_100"] * hundreds
        if seconds > 0:
            seconds *= max(1, as_int(config.get("multiplier"), 1, 1, 100))   # the boost applies to what viewers add
        if seconds:
            add(seconds)


def _watch() -> None:
    while True:
        time.sleep(0.25)
        try:
            with app.app_context(), _lock:
                config = _load()
                if config["running"] and time.time() >= config["ends_at"]:
                    config.update(running=False, remaining=0.0, ends_at=0.0)
                    _store(config)
                    emit("timer_ended", {})
                    logger.info("Subathon timer reached zero")
                    if config.get("on_end_rule"):
                        from . import actions
                        actions.run_rule(config["on_end_rule"], {"type": "timer", "username": "", "nickname": "The timer", "avatar_url": "", "roles": {}})
        except Exception:  # noqa: BLE001
            logger.exception("Timer watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-timer", daemon=True).start()


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/timer")
def api_timer():
    return ok(timer=state())


@app.route("/api/timer/config", methods=["POST"])
def api_timer_config():
    return ok(timer=configure(body()))


@app.route("/api/timer/<action>", methods=["POST"])
def api_timer_action(action):
    if action == "start":
        return ok(timer=start())
    if action == "pause":
        return ok(timer=pause())
    if action == "reset":
        return ok(timer=reset())
    if action == "add":
        return ok(timer=add(as_int(body().get("seconds"), 0, -7 * 24 * 3600, 7 * 24 * 3600)))
    return ok(timer=state())
