"""Song requests: viewers type ``!sr <link or name>``, the widget plays the queue."""
import html
import re
import threading
from datetime import timedelta
from urllib.parse import urlsplit

import requests
from flask import request

from . import economy, spotify
from .core import PlaybackState, Song, app, as_int, body, cfg_get, cfg_update, db, emit, fail, get_settings, iso, logger, now, ok
from .state import run_async

DEFAULTS = {
    "enabled": True,
    "command": "!sr",
    "max_per_user": 3,     # songs one viewer may have waiting, 0 = no limit
    "max_duration": 600,   # seconds, 0 = no limit
    "queue_limit": 50,
    "cost": 0,             # coins a request costs
    "who": "everyone",     # everyone | followers | subscribers | moderators
    "volume": 100,         # of the songs, not of alerts and speech
    "here": True,          # with no player open in OBS, the open dashboard plays the songs
    "hold_spotify": True,  # Spotify pauses while a requested song plays, and goes on afterwards
    "in_spotify": False,   # requests play in the Spotify app instead
    "panel": True,         # the music panel on the Live page
    "log_spotify": True,   # songs the streamer plays in Spotify are listed in the history as well
}
lock = threading.RLock()      # whoever starts or ends a song holds it, here and in tiknova/music.py
REQUESTERS = ("everyone", "followers", "subscribers", "moderators")
_SPOTIFY_TRACK = re.compile(r"open\.spotify\.com/(?:intl-[a-z]+/)?track/([A-Za-z0-9]+)")
_TRACK = re.compile(r"spotify:track:[A-Za-z0-9]{22}")
_META = re.compile(r'<meta\s+(?:property|name)="(?:og|music):(title|description|image|duration)"\s+content="([^"]*)"', re.I)


def config() -> dict:
    return cfg_get("songs", DEFAULTS)


def _thumb(video_id: str) -> str:
    return f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg"


def _entry(info: dict) -> dict | None:
    video_id = info.get("id")
    if not video_id:
        return None
    return {
        "video_id": video_id,
        "title": info.get("title") or "Unknown title",
        "thumbnail_url": _thumb(video_id),
        "duration": int(info.get("duration") or 0),
        "channel": info.get("uploader") or info.get("channel") or "Unknown",
        "platform": "youtube",
    }


def _extract(target: str) -> dict | None:
    import yt_dlp
    options = {"quiet": True, "no_warnings": True, "extract_flat": True, "skip_download": True, "noplaylist": True,
               "allowed_extractors": ["youtube.*"], "socket_timeout": 8, "retries": 0, "extractor_retries": 0}      # YouTube only: yt-dlp would open any other page as well
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            return ydl.extract_info(target, download=False)
    except Exception as error:  # noqa: BLE001 - yt-dlp raises many types
        logger.warning("YouTube lookup failed for %r: %s", target[:80], error)
        return None


def yt_search(query: str, max_results: int = 5) -> list[dict]:
    info = _extract(f"ytsearch{max_results}:{query}")
    results = []
    for item in (info or {}).get("entries") or []:
        entry = _entry(item or {})
        if entry:
            results.append(entry)
    return results


def yt_info(url: str) -> dict | None:
    info = _extract(url)
    if not info:
        return None
    if info.get("entries"):  # a playlist link: take its first video
        first = next((e for e in info["entries"] if e), None)
        return _entry(first) if first else None
    return _entry(info)


def spotify_track(url: str) -> dict | None:
    """What a Spotify link leads to: its address inside the app, title, artist and cover."""
    match = _SPOTIFY_TRACK.search(url) or re.search(r"spotify:track:([A-Za-z0-9]{22})", url)
    if not match:
        return None
    try:
        page = requests.get(f"https://open.spotify.com/track/{match.group(1)}", timeout=8,
                            headers={"User-Agent": "Mozilla/5.0 (compatible; TikNova)"})
        meta = {key.lower(): html.unescape(value) for key, value in _META.findall(page.text)}
    except requests.RequestException as error:
        logger.warning("Spotify lookup failed: %s", error)
        return None
    title = meta.get("title")
    if not title:
        return None
    image = meta.get("image") or ""
    return {"video_id": "spotify:track:" + match.group(1), "platform": "spotify", "title": title, "channel": (meta.get("description") or "").split("·")[0].strip() or "Unknown",
            "thumbnail_url": image if image.startswith("https://") else "/static/icon.png", "duration": as_int(meta.get("duration"), 0, 0)}


def spotify_to_youtube(url: str) -> dict | None:
    """A Spotify link cannot be played in a browser source, so look the track
    up by name and play its YouTube version."""
    track = spotify_track(url)
    if not track:
        return None
    found = yt_search(f"{track['title']} {track['channel'] if track['channel'] != 'Unknown' else ''}".strip(), 1)
    return found[0] if found else None


def _is_youtube(link: str) -> bool:
    """Whether a link leads to YouTube itself. A look into the text is not enough: http://example.com/?youtube.com is somebody else's page."""
    try:
        host = (urlsplit(link).hostname or "").lower().rstrip(".")
    except ValueError:
        return False
    return host == "youtu.be" or host == "youtube.com" or host.endswith(".youtube.com")


def resolve(text: str) -> list[dict]:
    """Turn what a viewer or the host typed into playable results."""
    text = (text or "").strip()
    if not text:
        return []
    if "spotify.com" in text:
        entry = spotify_to_youtube(text)
        return [entry] if entry else []
    if text.lower().startswith(("http://", "https://")):
        if not _is_youtube(text):
            return []
        entry = yt_info(text)
        return [entry] if entry else []
    return yt_search(text, 5)


def find(text: str) -> list[dict]:
    """What a viewer asked for. When requests play in the Spotify app, a Spotify link goes there as it is, and a name is looked up
    there if this version of Spotify can be searched. Everything else is a song from YouTube."""
    if config()["in_spotify"] and spotify.ready():
        try:
            found = [spotify_track(text)] if "spotify" in text.lower() and _SPOTIFY_TRACK.search(text) else spotify.search(text) if spotify.can_search() and "://" not in text else []
        except spotify.SpotifyError as error:
            logger.warning("Spotify could not look up a request: %s", error)
            found = []
        if found and found[0]:
            return found
    return resolve(text)


def queue() -> list[dict]:
    songs = Song.query.filter_by(is_played=False).order_by(Song.id.asc()).all()
    return [{
        "id": s.id, "title": s.title, "requester": s.requester, "thumbnail_url": s.thumbnail_url,
        "is_playing": bool(s.is_playing), "duration": s.duration or 0, "video_id": s.video_id, "channel": s.channel,
        "platform": s.platform or "youtube",
    } for s in songs]


def broadcast() -> None:
    state = PlaybackState.query.first()
    emit("queue_update", {"queue": queue(), "playback_state": state.state if state else "playing"})


def current_title() -> str:
    song = Song.query.filter_by(is_playing=True).first()
    return song.title if song else "nothing right now"


def _no_room(requester: str) -> str:
    """Why this viewer cannot add a song right now, or an empty text."""
    settings = config()
    waiting = Song.query.filter_by(is_played=False)
    if settings["queue_limit"] and waiting.count() >= settings["queue_limit"]:
        return "The queue is full."
    if settings["max_per_user"] and waiting.filter_by(requester=requester).count() >= settings["max_per_user"]:
        return f"{requester} already has {settings['max_per_user']} songs waiting."
    return ""


def add_song(entry: dict, requester: str, by_host: bool = False) -> tuple[bool, str]:
    """Queue a resolved song, applying the limits unless the host added it."""
    settings = config()
    if not entry or not entry.get("video_id"):
        return False, "No song found."
    if Song.query.filter_by(video_id=entry["video_id"], is_played=False).first():
        return False, "That song is already in the queue."
    if not by_host:
        full = _no_room(requester)
        if full:
            return False, full
        if settings["max_duration"] and (entry.get("duration") or 0) > settings["max_duration"]:
            return False, "That song is too long."
    in_app = entry.get("platform") == "spotify" and bool(_TRACK.fullmatch(str(entry["video_id"])))
    song = Song(
        title=(entry.get("title") or "Unknown title")[:255], video_id=entry["video_id"],
        thumbnail_url=entry.get("thumbnail_url") or _thumb(entry["video_id"]), requester=requester[:255],
        platform="spotify" if in_app else "youtube", duration=int(entry.get("duration") or 0), channel=(entry.get("channel") or "Unknown")[:255],
    )
    db.session.add(song)
    db.session.commit()
    broadcast()
    return True, song.title


def _request_job(text: str, requester: str, cost: int = 0) -> None:
    if cost and economy.balance(requester) < cost:
        emit("song_request_result", {"success": False, "message": f"needs {cost} coins for a song request", "requester": requester}, to="dashboard")
        return
    full = _no_room(requester)                # before the look-up, so nobody can keep the computer busy with songs that are refused anyway
    results = [] if full else find(text)
    success, message = (False, full) if full else add_song(results[0] if results else None, requester)
    if success and cost:
        economy.spend(requester, cost, "song request")
        db.session.commit()
    emit("song_request_result", {"success": success, "message": message, "requester": requester}, to="dashboard")
    if success:
        logger.info("Song request by %s: %s", requester, message)


def _may_request(who: str, roles: dict) -> bool:
    if who == "everyone" or roles.get("moderator"):
        return True
    if who == "subscribers":
        return bool(roles.get("subscriber"))
    if who == "followers":
        return bool(roles.get("follower") or roles.get("subscriber"))
    return False


def handle_chat(event: dict) -> bool:
    """Song commands typed in chat: a request, ``!revoke`` (take back your last
    request) and ``!skip`` (moderators). Returns True if the message was one."""
    settings = config()
    command = (settings.get("command") or "!sr").lower()
    message = (event.get("message") or "").strip()
    first = message.lower().split()[:1]
    username = event.get("username") or "viewer"
    roles = event.get("roles") or {}
    if first == ["!revoke"]:
        with lock:
            song = Song.query.filter_by(requester=username, is_played=False, is_playing=False).order_by(Song.id.desc()).first()
            if song:
                song.is_played, song.is_deleted = True, True
                db.session.commit()
                broadcast()
        return True
    if first == ["!skip"]:
        if roles.get("moderator"):
            with lock:
                Song.query.filter_by(is_playing=True).update({"is_played": True, "is_playing": False})
                db.session.commit()
            broadcast()
        return True
    if not settings["enabled"] or not message.lower().startswith(command + " "):
        return False
    text = message[len(command):].strip()
    if text and _may_request(settings.get("who") or "everyone", roles):
        run_async(_request_job, text, username, as_int(settings.get("cost"), 0, 0))
    return True


def _host_name() -> str:
    return get_settings().tiktok_username or "Host"


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/songs/config", methods=["GET", "POST"])
def api_songs_config():
    if request.method == "POST":
        data = body()
        changes = {}
        if "enabled" in data:
            changes["enabled"] = bool(data["enabled"])
        if "command" in data:
            command = str(data["command"]).strip().split(" ")[0][:20]
            changes["command"] = command if command.startswith("!") and len(command) > 1 else "!sr"
        for key, top in (("max_per_user", 100), ("max_duration", 36000), ("queue_limit", 500), ("cost", 1_000_000)):
            if key in data:
                changes[key] = as_int(data[key], DEFAULTS[key], 0, top)
        if data.get("who") in REQUESTERS:
            changes["who"] = data["who"]
        if "volume" in data:
            changes["volume"] = as_int(data["volume"], 100, 0, 100)
        for key in ("here", "hold_spotify", "in_spotify", "log_spotify", "panel"):
            if key in data:
                changes[key] = bool(data[key])
        updated = cfg_update("songs", changes, DEFAULTS)
        emit("music_settings", updated, to="dashboard")
        return ok(config=updated)
    return ok(config=config())


@app.route("/api/search", methods=["POST"])
def api_search():
    query = (body().get("query") or "").strip()
    if not query:
        return fail("Type a song name or paste a link.")
    return ok(results=find(query))


@app.route("/api/add_manual", methods=["POST"])
def api_add_manual():
    success, message = add_song(body(), _host_name(), by_host=True)
    if not success:
        return fail(message)
    added = Song.query.filter_by(video_id=str(body().get("video_id")), is_played=False).first()
    return ok(title=message, id=added.id if added else 0)


@app.route("/api/queue")
def api_queue():
    state = PlaybackState.query.first()
    return ok(queue=queue(), playback_state=state.state if state else "playing")


@app.route("/api/action", methods=["POST"])
def api_queue_action():
    data = body()
    action = data.get("action")
    if action == "clear":
        with lock:
            Song.query.filter_by(is_playing=True).update({"is_played": True, "is_playing": False})       # it was played, so it stays in the history
            Song.query.filter_by(is_played=False).update({"is_played": True, "is_playing": False, "is_deleted": True})
            db.session.commit()
    elif action in ("skip", "toggle_playback"):
        from . import music                           # it imports this module
        try:
            music.control("skip" if action == "skip" else "play" if music.paused() else "pause")
        except spotify.SpotifyError as error:
            return fail(str(error))
        return ok()
    elif action == "remove":
        with lock:
            song = db.session.get(Song, as_int(data.get("id"), 0))
            if song:
                song.is_played, song.is_playing, song.is_deleted = True, False, True
                db.session.commit()
    else:
        return fail("Unknown action.")
    broadcast()
    return ok()


@app.route("/api/mark_played", methods=["POST"])
def api_mark_played():
    with lock:
        song = db.session.get(Song, as_int(body().get("id"), 0))
        if song:
            song.is_played, song.is_playing = True, False
            db.session.commit()
            broadcast()
    return ok()


def _history_row(song: Song) -> dict:
    return {
        "id": song.id, "title": song.title, "requester": song.requester, "thumbnail_url": song.thumbnail_url,
        "duration": song.duration or 0, "channel": song.channel, "platform": song.platform,
        "video_id": song.video_id, "created_at": iso(song.created_at), "played_at": iso(song.played_at or song.created_at),
    }


def log_own(state: dict, started) -> None:
    """A song the streamer played in the Spotify app goes into the history, without a requester."""
    last = Song.query.filter(Song.played_at.isnot(None)).order_by(Song.played_at.desc()).first()
    if last and not last.requester and last.title == state["title"][:255] and (started - last.played_at).total_seconds() < (state["duration"] or 600):
        return                                        # TikNova was restarted in the middle of it
    cover = state["cover"] if state["cover"].startswith("https://") else "/static/icon.png"
    db.session.add(Song(title=state["title"][:255], video_id=state["uri"] or "spotify:", thumbnail_url=cover[:255], requester="", is_played=True, platform="spotify",
                        duration=int(state["duration"] or 0), channel=(state["artist"] or "Unknown")[:255], played_at=started))
    db.session.commit()
    emit("history_update", {}, to="dashboard")


@app.route("/api/history")
def api_history():
    page = as_int(request.args.get("page"), 1, 1)
    limit = as_int(request.args.get("limit"), 50, 1, 200)
    search = (request.args.get("search") or "").strip().lower()
    query = Song.query.filter_by(is_played=True, is_deleted=False)
    if search:
        query = query.filter(db.or_(db.func.lower(Song.title).contains(search), db.func.lower(Song.requester).contains(search)))
    total = query.count()
    songs = query.order_by(db.func.coalesce(Song.played_at, Song.created_at).desc(), Song.id.desc()).offset((page - 1) * limit).limit(limit).all()
    return ok(history=[_history_row(s) for s in songs], total=total, page=page, limit=limit)


@app.route("/api/history/delete", methods=["POST"])
def api_history_delete():
    ids = [as_int(i, 0) for i in body().get("ids") or []]
    if ids:
        Song.query.filter(Song.id.in_(ids)).update({"is_deleted": True}, synchronize_session=False)
        db.session.commit()
    return ok()


@app.route("/api/history/clear", methods=["POST"])
def api_history_clear():
    Song.query.filter_by(is_played=True).update({"is_deleted": True}, synchronize_session=False)
    db.session.commit()
    return ok()


@app.route("/api/history/readd", methods=["POST"])
def api_history_readd():
    old = db.session.get(Song, as_int(body().get("id"), 0))
    if old is None:
        return fail("That song is not in the history any more.")
    entry = {"video_id": old.video_id, "platform": old.platform, "title": old.title, "channel": old.channel, "duration": old.duration, "thumbnail_url": old.thumbnail_url}
    if old.platform == "spotify" and not (_TRACK.fullmatch(old.video_id or "") and spotify.ready()):
        found = yt_search(f"{old.title} {old.channel if old.channel != 'Unknown' else ''}".strip(), 1)      # without the app its YouTube version
        entry = found[0] if found else {}
    success, message = add_song(entry, _host_name(), by_host=True)
    return ok(title=message) if success else fail(message)


@app.route("/api/charts")
def api_charts():
    spans = {"today": timedelta(days=1), "week": timedelta(weeks=1), "month": timedelta(days=30),
             "3months": timedelta(days=90), "6months": timedelta(days=180), "year": timedelta(days=365)}
    query = Song.query.filter(Song.is_played.is_(True), Song.requester != "")      # the charts are about requests
    span = spans.get(request.args.get("timeframe", "all"))
    if span:
        query = query.filter(Song.created_at >= now() - span)
    requesters: dict[str, int] = {}
    videos: dict[str, dict] = {}
    total = 0
    for song in query.all():
        total += 1
        requesters[song.requester] = requesters.get(song.requester, 0) + 1
        entry = videos.setdefault(song.video_id, {
            "video_id": song.video_id, "title": song.title, "thumbnail_url": song.thumbnail_url,
            "channel": song.channel, "duration": song.duration or 0, "platform": song.platform, "plays": 0,
        })
        entry["plays"] += 1
    top_requesters = sorted(({"name": k, "count": v} for k, v in requesters.items()), key=lambda x: x["count"], reverse=True)[:10]
    top_songs = sorted(videos.values(), key=lambda x: x["plays"], reverse=True)[:10]
    return ok(total_plays=total, unique_requesters=len(requesters), top_requesters=top_requesters, top_songs=top_songs)


@app.route("/api/charts/reset", methods=["POST"])
def api_charts_reset():
    """Forget the play history. Songs still waiting in the queue are kept."""
    Song.query.filter_by(is_played=True).delete()
    db.session.commit()
    return ok()
