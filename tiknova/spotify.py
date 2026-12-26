"""The Spotify app beside TikNova: what it plays, the controls for it, search, and starting a song.

Nothing here needs a login or a developer account. What plays, and how far it is, comes from the place where every player tells
the operating system about itself: the media controls of Windows, AppleScript on macOS, MPRIS on Linux. Songs are searched and
started with ``spotify_cli``, a small program that Spotify ships with its app for Windows and macOS since version 1.3. Spotify
does not document it, so everything that needs it is an extra: without it the player and its buttons still work, a pasted link
still plays, and a search opens in Spotify itself.

The rest of the app sees one picture of all this (``snapshot``) and gives orders by name (``control``, ``play``). Which songs are
requests, and when Spotify has to be quiet, is decided in tiknova/music.py.
"""
import asyncio
import concurrent.futures
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time

from flask import Response, request

from .core import app, as_int, body, cfg_get, cfg_set, emit, fail, has_role, logger, ok

clock = time.monotonic
SHOWN = 20                                               # songs of what comes next that anybody gets to see
URI = re.compile(r"spotify:(?:track|album|playlist|artist|episode|show):[A-Za-z0-9]{22}")
_LINK = re.compile(r"https?://open\.spotify\.com/(?:intl-[a-z]+/)?(track|album|playlist|artist|episode|show)/([A-Za-z0-9]{22})")
REPEAT = ("off", "all", "one")
_NOTHING = {"running": False, "playing": False, "uri": "", "title": "", "artist": "", "album": "", "cover": "", "duration": 0.0, "position": 0.0,
            "volume": None, "shuffle": None, "repeat": None, "ad": False, "problem": ""}


class SpotifyError(RuntimeError):
    """Something the streamer can read."""


class _NotAllowed(Exception):
    """macOS has not been told that TikNova may ask Spotify."""


# What can go wrong between two programs. A time-out is a class of its own in each library that has one.
_TROUBLE = (OSError, LookupError, RuntimeError, ValueError, TimeoutError, concurrent.futures.TimeoutError, subprocess.SubprocessError)


def to_uri(text: str) -> str:
    """The address of a song, album or list inside the app, from a link or from such an address. Empty if it is neither."""
    text = (text or "").strip()
    link = _LINK.match(text)
    return f"spotify:{link.group(1)}:{link.group(2)}" if link else text if URI.fullmatch(text) else ""


# ── Starting other programs ──────────────────────────────────────────────────


def _run(command: list[str], timeout: float = 10) -> subprocess.CompletedProcess:
    """Run a program without a window. Its arguments are passed as they are, never through a shell."""
    extra = {}
    if sys.platform == "win32":
        extra["creationflags"] = 0x08000000           # no console window
        if getattr(sys, "frozen", False):             # a packed TikNova looks for libraries in its own folder, and a program it starts would do the same
            import ctypes
            ctypes.windll.kernel32.SetDllDirectoryW(None)
    return subprocess.run(command, stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout, encoding="utf-8", errors="replace", check=False, **extra)


def _open(address: str) -> None:
    """Hand an address (spotify:…) to the system, which gives it to Spotify."""
    try:
        if sys.platform == "win32":
            os.startfile(address)
        elif sys.platform == "darwin":
            _run(["/usr/bin/open", address])
        else:
            subprocess.Popen(["xdg-open", address], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError) as error:
        raise SpotifyError("Spotify could not be opened. Is it installed?") from error


# ── Spotify's own small program ──────────────────────────────────────────────

_cli_lock = threading.Lock()
_cli_seen = {"at": -1e9, "path": ""}
_picked = {"at": -1e9}      # when the streamer last started a song or a list here
_began = {"mark": "", "at": -1e9, "last": -1e9}      # the song that plays, and when it was seen playing first and last
_peek = {"at": -1e9}
_BIGGER = {"ab67616d00004851": "ab67616d00001e02"}      # the address of a cover holds its size; the small one is blurred on today's screens


def cli_path() -> str:
    """Where spotify_cli is, or an empty text. Looked up again once a minute, because Spotify may be installed or updated meanwhile."""
    now = clock()
    if now - _cli_seen["at"] < 60:
        return _cli_seen["path"]
    if sys.platform == "win32":
        places = [os.path.join(os.environ[root], *rest) for root, *rest in (("APPDATA", "Spotify", "spotify_cli.exe"), ("LOCALAPPDATA", "Spotify", "spotify_cli.exe"),
                                                                            ("LOCALAPPDATA", "Microsoft", "WindowsApps", "spotify_cli.exe")) if os.environ.get(root)]
    elif sys.platform == "darwin":
        inside = "Applications/Spotify.app/Contents/MacOS/spotify_cli"
        places = ["/" + inside, os.path.join(os.path.expanduser("~"), inside)]
    else:
        places = []
    found = next((place for place in places if os.path.lexists(place)), "") or shutil.which("spotify_cli.exe" if sys.platform == "win32" else "spotify_cli") or ""      # lexists: the Store's link cannot be followed
    _cli_seen.update(at=now, path=found)
    return found


def cli(*words: str, flags: tuple[str, ...] = (), timeout: float = 10) -> dict:
    """One question to spotify_cli. Words come before flags, or it does not understand them."""
    path = cli_path()
    if not path:
        raise SpotifyError("This version of Spotify cannot be searched from outside. Update Spotify, or paste a link.")
    with _cli_lock:
        try:
            done = _run([path, *words, *flags, "--format", "json"], timeout)
        except subprocess.TimeoutExpired as error:
            raise SpotifyError("Spotify does not answer. Close it and open it again.") from error
        except (OSError, ValueError) as error:         # ValueError: a sign no program can be given
            _cli_seen["at"] = -1e9
            raise SpotifyError("Spotify does not answer. Close it and open it again.") from error
    try:
        answer = json.loads(done.stdout) if done.stdout.strip() else {}
    except ValueError:
        answer = {}
    if not isinstance(answer, dict):
        answer = {}
    if done.returncode and "entities" not in answer:      # a look-up with one unknown address answers the others all the same
        logger.warning("spotify_cli %s: %s", words[0], done.stderr.strip()[:200])
        raise SpotifyError("Spotify could not do that.")
    return answer


def can_search() -> bool:
    return bool(cli_path())


def _cover(address) -> str:
    address = str(address or "")
    if address.startswith("spotify:image:"):
        address = "https://i.scdn.co/image/" + address[14:]
    address = address.replace("https://open.spotify.com/image/", "https://i.scdn.co/image/")
    for small, large in _BIGGER.items():
        address = address.replace("/image/" + small, "/image/" + large)
    return address if address.startswith("https://") else ""


def _details(uris: list[str]) -> dict[str, dict]:
    """Length, cover and album of songs."""
    found = {}
    uris = [uri for uri in dict.fromkeys(uris) if URI.fullmatch(uri)][:50]
    if not uris:
        return found
    for entity in cli("lookup", *uris, flags=("--fields", "duration")).get("entities") or []:
        if isinstance(entity, dict) and entity.get("uri"):
            facts = {fact.get("field"): fact.get("value") for fact in entity.get("metadata") or [] if isinstance(fact, dict)}
            length = str(facts.get("duration") or "")
            found[entity["uri"]] = {"duration": int(length) / 1000 if length.isdigit() else 0, "cover": _cover(entity.get("image_url")),
                                    "album": ((entity.get("parent") or {}).get("name") or "") if isinstance(entity.get("parent"), dict) else "",
                                    "title": entity.get("name") or "", "artist": ", ".join(str(person.get("name")) for person in entity.get("contributors") or [] if isinstance(person, dict) and person.get("name"))}
    return found


def _rows(items, artist) -> list[dict]:
    """Songs as the song queue knows them, with length and cover."""
    songs = [item for item in items or [] if isinstance(item, dict) and URI.fullmatch(str(item.get("uri") or ""))]
    try:
        details = _details([item["uri"] for item in songs])
    except SpotifyError:
        details = {}                                  # a list without covers is better than none
    return [{"video_id": item["uri"], "platform": "spotify", "title": item.get("name") or "Unknown title", "channel": artist(item) or "Unknown",
             "duration": round(details.get(item["uri"], {}).get("duration") or 0), "thumbnail_url": details.get(item["uri"], {}).get("cover") or "/static/icon-96.png"} for item in songs]


def search(text: str, limit: int = 10) -> list[dict]:
    """Songs in Spotify's catalogue, best first."""
    text = " ".join((text or "").split())[:200]
    if not text:
        return []
    answer = cli("search", " " + text if text.startswith("-") else text, flags=("--type", "track", "--limit", str(limit)))
    return _rows(answer.get("tracks"), lambda item: ", ".join(str(name) for name in item.get("artists") or []))


def _waiting() -> tuple[str, list[dict]]:
    """The song that plays, and what Spotify plays after it, in its own words. First what was put into the queue by hand, then the list
    or album goes on."""
    answer = cli("queue", "list")
    current = (answer.get("currently_playing") or {}).get("uri") if isinstance(answer.get("currently_playing"), dict) else None
    rows = answer.get("next_tracks") or []
    if rows and isinstance(rows[0], dict) and rows[0].get("uri") == current and rows[0].get("provider") != "queue":
        rows = rows[1:]                               # the list may begin with the song that plays
    return str(current or ""), [row for row in rows if isinstance(row, dict) and URI.fullmatch(str(row.get("uri") or ""))]


def up_next() -> list[dict]:
    """The same as a list for the dashboard. ``queued``: somebody put it there by hand."""
    rows = _waiting()[1][:SHOWN]
    return [{**song, "queued": row.get("provider") == "queue"} for song, row in zip(_rows(rows, lambda item: item.get("artist")), rows, strict=True)]


def jump(uri: str, place: int = 0) -> None:
    """Play one of the songs that come next, now. Starting it by its address would end the list it comes from, so Spotify is led to it:
    a song further down is put in front of the list and then Spotify goes on to it. What was queued by hand before it is queued again."""
    with _asking:
        was_playing = _state["playing"]
        current, rows = _waiting()
        listed = 0 <= place < len(rows) and rows[place]["uri"] == uri
        if uri and uri == current and not listed:     # the button was pressed twice
            if not was_playing:
                cli("resume")
            return
        if not listed:                                # the list has moved on since it was shown
            place = next((number for number, row in enumerate(rows) if row["uri"] == uri), -1)
        queued = next((number for number, row in enumerate(rows) if row.get("provider") != "queue"), len(rows))
        if min(place, queued) >= SHOWN:               # further down than anybody can see: each step there and back starts the program once more
            place = -1
        if place > queued:
            cli("queue", "add", uri)
            for _look in range(4):
                rows_now = _waiting()[1]
                if len(rows_now) > queued and rows_now[queued]["uri"] == uri:
                    break
                time.sleep(0.25)
            else:
                place = -1                            # it did not take it where it was expected
        if place < 0:
            play(uri)
            return
        for _step in range(min(place, queued) + 1):
            cli("next")
        for row in rows[:min(place, queued)]:
            cli("queue", "add", row["uri"])
        if not was_playing:
            cli("resume")


def playlists() -> list[dict]:
    """The streamer's own lists."""
    answer = cli("library", "list", flags=("--type", "playlist", "--limit", "50"))
    return [{"uri": item["uri"], "title": item.get("name") or ""} for item in answer.get("items") or []
            if isinstance(item, dict) and item.get("type", "playlist") == "playlist" and URI.fullmatch(str(item.get("uri") or ""))]


# ── What each system knows about the player ──────────────────────────────────
# read() returns the fields it knows, or None when Spotify has nothing to say. position None means "no idea": it is counted here.
# act() returns True if the order was taken.


class _Linux:
    """MPRIS: the interface of every player on the session's D-Bus."""
    every = 1.0
    NAME, PATH = "org.mpris.MediaPlayer2.spotify", "/org/mpris/MediaPlayer2"
    PLAYER, PROPERTIES = "org.mpris.MediaPlayer2.Player", "org.freedesktop.DBus.Properties"
    LOOPS = {"None": "off", "Playlist": "all", "Track": "one"}
    can = {"play", "pause", "next", "previous", "seek", "volume", "shuffle", "repeat", "start"}

    def __init__(self):
        from jeepney.io import blocking
        self._connect = blocking.open_dbus_connection
        self._bus, self._lock = None, threading.Lock()

    def _ask(self, message):
        from jeepney import MessageType
        with self._lock:
            try:
                if self._bus is None:
                    self._bus = self._connect(bus="SESSION")
                answer = self._bus.send_and_get_reply(message, timeout=2)
            except Exception:
                if self._bus is not None:
                    self._bus.close()
                self._bus = None
                raise
        if answer.header.message_type is MessageType.error:
            raise LookupError(str(answer.body))
        return answer.body

    def _player(self) -> str | None:
        from jeepney.bus_messages import message_bus
        return next((name for name in self._ask(message_bus.ListNames())[0] if name == self.NAME or name.startswith(self.NAME + ".")), None)

    def _call(self, name: str, member: str, signature: str | None = None, values: tuple = (), interface: str | None = None):
        from jeepney import DBusAddress, new_method_call
        return self._ask(new_method_call(DBusAddress(self.PATH, name, interface or self.PLAYER), member, signature, values))

    def read(self) -> dict | None:
        name = self._player()
        if not name:
            return None
        facts = {key: value[1] for key, value in self._call(name, "GetAll", "s", (self.PLAYER,), self.PROPERTIES)[0].items()}
        song = {key: value[1] for key, value in (facts.get("Metadata") or {}).items()}
        track = str(song.get("mpris:trackid") or "").replace("/com/spotify/", "spotify:").replace("/", ":")
        playing = facts.get("PlaybackStatus") == "Playing"
        position = (facts.get("Position") or 0) / 1e6
        return {"playing": playing, "uri": track if track.startswith("spotify:") else "", "title": song.get("xesam:title") or "", "artist": ", ".join(song.get("xesam:artist") or []),
                "album": song.get("xesam:album") or "", "cover": _cover(song.get("mpris:artUrl")), "duration": (song.get("mpris:length") or 0) / 1e6,
                "position": None if playing and not position else position,      # some versions always say 0
                "volume": round(facts["Volume"] * 100) if isinstance(facts.get("Volume"), float) else None, "shuffle": facts.get("Shuffle"),
                "repeat": self.LOOPS.get(facts.get("LoopStatus"))}

    def act(self, action: str, value) -> bool:
        name = self._player()
        if not name:
            return False
        if action in ("play", "pause", "next", "previous"):
            self._call(name, action.title())
        elif action == "seek":                        # SetPosition is ignored by some versions, a jump from here is not
            here = (self._call(name, "Get", "ss", (self.PLAYER, "Position"), self.PROPERTIES)[0][1] or snapshot()["position"] * 1e6)
            self._call(name, "Seek", "x", (int(value * 1e6 - here),))
        elif action == "start":
            self._call(name, "OpenUri", "s", (value,))
        elif action == "volume":
            self._call(name, "Set", "ssv", (self.PLAYER, "Volume", ("d", value / 100)), self.PROPERTIES)
        elif action == "shuffle":
            self._call(name, "Set", "ssv", (self.PLAYER, "Shuffle", ("b", value)), self.PROPERTIES)
        elif action == "repeat":
            self._call(name, "Set", "ssv", (self.PLAYER, "LoopStatus", ("s", {there: here for here, there in self.LOOPS.items()}[value])), self.PROPERTIES)
        return True


class _Mac:
    """AppleScript, spoken in JavaScript. The first question makes macOS ask whether TikNova may do this."""
    every = 2.0
    can = {"play", "pause", "next", "previous", "seek", "volume", "shuffle", "repeat", "start"}
    READ = """function run(a) { const s = Application("com.spotify.client"); if (!s.running()) return "null";
const g = f => { try { return f() } catch (e) { if (String(e).indexOf("-1743") > 0) throw e; return null } };
const o = { state: String(s.playerState()), position: g(() => s.playerPosition()), volume: g(() => s.soundVolume()), shuffle: g(() => s.shuffling()), repeat: g(() => s.repeating()), uri: g(() => s.currentTrack.id()) };
if (o.uri && o.uri !== a[0]) { const t = s.currentTrack; for (const k of ["name", "artist", "album", "duration", "artworkUrl"]) o[k] = g(() => t[k]()) }
return JSON.stringify(o) }"""
    ACT = """function run(a) { const s = Application("com.spotify.client"), v = a[1]; if (!s.running()) return "off";
({ play: () => s.play(), pause: () => s.pause(), next: () => s.nextTrack(), previous: () => s.previousTrack(), seek: () => { s.playerPosition = Number(v) }, volume: () => { s.soundVolume = Number(v) },
shuffle: () => { s.shuffling = v === "1" }, repeat: () => { s.repeating = v !== "off" }, start: () => s.playTrack(v) })[a[0]](); return "ok" }"""

    def __init__(self):
        self._song: dict = {}
        self.wanted_volume = None

    def _tell(self, script: str, *values: str, timeout: float = 8) -> str:
        done = _run(["/usr/bin/osascript", "-l", "JavaScript", "-e", script, *values], timeout)
        if done.returncode:
            if "-1743" in done.stderr or "-1712" in done.stderr:
                raise _NotAllowed
            raise OSError(done.stderr.strip()[:200])
        return done.stdout.strip()

    def read(self) -> dict | None:
        facts = json.loads(self._tell(self.READ, self._song.get("uri", ""), timeout=60 if not self._song else 8) or "null")
        if facts is None:
            return None
        uri = facts.get("uri") or ""
        if uri != self._song.get("uri"):
            cover = facts.get("artworkUrl")
            self._song = {"uri": uri, "title": facts.get("name") or "", "artist": facts.get("artist") or "", "album": facts.get("album") or "",
                          "cover": _cover(cover) if cover != "missing value" else "", "duration": (facts.get("duration") or 0) / 1000}
        volume = facts.get("volume")
        if volume is not None and self.wanted_volume is not None and abs(volume - self.wanted_volume) <= 1:
            volume = self.wanted_volume               # Spotify often says one less than it was told
        return {**self._song, "playing": facts.get("state") == "playing", "position": facts.get("position"), "volume": volume, "shuffle": facts.get("shuffle"),
                "repeat": None if facts.get("repeat") is None else "all" if facts["repeat"] else "off"}

    def act(self, action: str, value) -> bool:
        if action == "start" and cli_path():
            return False                              # this way would bring Spotify's window to the front
        if action == "volume":
            self.wanted_volume = int(value)
        return self._tell(self.ACT, action, "1" if value is True else "0" if value is False else str(value if value is not None else "")) == "ok"


class _Windows:
    """The media controls of Windows, the ones behind the keys of a keyboard. They speak asynchronously, so they live in a thread of their own."""
    every = 1.0
    can = {"play", "pause", "next", "previous", "seek", "shuffle", "repeat"}
    PLAYING, REPEATS = 4, {0: "off", 1: "one", 2: "all"}

    def __init__(self):
        from winrt.windows.media import MediaPlaybackAutoRepeatMode
        from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager
        from winrt.windows.storage.streams import Buffer, DataReader, InputStreamOptions
        self._sessions, self._mode = GlobalSystemMediaTransportControlsSessionManager, MediaPlaybackAutoRepeatMode
        self._buffer, self._reader, self._options = Buffer, DataReader, InputStreamOptions
        self._manager, self._pictured, self._looks = None, "", []
        self._loop = asyncio.new_event_loop()
        threading.Thread(target=self._loop.run_forever, name="tiknova-spotify-windows", daemon=True).start()

    def _wait(self, work):
        return asyncio.run_coroutine_threadsafe(work, self._loop).result(timeout=6)

    async def _session(self):
        if self._manager is None:
            self._manager = await self._sessions.request_async()
        return next((one for one in self._manager.get_sessions() if "spotify" in (one.source_app_user_model_id or "").lower()), None)

    async def _picture(self, reference) -> bytes:
        stream = await reference.open_read_async()
        size = min(int(stream.size), 4_000_000)
        buffer = self._buffer(size)
        await stream.read_async(buffer, size, self._options.READ_AHEAD)
        reader, content = self._reader.from_buffer(buffer), bytearray(buffer.length)
        reader.read_bytes(content)
        return bytes(content)

    async def _read(self) -> dict | None:
        session = await self._session()
        if session is None:
            return None
        info, line, song = session.get_playback_info(), session.get_timeline_properties(), await session.try_get_media_properties_async()
        playing = int(info.playback_status) == self.PLAYING
        position = (line.position - line.start_time).total_seconds()
        if playing and line.last_updated_time.year > 2000:      # it is written down now and then; since then the song went on
            position += max(0.0, time.time() - line.last_updated_time.timestamp())
        duration = (line.end_time - line.start_time).total_seconds()
        title, artist = (song.title or "", song.artist or "") if song else ("", "")
        name = title + "|" + artist
        if name != self._pictured:                    # the picture comes a little later than the title, so it is fetched again
            self._pictured, self._looks = name, [clock(), clock() + 1.5, clock() + 4]
        if song and song.thumbnail and self._looks and clock() >= self._looks[0]:
            self._looks.pop(0)
            try:
                _picture.update(content=await self._picture(song.thumbnail), name=name)
            except Exception:  # noqa: BLE001 - a song without its picture is still a song
                _picture.update(content=b"", name=name)
        return {"playing": playing, "uri": None, "title": title, "artist": artist, "album": (song.album_title or "") if song else "",
                "cover": f"/api/spotify/cover?of={abs(hash(_picture['content']))}" if _picture["content"] and _picture["name"] == name else "", "duration": duration,
                "position": min(position, duration) if duration else position, "volume": None, "shuffle": info.is_shuffle_active,
                "repeat": self.REPEATS.get(int(info.auto_repeat_mode)) if info.auto_repeat_mode is not None else None}

    async def _act(self, action: str, value) -> bool:
        session = await self._session()
        if session is None:
            return False
        if action == "seek":
            start = session.get_timeline_properties().start_time.total_seconds()
            return await session.try_change_playback_position_async(int((start + value) * 10_000_000))
        if action == "shuffle":
            return await session.try_change_shuffle_active_async(bool(value))
        if action == "repeat":
            return await session.try_change_auto_repeat_mode_async({"off": self._mode.NONE, "one": self._mode.TRACK, "all": self._mode.LIST}[value])
        return await {"play": session.try_play_async, "pause": session.try_pause_async, "next": session.try_skip_next_async, "previous": session.try_skip_previous_async}[action]()

    def read(self) -> dict | None:
        try:
            return self._wait(self._read())
        except OSError:
            self._manager = None                      # Spotify or the service of Windows went away: begin again
            raise

    def act(self, action: str, value) -> bool:
        return action in self.can and bool(self._wait(self._act(action, value)))


class _OnlyCli:
    """When the system says nothing: spotify_cli knows the song and whether it plays, the time is counted here. It is a program that
    has to be started for every look, so there are few of them."""
    every = 4.0
    can: set[str] = set()

    def read(self) -> dict | None:
        now = cli("now-playing").get("currently_playing")
        if not isinstance(now, dict) or not now.get("uri"):
            return None
        title, _dash, artist = str(now.get("description") or "").rpartition(" — ")
        return {"playing": bool(now.get("is_playing")), "uri": now["uri"], "title": title or artist, "artist": artist if title else "", "album": "", "cover": "", "duration": 0.0,
                "position": None, "volume": None, "shuffle": None, "repeat": None}

    def act(self, action: str, value) -> bool:  # noqa: ARG002
        return False


# ── One picture for everybody ────────────────────────────────────────────────

_lock = threading.RLock()            # for the picture: held for a moment only
_asking = threading.RLock()          # for talking to Spotify, which can take seconds when it hangs
_state = dict(_NOTHING)
_read_at = -1e9
_told: dict = {}
_backend = None
_backend_tried = -1e9
_picture = {"content": b"", "name": ""}
_known: dict[str, dict] = {}         # what spotify_cli said about a song, by its mark
_volume = {"at": -1e9, "value": None, "read": None}
_hold = {"on": False, "asked": -1e9, "mark": "", "looking": 0.0, "tries": 0}


def forget() -> None:
    """Back to the start (used by the tests)."""
    global _backend, _backend_tried, _read_at
    with _lock:
        _state.clear()
        _state.update(_NOTHING)
        _backend, _backend_tried, _read_at = None, -1e9, -1e9
        _told.clear()
        _known.clear()
        _picture.update(content=b"", name="")
        _volume.update(at=-1e9, value=None, read=None)
        _hold.update(on=False, asked=-1e9, mark="", looking=0.0, tries=0)
        _cli_seen.update(at=-1e9, path="")
        _picked["at"] = -1e9
        _began.update(mark="", at=-1e9, last=-1e9)
        _peek["at"] = -1e9


def _allowed() -> bool:
    """macOS shows a question the first time, so the streamer presses a button first and knows what it is about."""
    return sys.platform != "darwin" or bool(cfg_get("spotify").get("allowed"))


def _system():
    """The way to the player on this computer. A missing part of the system is not looked for again for a while."""
    global _backend, _backend_tried
    if _backend is not None and not (isinstance(_backend, _OnlyCli) and _allowed() and sys.platform == "darwin"):
        return _backend
    now = clock()
    if now - _backend_tried < 60:
        return _backend
    _backend_tried = now
    try:
        if not _allowed():
            raise _NotAllowed
        _backend = _Windows() if sys.platform == "win32" else _Mac() if sys.platform == "darwin" else _Linux()
    except Exception as error:  # noqa: BLE001 - a package or a service is not there
        logger.info("Spotify cannot be read through the system (%s)", error)
        _backend = _OnlyCli() if cli_path() else None
    return _backend


def mark(state: dict) -> str:
    """What tells one song from the next. By name, because the address may become known a moment later."""
    return state["title"] + "|" + state["artist"] if state["title"] else state["uri"]


def is_track(state: dict, uri: str) -> bool:
    return bool(uri) and state["uri"] == uri


def _process_runs() -> bool:
    """Whether the app is open at all. Asked when it says nothing, because an app that has not played yet is silent on Windows and macOS."""
    try:
        import psutil
        return any((process.info.get("name") or "").lower() in ("spotify", "spotify.exe") for process in psutil.process_iter(["name"]))
    except Exception:  # noqa: BLE001
        return False


def _complete(new: dict) -> None:
    """Fill in what the system did not say and spotify_cli knows: the address, the cover and the length of a song."""
    if not cli_path() or (new["uri"] and new["cover"] and new["duration"]) or not (new["uri"] or new["title"]):
        return
    key = new["title"] + "|" + new["artist"]
    known = _known.get(key)
    if known is None or (not known.get("uri") and known["tries"] < 4 and clock() - known["at"] > 2):      # at a change of songs the two may disagree for a moment
        try:
            uri = new["uri"]
            if not uri:
                now = cli("now-playing").get("currently_playing") or {}
                uri = str(now.get("uri") or "") if str(now.get("description") or "").startswith(new["title"][:40]) else ""
            details = dict(_details([uri]).get(uri, {}), uri=uri) if uri else {}
        except SpotifyError:
            details = {}
        _known[key] = {**details, "tries": known["tries"] + 1 if known else 1, "at": clock()}
        while len(_known) > 60:
            _known.pop(next(iter(_known)))
    for field, value in _known[key].items():
        if field in new and value and (not new[field] or (field == "cover" and new["cover"].startswith("/"))):      # its cover is clean, the one Windows hands over is not always
            new[field] = value


def refresh() -> dict:
    """Ask Spotify now, tell the dashboard if something changed, and return the picture. Needs an app context."""
    global _read_at
    with _asking:
        with _lock:
            before, before_at = dict(_state), _read_at
        system = _system()
        facts, problem = None, ""
        try:
            facts = system.read() if system is not None else None
        except _NotAllowed:
            problem = "not_allowed"
        except _TROUBLE as error:
            logger.debug("Spotify did not answer: %s", error)
        now = clock()
        new = dict(_NOTHING, problem=problem)
        if facts is None:
            new["running"] = _process_runs()
            # Spotify has a setting (the overlay for media keys) that also hides its songs from Windows.
            if new["running"] and not problem and cli_path() and not isinstance(system, _OnlyCli) and sys.platform == "win32":
                try:
                    facts = _OnlyCli().read()
                except SpotifyError:
                    facts = None
        if facts is None:
            pass
        else:
            new.update({key: value for key, value in facts.items() if value is not None}, running=True)
            new["ad"] = new["uri"].startswith("spotify:ad") or (new["title"] in ("Advertisement", "Spotify") and not new["album"])
            if not new["ad"]:
                _complete(new)
            if facts.get("position") is None:         # counted here: from the last picture if it is the same song
                same = mark(new) == mark(before)
                new["position"] = (before["position"] + (now - before_at if before["playing"] else 0.0)) if same else 0.0
            if new["duration"]:
                new["position"] = min(new["position"], new["duration"])
            if new["volume"] is None and cli_path():
                new["volume"] = _cli_volume(now)
        with _lock:
            _state.update(new)                        # never empty in between: ready() and others read it without the lock
            _read_at = now
            if new["playing"]:
                if mark(new) != _began["mark"]:
                    _began.update(mark=mark(new), at=clock())
                _began["last"] = clock()
            if _hold["on"] and not new["playing"] and mark(new) and now - _hold["asked"] < 8:
                _hold["mark"] = mark(new)             # paused at a change of songs, it may show the new one only now
            _tell()
        return dict(new)


def _cli_volume(now: float) -> int | None:
    if now - _volume["at"] > 20:
        _volume["at"] = now
        try:
            own = next((device for device in cli("devices", "list").get("devices") or [] if isinstance(device, dict) and device.get("is_self", device.get("is_local"))), None)
            read = round(float(own["volume"])) if own and own.get("volume") is not None else None
            if read != _volume["read"]:               # some versions do not notice their own slider: then what was set here stays
                _volume.update(value=read, read=read)
        except (SpotifyError, TypeError, ValueError):
            pass
    return _volume["value"]


def snapshot() -> dict:
    """The last picture, with the song moved on by the time since."""
    with _lock:
        state = dict(_state)
        if state["playing"]:
            state["position"] += clock() - _read_at
            if state["duration"]:
                state["position"] = min(state["position"], state["duration"])
        return state


def _abilities() -> list[str]:
    if not _state["running"]:
        return []
    can = set(_backend.can) if _backend is not None and not _state["problem"] else set()
    if cli_path():
        can |= {"play", "pause", "next", "previous", "seek", "volume", "shuffle", "repeat", "start", "queue"}
    if _state["ad"]:
        can -= {"seek", "next", "previous"}
    if sys.platform == "win32":                       # play() hands the link to Windows when spotify_cli is missing
        can.add("start")
    return sorted(can)


def public() -> dict:
    """What the dashboard shows."""
    state = snapshot()
    return {**state, "position": round(state["position"], 1), "duration": round(state["duration"], 1), "can": _abilities(), "search": can_search(),
            "held": _hold["on"], "requests": ready(), "system": sys.platform, "ask": sys.platform == "darwin" and not _allowed()}


def _tell(force: bool = False) -> None:
    """Send the picture when it changed. The page moves the song on by itself, so only a jump in time is news."""
    now, picture = clock(), public()
    if not force and _told:
        expected = _told["picture"]["position"] + (now - _told["at"] if _told["picture"]["playing"] else 0)
        if abs(expected - picture["position"]) < 1.5 and {**picture, "position": 0} == {**_told["picture"], "position": 0}:
            return
    _told.update(picture=picture, at=now)
    emit("spotify_state", picture, to="dashboard")


# ── Orders ───────────────────────────────────────────────────────────────────


def ready() -> bool:
    """Whether requests can play in the app now: songs start there reliably and by themselves. On Windows that takes spotify_cli; a
    link opened there brings Spotify to the front and does not always play, which is good enough for a press by the streamer only."""
    return _state["running"] and (bool(cli_path()) or (sys.platform != "win32" and "start" in _abilities()))


def control(action: str, value=None) -> None:
    """One press of a button: play, pause, next, previous, seek (seconds), volume (0-100), shuffle (on or off), repeat (off, all, one)."""
    with _asking:
        if action not in _abilities():
            raise SpotifyError("Spotify is not running." if not _state["running"] else "Spotify does not allow that right now.")
        if action == "seek":
            value = max(0.0, float(value or 0))
        elif action == "volume":
            value = max(0, min(100, int(float(value or 0))))
        elif action == "shuffle":
            value = bool(value)
        elif action == "repeat" and value not in REPEAT:
            value = "off"
        done = False
        try:
            done = action in _backend.can and _backend.act(action, value) if _backend is not None else False
        except _NotAllowed as error:
            _state["problem"] = "not_allowed"
            _tell()
            raise SpotifyError("macOS does not let TikNova control Spotify. Allow it under System Settings, Privacy & Security, Automation.") from error
        except _TROUBLE as error:
            logger.debug("Spotify did not take %s: %s", action, error)
        if not done:
            if not cli_path():
                raise SpotifyError("Spotify could not do that.")
            words = {"play": ("resume",), "seek": ("seek", str(round((value or 0) * 1000))), "volume": ("volume", f"{(value or 0) / 100:.2f}"), "shuffle": ("shuffle", "on" if value else "off"),
                     "repeat": ("repeat", {"off": "off", "all": "context", "one": "track"}.get(value, "off"))}.get(action, (action,))
            cli(*words)
        # The page shows the result at once; the next look at Spotify corrects it if it was not so.
        with _lock:
            _state["position"] = value if action == "seek" else snapshot()["position"]
            _restart_clock()
            if action in ("play", "pause"):
                _state["playing"] = action == "play"
            elif action in ("volume", "shuffle", "repeat"):
                _state[action] = value
                if action == "volume":
                    _volume.update(at=clock(), value=value)
            _tell()


def _restart_clock() -> None:
    global _read_at
    _read_at = clock()


def quietly(action: str, value=None, then=None) -> None:
    """An order nobody pressed a button for. It may fail without a word to the streamer, and nobody waits for it."""
    def order():
        with app.app_context():
            try:
                control(action, value)
            except SpotifyError as error:
                logger.info("Spotify: %s: %s", action, error)
        if then:
            then()
    _aside(order)


def _aside(work) -> None:
    threading.Thread(target=work, name="tiknova-spotify-order", daemon=True).start()


def play(uri: str) -> None:
    """Start a song, an album or a list, without bringing Spotify to the front where the system allows it."""
    if not URI.fullmatch(uri or ""):
        raise SpotifyError("That is not a link to something in Spotify.")
    if not _state["running"]:
        raise SpotifyError("Spotify is not running.")
    with _asking:
        if cli_path():
            cli("play", uri)
            return
        try:
            if _backend is not None and "start" in _backend.can and _backend.act("start", uri):
                return
        except (_NotAllowed, *_TROUBLE) as error:
            logger.info("Spotify did not start a song: %s", error)
        _open(uri)


def picked() -> bool:
    """Whether the streamer has just chosen what plays now, in TikNova. Asked once for each choice: then it is no longer new."""
    new = clock() - _picked["at"] < 12
    _picked["at"] = -1e9
    return new


# ── Being quiet while a requested song plays ─────────────────────────────────


def hold() -> bool:
    """Make room for another song. True when nothing is in the way (any more), False while Spotify is just being asked or paused."""
    if _system() is None and not cli_path():
        return True
    with _lock:
        now = clock()
        if now - _read_at > 3:                        # an old picture says nothing about this moment: look first
            if not _hold["looking"]:
                _hold["looking"] = now
                _aside(_look)
            if now - _hold["looking"] < 10:           # and if Spotify hangs, the song does not wait for ever
                return False
        _hold["looking"] = 0.0
        if snapshot()["playing"] and clock() - _hold["asked"] > 4:
            if _hold["tries"] >= 3:                   # it does not obey: the queue must not wait for ever
                _hold["tries"] = 0
                return True
            _hold.update(on=True, asked=clock(), mark=mark(_state), tries=_hold["tries"] + 1)
            quietly("pause", then=_ask_again)
        if snapshot()["playing"]:
            return False
        _hold["tries"] = 0
        return True


def hush() -> None:
    """Pause for good: what plays is a request that is over, or what the app chose after it."""
    with _lock:
        _hold.update(on=False, asked=clock(), mark="")
    quietly("pause")


def _ask_again() -> None:
    """A player page in the background asks once a minute only. The dashboard wakes it."""
    emit("music_ask", {}, to="dashboard")


def _look() -> None:
    with app.app_context():
        refresh()
    _ask_again()


def held() -> bool:
    return _hold["on"]


def settling() -> bool:
    """A song has only just begun, and may be skipped or still lack its artist, or Spotify was just told to be quiet."""
    return _began["last"] - _began["at"] < 0.9 or clock() - _hold["asked"] < 4


def seen_lately() -> bool:
    """Whether the picture is of this moment. If not, somebody has only just begun to watch, and Spotify is asked right away, in the background."""
    now = clock()
    if now - _read_at <= getattr(_backend, "every", 2.0) + 1.5:
        return True
    if now - _peek["at"] > 2 and (_system() is not None or cli_path()):
        _peek["at"] = now

        def look():
            with app.app_context():
                refresh()
        _aside(look)
    return False


def taken_back() -> bool:
    """Whether the streamer pressed play in Spotify although a requested song is on."""
    with _lock:
        if snapshot()["playing"] and clock() - _hold["asked"] > 4:
            _hold["on"] = False
            return True
        return False


def release() -> None:
    """The requests are over: go on with what was paused for them, unless the streamer did something else with it meanwhile."""
    with _lock:
        was, _hold["on"] = _hold["on"], False
        if was and _state["running"] and not _state["playing"] and mark(_state) == _hold["mark"]:
            quietly("play")


# ── Watching ─────────────────────────────────────────────────────────────────


def _loop() -> None:
    while True:
        wait = 5.0
        try:
            with app.app_context():
                watched = has_role("dashboard") or has_role("songs") or _hold["on"]      # "songs": the player in OBS shows what plays here
                if watched or _state["running"]:
                    state = refresh()
                    wait = (getattr(_backend, "every", 2.0) if state["running"] and not state["problem"] and (state["title"] or sys.platform != "win32") else 5.0) if watched else 10.0
                    if state["playing"] and _began["last"] - _began["at"] < 0.9:
                        wait = 1.0                    # a new song: the next look says whether it stays
        except Exception:  # noqa: BLE001
            logger.exception("Looking at Spotify failed")
            wait = 15.0
        time.sleep(wait)


def start_background() -> None:
    threading.Thread(target=_loop, name="tiknova-spotify", daemon=True).start()


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/spotify")
def api_spotify():
    return ok(spotify=public())


@app.route("/api/spotify/cover")
def api_spotify_cover():
    """The picture of the song, where the system hands over the picture and not its address."""
    content = _picture["content"]
    if not content:
        return Response(status=404)
    return Response(content, mimetype="image/png" if content.startswith(b"\x89PNG") else "image/jpeg")


@app.route("/api/spotify/search", methods=["POST"])
def api_spotify_search():
    from . import songs
    query = str(body().get("query") or "").strip()
    if not query:
        return fail("Type a song name or paste a link.")
    uri = to_uri(query)
    try:
        if uri:
            track = songs.spotify_track(query) if uri.startswith("spotify:track:") else None
            return ok(results=[track or {"video_id": uri, "platform": "spotify", "title": query, "channel": "", "duration": 0, "thumbnail_url": "/static/icon-96.png"}])
        return ok(results=search(query))
    except SpotifyError as error:
        return fail(str(error))


@app.route("/api/spotify/browse")
def api_spotify_browse():
    try:
        if request.args.get("what") == "playlists":
            return ok(playlists=playlists())
        return ok(queue=up_next())
    except SpotifyError as error:
        return fail(str(error))


@app.route("/api/spotify/<action>", methods=["POST"])
def api_spotify_action(action):
    value = body().get("value")
    try:
        if action == "start":
            _picked["at"] = clock()                     # before it is asked: the new title may be seen before the answer is here
            play(to_uri(str(value or "")))
        elif action == "jump":
            _picked["at"] = clock()
            jump(to_uri(str(value or "")), as_int(body().get("place"), 0, 0, 1000))
        elif action == "queue":
            uri = to_uri(str(value or ""))
            if not uri:
                return fail("That is not a link to something in Spotify.")
            cli("queue", "add", uri)
        elif action == "open":
            words = " ".join(str(value or "").split())[:200]
            _open("spotify:search:" + _quoted(words) if words else "spotify:")
        elif action == "allow":
            global _backend_tried
            cfg_set("spotify", {"allowed": True})
            _backend_tried = -1e9
            refresh()
        elif action == "toggle":
            control("pause" if snapshot()["playing"] else "play")
        else:
            control(action, value)
    except SpotifyError as error:
        if action in ("start", "jump"):
            _picked["at"] = -1e9
        return fail(str(error))
    return ok(spotify=public())


def _quoted(words: str) -> str:
    from urllib.parse import quote
    return quote(words)
