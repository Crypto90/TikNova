"""What is true right now: this stream's numbers, who was last, who is active.

Kept in memory and shared by every feature. Nothing here touches the
database except the small "last follower / gifter / …" record, which is
persisted so the overlay is not empty after a restart.
"""
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests

from . import paths
from .core import app, cfg_get, cfg_set, emit, logger

# Shared pool for anything slow (downloads, speech, OBS, webhooks) so the
# event pipeline itself never waits on the network.
pool = ThreadPoolExecutor(max_workers=6, thread_name_prefix="tiknova")


def run_async(fn, *args, **kwargs):
    def guarded():
        try:
            with app.app_context():
                return fn(*args, **kwargs)
        except Exception:  # noqa: BLE001 - a background job must never kill the pool
            logger.exception("Background job %s failed", getattr(fn, "__name__", fn))
    return pool.submit(guarded)


class Session:
    """Counters for the stream that is running now."""

    def __init__(self):
        self.lock = threading.RLock()
        self.reset()

    def reset(self) -> None:
        with getattr(self, "lock", threading.RLock()):
            self.started_at = time.time()
            self.viewers = 0
            self.peak_viewers = 0
            self.likes = 0
            self.diamonds = 0
            self.gifts = 0
            self.followers = 0
            self.shares = 0
            self.subscribers = 0
            self.messages = 0
            self.gift_counts: dict[str, dict] = {}     # gift name -> {count, coins, image_url}
            self.top_gift: dict | None = None          # most valuable single gift of this stream
            self.top_streak: dict | None = None        # longest combo of this stream
            self.user_diamonds: dict[str, int] = {}
            self.user_likes: dict[str, int] = {}
            self.profiles: dict[str, dict] = {}
            self.last_active: dict[str, float] = {}

    def remember(self, username: str, nickname: str | None, avatar_url: str | None) -> None:
        with self.lock:
            profile = self.profiles.setdefault(username, {"nickname": username, "avatar_url": ""})
            if nickname:
                profile["nickname"] = nickname
            if avatar_url:
                profile["avatar_url"] = avatar_url
            self.last_active[username] = time.time()

    def record_gift(self, event: dict) -> None:
        """Update the gift statistics from a finished gift event."""
        with self.lock:
            name, count, total = event["gift"], event["count"], event["diamonds_total"]
            entry = self.gift_counts.setdefault(name, {"gift": name, "count": 0, "coins": 0, "image_url": ""})
            entry["count"] += count
            entry["coins"] += total
            if event.get("gift_image"):
                entry["image_url"] = event["gift_image"]
            who = {"username": event["username"], "nickname": event.get("nickname") or event["username"],
                   "avatar_url": event.get("avatar_url") or "", "gift": name, "image_url": event.get("gift_image") or ""}
            if total > 0 and (self.top_gift is None or total > self.top_gift["coins"]):
                self.top_gift = dict(who, coins=total, count=count)
            if count > 1 and (self.top_streak is None or count > self.top_streak["count"]):
                self.top_streak = dict(who, coins=total, count=count)

    def gift_stats(self) -> dict:
        with self.lock:
            return {"gifts": sorted(self.gift_counts.values(), key=lambda g: g["coins"], reverse=True),
                    "top_gift": self.top_gift, "top_streak": self.top_streak}

    def active_users(self, within_seconds: int = 300) -> list[str]:
        cutoff = time.time() - within_seconds
        with self.lock:
            return [u for u, t in self.last_active.items() if t >= cutoff]

    def snapshot(self) -> dict:
        with self.lock:
            return {
                "started_at": self.started_at,
                "viewers": self.viewers,
                "peak_viewers": self.peak_viewers,
                "likes": self.likes,
                "diamonds": self.diamonds,
                "gifts": self.gifts,
                "followers": self.followers,
                "shares": self.shares,
                "subscribers": self.subscribers,
                "messages": self.messages,
            }

    def top(self, kind: str, count: int = 10) -> list[dict]:
        """Ranking for this stream. ``kind`` is ``gifters`` or ``likers``."""
        with self.lock:
            source = self.user_diamonds if kind == "gifters" else self.user_likes
            ranked = sorted(source.items(), key=lambda item: item[1], reverse=True)[:count]
            rows = []
            for username, value in ranked:
                profile = self.profiles.get(username, {})
                rows.append({
                    "username": username,
                    "nickname": profile.get("nickname") or username,
                    "avatar_url": avatar_for(username, profile.get("avatar_url")),
                    "value": value,
                })
            return rows


session = Session()

# ── Last follower / gifter / … ───────────────────────────────────────────────

LASTX_SLOTS = ("follower", "gifter", "commenter", "sharer", "subscriber")
_lastx_lock = threading.Lock()
_lastx: dict | None = None


def lastx_all() -> dict:
    """Needs an app context on first use."""
    global _lastx
    with _lastx_lock:
        if _lastx is None:
            _lastx = cfg_get("lastx", {})
        return dict(_lastx)


def lastx_set(slot: str, username: str, nickname: str | None, detail: str = "") -> None:
    global _lastx
    lastx_all()
    entry = {"slot": slot, "username": username, "nickname": nickname or username, "detail": detail}
    with _lastx_lock:
        _lastx[slot] = entry
        snapshot = dict(_lastx)
    cfg_set("lastx", snapshot)
    emit("last_x_update", entry)


# ── Avatars ──────────────────────────────────────────────────────────────────
# TikTok's avatar links expire, so pictures are copied to disk in the
# background. Until a copy exists the remote link is used.

_avatar_jobs: set[str] = set()
_avatar_lock = threading.Lock()
_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]")


def _avatar_file(username: str) -> str:
    return os.path.join(paths.AVATARS_DIR, _SAFE_NAME.sub("_", username)[:80] + ".jpg")


def avatar_for(username: str | None, remote_url: str | None) -> str:
    if not username:
        return remote_url or ""
    target = _avatar_file(username)
    if os.path.exists(target):
        return "/avatars/" + os.path.basename(target)
    if remote_url and remote_url.startswith("http"):
        with _avatar_lock:
            if username in _avatar_jobs:
                return remote_url
            _avatar_jobs.add(username)
        pool.submit(_download_avatar, username, remote_url, target)
        return remote_url
    return remote_url or ""


def _download_avatar(username: str, url: str, target: str) -> None:
    try:
        response = requests.get(url, timeout=6)
        if response.status_code == 200 and response.content:
            tmp = target + ".part"
            with open(tmp, "wb") as handle:
                handle.write(response.content)
            os.replace(tmp, target)
    except (requests.RequestException, OSError):
        pass
    finally:
        with _avatar_lock:
            _avatar_jobs.discard(username)
