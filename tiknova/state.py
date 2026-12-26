"""What is true right now: this stream's numbers, who was last, who is active.

Kept in memory and shared by every feature. Nothing here touches the
database except the small "last follower / gifter / …" record, which is
persisted so the overlay is not empty after a restart.
"""
import copy
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait

import requests

from . import paths
from .core import app, as_int, cfg_get, cfg_set, emit, logger

# ── Work in the background ───────────────────────────────────────────────────
# Anything slow (downloads, speech, OBS, webhooks, held keys) runs in the background, so the event pipeline never waits
# for it. Every kind of work has workers of its own, called a lane: when the voice service hangs or a key is held for five
# seconds, only more speech or more keys wait, never an alert. A lane with one worker also keeps the order of its work.

WORKERS = {"instant": 1, "keys": 1, "obs": 1, "state": 3, "tts": 3, "songs": 2}      # every other lane has WORKERS_ELSEWHERE
WORKERS_ELSEWHERE = 4
_lanes: dict[str, ThreadPoolExecutor] = {}
_lanes_lock = threading.Lock()
_jobs: set = set()                   # what is being done or waits for its turn


def _workers(lane: str) -> ThreadPoolExecutor:
    with _lanes_lock:
        if lane not in _lanes:
            _lanes[lane] = ThreadPoolExecutor(max_workers=WORKERS.get(lane, WORKERS_ELSEWHERE), thread_name_prefix="tiknova-" + lane)
        return _lanes[lane]


def run_async(fn, *args, **kwargs):
    """Run ``fn`` in the background, in the lane it names (``fn.lane``) or else in the one of the module it comes from."""
    def guarded():
        try:
            with app.app_context():
                return fn(*args, **kwargs)
        except Exception:  # noqa: BLE001 - a background job must never kill its worker
            logger.exception("Background job %s failed", getattr(fn, "__name__", fn))
    job = _workers(getattr(fn, "lane", None) or (getattr(fn, "__module__", None) or "").rpartition(".")[2]).submit(guarded)
    _jobs.add(job)
    job.add_done_callback(_jobs.discard)
    return job


def finish(seconds: float = 15.0) -> None:
    """Before TikNova ends: let the work in the background come to its end, because it may give coins back (a song that is being
    looked up, a text that is being made into speech). One that hangs must not keep the app open, hence the limit."""
    until = time.monotonic() + seconds
    while (jobs := list(_jobs)) and time.monotonic() < until:
        wait(jobs, timeout=max(0.0, until - time.monotonic()))


WATCHING_SECONDS = 300
RECENT_SECONDS = 1800        # how far back "Recently here" goes
LISTED_SECONDS = 90          # TikTok repeats its viewer list every few seconds; who is not in it any more is let go after this
TAPPING_SECONDS = 120        # after so long without a like, the next one begins a new tapping (as in live.js)
TOP_KINDS = ("coins", "likes", "messages", "shares", "time")


class Session:
    """Counters for the stream that is running now."""

    def __init__(self):
        self.lock = threading.RLock()
        self.reset()

    def reset(self) -> None:
        with getattr(self, "lock", threading.RLock()):
            self.started_at = self.began = time.time()      # began: of the stream, "Reset counters" leaves it alone
            self.viewers = 0
            self.peak_viewers = 0
            self.likes = 0
            self.likes_start: int | None = None        # what TikTok's like total was before the first like heard here, see add_likes()
            self.likes_heard = 0
            self.likes_grown = 0
            self.likes_from_zero = False               # after "Reset counters": the tile leaves out what was there before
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
            self.liked_at: dict[str, float] = {}       # when each viewer's last like came, see tappers()
            self.tapping_since: dict[str, float] = {}  # and when they began to tap without a longer break
            self.user_messages: dict[str, int] = {}
            self.user_shares: dict[str, int] = {}
            self.user_seconds: dict[str, float] = {}   # how long each viewer has been here, see time_here()
            self.newcomers: set[str] = set()           # viewers this channel has never seen before
            self.follows: set[str] = set()             # who followed in this stream: the button pressed again is no new follower
            self.roles: dict[str, dict] = {}           # who is a moderator, subscriber …, see roles_of()
            self.profiles: dict[str, dict] = {}
            self.last_active: dict[str, float] = {}
            self.last_sign: dict[str, str] = {}        # what each viewer did last: "chat", "like", "join" …
            self.listed: dict[str, dict] = {}          # viewers TikTok itself names as being here, see note_listed()
            self.subscribers_seen: set[str] = set()    # viewers TikTok marked as subscribers at least once

    def start_over(self) -> None:
        """All numbers of this stream from zero ("Reset counters"). What is known about the stream and the people in it stays."""
        with self.lock:
            total = None if self.likes_start is None else self.likes_start + self.likes_grown
            newcomers, follows, roles, began = self.newcomers, self.follows, self.roles, self.began
            self.reset()
            self.began = began
            self.newcomers, self.follows, self.roles = newcomers, follows, roles       # whoever was new a minute ago has not become a regular by this
            self.likes_start, self.likes_from_zero = total, True

    def saved(self) -> dict:
        """Everything counted so far, in the shape restore() takes back after a restart."""
        with self.lock:
            return {key: sorted(value) if isinstance(value, set) else copy.copy(value) for key, value in vars(self).items() if key not in ("lock", "listed")}

    def restore(self, saved: dict) -> None:
        with self.lock:
            self.reset()
            for key, fresh in list(vars(self).items()):
                if key in saved and key not in ("lock", "listed"):
                    setattr(self, key, set(saved[key]) if isinstance(fresh, set) else saved[key])

    def add_likes(self, count: int, total: int = 0, made_up: bool = False) -> tuple[int, int]:
        """Count the likes of one message. TikTok names the like total of the stream with every message, so what was tapped while
        nobody listened is made up for by the next one. Returns by how much the stream has grown, and with the first message
        what was there before it. Likes of a test button (``made_up``) come on top, TikTok's total knows nothing of them."""
        with self.lock:
            if made_up:
                self.likes += count
                return count, 0
            before = 0
            if total and self.likes_start is None:
                self.likes_start = before = max(0, total - count - self.likes_heard)
                self.likes += 0 if self.likes_from_zero else before
            self.likes_heard += count
            grown = max(self.likes_heard, total - self.likes_start if total else 0, self.likes_grown)
            more, self.likes_grown = grown - self.likes_grown, grown
            self.likes += more
            return more, before

    def roles_of(self, username: str, roles: dict, certain: bool) -> dict:
        """The roles of a viewer. TikTok says who moderates or subscribes with chat messages and gifts (``certain``); a join, a like
        or a share mostly leaves it out, so there it counts what this viewer was before."""
        with self.lock:
            known = self.roles.get(username) or {}
            fan_level = max(as_int(roles.get("fan_level")), as_int(known.get("fan_level")))
            merged = {key: bool(roles.get(key) or (not certain and known.get(key))) for key in ("follower", "subscriber", "moderator")}
            merged["fan_level"] = fan_level
            if any(merged.values()):
                self.roles[username] = merged
            else:
                self.roles.pop(username, None)
            return dict(merged)

    def remember(self, username: str, nickname: str | None, avatar_url: str | None) -> None:
        with self.lock:
            profile = self.profiles.setdefault(username, {"nickname": username, "avatar_url": ""})
            if nickname:
                profile["nickname"] = nickname
            if avatar_url:
                profile["avatar_url"] = avatar_url
            self.user_seconds[username] = self.time_here(username)
            self.last_active[username] = time.time()

    def forget(self, usernames: set[str]) -> None:
        """Take viewers out of this stream's rankings. The totals of the stream stay."""
        with self.lock:
            for memory in (self.user_diamonds, self.user_likes, self.liked_at, self.tapping_since, self.user_messages, self.user_shares, self.user_seconds, self.profiles,
                           self.last_active, self.last_sign, self.listed):
                for username in usernames:
                    memory.pop(username, None)
            self.newcomers -= usernames
            self.subscribers_seen -= usernames
            if self.top_gift and self.top_gift["username"] in usernames:
                self.top_gift = None
            if self.top_streak and self.top_streak["username"] in usernames:
                self.top_streak = None

    def subscribers_here(self) -> set[str]:
        with self.lock:
            return set(self.subscribers_seen)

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
                "began": self.began,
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

    def note_likes(self, username: str, count: int) -> int:
        """Likes of a viewer. Returns how many they had sent in this stream before."""
        at = time.time()
        with self.lock:
            before = self.user_likes.get(username, 0)
            self.user_likes[username] = before + count
            if at - self.liked_at.get(username, 0) > TAPPING_SECONDS:
                self.tapping_since[username] = at
            self.liked_at[username] = at
            return before

    def tappers(self, count: int, after: float = 0.0) -> list[dict]:
        """Who tapped last and not before ``after``, each with all their likes of this stream, the time of the last one, and ``since``:
        when they began. Whoever taps all the time began long ago, so in a list by time they do not stand at its end."""
        with self.lock:
            latest = sorted((username for username, at in self.liked_at.items() if at > after and username in self.user_likes), key=self.liked_at.get, reverse=True)[:count]
            return [dict(self._person(username), total=self.user_likes[username], at=self.liked_at[username], since=self.tapping_since.get(username, self.liked_at[username])) for username in latest]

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
_lastx_unsaved = threading.Event()


def lastx_all() -> dict:
    """Needs an app context on first use."""
    global _lastx
    with _lastx_lock:
        if _lastx is None:
            _lastx = cfg_get("lastx", {})
        return dict(_lastx)


def lastx_set(slot: str, username: str, nickname: str | None, detail: str = "") -> None:
    """Remember who was last. Chat does this many times a second, so it is stored a little later, by ``lastx_save``."""
    lastx_all()
    entry = {"slot": slot, "username": username, "nickname": nickname or username, "detail": detail}
    with _lastx_lock:
        _lastx[slot] = entry
        _lastx_unsaved.set()
    emit("last_x_update", entry)


def lastx_save() -> None:
    """Store who was last, if that changed since the last time. Called every few seconds. Needs an app context."""
    if _lastx_unsaved.is_set():
        _lastx_unsaved.clear()
        cfg_set("lastx", lastx_all())


def lastx_forget(usernames: set[str]) -> None:
    """Empty the slots these viewers stand in. Needs an app context."""
    lastx_all()
    with _lastx_lock:
        slots = [slot for slot, entry in _lastx.items() if entry.get("username") in usernames]
        for slot in slots:
            del _lastx[slot]
        _lastx_unsaved.set()
    lastx_save()
    for slot in slots:
        emit("last_x_update", {"slot": slot, "username": "", "nickname": "", "detail": ""})


# ── Avatars ──────────────────────────────────────────────────────────────────
# TikTok's avatar links expire, so pictures are copied to disk in the
# background. Until a copy exists the remote link is used.

AVATAR_FRESH = 7 * 86400         # after this a picture is fetched again, the next time its viewer does something
AVATAR_KEEP = 60 * 86400         # the pictures of viewers not seen for this long are deleted
AVATAR_RETRY = 600               # a picture that could not be fetched is not asked for with every like

_avatar_jobs: set[str] = set()
_avatar_tried: dict[str, float] = {}
_avatar_lock = threading.Lock()
_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]")


def _avatar_file(username: str) -> str:
    return os.path.join(paths.AVATARS_DIR, _SAFE_NAME.sub("_", username)[:80] + ".jpg")


def _avatar_age(target: str) -> float | None:
    """When the picture on disk was fetched, None if there is none."""
    try:
        return os.path.getmtime(target)
    except OSError:
        return None


def avatar_for(username: str | None, remote_url: str | None, keep: bool = False) -> str:
    """The link to a viewer's picture. ``keep`` comes from the event pipeline with a link that is new right now: then a copy is
    made, or made again when the one on disk is old. The time in the link lets an open page see the new picture."""
    if not username:
        return remote_url or ""
    target = _avatar_file(username)
    fetched = _avatar_age(target)
    now = time.time()
    if keep and remote_url and remote_url.startswith("http") and (fetched is None or now - fetched > AVATAR_FRESH):
        with _avatar_lock:
            due = username not in _avatar_jobs and now - _avatar_tried.get(username, 0) > AVATAR_RETRY
            if due:
                if len(_avatar_tried) > 5000:
                    _avatar_tried.clear()
                _avatar_jobs.add(username)
                _avatar_tried[username] = now
        if due:
            run_async(_download_avatar, username, remote_url, target)
    return f"/avatars/{os.path.basename(target)}?v={int(fetched)}" if fetched is not None else remote_url or ""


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


def tidy_avatars(still_known: set[str]) -> int:
    """Delete the pictures nobody needs any more: older than AVATAR_KEEP and of no viewer in ``still_known``. Returns how many."""
    cutoff, keep, gone = time.time() - AVATAR_KEEP, {_avatar_file(username) for username in still_known}, 0
    for entry in list(os.scandir(paths.AVATARS_DIR)):
        try:
            if entry.is_file() and entry.path not in keep and entry.stat().st_mtime < cutoff:
                os.unlink(entry.path)
                gone += 1
        except OSError:                              # open in a browser or already gone
            pass
    return gone


def forget_avatars() -> None:
    """Delete every picture, for "Forget all viewers"."""
    with _avatar_lock:
        _avatar_tried.clear()
    for entry in list(os.scandir(paths.AVATARS_DIR)):
        try:
            if entry.is_file():
                os.unlink(entry.path)
        except OSError:
            pass
