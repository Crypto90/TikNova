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


WATCHING_SECONDS = 300
RECENT_SECONDS = 1800        # how far back "Recently here" goes
LISTED_SECONDS = 90          # TikTok repeats its viewer list every few seconds; who is not in it any more is let go after this
TOP_KINDS = ("coins", "likes", "messages", "shares", "time")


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
            self.user_messages: dict[str, int] = {}
            self.user_shares: dict[str, int] = {}
            self.user_seconds: dict[str, float] = {}   # how long each viewer has been here, see time_here()
            self.newcomers: set[str] = set()           # viewers this channel has never seen before
            self.profiles: dict[str, dict] = {}
            self.last_active: dict[str, float] = {}
            self.last_sign: dict[str, str] = {}        # what each viewer did last: "chat", "like", "join" …
            self.listed: dict[str, dict] = {}          # viewers TikTok itself names as being here, see note_listed()

    def remember(self, username: str, nickname: str | None, avatar_url: str | None) -> None:
        with self.lock:
            profile = self.profiles.setdefault(username, {"nickname": username, "avatar_url": ""})
            if nickname:
                profile["nickname"] = nickname
            if avatar_url:
                profile["avatar_url"] = avatar_url
            self.user_seconds[username] = self.time_here(username)
            self.last_active[username] = time.time()

    def note_listed(self, people: list[dict]) -> None:
        """TikTok's own list of a few who are in the room. It only tells who is here: nobody counts as active by it, so nobody
        earns coins or watch time, and the first message of such a viewer is still their first."""
        with self.lock:
            for person in people:
                self.listed[person["username"]] = dict(person, at=time.time())

    def _present(self) -> list[str]:
        """Who is here as far as anybody can tell: whoever gave a sign of life in the last five minutes, and whom TikTok lists.
        TikTok never says who leaves. The latest sign comes first."""
        now = time.time()
        seen = {username: at for username, at in self.last_active.items() if now - at <= WATCHING_SECONDS}
        return sorted(seen, key=seen.get, reverse=True) + sorted(username for username, entry in self.listed.items() if username not in seen and now - entry["at"] <= LISTED_SECONDS)

    def here_now(self, count: int = 200) -> dict:
        """How many are known to be here, and those who are with what they did, the last sign of life included. ``recent`` are those
        who went quiet in the last half hour: they may have left or just watch, only TikTok knows."""
        now = time.time()
        with self.lock:
            names = self._present()
            signs = {username: entry["at"] for username, entry in self.listed.items()}
            signs.update({username: max(at, signs.get(username, 0)) for username, at in self.last_active.items()})
            recent = sorted((username for username in signs.keys() - set(names) if now - signs[username] <= RECENT_SECONDS), key=signs.get, reverse=True)

            def row(username: str, at: float | None) -> dict:
                return dict(self._person(username), new=username in self.newcomers, sign=self.last_sign.get(username, "") if at else "", ago=int(now - at) if at else None, **self._everything(username))
            here = [row(username, at if (at := self.last_active.get(username, 0)) and now - at <= WATCHING_SECONDS else None) for username in names[:count]]
            return {"known": len(names), "viewers": here, "recent": [row(username, signs[username]) for username in recent[:count]]}

    def _everything(self, username: str) -> dict[str, int]:
        return {key: int(self.time_here(username) if key == "time" else self._values(key).get(username, 0)) for key in TOP_KINDS}

    def time_here(self, username: str) -> float:
        """Seconds a viewer has spent in this stream. TikTok does not say when somebody leaves, so every sign of life counts for the
        time that follows it, five minutes at most: the same rule by which viewers earn coins for watching."""
        last = self.last_active.get(username)
        return self.user_seconds.get(username, 0.0) + (min(time.time() - last, WATCHING_SECONDS) if last else 0.0)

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
                "leaders": self.leaders(),
                "here": self._faces(),
            }

    def _values(self, kind: str) -> dict[str, float]:
        if kind == "time":
            return {username: self.time_here(username) for username in self.last_active}
        return {"coins": self.user_diamonds, "likes": self.user_likes, "messages": self.user_messages, "shares": self.user_shares}[kind]

    def _person(self, username: str) -> dict:
        profile = self.profiles.get(username) or self.listed.get(username) or {}
        return {"username": username, "nickname": profile.get("nickname") or username, "avatar_url": avatar_for(username, profile.get("avatar_url"))}

    def _faces(self) -> dict:
        """How many are known to be here, and the latest four of them for the tile on the Live page."""
        names = self._present()
        return {"count": len(names), "faces": [self._person(username) for username in names[:4]]}

    def leaders(self) -> dict[str, dict]:
        """Who is ahead in this stream, one viewer for each kind of help."""
        with self.lock:
            found = {}
            for kind in TOP_KINDS:
                values = self._values(kind)
                best = max(values, key=values.get, default=None)
                if best is not None and values[best] >= (60 if kind == "time" else 1):
                    found[kind] = dict(self._person(best), value=int(values[best]))
            return found

    def ranking(self, kind: str, count: int = 20) -> list[dict]:
        """The viewers of this stream, the best in ``kind`` first, each with everything they did."""
        with self.lock:
            values = self._values(kind)
            best = sorted((username for username in values if values[username] > 0), key=values.get, reverse=True)[:count]
            return [dict(self._person(username), new=username in self.newcomers, **self._everything(username)) for username in best]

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
