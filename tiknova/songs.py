"""Song requests: viewers type ``!sr <link or name>``, the widget plays the queue."""
import html
import re
import threading
import time
from datetime import timedelta
from urllib.parse import urlsplit

import requests
from flask import request

from . import economy, i18n, moderation, spotify, tts
from .core import SECOND_DOOR, PlaybackState, Song, app, as_int, body, cfg_get, cfg_update, db, emit, fail, get_settings, iso, logger, now, ok
from .state import run_async

BLOCKED_MOST = 500                                       # songs nobody may request: the oldest one makes room for a new one
DEFAULTS = {
    "enabled": True,
    "command": "!sr",
    "max_per_user": 3,     # songs one viewer may have waiting, 0 = no limit
    "max_duration": 600,   # seconds, 0 = no limit
    "queue_limit": 50,
    "cost": 0,             # coins a request costs
    "who": "everyone",     # everyone | followers | subscribers | fan_club | moderators
    "fan_level": 1,        # for "fan_club": from which level
    "volume": 100,         # of the songs, not of alerts and speech
    "here": True,          # with no player open in OBS, the open dashboard plays the songs
    "hold_spotify": True,  # Spotify pauses while a requested song plays, and goes on afterwards
    "wait_spotify": False, # a request waits until the song that plays in Spotify is over, instead of starting at once
    "in_spotify": False,   # requests play in the Spotify app instead
    "panel": True,         # the music panel on the Live page
    "log_spotify": True,   # songs the streamer plays in Spotify are listed in the history as well
    "show_spotify": True,  # and the player in OBS shows their titles
    "answer": True,        # the chatbot tells a viewer why a request was refused
    "answer_added": False, # and that one is in the queue
    "show_next": True,     # the overlay "Next Songs" is seen where it stands in a scene
    "show_answers": True,  # and "Song Request Answers"
    "look_next": "",       # the look of the overlay "Next Songs"; empty: the same as the player's
    "look_answers": "",    # and of "Song Request Answers"
    "speech_words": True,  # the word list of text-to-speech counts for titles too
    "blocked_words": [],   # more words that keep a song out
    "blocked_viewers": [], # usernames in small letters
    "blocked_songs": [],   # {"video_id", "title"}
}
ANSWER_PAUSE = 20          # seconds before the same viewer is answered again
ANSWERS = 5                # most answers in ten seconds, so a crowd that may not request does not fill the chat
# Every look there is to choose. What they are called stands in templates/dashboard/_songlooks.html.
LOOKS = ("vinyl", "cassette", "neonsign", "jukebox", "ticket", "photo", "led", "equalizer", "video", "boombox", "chalkboard", "sheet", "marquee", "glow", "planet", "comic", "pill",
         "modern", "modern-blue", "modern-red", "modern-green", "light", "light-glass", "twitch", "discord", "spotify", "glass", "gold", "toxic", "ocean", "cyberpunk", "synthwave")
lock = threading.RLock()      # whoever starts or ends a song holds it, here and in tiknova/music.py
telling = threading.Lock()    # for the settings and nothing else: what is told last is what is stored. The other lock may wait seconds for Spotify
REQUESTERS = ("everyone", "followers", "subscribers", "fan_club", "moderators")
_SPOTIFY_TRACK = re.compile(r"open\.spotify\.com/(?:intl-[a-z]+/)?track/([A-Za-z0-9]+)")
_TRACK = re.compile(r"spotify:track:[A-Za-z0-9]{22}")
_META = re.compile(r'<meta\s+(?:property|name)="(?:og|music):(title|description|image|duration)"\s+content="([^"]*)"', re.I)


_answered: dict[str, float] = {}
_confirmed: dict[str, float] = {}      # the same for requests that were taken


def config() -> dict:
    settings = cfg_get("songs", DEFAULTS)
    for key, kind in (("blocked_songs", dict), ("blocked_words", str), ("blocked_viewers", str)):      # they may come out of a setup file
        settings[key] = [entry for entry in settings[key] if isinstance(entry, kind)] if isinstance(settings[key], list) else []
    return settings


def public() -> dict:
    """The settings as the pages get them: with the look of the player, which has its place among the settings of the app."""
    return {**config(), "look": get_settings().theme or "modern"}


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
        "live": bool(info.get("is_live")) or info.get("live_status") in ("is_live", "is_upcoming"),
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
            "thumbnail_url": image if image.startswith("https://") else "/static/icon-96.png", "duration": as_int(meta.get("duration"), 0, 0)}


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


ORDER = db.func.coalesce(Song.place, Song.id)      # of the songs that wait


def queue() -> list[dict]:
    songs = Song.query.filter_by(is_played=False).order_by(ORDER).all()
    return [{
        "id": s.id, "title": s.title, "requester": s.requester, "thumbnail_url": s.thumbnail_url,
        "is_playing": bool(s.is_playing), "duration": s.duration or 0, "video_id": s.video_id, "channel": s.channel,
        "platform": s.platform or "youtube",
    } for s in songs]


def to_front(song: Song) -> None:
    """It plays before everything else that waits."""
    first = Song.query.filter_by(is_played=False, is_playing=False).order_by(ORDER).first()
    if not song.is_playing and first is not None and first is not song:
        song.place = (first.id if first.place is None else first.place) - 1
        db.session.commit()


def broadcast() -> None:
    from . import songboard                             # it imports this module
    state = PlaybackState.query.first()
    emit("queue_update", {"queue": queue(), "playback_state": state.state if state else "playing"})
    songboard.look()


def current_title() -> str:
    song = Song.query.filter_by(is_playing=True).first()
    return song.title if song else "nothing right now"


def _no_room(requester: str) -> str:
    """Why this viewer cannot add a song right now, or an empty text."""
    settings = config()
    waiting = Song.query.filter_by(is_played=False)
    if settings["queue_limit"] and waiting.count() >= settings["queue_limit"]:
        return i18n.said("The queue is full.")
    if settings["max_per_user"] and waiting.filter_by(requester=requester).count() >= settings["max_per_user"]:
        return i18n.said("Enough of your songs are waiting. The most is {count}.", count=settings["max_per_user"])
    return ""


def _not_wanted(entry: dict) -> str:
    """Why viewers cannot have this song, or an empty text."""
    settings = config()
    title, own = str(entry.get("title") or ""), tts.own_letters()
    if any(entry["video_id"] == song.get("video_id") for song in settings["blocked_songs"]) or tts.has_word(title, settings["blocked_words"], whole=True, own=own) \
            or (settings["speech_words"] and tts.has_word(title, tts.config()["filter_words"], whole=True, own=own)):
        return i18n.said("That song is not played here.")
    if entry.get("live"):                               # it never ends
        return i18n.said("A live stream cannot be requested.")
    if settings["max_duration"] and (entry.get("duration") or 0) > settings["max_duration"]:
        return i18n.said("That song is too long. The most is {minutes} minutes.", minutes=f"{settings['max_duration'] / 60:g}")
    return ""


def add_song(entry: dict, requester: str, by_host: bool = False, paid: int = 0) -> tuple[bool, str]:
    """Queue a resolved song, applying the limits unless the host added it. ``paid``: the coins the viewer gave for it."""
    if not entry or not entry.get("video_id"):
        return False, i18n.said("No song found.")
    with lock:                                          # two requests at the same moment must not both see the last free place
        if not by_host and moderation.is_ignored(requester):      # since they asked
            return False, ""
        if Song.query.filter_by(video_id=entry["video_id"], is_played=False).first():
            return False, i18n.said("That song is already in the queue.")
        problem = "" if by_host else _no_room(requester) or _not_wanted(entry)
        if problem:
            return False, problem
        in_app = entry.get("platform") == "spotify" and bool(_TRACK.fullmatch(str(entry["video_id"])))
        song = Song(
            title=(entry.get("title") or "Unknown title")[:255], video_id=entry["video_id"],
            thumbnail_url=entry.get("thumbnail_url") or _thumb(entry["video_id"]), requester=requester[:255], paid=paid,
            platform="spotify" if in_app else "youtube", duration=int(entry.get("duration") or 0), channel=(entry.get("channel") or "Unknown")[:255],
        )
        db.session.add(song)
        db.session.commit()
    broadcast()
    return True, song.title


def give_back(song: Song) -> None:
    """The viewer paid for a song and does not get it. Not committed."""
    if song.paid:
        economy.earn(song.requester, song.paid, "song request given back", counts_for_level=False)
        song.paid = 0


def take_out(song: Song) -> None:
    """A song nobody heard leaves the queue. Its row stays (a number must never be used twice), but no list and no chart shows it. Not committed."""
    song.is_played, song.is_playing, song.is_deleted, song.cancelled = True, False, True, True
    give_back(song)


def leave(usernames) -> None:
    """These viewers are ignored or removed: their songs go from the queue, and one that plays ends."""
    from . import music                                 # it imports this module
    with lock:
        found = Song.query.filter(Song.requester.in_(list(usernames)), Song.is_played.is_(False)).all()
        for song in found:
            if song.is_playing:
                music.cut_short(song)
            else:
                take_out(song)
        db.session.commit()
    if found:
        broadcast()


def in_turn(answered: dict[str, float], requester: str) -> bool:
    """Whether this viewer is answered now. Whoever keeps trying is not answered every time, and neither is everybody in a crowd."""
    at = time.monotonic()
    if at - answered.get(requester, -ANSWER_PAUSE) < ANSWER_PAUSE or sum(at - last < 10 for last in list(answered.values())) >= ANSWERS:
        return False
    if len(answered) > 500:
        answered.clear()
    answered[requester] = at
    return True


def tell(requester: str, message: str, added: bool = False) -> None:
    """The chatbot answers the viewer, if it is allowed to speak at all."""
    from . import chatbot                               # it imports this module
    if config()["answer_added" if added else "answer"] and chatbot.heard() and in_turn(_confirmed if added else _answered, requester):
        chatbot.say(f"@{requester}: {message}", config()["command"].lstrip("!"))


def tell_no(requester: str, message: str, entry: dict | None = None) -> None:
    """A viewer does not get a song: the chatbot says why, and so does the overlay with the answers to requests. Nothing is said to
    somebody who is ignored by now, or whose chat line was taken off while the song was looked up."""
    from . import songboard                             # it imports this module
    if moderation.gone(moderation.asked_about()) or moderation.is_ignored(requester):
        return
    tell(requester, message)
    songboard.refused(requester, message, entry)


def _refuse(requester: str, message: str, entry: dict | None = None) -> None:
    emit("song_request_result", {"success": False, "message": message, "requester": requester}, to="dashboard")
    tell_no(requester, message, entry)


def _tell_yes(requester: str, entry: dict) -> None:
    """A viewer's song is in the queue: the same two say so, and where it stands."""
    from . import music, songboard                      # they import this module
    if moderation.gone(moderation.asked_about()):
        return
    with lock:
        song = Song.query.filter_by(video_id=entry["video_id"], is_played=False).first()
        if song is None:                                # it has gone again at this very moment
            return
        place = songboard.place_of(song)
        wait = music.seconds_until(song) if place else None
    songboard.accepted(song, place, wait)
    tell(requester, i18n.said("“{title}” is playing now.", title=song.title) if not place else i18n.said("“{title}” is up next.", title=song.title) if place == 1
         else i18n.said("“{title}” is in the queue, place {place}.", title=song.title, place=place), added=True)


def _request_job(text: str, requester: str, paid: int = 0, asked: dict | None = None) -> None:
    with moderation.about(asked or {"username": requester}):      # what is answered goes with the chat line that asked
        _request(text, requester, paid)


def _request(text: str, requester: str, paid: int) -> None:
    success, message, wanted = False, "", None
    try:
        results = [entry for entry in find(text) if entry]
        wanted = next((entry for entry in results if not entry.get("live")), None) or (results[0] if results else None)
        success, message = add_song(wanted, requester, paid=paid)
    finally:
        if paid and not success:                        # whatever went wrong: nobody pays for nothing
            db.session.rollback()
            economy.earn(requester, paid, "song request given back", counts_for_level=False)
            db.session.commit()
    if not success:
        if message:
            _refuse(requester, message, wanted)
        return
    emit("song_request_result", {"success": True, "message": message, "requester": requester}, to="dashboard")
    _tell_yes(requester, wanted)
    logger.info("Song request by %s: %s", requester, message)


def _ask(text: str, requester: str, roles: dict) -> None:
    """A viewer asks for a song. What can be said at once is said before anything is looked up."""
    settings = config()
    if requester.lower() in settings["blocked_viewers"]:
        return
    if not _may_request(settings["who"], roles, as_int(settings["fan_level"], 1, 1)):
        tell_no(requester, {"followers": i18n.said("Only followers can request songs."), "subscribers": i18n.said("Only subscribers can request songs."),
                            "fan_club": i18n.said("Only members of the Fan Club can request songs.")}      # the streamer set it so and need not hear of every try
                .get(settings["who"]) or i18n.said("Only moderators can request songs."))
        return
    full = _no_room(requester)                          # so nobody can keep the computer busy with songs that are refused anyway
    if full:
        _refuse(requester, full)
        return
    cost = as_int(settings["cost"], 0, 0)
    if cost and not economy.spend(requester, cost, "song request"):      # paid before the look-up: two quick requests cost twice
        _refuse(requester, i18n.said("A song request costs {cost} {currency}.", cost=cost, currency=economy.config_dict()["currency_name"]))
        return
    db.session.commit()
    run_async(_request_job, text, requester, cost, moderation.asked_about())


def _may_request(who: str, roles: dict, fan_level: int = 1) -> bool:
    if who == "everyone" or roles.get("moderator"):
        return True
    if who == "subscribers":
        return bool(roles.get("subscriber"))
    if who == "fan_club":
        return as_int(roles.get("fan_level")) >= fan_level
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
                take_out(song)
                db.session.commit()
                broadcast()
        return True
    if first == ["!skip"]:
        if roles.get("moderator"):
            with lock:
                _end_current()
                db.session.commit()
            broadcast()
        return True
    if not settings["enabled"] or not message.lower().startswith(command + " "):
        return False
    text = message[len(command):].strip()
    if text:
        with moderation.about({**event, "username": username}):
            _ask(text, username, roles)
    return True


def _end_current() -> None:
    """Somebody ends the song that plays. Not committed."""
    from . import music                                 # it imports this module
    song = music.playing()
    if song:
        music.cut_short(song)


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
        if "fan_level" in data:
            changes["fan_level"] = as_int(data["fan_level"], 1, 1, 1000)
        if "volume" in data:
            changes["volume"] = as_int(data["volume"], 100, 0, 100)
        for key in ("here", "hold_spotify", "wait_spotify", "in_spotify", "log_spotify", "show_spotify", "panel", "answer", "answer_added", "show_next", "show_answers", "speech_words"):
            if key in data:
                changes[key] = bool(data[key])
        for key in ("look_next", "look_answers"):
            if key in data:
                changes[key] = str(data[key] or "")[:50]
        for key in ("blocked_words", "blocked_viewers"):
            if key in data:
                lines = [line.strip()[:60] for line in re.split(r"[,\n]", data[key] if isinstance(data[key], str) else "\n".join(map(str, data[key] or [])))]
                changes[key] = [line.lstrip("@").lower() if key == "blocked_viewers" else line for line in lines if line.strip("@")][:300]
        with telling:
            if data.get("look"):
                get_settings().theme = str(data["look"])[:50]
                db.session.commit()
            cfg_update("songs", changes, DEFAULTS)
            updated = public()
            emit("music_settings", updated, to="dashboard")
        if changes.get("show_answers") is False:
            emit("song_replies_away", {})                # those that are up go at once
        return ok(config=updated)
    return ok(config=public())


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
            _end_current()                             # it was played, so it stays in the history
            for song in Song.query.filter_by(is_played=False, is_playing=False).all():
                take_out(song)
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
            if song and song.is_playing:
                _end_current()
            elif song and not song.is_played:
                take_out(song)
            db.session.commit()
    elif action == "first":                            # it plays before everything else that waits
        with lock:
            song = db.session.get(Song, as_int(data.get("id"), 0))
            if song is None or song.is_played:
                return fail("That song is not in the queue any more.")
            to_front(song)
            from . import music                        # it imports this module
            music.wanted(song)
    else:
        return fail("Unknown action.")
    broadcast()
    return ok()


@app.route("/api/mark_played", methods=["POST"])
def api_mark_played():
    """The player says that a song is over, or with ``failed`` that YouTube does not let it play."""
    data = body()
    with lock:
        song = db.session.get(Song, as_int(data.get("id"), 0))
        if song and data.get("failed"):
            if song.is_playing:                        # else another scene has said so already
                from . import music                    # it imports this module
                music.could_not_play(song)
        elif song and song.is_playing:                 # else another scene has said so already, or it still waits
            song.is_played, song.is_playing = True, False
            db.session.commit()
            broadcast()
    return ok()


@app.route("/api/songs/block", methods=["POST"])
def api_songs_block():
    """Never play this song again: {id} of one in the queue or the history. With {video_id, allow} it may be requested again."""
    data = body()
    with lock:
        blocked = config()["blocked_songs"]
        if data.get("allow"):
            blocked = [entry for entry in blocked if entry.get("video_id") != str(data.get("video_id"))]
        else:
            song = db.session.get(Song, as_int(data.get("id"), 0))
            if song is None:
                return fail("That song is not in the queue any more.")
            others = [entry for entry in blocked if entry.get("video_id") != song.video_id]
            if len(others) >= BLOCKED_MOST and SECOND_DOOR in request.environ:      # the oldest one makes room, but a phone does not get to empty the list like that
                return fail("The Companion cannot do that. Use the computer for it.")
            blocked = others[1 - BLOCKED_MOST:] + [{"video_id": song.video_id, "title": song.title}]
            for waiting in Song.query.filter_by(video_id=song.video_id, is_played=False, is_playing=False).all():
                take_out(waiting)
            if song.is_playing:
                _end_current()
            db.session.commit()
            broadcast()
        with telling:
            cfg_update("songs", {"blocked_songs": blocked}, DEFAULTS)
            updated = public()
            emit("music_settings", updated, to="dashboard")
    return ok(config=updated)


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
    cover = state["cover"] if state["cover"].startswith("https://") else "/static/icon-96.png"
    db.session.add(Song(title=state["title"][:255], video_id=state["uri"] or "spotify:", thumbnail_url=cover[:255], requester="", is_played=True, platform="spotify",
                        duration=int(state["duration"] or 0), channel=(state["artist"] or "Unknown")[:255], played_at=started))
    db.session.commit()
    emit("history_update", {}, to="dashboard")


@app.route("/api/history")
def api_history():
    page = as_int(request.args.get("page"), 1, 1, 10_000_000)
    limit = as_int(request.args.get("limit"), 50, 1, 200)
    search = (request.args.get("search") or "").strip().lower()[:100]
    query = Song.query.filter_by(is_played=True, is_deleted=False)
    if search:
        query = query.filter(db.or_(db.func.lower(Song.title).contains(search, autoescape=True), db.func.lower(Song.requester).contains(search, autoescape=True)))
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
        db.session.commit()                              # the search takes its time: meanwhile somebody else can have this line to the database
        found = yt_search(f"{entry['title']} {entry['channel'] if entry['channel'] != 'Unknown' else ''}".strip(), 1)      # without the app its YouTube version
        entry = found[0] if found else {}
    success, message = add_song(entry, _host_name(), by_host=True)
    return ok(title=message) if success else fail(message)


@app.route("/api/charts")
def api_charts():
    spans = {"today": timedelta(days=1), "week": timedelta(weeks=1), "month": timedelta(days=30),
             "3months": timedelta(days=90), "6months": timedelta(days=180), "year": timedelta(days=365)}
    query = Song.query.filter(Song.is_played.is_(True), Song.cancelled.isnot(True), Song.requester != "")      # the charts are about requests that were played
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
