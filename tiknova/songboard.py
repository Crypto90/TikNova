"""What viewers see of the song requests, besides the title in the player.

Two overlays stand on this. "Next Songs" (templates/overlays/nextsongs.html) is the list: what plays, what comes next and who asked
for it, how many wait, and what a viewer types to get a song. "Song Request Answers" (templates/overlays/songreply.html) tells a
viewer that a song is in the queue and at which place, or why it is not.

Neither keeps anything of its own. The list is read from the queue every time (tiknova/songs.py) and from what is really heard
(music.heard), so it is right whatever changed it: a viewer, the dashboard, the Companion, a rule, Spotify or the end of a song. It is
sent whenever it differs from what was sent last: at once when the queue changes, and once a second for everything else. Of several
changes within a second the first one is sent at once and the last one a moment later.
"""
import threading
import time

from . import economy, i18n, moderation, music, songs, spotify
from .core import Song, app, body, emit, fail, get_settings, has_role, ok

ROWS_MOST = 10                                          # songs the list can show
CALM = 0.9                                              # seconds between two lists: cards that change their colours, come or go many times a second are a danger for some people, and a phone in the wrong hands could ask for it
_lock = threading.Lock()                                # for the two below, held for a moment only
_last = {"board": None, "n": int(time.time() * 1000), "at": -CALM}      # what the pages were sent last, and when. The number grows with every change, also over a restart
_refusals: dict[str, float] = {}                        # when a viewer was last told no on the stream


def forget() -> None:
    """Back to the start (used by the tests)."""
    with _lock:
        _last.update(board=None, at=-CALM)
    _refusals.clear()


def _look(settings: dict, overlay: str) -> str:
    """One look for everything, that of the player, unless the streamer chose another one for this overlay."""
    return settings["look_" + overlay] or get_settings().theme or "modern"


# ── The list ─────────────────────────────────────────────────────────────────


def _waiting(playing: Song | None, found):
    """The requests that are still to come, in their order: those that stand in front of the queue, and the queue. One whose turn it
    is but that nobody hears comes first: no player is open, or it is paused and the streamer plays something of their own."""
    ahead = [playing] if playing is not None and (found is None or found[1]) else []
    return ahead, Song.query.filter_by(is_played=False, is_playing=False).order_by(songs.ORDER)


def place_of(song: Song) -> int:
    """At which place a song waits. 1 is the next one, 0 the one that plays."""
    playing = music.playing()
    ahead, rest = _waiting(playing, music.heard(playing))
    numbers = [one.id for one in [*ahead, *rest]]
    return numbers.index(song.id) + 1 if song.id in numbers else 0


def _artist(name: str | None) -> str:
    return name if name and name != "Unknown" else ""


def _row(song: Song) -> dict:
    return {"id": song.id, "title": song.title, "artist": _artist(song.channel), "requester": song.requester, "cover": music.cover_of(song), "duration": song.duration or 0}


def board() -> dict:
    """Everything the list shows. Needs an app context."""
    settings = songs.config()
    with songs.lock:
        playing = music.playing()
        found = music.heard(playing)
        ahead, rest = _waiting(playing, found)
        rows = [_row(song) for song in [*ahead, *rest.limit(ROWS_MOST)]][:ROWS_MOST]
        waiting = len(ahead) + rest.count()
        now = None
        if found is not None:
            key, own, shown = found
            now = {"key": key, "own": own, "title": shown["title"], "artist": _artist(shown["artist"]), "requester": shown["requester"], "cover": shown["thumbnail_url"],
                   "paused": not own and music.paused()}
            before = (_last["board"] or {}).get("now")
            if own and before and spotify.settling():     # a moment later it is clear what plays, and whether its artist is known
                now = before
        taken = waiting + (1 if playing is not None and not ahead else 0)      # as the limit of the queue counts
    return {"now": now, "next": rows, "waiting": waiting, "full": bool(settings["queue_limit"]) and taken >= settings["queue_limit"], "shown": bool(settings["show_next"]), "look": _look(settings, "next"),
            "look_answers": _look(settings, "answers"), "enabled": bool(settings["enabled"]), "command": settings["command"], "who": settings["who"], "fan_level": settings["fan_level"], "cost": settings["cost"],
            "currency": economy.config_dict()["currency_name"]}


def look(always: bool = False) -> dict | None:
    """Send the list to the pages that show it, if it has changed. Nothing is looked up while no such page is open. Needs an app context."""
    if not always and not (has_role("nextsongs") or has_role("songreply") or has_role("preview")):
        return None
    with songs.lock:                                    # so that two changes at the same moment are sent in their order
        new = board()
        with _lock:
            before, at = _last["board"], time.monotonic()
            if before and at - _last["at"] < CALM:
                new = before                            # a moment later it is asked again (music._loop)
            changed = new != before
            if changed:
                _last.update(board=new, n=_last["n"] + 1, at=at)
            told = {**new, "n": _last["n"]}
        if changed:
            emit("songs_board", told)
    return told


@app.route("/api/songs/board")
def api_songs_board():
    return ok(board=look(always=True))


@app.route("/api/songs/board/test", methods=["POST"])
def api_songs_board_test():
    """The overlay shows made-up songs for a few seconds, so it can be put into place while the queue is empty."""
    emit("songs_sample", {})
    return ok()


# ── The answers ──────────────────────────────────────────────────────────────


def _reply(always: bool = False, **what) -> None:
    """``always``: a test, which is there to put the overlay into its place. It is seen even while the overlay is switched off."""
    if always or songs.config()["show_answers"]:
        emit("song_reply", {"line": moderation.asked_about()["id"], **what})      # line: the chat message it answers


def accepted(song: Song, place: int, wait: int | None) -> None:
    """A viewer's song is in the queue. ``wait``: seconds until it begins, or None if that cannot be said."""
    row = _row(song)
    _reply(added=True, requester=song.requester, title=row["title"], artist=row["artist"], cover=row["cover"], place=place, wait=wait, message="")


def refused(requester: str, message: str, entry: dict | None = None) -> None:
    """A viewer does not get the song. ``message`` says why, in the language of the viewers. The same viewer is told once in a
    while, and of a crowd only a few: this is on the stream."""
    if not songs.in_turn(_refusals, requester):
        return
    entry = entry or {}
    _reply(added=False, requester=requester, title=str(entry.get("title") or "")[:255], artist="", cover=str(entry.get("thumbnail_url") or ""), place=0, wait=None, message=message)


# What the test buttons show. The songs and the people are made up.
_SAMPLES = (("luna", "Midnight Drive", "Neon Harbor"), ("max", "Paper Lanterns", "June & the Tide"), ("mia", "Golden Hour", "Atlas Avenue"), ("pixel_pete", "Eight Bit Heart", "Pixel Choir"),
            ("yuki", "Rain on Glass", "Kumo"), ("jonas", "Northern Lights", "Fjordlys"), ("amira", "Desert Radio", "Oasis FM"), ("sunny", "Slow Sunday", "The Hammocks"))


@app.route("/api/songs/reply/test", methods=["POST"])
def api_songs_reply_test():
    """Show a sample answer: {what: "added"}, "refused" or "many" (as when a whole chat asks at once). Nothing gets into the queue."""
    what = body().get("what") or "added"
    if what not in ("added", "refused", "many"):
        return fail("Unknown action.")
    if what == "refused":
        name, title, _by = _SAMPLES[1]
        _reply(always=True, added=False, requester=name, title=title, artist="", cover="", place=0, wait=None, message=i18n.said("That song is already in the queue."))
        return ok()
    for number, (name, title, artist) in enumerate(_SAMPLES if what == "many" else _SAMPLES[:1]):
        _reply(always=True, added=True, requester=name, title=title, artist=artist, cover="", place=number + 3, wait=(number + 3) * 190, message="")
    return ok()
