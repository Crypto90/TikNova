"""Who is heard, and the controls for it.

Requested songs are played by a page (templates/widget.html): the browser source in OBS or, when none is open there, an unseen
one inside the dashboard. So requests also work for somebody who streams from a phone and has TikNova running on a computer with
speakers. Only one page plays: it holds the seat, OBS comes first, and a page that takes over goes on where the other one was.

A song can also be one for the Spotify app (tiknova/spotify.py). Then this module starts it there, watches it and ends it. While a
page plays a song, Spotify's own music is paused and goes on afterwards, so two songs are never heard at once. The streamer
decides whether a request starts at once or lets the song in Spotify finish first. What the streamer does by hand always wins.
"""
import threading
import time

from flask import request

from . import i18n, songs, spotify
from .core import VERSION, PlaybackState, Song, app, as_int, body, db, emit, fail, get_settings, logger, notify, ok, page_here
from .core import now as utc

SILENT_AFTER = 8       # seconds without a word from the player in OBS: it is closed
HERE_SILENT_AFTER = 75 # the same for the dashboard: a browser lets a page in the background speak only once a minute
START_WITHIN = 12      # seconds the Spotify app has to begin with a song
NO_LENGTH = 600        # seconds a request waits at most for a song whose length Spotify does not say
PAUSE = 4              # seconds Spotify may be silent, for example while it loads the next song, before its music counts as stopped
clock = time.monotonic

_lock = songs.lock
_pages: dict[str, dict] = {}
_seat = ""
_FRESH = {"song": 0, "position": 0.0, "duration": 0.0, "at": 0.0, "blocked": False}
_now = dict(_FRESH)
_seek = {"n": 0, "to": 0.0}
_app = {"song": 0, "since": 0.0, "before": "", "mark": "", "left": None, "was_playing": False, "seen": 0.0, "wait": 0.0, "tries": 0, "fits": False}      # the request that plays in the Spotify app
_NO_TURN = {"open": False, "mark": "", "uri": "", "since": 0.0, "left": None, "end": 0.0, "seen": -1e9, "asked": -1e9}
_turn = dict(_NO_TURN)      # the streamer's own song that a request lets finish. "open": it is the requests' turn, until none is left
_quiet_since = 0.0
_left = {"id": 0}      # songs up to this number were waiting when TikNova was started: on this computer they wait for the streamer
_own = {"mark": "", "since": None, "heard": 0.0, "at": 0.0, "listed": False}      # the streamer's own music in Spotify
LISTED_AFTER = 20      # seconds a song has to be heard before it counts as played, and before the viewer who paid for it had something from it
STUCK_AFTER = 12       # seconds: a player that does not get to YouTube says so every five
_stuck: dict[str, float] = {}      # pages that wait for YouTube, and when they said so
_told = {"stuck": False}
_watching: dict[str, float] = {}      # pages in OBS that show titles but cannot play yet, and when they asked
_air = {"key": "", "id": int(time.time())}      # what the player in OBS shows. Every change gets a number no page has seen, also after a restart of TikNova
_over = {"mark": "", "at": -1e9}      # the last request in the Spotify app, as Spotify calls it, and when it was still on


def forget() -> None:
    """Back to the start (used by the tests)."""
    global _seat, _quiet_since
    with _lock:
        for name in _pages:
            page_here("songs " + name, "")
        _pages.clear()
        _seat, _quiet_since = "", 0.0
        _left["id"] = 0
        _now.update(_FRESH)
        _seek.update(n=0, to=0.0)
        _app.update(song=0, since=0.0, before="", mark="", left=None, was_playing=False, seen=0.0, wait=0.0, tries=0, fits=False)
        _turn.update(_NO_TURN)
        _own.update(mark="", since=None, heard=0.0, at=0.0, listed=False)
        for name in _watching:
            page_here("songs " + name, "")
        _watching.clear()
        _stuck.clear()
        _told["stuck"] = False
        _air["key"] = ""
        _over.update(mark="", at=-1e9)


# ── The seat ─────────────────────────────────────────────────────────────────


def where() -> str:
    """Which kind of page plays the songs: "obs", "here" (the dashboard) or "" when none is open."""
    page = _pages.get(_seat)
    return "" if page is None else "here" if page["here"] else "obs"


def _drop_silent(now: float) -> None:
    global _seat
    for name in [name for name, page in _pages.items() if now - page["seen"] > (HERE_SILENT_AFTER if page["here"] else SILENT_AFTER)]:
        del _pages[name]
        page_here("songs " + name, "")
    for name in [name for name, seen in _watching.items() if now - seen > SILENT_AFTER]:
        del _watching[name]
        page_here("songs " + name, "")
    if _seat not in _pages:
        _seat = next((name for name, page in _pages.items() if not page["here"]), "")


def _sit_down(name: str, here: bool, now: float) -> bool:
    """A page asks for work. True if it is the one that plays."""
    global _seat
    before = where()
    _pages[name] = {"here": here, "seen": now}
    _stuck.pop(name, None)
    _watching.pop(name, None)
    if not here:
        page_here("songs " + name, "songs")           # the Overlays tab says that it is open
    _drop_silent(now)
    holder = _pages.get(_seat)
    if holder is None or (holder["here"] and (not here or now - holder["seen"] > SILENT_AFTER)):
        _seat = name
    if where() != before:
        emit("music_player", {"where": where()}, to="dashboard")
        _tell_stuck(now)
    return _seat == name


def stuck(now: float) -> bool:
    """A player is open but does not get to YouTube, and no other one plays."""
    return not where() and any(now - said <= STUCK_AFTER for said in _stuck.values())


def _tell_stuck(now: float) -> None:
    if stuck(now) != _told["stuck"]:
        _told["stuck"] = not _told["stuck"]
        emit("music_stuck", {"stuck": _told["stuck"]}, to="dashboard")


# ── The queue ────────────────────────────────────────────────────────────────


def playing() -> Song | None:
    return Song.query.filter_by(is_playing=True).first()


def _next() -> Song | None:
    """The first waiting song that somebody here can play."""
    for song in Song.query.filter_by(is_played=False, is_playing=False).order_by(songs.ORDER).limit(50):
        if ((song.platform == "spotify" and spotify.ready()) or (song.platform != "spotify" and _seat)) and not _unasked(song):
            return song
    return None


def _unasked(song: Song) -> bool:
    """A song from the last time must not sound out of the speakers just because TikNova was opened. In OBS it goes on as ever."""
    return song.id <= _left["id"] and (song.platform == "spotify" or where() == "here")


def _put_back(song: Song) -> None:
    song.is_playing, song.played_at = False, None
    db.session.commit()
    songs.broadcast()


def wanted(song: Song) -> None:
    """The streamer has asked for a song that waits. If it is one from the last time, those need not wait any longer."""
    if song.id <= _left["id"]:
        _play_the_rest()


def _play_the_rest() -> None:
    if _left["id"]:
        _left["id"] = 0
        emit("music_left", {"id": 0}, to="dashboard")


def _begin(song: Song) -> None:
    song.is_playing, song.played_at = True, utc()
    db.session.commit()
    if song.platform == "spotify" or songs.config()["hold_spotify"]:      # else it plays beside the streamer's music and has taken nobody's turn
        _turn["open"] = True
    _now.update(_FRESH, song=song.id, at=clock())
    songs.broadcast()


def _finish(song: Song) -> None:
    song.is_played, song.is_playing = True, False
    db.session.commit()
    _now.update(_FRESH)
    songs.broadcast()


def _heard(song: Song) -> bool:
    """Whether enough of it was heard to be worth a viewer's coins."""
    if _now["song"] == song.id and _now["duration"]:
        return _now["position"] >= LISTED_AFTER
    return bool(where()) and _seconds_since(song) >= LISTED_AFTER      # a page from before an update does not say how far it is


def _seconds_since(song: Song) -> float:
    return (utc() - song.played_at).total_seconds() if song.played_at else 0.0


def cut_short(song: Song) -> None:
    """Somebody ends the song that plays. Whoever paid for it and heard next to nothing gets the coins back. Not committed."""
    if not _heard(song):
        songs.give_back(song)
    song.is_played, song.is_playing = True, False


def _cut(song: Song) -> None:
    cut_short(song)
    _finish(song)


def _drop(song: Song, reason: str = "") -> None:
    """It could not be played at all."""
    requester, paid = song.requester, song.paid
    songs.take_out(song)
    db.session.commit()
    _now.update(_FRESH)
    songs.broadcast()
    if requester and requester != songs._host_name():
        songs.tell_no(requester, (reason or i18n.said("Your song cannot be played here.")) + (" " + i18n.said("Your coins are back.") if paid else ""),
                      {"title": song.title, "channel": song.channel, "thumbnail_url": song.thumbnail_url})


def could_not_play(song: Song) -> None:
    """YouTube refuses to play it outside its own page, or it is gone."""
    if _heard(song):
        _finish(song)
        return
    notify(f"“{song.title}” cannot be played outside YouTube, so it was skipped.", "info")
    _drop(song)


def _goes_on_too_long(song: Song, limit: int) -> bool:
    """Its length was not known when a viewer asked for it (a live stream has none), and now it passes the limit."""
    return bool(limit) and max(_now["position"], _now["duration"]) > max(limit, song.duration or 0) + 5 and song.requester != songs._host_name()


def paused() -> bool:
    state = PlaybackState.query.first()
    return bool(state and state.state == "paused")


def _set_paused(value: bool) -> None:
    state = PlaybackState.query.first()
    if not state:
        state = PlaybackState()
        db.session.add(state)
    if (state.state == "paused") != value:
        state.state = "paused" if value else "playing"
        db.session.commit()
        songs.broadcast()


def _tell(song: Song) -> None:
    emit("music_position", {"song": song.id, "position": _now["position"], "duration": _now["duration"], "blocked": _now["blocked"], "paused": paused()}, to="dashboard")


def _own_song() -> dict | None:
    """The streamer's own song in Spotify, if it is one for the stream."""
    state = spotify.snapshot()
    if not songs.config()["show_spotify"] or not spotify.seen_lately() or not state["playing"] or not state["title"] or state["ad"]:
        return None
    if spotify.mark(state) == _over["mark"] and clock() - _over["at"] < 8:
        return None                                    # a request that is over, and Spotify has not stopped yet
    return state


def cover_of(song: Song) -> str:
    return song.thumbnail_url or ("/static/icon-96.png" if song.platform == "spotify" else songs._thumb(song.video_id))


def heard(song: Song | None) -> tuple[str, bool, dict] | None:
    """What sounds at this moment: a key that no other song has, whether it is the streamer's own in Spotify, and what viewers read
    of it. ``song`` is the request whose turn it is. None: nothing is heard."""
    unheard = song is not None and song.platform != "spotify" and not where()      # it waits for a player that reaches YouTube
    own = _own_song() if song is None or paused() or unheard else None
    if own is not None:
        return "own " + spotify.mark(own), True, {"title": own["title"], "requester": "", "artist": own["artist"], "thumbnail_url": own["cover"] or "/static/icon-96.png"}
    if song is None or unheard:
        return None
    return (f"request {song.id} {song.created_at}", False,      # a number alone is given again after the charts were reset
            {"title": song.title, "requester": song.requester, "artist": song.channel or "", "thumbnail_url": cover_of(song)})


def _on_air(song: Song | None) -> dict | None:
    """The title for the player in OBS: the request that plays, or else what the streamer plays in Spotify. ``id`` is another one at
    every change, whoever or whatever made it, and the page shows a title when it sees a new one."""
    found = heard(song)
    if found is None:
        return None
    key, own, shown = found
    if spotify.settling() if own else paused() and key != _air["key"]:
        return None                                    # a moment later it is clear what plays; or it waits, and nobody hears it: Spotify is only silent for a moment
    if key != _air["key"]:
        _air.update(key=key, id=_air["id"] + 1)
    return {"id": _air["id"], "own": own, **shown}


def seconds_until(song: Song) -> int | None:
    """How long it takes until this waiting song begins, or None when nobody can say: something is paused, a length is not known,
    or a song before it cannot be played right now."""
    queue = Song.query.filter_by(is_played=False, is_playing=False).order_by(songs.ORDER).all()
    if song not in queue:
        return None
    before, first = queue[:queue.index(song)], queue[0]
    if paused() or any(_unasked(one) or not (spotify.ready() if one.platform == "spotify" else where()) for one in [*before, song]) or not all(one.duration for one in before):
        return None
    left, current = 0.0, playing()
    if current is not None:
        known = _now["song"] == current.id and _now["duration"]
        length, at = (_now["duration"], _now["position"] + clock() - _now["at"]) if known else (current.duration, _seconds_since(current))
        if not length or (current.platform != "spotify" and not where()) or (known and _now["blocked"]):
            return None
        left = max(0.0, length - at)
    elif _own_song_first(first):
        state = spotify.snapshot()
        if not state["duration"]:
            return None
        left = max(0.0, state["duration"] - state["position"])
    return int(left + sum(one.duration for one in before))


@app.route("/api/widget_sync")
def api_widget_sync():
    """A player page says how far it is and asks what to do. Called every second and a half."""
    now = clock()
    settings = songs.config()
    here = request.args.get("here") == "1"
    look = get_settings().theme or "modern"

    def title(song: Song | None) -> dict | None:
        """For pages that people see. One from before version 2.3.6 brings up the title of a song that it plays itself."""
        shown = None if here else _on_air(song)
        return shown if shown and (request.args.get("titles") or (song is not None and song.platform == "spotify" and not shown["own"])) else None

    with _lock:
        if request.args.get("waiting"):                # it is open but YouTube is out of reach, or not there "yet", so it cannot ask for a song
            if not here:
                name = str(request.args.get("page") or "obs")[:40]
                _watching[name] = now
                page_here("songs " + name, "songs")
            if request.args["waiting"] != "yet" and (not here or settings["here"]):
                _stuck[str(request.args.get("page") or "obs")[:40]] = now
                _tell_stuck(now)
            return ok(version=VERSION, language=i18n.audience(), look=look, playback_state="paused" if paused() else "playing", show=title(playing()))
        if request.args.get("bye"):                    # the dashboard is closed or loaded again: the next page need not wait for it
            name = str(request.args.get("page") or "")[:40]
            if name in _pages and _pages[name]["here"]:      # a player in OBS says goodbye at every change of scene; its pause is short
                del _pages[name]
                _drop_silent(now)
            return ok()
        if here and not settings["here"]:
            mine = seated = False
        else:
            seated = _sit_down(str(request.args.get("page") or "obs")[:40], here, now)
            mine = seated or not here                # every player in OBS shows and plays the song, so there can be one in each scene
        answer = {"version": VERSION, "language": i18n.audience(), "look": look, "command": "stop", "playback_state": "paused" if paused() else "playing", "volume": settings["volume"], "seek": dict(_seek)}
        if not mine:
            return ok(**answer)
        song = playing()
        if song is not None and here and _unasked(song):
            _put_back(song)
            song = None
        if song is None:
            first = _next()
            if first is None or first.platform == "spotify" or (settings["hold_spotify"] and not paused() and (_own_song_first(first) or not spotify.hold())):
                return ok(**answer, show=title(None))      # nothing to do, Spotify may finish its song or is just being paused: a later question gets the song
            song = first
            _begin(song)
        elif song.platform == "spotify":              # the app plays it, the player in OBS still says what it is
            return ok(**answer, show=title(song))
        elif "page" in request.args and as_int(request.args.get("song"), 0) != song.id and settings["hold_spotify"] and not paused() and not spotify.hold():
            return ok(**answer)                      # the page does not play it yet, and Spotify may have gone on meanwhile
        if _now["song"] != song.id:
            _now.update(_FRESH, song=song.id)
        jumped = as_int(request.args.get("seek"), _seek["n"], 0) >= _seek["n"]      # False: it does not know of the last jump yet
        if seated and as_int(request.args.get("song"), 0) == song.id and jumped:
            _now.update(position=float(as_int(request.args.get("position"), 0, 0, 86400)), duration=float(as_int(request.args.get("duration"), 0, 0, 86400)),
                        at=now, blocked=request.args.get("blocked") == "1")
            if _goes_on_too_long(song, settings["max_duration"]):
                notify(f"“{song.title}” is longer than you allow, so it was ended.", "info")
                if _seconds_since(song) < LISTED_AFTER:
                    _drop(song, i18n.said("That song is too long."))
                else:
                    _finish(song)
                return ok(**answer)
            if _now["duration"] and not song.duration:
                song.duration = int(_now["duration"])
                db.session.commit()
            _tell(song)
        answer.update(command="play", start=_now["position"] if _now["position"] > 3 else 0,
                      song={"id": song.id, "title": song.title, "video_id": song.video_id, "requester": song.requester, "thumbnail_url": song.thumbnail_url})
        return ok(**answer, show=title(song))


# ── The streamer's own song goes first ───────────────────────────────────────


def _own_song_first(song: Song) -> bool:
    """Whether this request has to wait because the streamer's own music plays in Spotify and may finish its song."""
    settings = songs.config()
    if _turn["open"] or not settings["wait_spotify"] or not (song.platform == "spotify" or settings["hold_spotify"]):
        return False
    state = spotify.snapshot()
    return state["playing"] or (state["running"] and clock() - _turn["seen"] < (PAUSE if state["title"] else 10))      # 10: it did not answer this time, no reason to cut in


def _let_finish(song: Song | None, now: float) -> float:
    """Follow the streamer's own song while a request waits for its end. Returns when to look again, or 0 when requests may start.
    From then on it is their turn until none is left, so several in a row do not each wait for another song."""
    if song is None:
        if now - _turn["asked"] > 30 or not Song.query.filter_by(is_played=False).first():      # else play was pressed, and the player is just being opened
            _turn.update(_NO_TURN)
        return 0.0
    if _turn["open"] or not songs.config()["wait_spotify"]:
        return 0.0
    state = spotify.refresh()
    if state["playing"]:
        _turn["seen"] = now
    if not _own_song_first(song):
        if _turn["mark"]:                              # it was waited for, and then somebody stopped it or the list came to its end
            _turn["open"] = True
            _wake(song)
        return 0.0
    if not state["playing"]:
        return 0.5
    mark, left = spotify.mark(state), state["duration"] - state["position"] if state["duration"] else None
    if not _turn["mark"]:
        _turn.update(mark=mark, uri=state["uri"], since=now, left=None, end=0.0)
    elif mark == _turn["mark"] or (state["uri"] and state["uri"] == _turn["uri"]):
        again = _turn["left"] is not None and _turn["left"] < 4 and state["position"] < 4 and state["duration"] > 8      # it is set to repeat
        _turn["end"] = (_turn["end"] or now) if left is not None and left < 0.2 else 0.0      # the same, where the time is counted here
        if again or (_turn["end"] and now - _turn["end"] >= 3) or (left is None and now - _turn["since"] > NO_LENGTH):
            _turn["open"] = True
        elif now - _turn["since"] >= 3:                # before that, the time may still be the one of the song before
            _turn["left"] = left
    elif spotify.picked():                             # not its end: the streamer has chosen another one, and that one is let finish
        _turn.update(mark=mark, uri=state["uri"], since=now, left=None, end=0.0)
    else:
        _turn["open"] = True
    if not _turn["open"]:
        return 0.25 if left is not None and left < 2.5 else 1.0
    if song.platform == "spotify" or spotify.hold():
        _wake(song)
    return 0.0


def _wake(song: Song) -> None:
    """A page in the background asks for work only once a minute."""
    if song.platform != "spotify":
        emit("music_ask", {}, to="dashboard")


# ── Songs in the Spotify app ─────────────────────────────────────────────────


def _begin_in_app(song: Song, follows: bool = False) -> None:
    """``follows``: right after another request, so what the app plays at this moment is not the streamer's own music."""
    state = spotify.snapshot()
    _app.update(song=song.id, since=clock(), before=spotify.mark(state), mark="", left=None, seen=clock(), fits=False, was_playing=_app["was_playing"] if follows else state["playing"] or spotify.held())
    _begin(song)
    _set_paused(False)
    try:
        spotify.play(song.video_id)
    except spotify.SpotifyError as error:
        logger.warning("Spotify could not start a request: %s", error)
        if _app["tries"] < 5:                          # it may just be starting: the song keeps its place
            _app.update(song=0, was_playing=False, tries=_app["tries"] + 1, wait=clock() + 5)
            _put_back(song)
            return
        notify("Spotify did not start the requested song, so it was skipped.", "error")
        _app.update(song=0, was_playing=False, tries=0, wait=clock() + 5)
        _drop(song)
        return
    _app["tries"] = 0


def _end_in_app(song: Song, never_began: bool = False) -> None:
    """The song is over. The app would go on with something of its own choice, so it is stopped unless music was playing there before."""
    _app.update(song=0, mark="")
    if never_began:
        _drop(song)
    else:
        _finish(song)
    follower = _next()
    if follower is not None and follower.platform == "spotify":
        _begin_in_app(follower, follows=True)
        return
    if not _app["was_playing"]:                        # else hold() pauses it for a song on a page, and it goes on afterwards
        spotify.hush()
    _app["was_playing"] = False


def _leave_app() -> None:
    """Our song was cut short, so the app still plays it."""
    was = _app["was_playing"]
    _app.update(song=0, mark="", was_playing=False)
    if was:
        spotify.quietly("next")
    else:
        spotify.hush()


def _watch_app(song: Song, now: float) -> float:
    """Follow a request in the Spotify app. Returns when to look again."""
    if _app["song"] != song.id:                        # TikNova was restarted in the middle of it: never start music unasked
        _put_back(song) if _unasked(song) else _cut(song)
        return 1.0
    state = spotify.refresh()
    mark = spotify.mark(state)
    if not mark and state["running"] and now - _app["seen"] < 10:
        return 1.0                                     # it did not answer this time: no reason to end the song
    _app["seen"] = now
    if state["ad"]:                                    # comes before our song on a free account
        _app["since"] = now
        if not _app["mark"]:
            return 1.0
    if not _app["mark"]:
        if state["playing"] and mark and (spotify.is_track(state, song.video_id) or (mark != _app["before"] and (not state["uri"] or now - _app["since"] > 3))):
            _app["mark"] = mark                        # the first thing it plays after being told is our song, whatever it calls it
        elif now - _app["since"] > START_WITHIN:
            logger.warning("The Spotify app did not start %r", song.title)
            notify("Spotify did not start the requested song, so it was skipped.", "error")
            _end_in_app(song, never_began=True)
            return 0.3
        else:
            return 0.4
    _over.update(mark=_app["mark"], at=now)
    fitted = _app["fits"]
    if not _app["fits"]:                               # the title can be new and the time still that of the song before, which may have been at its end
        _app["fits"] = state["position"] <= now - _app["since"] + 5 or now - _app["since"] > 10
        if not _app["fits"]:
            state.update(position=0.0, duration=0.0)
    left = (state["duration"] or 0) - state["position"]
    # Some versions play the same song again at its end, or stop at its beginning. Both mean: it is over.
    if mark != _app["mark"] and not state["ad"] and (not fitted or (_app["left"] or 0) > 15):      # not its end (it has just begun, or a crossfade, which takes 12 s at most): the streamer chose something else
        _app.update(song=0, mark="", was_playing=False)
        _cut(song)
        _set_paused(True)
        return 1.0
    again = _app["left"] is not None and _app["left"] < 4 and state["position"] < 4 and state["duration"] > 8
    _app["left"] = left if state["duration"] else None
    if again or mark != _app["mark"] or not state["running"] or (not state["playing"] and state["duration"] and left < 1.5):
        _end_in_app(song)
        return 0.3
    _now.update(song=song.id, position=state["position"], duration=state["duration"], at=now, blocked=False)
    _set_paused(not state["playing"])
    _tell(song)
    return 0.25 if state["playing"] and 0 < left < 2.5 else 1.0


def _note_own(now: float) -> None:
    """Remember what the streamer plays in Spotify, for the song history. A song that is skipped at once is not worth a line."""
    state = spotify.snapshot()
    name = spotify.mark(state) if state["title"] and not state["ad"] else ""
    if name != _own["mark"]:
        _own.update(mark=name, since=None, heard=0.0, at=now, listed=False)
    if not name or not state["playing"]:
        _own["at"] = now
        return
    if _own["since"] is None:
        _own["since"] = utc()
    _own.update(heard=_own["heard"] + max(0.0, now - _own["at"]), at=now)
    if _own["heard"] >= LISTED_AFTER and not _own["listed"]:
        _own["listed"] = True
        if songs.config()["log_spotify"]:
            songs.log_own(state, _own["since"])


def tick(now: float | None = None) -> float:
    """Once a second: see who is still there, start and end songs in the Spotify app, let Spotify go on. Needs an app context."""
    global _quiet_since
    now = clock() if now is None else now
    with _lock:
        before = where()
        _drop_silent(now)
        if where() != before:
            emit("music_player", {"where": where()}, to="dashboard")
        _tell_stuck(now)
        song = playing()
        if _app["song"] and (song is None or song.id != _app["song"]):
            _leave_app()                               # ended by the Songs tab, the dock or !skip
        if song is not None and song.platform == "spotify":
            return _watch_app(song, now)
        if song is not None and _seat:
            _quiet_since = 0.0
            _note_own(now)
            if songs.config()["hold_spotify"] and spotify.taken_back():                   # the streamer pressed play in Spotify: then that is what they want to hear
                _set_paused(True)
            return 1.0
        first = _next() if song is None else None      # a song nobody plays any more, because its page was closed, stays where it is
        if song is None and not paused():
            wait = _let_finish(first, now)
            if wait:
                _note_own(now)
                return wait
        if first is not None and first.platform == "spotify" and not paused() and now >= _app["wait"]:
            _begin_in_app(first)
            return 0.4
        _note_own(now)
        if first is None and spotify.held():
            _quiet_since = _quiet_since or now
            if now - _quiet_since > 2:                 # not between two requests
                spotify.release()
        return 1.0


def _loop() -> None:
    from . import songboard                             # it imports this module
    while True:
        wait = 1.0
        try:
            with app.app_context():
                wait = tick()
        except Exception:  # noqa: BLE001
            logger.exception("The music watcher failed")
            wait = 3.0
        try:                                            # on its own: a list that was held back is sent here, whatever happened to the music
            with app.app_context():
                songboard.look()                       # the list of the next songs on the stream follows Spotify, the settings and the players as well
        except Exception:  # noqa: BLE001
            logger.exception("The list of the next songs could not be sent")
        time.sleep(wait)


def start_background() -> None:
    with app.app_context():
        _left["id"] = db.session.query(db.func.max(Song.id)).filter(Song.is_played.is_(False)).scalar() or 0
    threading.Thread(target=_loop, name="tiknova-music", daemon=True).start()


# ── What the dashboard does with it ──────────────────────────────────────────


def _jump(song: Song, to: float) -> None:
    to = max(0.0, min(to, (_now["duration"] or to) if _now["song"] == song.id else to))
    if song.platform == "spotify":
        spotify.control("seek", to)
        return
    _seek.update(n=_seek["n"] + 1, to=to)
    _now.update(position=to)
    _tell(song)


def control(action: str, value=None) -> str | None:
    """Carry out one press of a button. Returns what is wrong, or None."""
    with _lock:
        song = playing()
        if action in ("toggle", "play", "pause"):
            stop = (song is not None and not paused()) if action == "toggle" else action == "pause"
            if not stop:
                _play_the_rest()
                if song is None:                       # pressed while a request waits for the end of a song in Spotify: now
                    _turn.update(open=True, asked=clock())
                    emit("music_ask", {}, to="dashboard")
            if song is not None and song.platform == "spotify":
                spotify.control("pause" if stop else "play")
            elif not stop and song is not None and songs.config()["hold_spotify"]:
                spotify.hold()
            _set_paused(stop)
        elif action == "skip":
            if song is not None:
                _cut(song)
                if song.platform == "spotify":
                    _leave_app()
        elif action == "seek":
            if song is None:
                return "Nothing is playing."
            _jump(song, float(as_int(value, 0, 0, 86400)))
        elif action == "play_now":
            chosen = db.session.get(Song, as_int(value, 0))
            if chosen is None or chosen.is_played:
                return "That song is not in the queue any more."
            if chosen.platform == "spotify" and not spotify.ready():
                return "Spotify cannot play requests right now."
            _play_the_rest()
            ours = song is not None and song.platform == "spotify"
            if song is not None and song.id != chosen.id:
                cut_short(song)
                db.session.commit()
            if chosen.platform == "spotify":
                songs.to_front(chosen)                 # if Spotify is only just starting, it is tried again before the others
                _begin_in_app(chosen, follows=ours)
            else:
                if ours:
                    _app.update(song=0, mark="", was_playing=False)
                    spotify.hush()
                elif songs.config()["hold_spotify"]:
                    spotify.hold()
                _begin(chosen)
                _set_paused(False)
        else:
            return "Unknown action."
    return None


@app.route("/api/music")
def api_music():
    """Everything the music panel shows."""
    with _lock:
        song = playing()
        current = dict(_now) if song is not None and _now["song"] == song.id else dict(_FRESH, song=song.id if song else 0)
        waits = stuck(clock())
    current.pop("at")
    return ok(queue=songs.queue(), playback_state="paused" if paused() else "playing", where=where(), stuck=waits, position=current, settings=songs.public(), left=_left["id"], spotify=spotify.public())


@app.route("/api/music/<action>", methods=["POST"])
def api_music_action(action):
    try:
        problem = control(action, body().get("value"))
    except spotify.SpotifyError as error:
        return fail(str(error))
    return fail(problem) if problem else ok()
