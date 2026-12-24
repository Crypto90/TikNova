"""Stand-ins for Spotify, so its part of TikNova can be tested without it: a player on a D-Bus of its own (as on Linux) and the
small program Spotify ships with its app for Windows and macOS. The songs are made up."""
import os
import subprocess
import sys
import threading
import time

try:
    from jeepney import DBusAddress, HeaderFields, MessageType, new_error, new_method_return, new_signal
    from jeepney.bus_messages import message_bus
    from jeepney.io.blocking import open_dbus_connection
except ImportError:                       # Windows and macOS have no D-Bus; the rest of this file is for every system
    message_bus = None

NAME, PATH = "org.mpris.MediaPlayer2.spotify", "/org/mpris/MediaPlayer2"
PLAYER, PROPERTIES = "org.mpris.MediaPlayer2.Player", "org.freedesktop.DBus.Properties"
SONGS = [("a" * 22, "Morning Orbit", "The Test Tones", 200), ("b" * 22, "Second \"Moon\" à la carte", "Luna", 180), ("c" * 22, "Third Rock", "Max & Mia", 240)]


def start_bus():
    """A private D-Bus. Returns its address and how to end it."""
    process = subprocess.Popen(["dbus-daemon", "--session", "--nofork", "--print-address=1"], stdout=subprocess.PIPE, text=True)
    return process.stdout.readline().strip(), process.terminate


class Player(threading.Thread):
    """What the Linux app says and does. ``says_no_position`` is a fault some of its versions have."""

    def __init__(self, address, name=NAME, says_no_position=False):
        super().__init__(daemon=True)
        self.at, self.position, self.since, self.calls, self.says_no_position = 0, 0.0, time.monotonic(), [], says_no_position
        self.facts = {"PlaybackStatus": ("s", "Playing"), "Volume": ("d", 1.0), "Shuffle": ("b", False), "LoopStatus": ("s", "None")}
        self.bus = open_dbus_connection(bus=address)
        self.bus.send_and_get_reply(message_bus.RequestName(name))
        self.start()

    @property
    def playing(self):
        return self.facts["PlaybackStatus"][1] == "Playing"

    def now(self):
        return self.position + (time.monotonic() - self.since if self.playing else 0)

    def go_to(self, seconds, playing=None):
        self.position, self.since = seconds, time.monotonic()
        if playing is not None:
            self.facts["PlaybackStatus"] = ("s", "Playing" if playing else "Paused")

    def play_song(self, number):
        self.at = number
        self.go_to(0, True)

    def everything(self):
        ident, title, artist, length = SONGS[self.at]
        song = {"mpris:trackid": ("s", "/com/spotify/track/" + ident), "mpris:length": ("t", length * 1_000_000), "mpris:artUrl": ("s", "https://i.scdn.co/image/ab67616d00004851" + ident),
                "xesam:album": ("s", "Test Album"), "xesam:artist": ("as", [artist]), "xesam:title": ("s", title)}
        return {**self.facts, "Metadata": ("a{sv}", song), "Position": ("x", 0 if self.says_no_position else int(self.now() * 1e6))}

    def run(self):
        while True:
            try:
                message = self.bus.receive()
            except Exception:  # noqa: BLE001 - the bus is gone, the test is over
                return
            if message.header.message_type is not MessageType.method_call:
                continue
            fields = message.header.fields
            member = fields[HeaderFields.member]
            self.calls.append((member, message.body))
            try:
                answer = self.answer(fields.get(HeaderFields.interface), member, message.body)
                self.bus.send(new_method_return(message, *answer) if answer is not None else new_error(message, "org.freedesktop.DBus.Error.UnknownMethod", "s", (member,)))
            except OSError:                   # the same, while it was answering
                return

    def answer(self, interface, member, body):
        if interface == PROPERTIES:
            if member == "GetAll":
                return "a{sv}", (self.everything(),)
            if member == "Get":
                return "v", (self.everything()[body[1]],)
            self.facts[body[1]] = body[2]
            self.bus.send(new_signal(DBusAddress(PATH, interface=PROPERTIES), "PropertiesChanged", "sa{sv}as", (PLAYER, {body[1]: body[2]}, [])))
            return ()
        if member in ("Play", "Pause"):
            self.go_to(self.now(), member == "Play")
        elif member in ("Next", "Previous"):
            self.play_song((self.at + (1 if member == "Next" else -1)) % len(SONGS))
        elif member == "Seek":
            self.go_to(max(0.0, self.now() + body[0] / 1e6))
        elif member == "OpenUri":
            self.play_song(next(number for number, song in enumerate(SONGS) if body[0].endswith(song[0])))
        else:
            return None
        return ()


def write_cli(folder):
    """A spotify_cli that answers the way the real one does (version 1.3.4) and writes down what it was asked. Returns that file."""
    log = os.path.join(folder, "asked.txt")
    program = os.path.join(folder, "spotify_cli")
    with open(program, "w", encoding="utf-8") as handle:
        handle.write(f"#!{sys.executable}\nimport json, sys\nSONGS = {SONGS!r}\nLOG = {log!r}\n" + _CLI)
    os.chmod(program, 0o755)
    return log


_CLI = '''
words = sys.argv[1:]
with open(LOG, "a", encoding="utf-8") as handle:
    handle.write(json.dumps(words) + "\\n")
flags = [n for n, word in enumerate(words) if word.startswith("--")]
if any(not word.startswith("--") and n > flags[0] and not words[n - 1].startswith("--") for n, word in enumerate(words)):
    sys.exit("usage: words come before flags")
uri = lambda song: "spotify:track:" + song[0]
what = words[0]
if what == "search":
    found = [song for song in SONGS if words[1].strip().lower() in (song[1] + " " + song[2]).lower()]
    answer = {"tracks": [{"uri": uri(song), "name": song[1], "artists": song[2].split(" & ")} for song in found], "artists": [], "albums": [], "playlists": []}
elif what == "lookup":
    answer = {"entities": [{"uri": uri(song), "type": "Song", "name": song[1], "parent": {"name": "Test Album", "uri": "spotify:album:" + "z" * 22}, "contributors": [{"name": song[2]}],
                            "image_url": "https://i.scdn.co/image/ab67616d00004851" + song[0], "metadata": [{"field": "duration", "value": str(song[3] * 1000)}]} for song in SONGS if uri(song) in words]}
elif what == "queue" and words[1] == "list":
    answer = {"currently_playing": {"uri": uri(SONGS[0]), "name": SONGS[0][1], "artist": SONGS[0][2]}, "next_tracks": [
        {"uri": uri(SONGS[0]), "name": SONGS[0][1], "artist": SONGS[0][2], "provider": "context"}, {"uri": uri(SONGS[1]), "name": SONGS[1][1], "artist": SONGS[1][2], "provider": "queue"}]}
elif what == "library":
    answer = {"items": [{"type": "folder", "uri": "spotify:folder:1", "name": "Folder"}, {"type": "playlist", "uri": "spotify:playlist:" + "p" * 22, "name": "Stream music"}], "total": 2}
elif what == "now-playing":
    answer = {"currently_playing": {"description": SONGS[0][1] + " \\u2014 " + SONGS[0][2], "uri": uri(SONGS[0]), "context_description": "Stream music", "is_playing": True}}
elif what == "devices":
    answer = {"devices": [{"device_id": "x", "name": "PC", "device_type": "computer", "volume": 65, "is_active": True, "is_self": True}]}
elif what == "fail":
    sys.exit("client connection failed")
else:
    answer = {}
print(json.dumps(answer))
'''


class Playlist:
    """The streamer's own list in the app, as tiknova/spotify.py sees it on any system, with a clock that the test moves. ``late``: for so
    many seconds after a change the title is new and the time still that of the song before, as the media controls of Windows may have it.
    ``slow``: the other way round, the old song stands at its end. ``silent(from, to)``: between these times it says that it does not play."""
    every = 1.0
    can = {"play", "pause", "next", "previous", "seek", "start"}

    def __init__(self, clock, position=0.0, playing=True, late=0, repeat=False, slow=0):
        self.clock, self.song, self.position, self.playing, self.late, self.repeat = clock, SONGS[0], position, playing, late, repeat
        self.since, self.listed, self.orders, self.old, self.slow, self.gap = clock.now, 0, [], None, slow, (0, 0)

    def silent(self, start, end):
        self.gap = (self.clock.now + start, self.clock.now + end)

    def move(self):
        passed, self.since = self.clock.now - self.since, self.clock.now
        self.position += passed if self.playing else 0
        while self.position >= self.song[3]:
            rest = self.position - self.song[3]
            if not self.repeat:
                self.listed = (self.listed + 1) % 2     # the first two songs are the list, the third one is never on it
            self._change(SONGS[self.listed], rest)

    def _change(self, song, position=0.0):
        self.old = (self.clock.now, self.position, self.song[3])
        self.song, self.position = song, position

    def read(self):
        self.move()
        position, length = self.position, self.song[3]
        before = SONGS[1 - self.listed]
        if self.old and self.clock.now - self.old[0] < self.slow:
            return self._says(before, before[3], before[3])
        if self.old and self.clock.now - self.old[0] < self.late:
            position, length = min(self.old[1] + self.clock.now - self.old[0], self.old[2]), self.old[2]
        return self._says(self.song, position, length)

    def _says(self, song, position, length):
        playing = self.playing and not self.gap[0] <= self.clock.now < self.gap[1]
        return {"playing": playing, "uri": "spotify:track:" + song[0], "title": song[1], "artist": song[2], "album": "Test Album", "cover": "https://i.scdn.co/x",
                "duration": float(length), "position": float(position), "volume": 50, "shuffle": False, "repeat": "off"}

    def act(self, action, value):
        self.move()
        self.orders.append(action)
        if action in ("play", "pause"):
            self.playing = action == "play"
        elif action == "seek":
            self.position = value
        elif action == "start":
            self._change(next(song for song in SONGS if value.endswith(song[0])))
            self.playing = True
        else:
            self.listed = (self.listed + 1) % 2
            self._change(SONGS[self.listed])
        return True
