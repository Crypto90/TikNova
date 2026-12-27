"""The Companion: TikNova on a phone or tablet that stands beside the streamer.

TikNova holds stream keys and tokens, so its pages answer on this computer only (``_local_requests_only`` in core.py), and
that stays as it is. The Companion has a door of its own: a second listener on the address this computer has in the local
network, shut until the streamer opens it. In front of that door stands ``gate``. Everything a phone sends passes it
first, pages, API and live connection alike:

* It has to name this address as its Host, and as its Origin when it changes something. A website cannot do that, not
  even one whose name is made to lead here (DNS rebinding).
* It has to come from a device the streamer has let in. The QR code holds a code that works once and for a few minutes;
  whoever brings it gets a random key of their own in a cookie no script can read. Only the key's hash is stored.
* What it asks for has to be named in ``WAYS``. What is not named is refused, and so is every field of a request that is
  not named there, and whatever changes something with words behind its address. Of the answer it gets the named fields and no others.
* Events reach it over a Socket.IO namespace of its own (``SPACE``), again only the named ones with their named fields.
  The one of the dashboard and the overlays refuses whoever came through this door.
* It has an end: a request in bytes and in seconds, a live connection in the size and number of its messages and in what
  waits to be sent to it, and both in how many there are. So nobody in the network can fill the memory or the log of the app, with a
  code or without. What asks a service, opens a window or is heard on the stream has a pace of its own (``pace``): a device in the
  wrong hands must not wear any of it out.

So something new is out of reach until it is written into the lists below, and tests/test_companion.py holds them to it.
"""
import contextlib
import hashlib
import hmac
import io
import ipaddress
import json
import logging
import re
import secrets
import socket
import sys
import threading
import time
from collections import Counter, deque
from queue import Queue
from typing import NamedTuple
from weakref import WeakSet

from flask import has_request_context, render_template, request as flask_request
from flask_socketio import join_room
from werkzeug.exceptions import HTTPException, RequestEntityTooLarge
from werkzeug.serving import ThreadedWSGIServer, WSGIRequestHandler
from werkzeug.wrappers import Request, Response

from . import arcade, gifts, giftsets, i18n, play, qr, songs
from .core import SECOND_DOOR, VERSION, app, as_int, body, cfg_get, cfg_set, cfg_update, emit, fail, logged, logger, notify, ok, onlookers, seldom, socketio

SPACE = "/companion"
PAGE = "/companion"
COOKIE = "tiknova_companion"
FIRST_PORT, PORTS = 5050, 40
CODE_SECONDS = 300
CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"        # none that looks like another: no I, O, 0 and 1
CODE_LENGTH = 8
WRONG_EACH, WRONG_ALL, WRONG_SECONDS = 5, 15, 600        # wrong codes: from one address, for one code, and how long they count
DEVICES_MOST = 12
FORGET_AFTER = 90 * 86400                                # a device that was not here for so long has to be let in again
COOKIE_SECONDS = 400 * 86400                             # as long as browsers keep one
BODY_MOST = 64 * 1024
LIST_MOST = 10                                           # things in a list a request brings
HEAD_MOST = 32 * 1024                                    # the lines before the body, all of them together
MESSAGE_MOST = 64 * 1024                                 # one message of a live connection
MESSAGES, MESSAGES_SECONDS = 100, 10                     # so many of them in so many seconds are more than any page sends
BEGIN_MOST = 30                                          # live connections a device may begin in a minute
CHANGES, CHANGES_SECONDS = 100, 10                       # changes a device may ask for in so many seconds: a slider alone sends five a second while a finger is on it
READS, READS_SECONDS = 200, 10                           # and questions: a tablet asks some thirty when it comes back
WORK_EACH, WORK_ALL, WORK_LOOKS = 4, 8, 2                # requests the app works on at the same time: of one device, of all of them, and those that look through everything ever written. Each may hold a line to the database, and there are fifteen for the whole app
WORK_WAIT = 10                                           # seconds a request waits for its turn
SLOW_SECONDS = 20                                        # a request that takes longer to arrive, as a whole, is dropped
SILENT_SECONDS = 70                                      # a live connection is asked for a sign of life every 25 seconds
WAITING_MOST = 8 * 1024 * 1024                           # bytes that may wait for a device that takes in less than it is told. Whoever is that far behind does not catch up any more
LOOK_UP_SECONDS = 0.5                                    # whoever waits at a live connection looks so often whether it has been ended: Windows does not wake them
GOODBYE_SECONDS = 0.5                                    # and whoever ends it is given so long for their goodbye
LINES_EACH, LINES_ALL = 40, 160                          # connections from one address, and from all of them
LOOK_SECONDS = 5

DEFAULTS = {"on": False, "port": 0, "address": "", "card": ""}      # address, card: the one the streamer chose, and the network card it belongs to
clock = time.time                                        # tests put their own clock here


# ── What a device may ask for ────────────────────────────────────────────────
# The shape of an answer: True is everything there is (a number, a text, a list of texts), a dict names the fields that go
# through, and a list with one shape in it stands for a list of such things. A function is given what there is, and says itself what goes through.

ALL = True


TEXT, NUMBER, SWITCH = str, float, (True, False)         # what a field of a request may be, if not one of a few values or a text of a certain form
STATS = {name: ALL for name in ("started_at", "began", "viewers", "peak_viewers", "likes", "diamonds", "gifts", "followers", "shares", "subscribers", "messages")}
CLOCK = {name: ALL for name in ("running", "remaining", "ends_at", "server_time", "added")}
GOALS = [{name: ALL for name in ("id", "name", "goal_type", "target_value", "current_value", "active")}]
MESSAGE = {name: ALL for name in ("id", "username", "nickname", "avatar_url", "message", "translated", "language", "language_name", "is_command", "created_at")} | {"roles": {name: ALL for name in ("moderator", "subscriber", "fan_level")}, "badges": [{name: ALL for name in ("kind", "side", "text", "place", "icon", "picture", "color")}]}
SONG = {name: ALL for name in ("id", "title", "requester", "thumbnail_url", "is_playing", "duration", "video_id", "channel", "platform", "uri")}
REQUESTS = {name: ALL for name in ("enabled", "volume", "here", "answer", "answer_added", "show_next", "show_answers", "look", "look_next", "look_answers")}      # and neither prices nor who is barred
SPOTIFY = {name: ALL for name in ("running", "playing", "title", "artist", "cover", "position", "duration", "volume", "ad", "can", "search", "shuffle", "repeat")}
PERSON = {name: ALL for name in ("username", "nickname", "avatar_url")}
GIVEAWAY = {**{name: ALL for name in ("phase", "number", "prize", "prize_coins", "word", "count", "left", "paused", "held")},
            "winners": [{**PERSON, **{name: ALL for name in ("status", "left", "shows_in", "here", "again")}}]}
MATCH = {**{name: ALL for name in ("left", "most", "over", "result")}, "bonus": {name: ALL for name in ("times", "in", "for")},
         "sides": [{"people": [{name: ALL for name in ("name", "avatar_url")}], "points": ALL}]}      # without the helpers: the bar has no place for them
WORLD = {**{name: ALL for name in ("enabled", "open", "round", "phase", "deck", "begun", "next", "stay", "after", "left", "total", "dirt", "elapsed", "ready", "meter", "autopilot", "won")},
         "card": {"name": ALL}}
SMALL_GAME = {**{name: ALL for name in ("running", "held", "wins", "target", "count", "total", "remaining", "question", "options", "counts", "left", "right", "left_label", "right_label", "goals", "saves", "currency")},
              "winner": ALL,         # a side of the battle, a number of the poll, the viewer who won the Coin Match
              "winners": [PERSON], "keeper": {"nickname": ALL, "saves": ALL}, "ranking": [{**PERSON, **{name: ALL for name in ("coins", "goals", "shots", "value")}}]}
GAME_KEYS = "|".join(key for key in ("battle", "coinmatch", "wingoal", "likeathon", "pointsdrop", "penalty", "poll"))
VIEWER = {**PERSON, **{name: ALL for name in ("coins", "likes", "messages", "shares", "time", "new", "ago", "sign")}}      # what somebody did in this stream
GIVEN = {name: ALL for name in ("gift", "image_url", "count")}
IGNORED = {"viewers": [{"username": ALL, "nickname": ALL}]}
SPINS = {name: ALL for name in ("count", "left_over", "names")}
DONE: dict = {}                                          # it worked, and that is all there is to say
ANSWERS = {name: ALL for name in ("my_language", "my_language_name", "chat", "autocorrect", "reply_speak", "reply_show", "voices")}      # the languages, and what happens to an answer
SPEECH = {name: ALL for name in ("enabled", "voice", "volume", "permissions", "read_name", "random_voice", "read_translation")}      # and no filter words: some would rather not see them on a screen
PRESETS = {**{name: ALL for name in ("game", "all", "preset", "changed", "mixture")}, "sets": [{name: ALL for name in ("id", "name", "least", "most")}]}      # and not which gift does what
AUDIENCES = {"places": [{"zone": ALL, "country": ALL, "main": ALL}], "on_live": ALL}


class Pace(NamedTuple):
    """How often a device may do something."""
    most: int
    seconds: int
    together: str = ""             # one count for all addresses that name the same here; empty: a count for this address alone


class Way(NamedTuple):
    """One address of the app a device may use."""
    method: str
    path: re.Pattern
    gives: object                  # the shape of its answer; None: a file, passed on as it is
    takes: dict = {}               # field of the request -> the values it may have, the form a text must have, TEXT, NUMBER, or a list with one of them
    why: bool = True               # whether a refusal of the app is passed on word for word; what a rule says could hold an address with a key in it
    pace: Pace | None = None       # None: only what holds for all changes together


def _way(method: str, path: str, gives, takes: dict | None = None, why: bool = True, pace: Pace | None = None) -> Way:
    return Way(method, re.compile(path), gives, takes or {}, why, pace)


WORDS = Pace(40, 60, "words")                            # what is translated, corrected or spoken, all of it together: faster than anybody types
SONGS = Pace(30, 60)
SPOTIFY_ORDERS = Pace(30, 60, "spotify")                  # each of them starts a program on the computer
GIVEAWAYS = Pace(20, 60, "giveaway")                     # said in the chat and spoken
LOOKS = Pace(120, 60)                                    # looks through everything that was ever written or played
LISTS = Pace(30, 60, "lists")                            # goes through every gift of the stream, or everybody who followed: with 20,000 gifts that is half a second of work
PRESSES = Pace(40, 20, "spotify presses")                # these start a program as well, but a finger is quick


_SONG = re.compile(r"[A-Za-z0-9_-]{6,20}|spotify:[a-z]+:[A-Za-z0-9]{10,40}")           # YouTube, Spotify
_SPOTIFY = re.compile(r"spotify:(?:track|album|playlist|artist|episode|show):[A-Za-z0-9]{22}")
_LANGUAGE = re.compile(r"[A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?")
_WRITTEN_IN = re.compile(r"auto|" + _LANGUAGE.pattern)
_VOICE = re.compile(r"(?:edge:)?[A-Za-z0-9_()-]{2,70}")                                  # what the voice services call their voices
_PRESET = re.compile(r"[A-Za-z0-9_-]{1,20}")                                               # one of TikNova's own, one the streamer has made, or "before"
_ZONE, _COUNTRY = re.compile(r"[A-Za-z_]+(?:/[A-Za-z0-9_+-]+){1,2}"), re.compile(r"[A-Z]{2}")
_PICTURE = re.compile(r"https://[^\s\"'<>]{1,240}|/static/icon-96\.png|")                 # never an address of the app: it would be asked for wherever the picture is shown

WAYS = (
    # The files of the page itself: the same for everybody, they are in the public repository.
    _way("GET", r"/i18n\.js", None),
    _way("GET", r"/avatars/[^/]+", None),
    _way("GET", r"/static/img/(?:levels|decks)/[a-z0-9_-]+\.webp", None),
    _way("GET", r"/levels/home/[a-z0-9_-]+/picture", None),
    _way("GET", r"/api/spotify/cover", None),
    _way("GET", r"/api/i18n", {"language": ALL, "audience": ALL, "version": ALL}),
    # Live
    _way("GET", r"/api/status", {"version": ALL, "username": ALL, "state": ALL, "connected": ALL, "error": ALL, "stats": STATS}),
    _way("GET", r"/api/stats", {"match": MATCH}, pace=Pace(30, 60)),                 # the match that runs, for a page that was opened or got its connection back
    _way("POST", r"/api/tiktok/connect", {"state": ALL}, pace=Pace(3, 60)),          # TikTok allows a few connections an hour
    _way("GET", r"/api/timer", {"timer": CLOCK}),
    _way("POST", r"/api/timer/(?:start|pause|reset)", {"timer": CLOCK}),
    _way("POST", r"/api/timer/add", {"timer": CLOCK}, {"seconds": NUMBER}),
    _way("GET", r"/api/goals", {"goals": GOALS}),
    _way("POST", r"/api/goals/\d{1,9}/change", {"goal": GOALS[0]}, {"mode": ("add", "subtract"), "amount": (1,)}, pace=Pace(30, 10)),      # a goal may press a rule
    _way("GET", r"/api/stats/gifts", {**{name: ALL for name in ("gifts", "coins", "viewers", "entries")},
         "each": [{**PERSON, **GIVEN, "coins": ALL, "counted": ALL, "created_at": ALL, "to_guest": {"nickname": ALL}}],
         "by_viewer": [{**PERSON, "count": ALL, "coins": ALL, "gifts": [GIVEN]}], "by_gift": [{**GIVEN, "coins": ALL, "from": {**PERSON, "count": ALL}}]}, pace=LISTS),
    _way("GET", r"/api/stats/followers", {"total": ALL, "viewers": [{**PERSON, "created_at": ALL}]}, pace=LISTS),
    _way("GET", r"/api/stats/top", {"by": ALL, "total": ALL, "known": ALL, "viewers": [VIEWER], "recent": [VIEWER]}, pace=LOOKS),
    # Chat and activity
    _way("GET", r"/api/chat", {"more": ALL, "messages": [MESSAGE]}, pace=LOOKS),
    _way("POST", r"/api/chat/remove", DONE, {"id": NUMBER, "all": SWITCH}),
    _way("POST", r"/api/chatbot/say", DONE, {"text": TEXT}, pace=WORDS),
    _way("GET", r"/api/ignored", IGNORED),
    _way("POST", r"/api/ignored", IGNORED, {"username": TEXT, "nickname": TEXT, "remove": SWITCH}, pace=Pace(20, 60)),      # every name on it is looked through at every event
    _way("POST", r"/api/translate/reply", {"reply": {name: ALL for name in ("translated", "corrected", "language", "language_name", "to", "spoken", "shown", "note")}},
         {"text": TEXT, "username": TEXT, "language": TEXT}, pace=WORDS),
    _way("GET", r"/api/translate/config", {"config": ANSWERS, "languages": [{"code": ALL, "name": ALL}]}),
    _way("POST", r"/api/translate/config", {"config": ANSWERS}, {"my_language": _LANGUAGE, "chat": SWITCH, "autocorrect": SWITCH, "reply_speak": SWITCH, "reply_show": SWITCH}),
    _way("POST", r"/api/translate/voice", {"config": ANSWERS}, {"language": _LANGUAGE, "voice": _VOICE}),
    _way("GET", r"/api/translate/language", {"language": ALL, "language_name": ALL}),
    _way("POST", r"/api/translate", {name: ALL for name in ("translated", "corrected", "language", "language_name")}, {"text": TEXT, "source": _WRITTEN_IN, "target": _LANGUAGE, "mine": SWITCH}, pace=WORDS),
    # Speech. Who may use it, how it sounds and whether it is on; the words that are never read, the prices and the bans are up to the computer.
    _way("POST", r"/api/tts/message", DONE, {"id": NUMBER, "translated": SWITCH}, pace=WORDS),
    _way("POST", r"/api/tts/speak", DONE, {"text": TEXT, "voice": _VOICE, "volume": NUMBER, "on_stream": (True,)}, pace=WORDS),
    _way("GET", r"/api/tts/voices", {"voices": [{name: ALL for name in ("id", "label", "group", "locale")}]}),
    _way("GET", r"/api/tts/config", {"config": SPEECH}),
    _way("POST", r"/api/tts/config", {"config": SPEECH}, {"enabled": SWITCH, "voice": _VOICE, "volume": NUMBER, "read_name": SWITCH, "random_voice": SWITCH, "read_translation": SWITCH,
                                                          "permissions": ("everyone", "followers", "subscribers", "fan_club", "top_gifters", "moderators")}),
    # The World Clock
    _way("GET", r"/api/worldclock", {"config": AUDIENCES, "hours": [{"at": ALL, "viewers": ALL, "share": ALL}], "languages": [{"language": ALL, "viewers": ALL}], "most": ALL}, pace=LOOKS),
    _way("POST", r"/api/worldclock/place", {"config": AUDIENCES}, {"zone": _ZONE, "country": _COUNTRY, "main": SWITCH, "remove": SWITCH}),
    _way("POST", r"/api/worldclock/config", {"config": AUDIENCES}, {"on_live": SWITCH}),
    _way("GET", r"/api/events", {"events": [{"id": ALL, "type": ALL, **PERSON, "created_at": ALL,
                                             "data": {name: ALL for name in ("gift", "repeat_count", "diamonds", "gift_image", "label")} | {"to_guest": {"nickname": ALL}}}]}),
    # Music
    _way("GET", r"/api/music", {"queue": [SONG], "playback_state": ALL, "where": ALL, "stuck": ALL, "left": ALL, "spotify": SPOTIFY,
                                "position": {name: ALL for name in ("song", "position", "duration", "blocked")}, "settings": REQUESTS}),
    _way("POST", r"/api/music/(?:toggle|play|pause|skip)", DONE),
    _way("POST", r"/api/music/play_now", DONE, {"value": NUMBER}),
    _way("POST", r"/api/songs/config", {"config": REQUESTS}, {"enabled": SWITCH, "volume": NUMBER, "answer": SWITCH, "answer_added": SWITCH, "show_next": SWITCH, "show_answers": SWITCH,
                                                             "look": songs.LOOKS, "look_next": ("", *songs.LOOKS), "look_answers": ("", *songs.LOOKS)}),
    _way("POST", r"/api/action", DONE, {"action": ("remove", "first", "clear"), "id": NUMBER}),
    _way("POST", r"/api/songs/block", DONE, {"id": NUMBER}, pace=Pace(20, 60)),          # allowing one again is up to the computer
    _way("GET", r"/api/history", {"total": ALL, "history": [{**SONG, "played_at": ALL}]}, pace=LOOKS),
    _way("POST", r"/api/history/readd", {"title": ALL}, {"id": NUMBER}, pace=SONGS),
    _way("POST", r"/api/music/seek", DONE, {"value": NUMBER}),
    _way("POST", r"/api/search", {"results": [SONG]}, {"query": TEXT}, pace=SONGS),
    _way("POST", r"/api/add_manual", {"title": ALL, "id": ALL}, {"video_id": _SONG, "platform": ("youtube", "spotify"), "title": TEXT, "channel": TEXT, "duration": NUMBER, "thumbnail_url": _PICTURE}, pace=SONGS),
    _way("POST", r"/api/spotify/(?:play|pause|next|previous)", DONE, pace=PRESSES),
    _way("POST", r"/api/spotify/volume", DONE, {"value": NUMBER}, pace=Pace(80, 15)),
    _way("POST", r"/api/spotify/seek", DONE, {"value": NUMBER}, pace=PRESSES),
    _way("POST", r"/api/spotify/shuffle", DONE, {"value": SWITCH}, pace=PRESSES),
    _way("POST", r"/api/spotify/repeat", DONE, {"value": ("off", "all", "one")}, pace=PRESSES),
    _way("POST", r"/api/spotify/search", {"results": [SONG]}, {"query": TEXT}, pace=SPOTIFY_ORDERS),
    _way("GET", r"/api/spotify/browse", {"queue": [{**SONG, "queued": ALL}], "playlists": [{"uri": ALL, "title": ALL}]}, pace=SPOTIFY_ORDERS),
    _way("POST", r"/api/spotify/(?:start|queue)", DONE, {"value": _SPOTIFY}, pace=SPOTIFY_ORDERS),
    _way("POST", r"/api/spotify/jump", DONE, {"value": _SPOTIFY, "place": NUMBER}, pace=Pace(10, 60)),
    # Controls
    _way("GET", r"/api/actions", {"rules": [{"id": ALL, "name": ALL, "enabled": ALL}]}),
    _way("POST", r"/api/actions/\d{1,9}/run", DONE, why=False, pace=Pace(30, 10)),
    _way("POST", r"/api/wheel/spin", {"queued": ALL}, pace=Pace(20, 20)),
    _way("GET", r"/api/wheel", {"spinning": ALL, "waiting": SPINS}),
    _way("POST", r"/api/wheel/waiting/(?:clear|spin)", {"waiting": SPINS}),
    _way("POST", r"/api/audio/(?:skip|clear)", DONE),
    _way("GET", r"/api/giveaway", {"state": GIVEAWAY}),
    _way("POST", r"/api/giveaway/(?:open|close|draw)", {"state": GIVEAWAY}, pace=GIVEAWAYS),
    _way("POST", r"/api/giveaway/(?:pause|clear|cancel)", {"state": GIVEAWAY}, pace=GIVEAWAYS),
    _way("POST", r"/api/giveaway/more", {"state": GIVEAWAY}, {"seconds": NUMBER}, pace=GIVEAWAYS),
    _way("POST", r"/api/giveaway/(?:redraw|confirm)", {"state": GIVEAWAY}, {"username": TEXT}, pace=GIVEAWAYS),
    _way("GET", r"/api/games", {"games": {key: SMALL_GAME for key in GAME_KEYS.split("|")}}),
    _way("POST", rf"/api/games/(?:{GAME_KEYS})/(?:start|stop)", {"game": ALL, "state": SMALL_GAME}),
    _way("POST", r"/api/games/wingoal/add", {"game": ALL, "state": SMALL_GAME}, {"amount": NUMBER}),
    # Games
    _way("GET", r"/api/arcade", {"running": {"key": ALL, "name": ALL}, "games": [{"key": ALL, "name": ALL}]}),
    _way("POST", r"/api/rounds/start", DONE),
    _way("POST", r"/api/(?:titan/rally|comet/start|comet/boost|treasure/refill|skyline/storm|island/wave|guard/wave|guard/repair|stardrop/bonus|pond/frenzy|pond/weather|lamp/flare|lamp/crack"
                 r"|titan/strike|titan/next|clash/storm|clash/finish|comet/finish|treasure/new|treasure/show|skyline/calm|skyline/new|vault/extra|vault/new|vault/show"
                 r"|versus/new|island/start|island/rescue|island/stop|drift/asteroids|drift/new|stardrop/shuffle|lamp/night)", DONE),
    _way("POST", r"/api/(?:sprint|quiz|guess)/(?:skip|drop|stop)", DONE),
    _way("POST", r"/api/quiz/ask", DONE, {"text": TEXT, "answers": [TEXT]}, pace=WORDS),
    _way("POST", r"/api/guess/ask", DONE, {"text": TEXT, "answer": TEXT}, pace=WORDS),
    _way("POST", r"/api/guess/solve", DONE, {"answer": TEXT}),
    _way("POST", r"/api/drift/wheel", DONE, {"side": ("left", "right")}),
    _way("POST", r"/api/versus/move", DONE, {"column": NUMBER}),
    _way("GET", r"/api/play", {"remembered": ALL}),
    _way("POST", r"/api/play/open", {"window": ALL}, {"game": tuple(play.PLAYABLE), "shape": ("front", "last", "landscape", "portrait")}, pace=Pace(5, 15)),
    _way("GET", r"/api/(?:shine|home)", {"state": WORLD}),
    _way("POST", r"/api/(?:shine|home)/(?:play|then)", {"state": WORLD}, {"deck": TEXT}),
    _way("POST", r"/api/(?:shine|home)/(?:new|pulse)", {"state": WORLD}),
    _way("GET", r"/api/gifts/choice", PRESETS),
    _way("POST", r"/api/gifts/choose", PRESETS, {"game": gifts.GAMES, "id": _PRESET}, pace=Pace(20, 20)),      # viewers see at once what their gifts do now. Chosen only: what makes and changes presets (/api/gifts/presets) is not here
    _way("GET", r"/api/(?:shine|home)/places", {"places": [{"deck": ALL, "name": ALL, "picture": ALL}]}),
)
_SWITCH = {"state": {"enabled": ALL}}                     # a game is switched on and off through its settings: that one field and no other

# What the page itself is made of. It is shown before a device is known, or nobody could enter a code.
FILES = re.compile(r"/static/(?:js/companion/[a-z]+\.js|js/(?:overlay|art|worldclock|gift_sets|socket\.io\.min)\.js|css/companion\.css|img/companion/[a-z0-9_-]+\.(?:webp|mp4|png|svg)|icon-96\.png)")

EVENTS = {
    "stats": STATS,
    "tiktok_status": {"state": ALL, "error": ALL},
    "match": MATCH,
    "timer_updated": CLOCK,
    "timer_ended": DONE,
    "goals_updated": {"goals": GOALS},
    "chat_message": MESSAGE,
    "chatbot_message": {name: ALL for name in ("id", "text", "created_at")},
    "leaderboard_changed": DONE,           # somebody was ignored, or is not any more
    "chat_translated": {name: ALL for name in ("id", "translated", "language", "language_name")},
    "translation_config": ANSWERS,
    "tts_config": SPEECH,
    "worldclock_updated": AUDIENCES,
    "chat_removed": {"ids": ALL, "usernames": ALL, "all": ALL},
    "live_event": {"type": ALL, **PERSON, **{name: ALL for name in ("id", "gift", "count", "diamonds_total", "gift_image", "label", "created_at", "user_likes_after")}, "to_guest": {"nickname": ALL}},
    "queue_update": {"queue": [SONG], "playback_state": ALL},
    "music_position": {name: ALL for name in ("song", "position", "duration", "blocked", "paused")},
    "music_player": {"where": ALL},
    "music_stuck": {"stuck": ALL},
    "music_left": {"id": ALL},
    "history_update": DONE,
    "song_request_result": {name: ALL for name in ("success", "message", "requester")},
    "wheel_waiting": SPINS,
    "music_settings": REQUESTS,
    "spotify_state": SPOTIFY,
    "giveaway_updated": {"state": GIVEAWAY, "event": ALL},
    "giveaway_entered": {"count": ALL},
    "game_updated": {"game": ALL, "state": SMALL_GAME},
    "arcade_changed": {"game": ALL, "enabled": ALL},
    "home_updated": {"state": WORLD, "event": ALL},
    "shine_updated": {"state": WORLD, "event": ALL},
    "lamp_updated": {"event": ALL},        # "config": perhaps another gift does something now
    "gift_presets": DONE,                  # and here a preset was made, renamed or deleted
    "gift_choice": DONE,                   # or chosen, or the switch "For all games" was moved
    "home_levels_updated": DONE,
    "play_windows": {"remembered": ALL},   # a game was closed: its window can be opened as it was
    "setup_loaded": DONE,
    "language_changed": {"language": ALL, "audience": ALL},
}


def only(value, shape):
    """Of ``value`` what ``shape`` names, and nothing else."""
    if shape is ALL:
        return value
    if callable(shape):
        return shape(value)
    if isinstance(shape, list):
        return [only(item, shape[0]) for item in value] if isinstance(value, list) else []
    return {name: only(value[name], inner) for name, inner in shape.items() if name in value} if isinstance(value, dict) else None


def fits(value, allowed) -> bool:
    """Whether a field of a request may have this value. The app's own pages send a text where a text belongs, and so its handlers count on it."""
    if allowed is TEXT:
        return isinstance(value, str) and "\x00" not in value
    if allowed is NUMBER:
        return isinstance(value, (int, float)) and not isinstance(value, bool) and -1e9 <= value <= 1e9      # and so not NaN
    if isinstance(allowed, list):
        return isinstance(value, list) and len(value) <= LIST_MOST and all(fits(one, allowed[0]) for one in value)
    if isinstance(allowed, re.Pattern):
        return isinstance(value, str) and bool(allowed.fullmatch(value))
    return value in allowed


def way_of(method: str, path: str) -> Way | None:
    """How a device may use this address, or None if it may not."""
    asked = "GET" if method == "HEAD" else method
    found = next((way for way in WAYS if way.method == asked and way.path.fullmatch(path)), None)
    if found is None and asked == "POST" and (game := re.fullmatch(r"/api/([a-z]+)/config", path)) and game.group(1) in arcade.names():
        return Way("POST", re.compile(re.escape(path)), _SWITCH, {"enabled": (True, False)})
    return found


# ── Devices ──────────────────────────────────────────────────────────────────

_lock = threading.RLock()
_seen: dict[str, float] = {}                             # device -> when it last asked for something
_noted = {"at": 0.0}                                     # when that was written down
_here: dict[str, str] = {}                               # live connection -> device
_ended: WeakSet[socket.socket] = WeakSet()               # those of the connections that _end has ended
NAMES = "tiknova.names"                                  # in what a live connection began with: the names it has in there
_lines: dict[socket.socket, str] = {}                    # every connection that is open right now -> the device it was let in as, or ""
_code = {"text": "", "until": 0.0, "wrong": 0}
_wrong: dict[str, list[float]] = {}                      # address -> when it tried a wrong code
_asked: dict[tuple[str, str], deque] = {}                # device and what it did -> when, the last times
_room, _at_work = threading.Condition(), Counter()       # what the app works on for devices right now: device -> how many requests


def _devices() -> list[dict]:
    """Every device the streamer has let in. Needs an app context, as everything about settings does."""
    kept = cfg_get("companion_devices", {"list": []})["list"]
    return [device for device in kept if clock() - max(device["seen"], _seen.get(device["id"], 0)) < FORGET_AFTER]


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _device_of(key: str) -> dict | None:
    if not key or len(key) > 100:
        return None
    given = _hash(key)
    return next((device for device in _devices() if hmac.compare_digest(device["hash"], given)), None)


def _was_here(device: str) -> None:
    now = clock()
    _seen[device] = now
    if now - _noted["at"] > 300:                         # the rest is written down when TikNova ends
        save()


def save() -> None:
    """Write down when each device was here last. Needs an app context."""
    with _lock:
        _noted["at"] = clock()
        devices = _devices()
        if any(_seen.get(device["id"], 0) > device["seen"] for device in devices):
            cfg_set("companion_devices", {"list": [{**device, "seen": int(max(device["seen"], _seen.get(device["id"], 0)))} for device in devices]})


def _name(agent: str, touch: bool) -> str:
    """What the device calls itself. An iPad says that it is a Mac, only a Mac has no screen to touch."""
    for sign, name in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android phone" if "Mobile" in agent else "Android tablet"), ("Macintosh", "iPad" if touch else "Mac"), ("Windows", "Windows"), ("Linux", "Linux")):
        if sign in agent:
            return name
    return "Device"


def _let(agent: str, touch: bool) -> tuple[dict, str]:
    """A new device. Returns it and its key, which nobody can look up again."""
    key, wanted = secrets.token_urlsafe(32), _name(agent, touch)
    with _lock:
        devices = _devices()
        taken = {device["name"] for device in devices}
        name = next(name for name in [wanted, *(f"{wanted} {number}" for number in range(2, 99))] if name not in taken)
        device = {"id": secrets.token_hex(6), "name": name, "hash": _hash(key), "added": int(clock()), "seen": int(clock())}
        if len(devices) >= DEVICES_MOST:                 # the one that was away for longest makes room
            _remove(min(devices, key=lambda one: max(one["seen"], _seen.get(one["id"], 0)))["id"])
            devices = _devices()
        cfg_set("companion_devices", {"list": [*devices, device]})
    return device, key


def _remove(device: str) -> bool:
    """Forget a device and cut it off at once. Needs an app context."""
    with _lock:
        devices = _devices()
        left = [one for one in devices if one["id"] != device]
        cfg_set("companion_devices", {"list": left})
        _seen.pop(device, None)
        for one in [one for one in _asked if one[0] == device]:
            del _asked[one]
    _cut(device)
    return len(left) < len(devices)


def _cut(device: str | None = None) -> None:
    """End every connection of a device, or of all: first in the words of Socket.IO, so that its page knows at once, then the line itself."""
    with _lock:
        pages = [sid for sid, owner in _here.items() if device is None or owner == device]
        lines = [line for line, owner in _lines.items() if device is None or owner == device]
    for sid in pages:
        try:
            socketio.server.disconnect(sid, namespace=SPACE)
        except Exception as error:  # noqa: BLE001 - it may be gone already
            logger.info("Companion: a connection was closed already (%s)", error)
    if pages:
        time.sleep(0.1)                                  # for these words to leave. Nothing is heard or answered on the lines any more.
    for line in lines:
        _end(line)


def _end(line: socket.socket) -> None:
    """Nothing more is said on a line, and whoever waits at it is woken; on Windows they notice by themselves (_Whole). In two steps: once the other
    side has closed its half, a Mac refuses to do both in one, and then it does neither."""
    _ended.add(line)
    for half in (socket.SHUT_RD, socket.SHUT_WR):
        with contextlib.suppress(OSError):               # gone already
            line.shutdown(half)


# ── The code that lets a device in ───────────────────────────────────────────

def _new_code() -> None:
    with _lock:
        _code.update(text="".join(secrets.choice(CODE_LETTERS) for _ in range(CODE_LENGTH)), until=clock() + CODE_SECONDS, wrong=0)


def _use_code(given: str, address: str) -> str | None:
    """Take the code. Returns why not, or None. It works once."""
    now, typed = clock(), re.sub(r"[\s-]", "", given).upper()
    if not re.fullmatch(f"[{CODE_LETTERS}]{{{CODE_LENGTH}}}", typed):
        typed = ""                                       # no code at all: a wrong one like any other
    with _lock:
        for old in [one for one, times in _wrong.items() if now - times[-1] > WRONG_SECONDS]:
            del _wrong[old]
        tried = [at for at in _wrong.get(address, []) if now - at <= WRONG_SECONDS]
        if len(tried) >= WRONG_EACH:
            return "Too many wrong codes. Wait ten minutes, then try again."
        right = bool(_code["text"]) and hmac.compare_digest(typed.encode(), _code["text"].encode())
        if right and now <= _code["until"]:
            _code.update(text="", until=0.0)
            _wrong.pop(address, None)
            return None
        if right:
            _code.update(text="", until=0.0)
            return "This code has expired. Show a new one on the computer."
        _wrong[address] = [*tried, now]
        _code["wrong"] += 1
        spoiled = bool(_code["text"]) and _code["wrong"] >= WRONG_ALL
        if spoiled:
            _code.update(text="", until=0.0)
    if spoiled:
        logger.warning("Companion: the code was withdrawn after %s wrong ones", WRONG_ALL)
        notify("Somebody in your network tried wrong codes for the Companion. The code was withdrawn; show a new one if it was you.", "error")
        _tell()
    return "This code is not right. Codes work once and for five minutes."


# ── The gate ─────────────────────────────────────────────────────────────────

class _No(Exception):
    """A request that goes no further, with the answer it gets."""

    def __init__(self, status: int, text: str, **more):
        super().__init__(text)
        self.answer = _json({"success": False, "error": text, **more}, status)


def _json(data: dict, status: int = 200) -> Response:
    return Response(json.dumps(data, ensure_ascii=False).encode("utf-8", "replace"), status, {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}, mimetype="application/json")


NOT_KNOWN = "This device is not connected. Scan the code on the computer."
TOO_MUCH = "That was too much at once. Try again in a moment."


def _same_network(address: str) -> bool:
    try:
        return not ipaddress.ip_address(address.split("%")[0]).is_global
    except ValueError:
        return False


def _look(request: Request) -> tuple[Way | None, dict | None, bytes]:
    """Whether this request goes on. Returns the way it takes (None for the live connection and the files of the page), its device
    and what it brought; whoever may not pass gets a ``_No``."""
    door = _door
    if door is None:
        raise _No(503, "The Companion is switched off.")
    if not _same_network(request.remote_addr or ""):
        raise _No(403, "Only devices in the same network can connect.")
    here = f"{door.address}:{door.port}"
    if (request.environ.get("HTTP_HOST") or "") != here:                     # a website whose name was made to lead here says its own
        raise _No(403, "This address is not the one of TikNova.")
    origin, changes = request.environ.get("HTTP_ORIGIN"), request.method not in ("GET", "HEAD")
    if (origin is not None or changes) and origin != "http://" + here:       # browsers send it with everything that changes something
        raise _No(403, "This does not come from the Companion.")
    if request.method not in ("GET", "HEAD", "POST"):
        raise _No(405, "That did not work.")
    if "HTTP_TRANSFER_ENCODING" in request.environ or as_int(request.environ.get("CONTENT_LENGTH") or 0, BODY_MOST + 1) > BODY_MOST:
        raise _No(413, "This is too big.")
    path = request.path
    if path != request.environ.get("PATH_INFO"):                             # two strokes in a row, signs that are none: nothing the page asks for
        raise _No(403, "The Companion cannot do that. Use the computer for it.")
    key, way = request.cookies.get(COOKIE, ""), None
    for_all = path in ("/", PAGE, PAGE + "/pair", "/i18n.js") or bool(FILES.fullmatch(path))
    device = _device_of(key)
    if device is None and not for_all:
        raise _No(401, NOT_KNOWN, scan=True)
    if path == "/socket.io/":
        # As a WebSocket only, said in all three places that are looked at further inside. The other way of Socket.IO opens a session with
        # every request and closes the line behind it. And no number of a session: the page never names one, and it could be that of somebody else.
        upgrades = "upgrade" in [word.strip().lower() for word in request.headers.get("Connection", "").split(",")]
        if request.method != "GET" or not upgrades or request.headers.get("Upgrade", "").lower() != "websocket" or request.args.getlist("transport") != ["websocket"] or "sid" in request.args:
            raise _No(403, "The Companion cannot do that. Use the computer for it.")
        if not _within(device["id"], "line", BEGIN_MOST, 60):                # one that ends at once leaves its session behind for half a minute
            raise _No(429, TOO_MUCH)
    elif not for_all and path not in (PAGE + "/me", PAGE + "/leave"):
        way = way_of(request.method, path)
        if way is None:
            if seldom("not open"):
                logger.info("Companion: %s %r is not open to devices", request.method, path[:80])      # %r: a line break in it must not make a line of its own
            raise _No(403, "The Companion cannot do that. Use the computer for it.")
        if changes and request.query_string:                                 # nothing the page does; what is said there is looked at nowhere
            raise _No(403, "The Companion cannot do that. Use the computer for it.")
        if changes and not _within(device["id"], "changes", CHANGES, CHANGES_SECONDS) or way.pace and not _within(device["id"], way.pace.together or way.path.pattern, way.pace.most, way.pace.seconds):
            raise _No(429, TOO_MUCH)
        if not changes and way.gives is not None and not _within(device["id"], "reads", READS, READS_SECONDS):
            raise _No(429, TOO_MUCH)
    if not changes:
        return way, device, b""
    brought = request.get_data()
    device = _device_of(key)                                                 # it may have been removed while the rest was on its way
    if device is None and not for_all:
        raise _No(401, NOT_KNOWN, scan=True)
    if way is not None and brought:
        fields = _fields(request, brought)
        if fields is None or any(name not in way.takes or not fits(value, way.takes[name]) for name, value in fields.items()):
            raise _No(403, "The Companion cannot do that. Use the computer for it.")
    return way, device, brought


def _fields(request: Request, brought: bytes) -> dict | None:
    try:
        fields = json.loads(brought) if request.mimetype == "application/json" else None
    except (ValueError, RecursionError):                 # the second one: a list in a list in a list, thousands of times
        return None
    return fields if isinstance(fields, dict) else None


def _page(request: Request, device: dict | None) -> Response:
    """The app itself, or for a device that is not known the page that asks for the code."""
    text = i18n.localize_html(render_template("companion.html" if device else "companion_door.html", version=VERSION, playable=play.PLAYABLE))
    here = request.environ["HTTP_HOST"]
    answer = Response(text, 200, {
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": f"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src 'self'; connect-src 'self' ws://{here}; "
                                   "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    }, mimetype="text/html")
    if device:                                           # it stays let in for as long as it is used
        _hand_over(answer, request.cookies[COOKIE])
    return answer


def _hand_over(answer: Response, key: str) -> None:
    answer.set_cookie(COOKIE, key, max_age=COOKIE_SECONDS, path="/", httponly=True, samesite="Strict")


def _pair(request: Request, device: dict | None, brought: bytes) -> Response:
    """{code, touch} lets a device in."""
    data = _fields(request, brought) or {}
    problem = _use_code(str(data.get("code") or "")[:40], request.remote_addr or "")
    if problem:
        raise _No(403, problem)
    if device:                                           # it was let in already, and is not listed twice
        answer = _json({"success": True, "name": device["name"]})
    else:
        device, key = _let(request.headers.get("User-Agent", ""), data.get("touch") is True)
        logger.info("Companion: %s was let in", device["name"])
        notify(f"{device['name']} is connected to the Companion.", "success")
        answer = _json({"success": True, "name": device["name"]})
        _hand_over(answer, key)
    _was_here(device["id"])
    _tell()
    return answer


def _own(request: Request, device: dict | None, brought: bytes) -> Response | None:
    """What the Companion answers itself. None: the app does."""
    if request.path == "/":
        return Response("", 302, {"Location": PAGE})
    if request.path == PAGE:
        return _page(request, device)
    if request.path == PAGE + "/pair":
        if request.method != "POST":
            raise _No(405, "That did not work.")
        return _pair(request, device, brought)
    if request.path == PAGE + "/me":
        return _json({"success": True, "name": device["name"], "version": VERSION})
    if request.path == PAGE + "/leave":
        if request.method != "POST":
            raise _No(405, "That did not work.")
        answer = _json({"success": True})
        answer.delete_cookie(COOKIE, path="/", httponly=True, samesite="Strict")
        threading.Timer(0.3, _leave, (device["id"],)).start()                # after it has its answer
        return answer
    return None


def _leave(device: str) -> None:
    with app.app_context():
        _remove(device)
    _tell()


def _note_trouble() -> None:
    if seldom("trouble"):
        logger.exception("Companion: a request could not be answered")


class _Quiet(logging.Filter):
    """The same for what the app itself writes while it answers a device: each line of its code once a minute, and one report of a failure."""

    def filter(self, record: logging.LogRecord) -> bool:
        if not has_request_context() or SECOND_DOOR not in flask_request.environ:
            return True
        return seldom("trouble in the app" if record.exc_info else f"{record.pathname}:{record.lineno}")


logger.addFilter(_Quiet())


def gate(environ, start_response):
    """Everything that comes in through the second door (WSGI)."""
    request, line = Request(environ), environ.get("werkzeug.socket")
    try:
        with app.app_context():
            way, device, brought = _look(request)
            if device:
                _was_here(device["id"])
            answer = _own(request, device, brought)
    except _No as no:
        return no.answer(environ, start_response)
    except (RequestEntityTooLarge, HTTPException) as error:
        return _json({"success": False, "error": "That did not work."}, error.code or 400)(environ, start_response)
    except Exception:  # noqa: BLE001 - whatever goes wrong here, nobody gets through
        _note_trouble()
        return _json({"success": False, "error": "Something went wrong. Details are in the app log."}, 500)(environ, start_response)
    if answer is not None:
        return answer(environ, start_response)
    # On it goes to the app, which knows only its own address. The mark says where the request came from; a header cannot set it.
    main = f"127.0.0.1:{_main['port']}"
    inside = {key: value for key, value in environ.items() if key not in ("HTTP_ORIGIN", "HTTP_COOKIE", "HTTP_REFERER") and not key.startswith("HTTP_X_FORWARDED")}
    inside.update({"HTTP_HOST": main, "SERVER_NAME": "127.0.0.1", "SERVER_PORT": str(_main["port"]), "wsgi.input": io.BytesIO(brought), "CONTENT_LENGTH": str(len(brought)),
                   SECOND_DOOR: device["id"] if device else ""})
    if way is None and request.path == "/socket.io/":
        return _live(inside, start_response, line, device["id"])
    try:
        with _turn(inside[SECOND_DOOR], way):
            if device and not _still_in(device["id"]):       # it may have been removed while its request waited
                raise _No(401, NOT_KNOWN, scan=True)
            if way is None or way.gives is None:
                return app(inside, start_response)
            answer = _shaped(way, Response.from_app(app, inside, buffered=True))
    except _No as no:
        answer = no.answer
    except Exception:  # noqa: BLE001 - an answer that cannot be passed on is none
        _note_trouble()
        answer = _json({"success": False, "error": "Something went wrong. Details are in the app log."}, 500)
    return answer(environ, start_response)


@contextlib.contextmanager
def _turn(device: str, way: Way | None):
    """What a device asks for waits until there is room for it. So a hundred slow requests of a phone take nothing away from the stream."""
    needs = {device: WORK_EACH, "all of them": WORK_ALL}
    if way is not None and way.pace in (LOOKS, LISTS):            # one after the other, so that a device does not keep the others from looking
        needs |= {"looks": WORK_LOOKS, "looks of " + device: 1}
    with _room:
        if not _room.wait_for(lambda: all(_at_work[name] < most for name, most in needs.items()), WORK_WAIT):
            raise _No(429, TOO_MUCH)
        _at_work.update(needs.keys())
    try:
        yield
    finally:
        with _room:
            _at_work.subtract(needs.keys())
            for name in [name for name in needs if not _at_work[name]]:
                del _at_work[name]
            _room.notify_all()


def _live(inside: dict, start_response, line, device: str):
    """The live connection. It lasts, so the line is known as this device's, to be cut when the device is removed."""
    with _lock:
        if line is not None:
            _lines[line] = device
    # Whoever removes a device takes it off the list first and looks for its lines then. So this looks at the list after its line is marked:
    # one of the two always sees the other.
    if not _still_in(device):
        return _json({"success": False, "error": NOT_KNOWN, "scan": True}, 401)(inside, start_response)
    if line is not None:
        line.settimeout(LOOK_UP_SECONDS)
        inside["werkzeug.socket"] = _Whole(line)
    inside[NAMES] = names = []
    try:
        return app(inside, start_response)
    finally:
        with _lock:
            if line in _lines:
                _lines[line] = ""
            left = [name for name in names if _here.pop(name, "")]      # a phone that sleeps may be let go without the event that says so
        if left:
            _seen[device] = clock()
            _tell()
        try:
            if line is not None:
                line.settimeout(SLOW_SECONDS)
        except OSError:
            pass


def _within(device: str, what: str, most: int, seconds: int) -> bool:
    """Whether a device may do this once more: ``most`` times in so many seconds. What was refused does not count."""
    now = time.monotonic()
    with _lock:
        times = _asked.setdefault((device, what), deque(maxlen=most))
        if len(times) == most and now - times[0] < seconds:
            return False
        times.append(now)
    return True


def _still_in(device: str) -> bool:
    with app.app_context():
        return any(one["id"] == device for one in _devices())


def _expected(said) -> bool:
    """Whether a message of a device goes on to the app. The page has one thing to tell it: which events it wants to hear. Anything else that calls itself
    an event would end as a report of a failure in the log, one for every message, and soon there would be nothing else in there."""
    if not isinstance(said, str) or not said[:2].isascii():               # Python takes the digits of every script for a number, and here only "41" is a goodbye
        return False
    if said.startswith(("45", "46", "b")):               # an event in pieces, as for sending files
        return False
    if not said.startswith("42"):                        # signs of life, the beginning and the end
        return True
    try:
        told = json.loads(said[said.index("["):])
    except (ValueError, RecursionError):
        return False
    return len(told) == 2 and told[0] == "listen" and isinstance(told[1], list)


class _Whole:
    """The line of a live connection as simple_websocket gets it: what is sent goes out as a whole, one thing after the other.

    A line with a time limit sends what fits and says how much that was, and simple_websocket did not listen to that before 1.2: a phone
    that read slowly got the beginning of a long message and then the next one. Several threads send, and what one of them answers to a
    ping must not land in the middle of a message either. What has not arrived after SILENT_SECONDS is given up, and the line with it: whatever
    came after half a message, nobody could read it."""

    def __init__(self, line: socket.socket):
        self.line, self.turn = line, threading.Lock()
        self.news = threading.Event()                    # simple_websocket's own: whoever waits for a message waits for this

    def _in_time(self, do, given, end: float):
        """One step on the line. It may take until ``end``, but not longer than the line lasts."""
        while self.line not in _ended:
            try:
                return do(given)
            except TimeoutError as error:                # nothing happened for LOOK_UP_SECONDS. With a number it is the system that has given the line up
                if error.errno or time.monotonic() > end:
                    raise
        raise ConnectionAbortedError

    def recv(self, size: int) -> bytes:
        return self._in_time(self.line.recv, size, time.monotonic() + SILENT_SECONDS)

    def send(self, data: bytes) -> int:
        if not self.turn.acquire(timeout=GOODBYE_SECONDS if data[:1] == b"\x88" else -1):       # a goodbye does not wait for a long message: it is over anyway
            _end(self.line)
            raise BrokenPipeError
        try:
            left, end = memoryview(data), time.monotonic() + SILENT_SECONDS
            while left:
                if time.monotonic() > end:               # the time limit is one for all of it, however often a little gets through
                    raise TimeoutError
                left = left[self._in_time(self.line.send, left, end):]
        except OSError:
            _end(self.line)
            raise
        finally:
            self.turn.release()
        return len(data)

    def sendall(self, data: bytes) -> None:              # simple_websocket sends with this one since 1.2, and with the other one before
        self.send(data)

    def close(self) -> None:
        _end(self.line)
        with self.turn:                                  # whoever sends is woken by that, but not if the line is taken away before they are awake
            self.line.close()
        self.news.set()                                  # after a message that is too long simple_websocket says so a moment too early, and nobody hears that it is over


class _Waiting(Queue):
    """What engine.io has yet to send to a device. Its own queue has no end: a phone that took in a little all the time and went on saying that it is here was
    never let go, and everything the app told it in the meantime stayed in the memory. So its line ends when too much waits. A page comes back by itself and
    asks how things stand, which is less than all it has missed. engine.io takes out everything at once to send it, so there can be twice as much.

    Whoever has said goodbye is told nothing new, so nothing would look how much still waits. Such a line has a moment to take the goodbye, and then it ends."""

    def __init__(self, line: socket.socket, begun: Queue):
        super().__init__()
        self.line, self.size, self.over = line, 0, False
        while not begun.empty():                         # the first words, from before the line was known
            self.put(begun.get())

    def end_soon(self) -> None:
        if not self.over:
            self.over = True
            soon = threading.Timer(GOODBYE_SECONDS, _end, (self.line,))
            soon.daemon = True
            soon.start()

    def _put(self, packet) -> None:
        if packet is None:                               # engine.io is through with it, whoever began that
            self.end_soon()
        if self.size > WAITING_MOST:                     # before this one is counted: a single message is never too long, however quick the phone is
            _end(self.line)
        self.size += self._bytes(packet)
        super()._put(packet)

    def _get(self):
        packet = super()._get()
        self.size -= self._bytes(packet)
        return packet

    def drop(self) -> None:
        """Nobody takes anything out any more. engine.io keeps a connection for half a minute after its end, and with it all that was never sent."""
        with self.mutex:
            self.queue.clear()
            self.size = 0

    @staticmethod
    def _bytes(packet) -> int:
        return len(packet.data) if packet is not None and isinstance(packet.data, (str, bytes)) else 0      # None is the end, and a ping carries nothing


class _Words(socketio.server.eio._async["websocket"]):
    """A live connection of a device: its messages have an end, there are not endlessly many of them, and what no page says is dropped. Those of the app's own
    pages stay as they are."""

    def __call__(self, environ, start_response):
        self.times = deque(maxlen=MESSAGES) if SECOND_DOOR in environ else None
        if self.times is not None:
            self.server_args = {**self.server_args, "max_message_size": MESSAGE_MOST, "event_class": lambda: environ["werkzeug.socket"].news}
            self.app.__self__.queue = _Waiting(environ["werkzeug.socket"].line, self.app.__self__.queue)      # the connection as engine.io knows it. Nobody waits at its queue yet
        try:
            return super().__call__(environ, start_response)
        finally:
            if self.times is not None and hasattr(self, "ws"):       # it is over. Whoever still reads the line is through before it is taken away
                if not self.ws.connected:                # the other side said goodbye, and the answer is on its way. Without one nobody waits: the reader would only go on filling the memory
                    self.ws.thread.join(GOODBYE_SECONDS)
                _end(self.ws.sock.line)
                self.app.__self__.queue.drop()
                self.app.__self__.close(wait=False, abort=True)      # after words that are no packet engine.io does not notice that it is over, and goes on telling it everything
                self.ws.thread.join(SLOW_SECONDS)

    def wait(self):
        while (said := super().wait()) is not None and self.times is not None:
            self.times.append(time.monotonic())
            if len(self.times) == MESSAGES and self.times[-1] - self.times[0] < MESSAGES_SECONDS:
                _end(self.ws.sock.line)                  # without a goodbye: until that is through, the flood would go on
                return None
            if self.app.__self__.queue.over:             # it has said goodbye, or engine.io is through with it. Whoever goes on talking has had their moment
                _end(self.ws.sock.line)
                return None
            if _expected(said):
                if said.startswith("41"):                # the goodbye of Socket.IO. For engine.io the line would go on
                    self.app.__self__.queue.end_soon()
                break
        return said

    def close(self):
        try:
            super().close()
        except Exception:  # noqa: BLE001 - a line that was cut in the middle of a message cannot say goodbye any more
            if self.times is None:
                raise


socketio.server.eio._async = {**socketio.server.eio._async, "websocket": _Words}


def _shaped(way: Way, answer: Response) -> Response:
    """The app's answer with the fields that are named, and no others."""
    data = answer.get_json(silent=True)
    if not isinstance(data, dict):
        return _json({"success": False, "error": "That did not work."}, 502)
    if not data.get("success"):
        said = str(data.get("error") or "That did not work.") if way.why else "This did not work. The dashboard says what went wrong."
        return _json({"success": False, "error": said}, answer.status_code if answer.status_code >= 400 else 400)
    return _json({"success": True, **only(data, way.gives)}, answer.status_code)


# ── Live news ────────────────────────────────────────────────────────────────

@socketio.on("connect", namespace=SPACE)
def _socket_connect():
    device = flask_request.environ.get(SECOND_DOOR)
    if not device:                                       # not through the gate: nobody has asked for a key
        return False
    with _lock:
        _here[flask_request.sid] = device
        flask_request.environ[NAMES].append(flask_request.sid)
    if not _still_in(device):                            # removed in this very moment, see _live
        with _lock:
            _here.pop(flask_request.sid, None)
        return False
    socketio.emit("app_version", {"version": VERSION}, to=flask_request.sid, namespace=SPACE)      # a page from before an update loads itself again (overlay.js)
    _tell()
    return None


@socketio.on("disconnect", namespace=SPACE)
def _socket_disconnect():
    with _lock:
        device = _here.pop(flask_request.sid, "")
    if device:
        _seen[device] = clock()
        _tell()


@socketio.on("listen", namespace=SPACE)
def _socket_listen(events):
    """The page names the events it wants. It gets those that are named in ``EVENTS`` and is not told about the others."""
    for event in events[:200] if isinstance(events, list) else []:
        if isinstance(event, str) and event in EVENTS:
            join_room(event)


def _pass_on(event: str, payload, to: str | None = None) -> None:
    """Every event the app sends comes by here (core.emit)."""
    if _here and event in EVENTS and to != "dock":       # what goes to the dashboard and to the docks is said once for each of them
        socketio.emit(event, only(payload or {}, EVENTS[event]), to=event, namespace=SPACE)


onlookers.append(_pass_on)


# ── Addresses ────────────────────────────────────────────────────────────────

_NOT_REAL = re.compile(r"(?:utun|tun|tap|wg|ppp|ipsec|tailscale|zt|docker|br-|veth|virbr|vmnet|vboxnet|bridge|awdl|llw|gif|stf|lo)\d*|.*(?:virtual|vethernet|vmware|vpn|wsl|hyper-v|loopback|wireguard|tap-|nordlynx|zerotier|tailscale).*", re.IGNORECASE)


def _way_out() -> str:
    """The address this computer uses towards the internet. Nothing is sent: only the way is asked for."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(("192.0.2.1", 9))              # an address nobody has (RFC 5737)
            return probe.getsockname()[0]
        except OSError:
            return ""


def addresses() -> list[dict]:
    """The addresses of this computer in its networks, the one a phone most likely reaches first."""
    out, found = _way_out(), []
    try:
        import psutil
        cards = {name: [entry.address for entry in entries if entry.family == socket.AF_INET] for name, entries in psutil.net_if_addrs().items()}
        states = psutil.net_if_stats()
        cards = {name: known for name, known in cards.items() if name not in states or states[name].isup}
    except Exception as error:  # noqa: BLE001 - without it there is still the one address
        logger.info("Companion: the network cards cannot be listed (%s)", error)
        cards = {"": [out] if out else []}
    for name, known in cards.items():
        for address in known:
            number = ipaddress.ip_address(address)
            if number.is_loopback or number.is_link_local or number.is_global or number.is_unspecified:      # 169.254…: a card that got no address
                continue
            found.append({"address": address, "card": name, "virtual": bool(_NOT_REAL.fullmatch(name))})
    return sorted(found, key=lambda one: (one["virtual"], one["address"] != out, not one["address"].startswith("192.168."), one["address"]))


def _pick(known: list[dict], settings: dict) -> dict | None:
    """The address the streamer chose; if it has changed, the new one of the same network card; else the likeliest."""
    return (next((one for one in known if one["address"] == settings["address"]), None)
            or next((one for one in known if settings["card"] and one["card"] == settings["card"]), None) or (known[0] if known else None))


# ── The second listener ──────────────────────────────────────────────────────

_main = {"port": 5000}                                   # where the app itself answers (server.serve)
_door: "_Door | None" = None
_state = {"problem": ""}
_turning = threading.RLock()                             # one change of the door at a time


def serves_at(port: int) -> None:
    """The app says where it answers itself."""
    _main["port"] = port


class _Sip(io.RawIOBase):
    """What arrives on a line: so much and no more, in so many seconds altogether. After that it is as if the other side had nothing more to
    say, so nobody holds a line open with one letter a minute, and nobody fills the memory. A live connection reads its line itself."""

    def __init__(self, line: socket.socket):
        self.line, self.left, self.until = line, HEAD_MOST + BODY_MOST, time.monotonic() + SLOW_SECONDS

    def readable(self) -> bool:
        return True

    def readinto(self, into) -> int:
        seconds = self.until - time.monotonic()
        if self.left <= 0 or seconds <= 0:
            return 0
        try:
            self.line.settimeout(seconds)
            number = self.line.recv_into(memoryview(into)[:self.left])
        except OSError:                                  # too late, or the line is gone already
            return 0
        finally:
            with contextlib.suppress(OSError):
                self.line.settimeout(SLOW_SECONDS)       # for the answer
        self.left -= number
        return number


class _Handler(WSGIRequestHandler):
    timeout = SLOW_SECONDS
    server_version, sys_version = "TikNova", ""

    def setup(self):
        super().setup()
        self.rfile.close()
        self.rfile = io.BufferedReader(_Sip(self.connection))

    def log_request(self, code="-", size="-"):
        """Not a line for every request."""

    def log(self, type, message, *args):  # noqa: A002 - its name in werkzeug
        """Whoever sends nonsense does not fill the log."""


class _Door(ThreadedWSGIServer):
    daemon_threads = True

    def __init__(self, address: str, port: int):
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            if sys.platform == "win32":                  # no other program may take the port over
                listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            else:
                listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind((address, port))
            listener.listen(64)
            super().__init__(address, port, gate, _Handler, fd=listener.fileno())
        finally:
            listener.close()                             # werkzeug works on a copy of it
        self.address = address
        threading.Thread(target=self.serve_forever, kwargs={"poll_interval": 0.2}, name="tiknova-companion", daemon=True).start()

    def verify_request(self, request, client_address) -> bool:
        with _lock:
            lines = list(_lines)
            if len(lines) >= LINES_ALL:
                return False
            _lines[request] = ""
        return sum(1 for line in lines if _peer(line) == client_address[0]) < LINES_EACH or self._let_go(request)

    @staticmethod
    def _let_go(request) -> bool:
        with _lock:
            _lines.pop(request, None)
        return False

    def shutdown_request(self, request) -> None:
        self._let_go(request)
        super().shutdown_request(request)

    def shut(self) -> None:
        self.shutdown()
        self.server_close()


def _peer(line: socket.socket) -> str:
    try:
        return line.getpeername()[0]
    except OSError:
        return ""


def _open() -> None:
    """Open the door, or open it at the new address. Needs an app context."""
    global _door
    with _turning:
        settings = cfg_get("companion", DEFAULTS)
        place = _pick(addresses(), settings)
        if not settings["on"]:
            return
        if place is None:
            _shut()
            _state["problem"] = "This computer is in no network right now."
            return
        if _door is not None and _door.address == place["address"]:
            _state["problem"] = ""
            return
        _shut()
        wanted, problem = as_int(settings["port"], 0, 0, 65535), None
        for port in dict.fromkeys([*([wanted] if wanted else []), *range(FIRST_PORT, FIRST_PORT + PORTS)]):
            if port == _main["port"]:
                continue
            try:
                _door = _Door(place["address"], port)
                break
            except OSError as error:
                problem = error
        if _door is None:
            said, _state["problem"] = _state["problem"], "The listener could not be opened. Is another program or a firewall in the way?"
            if said != _state["problem"]:                # it is tried again every few seconds
                logger.error("Companion: the listener could not be opened at %s: %s", place["address"], problem)
            return
        _state["problem"] = ""
        if port != wanted:
            cfg_update("companion", {"port": port}, DEFAULTS)
        logger.info("The Companion answers at http://%s:%s", place["address"], port)


def _shut() -> None:
    """Close the door and end every connection that came through it."""
    global _door
    with _turning:
        door, _door = _door, None
        with _lock:
            _code.update(text="", until=0.0)
        if door is None:
            return
        _cut()
        door.shut()
        _cut()                                           # one that came in just before
        logger.info("The Companion is closed")


def _watch() -> None:
    """A laptop changes its network, the router gives out another address: the door goes along."""
    while True:
        time.sleep(LOOK_SECONDS)
        try:
            with app.app_context():
                before = (_door and _door.address, _state["problem"])
                if cfg_get("companion", DEFAULTS)["on"]:
                    _open()
                if before != (_door and _door.address, _state["problem"]):
                    _tell()
        except Exception:  # noqa: BLE001
            logger.exception("Companion: the look at the network failed")
            time.sleep(30)


def start_background() -> None:
    with app.app_context():
        try:
            _open()
        except Exception:  # noqa: BLE001 - TikNova starts without it
            logger.exception("Companion: it could not be opened")
    threading.Thread(target=_watch, name="tiknova-companion-look", daemon=True).start()


def shut_down() -> None:
    """TikNova ends."""
    _shut()


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    _shut()
    with _lock:
        for memory in (_seen, _here, _wrong, _asked, logged):
            memory.clear()
        _code.update(text="", until=0.0, wrong=0)
        _noted["at"] = 0.0
        _state["problem"] = ""


# ── For the dashboard ────────────────────────────────────────────────────────

def public() -> dict:
    """What the dashboard shows. Needs an app context."""
    settings, known = cfg_get("companion", DEFAULTS), addresses()
    with _lock:
        here = set(_here.values())
        return {"on": bool(settings["on"]), "problem": _state["problem"], "address": _door.address if _door else "", "port": _door.port if _door else 0, "addresses": known,
                "code": _code["text"] != "" and clock() <= _code["until"], "system": sys.platform,
                "devices": [{"id": device["id"], "name": device["name"], "added": device["added"], "seen": max(device["seen"], int(_seen.get(device["id"], 0))), "here": device["id"] in here}
                            for device in sorted(_devices(), key=lambda one: -one["added"])]}


def _tell() -> None:
    with app.app_context():
        emit("companion_updated", public(), to="dashboard")


@app.route("/api/companion")
def api_companion():
    return ok(**public())


@app.route("/api/companion/config", methods=["POST"])
def api_companion_config():
    """{on} opens or closes the door, {address} chooses the network it is opened in."""
    data = body()
    if "address" in data:
        chosen = next((one for one in addresses() if one["address"] == data["address"]), None)
        if chosen is None:
            return fail("This computer does not have this address any more.")
        cfg_update("companion", {"address": chosen["address"], "card": chosen["card"]}, DEFAULTS)
    if "on" in data:
        cfg_update("companion", {"on": bool(data["on"])}, DEFAULTS)
        if not data["on"]:
            _shut()
            _state["problem"] = ""
    _open()
    _tell()
    return ok(**public())


@app.route("/api/companion/code", methods=["POST"])
def api_companion_code():
    """A new code for one device, as a QR code and to be typed. The one before stops working."""
    with _turning:
        if _door is None:
            return fail(_state["problem"] or "Switch the Companion on first.")
        _new_code()
        address = f"http://{_door.address}:{_door.port}"
        return ok(rows=qr.rows(f"{address}{PAGE}#{_code['text']}"), code=_code["text"][:4] + "-" + _code["text"][4:], address=address, seconds=CODE_SECONDS)


@app.route("/api/companion/remove", methods=["POST"])
def api_companion_remove():
    if not _remove(str(body().get("id") or "")):
        return fail("This device is not in the list any more.")
    _tell()
    return ok(**public())

