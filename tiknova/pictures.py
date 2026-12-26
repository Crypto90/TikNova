"""More pictures than one of a 3D game: a tall one for TikTok and a wide one for Twitch, each in a window of its own, while the streamer
plays in the window of the game, also in fullscreen.

The game runs once, is drawn once and is heard once: how one drawing becomes several pictures is told in static/js/pictures.js. This module
keeps what the streamer has set, the same for every 3D game: which pictures there are, where their webcam goes (nothing of the display lies
under it, and nothing of the game is drawn behind one that goes from edge to edge), what is shown in them, and how much. Where the
windows were is kept with the windows of the games (play.py), so all of them come back like the last time.

Every window is exactly as large as its stream ("whole") and cannot be pulled into another shape (the owner, 25 Dec 2026): 1080 x 1920 for
TikTok, 1920 x 1080 for Twitch, or 1920 x 810 in 21:9. Without "whole" it is smaller, of the same shape, for a streaming program that wants
a window to lie on the screen.

"plain" shows nothing that comes from TikTok: no names, no gifts, no likes. The wide picture starts with it, because Twitch does not let a
stream there show what happens on other platforms.

Two programs are made from this source, and both have these pictures: whoever opens the windows puts itself into ``windows`` here. That is
play.py in TikNova (server.py does it) and alone.py in VacuumAdventure as a game of its own. It says which games it has (``PLAYABLE``) and
whether it shows windows (``shows_windows``), and is told when one comes (``expect_picture``) or gets another size (``resize_pictures``).
"""
import threading

from flask import request

from .core import app, body, cfg_get, cfg_update, emit, fail, notify, ok

KINDS = ("tall", "wide")
CAMS = {"tall": ("none", "top", "bottom", "free"), "wide": ("none", "left", "right", "free")}
SHOWS = ("all", "plain", "none")
LOOKS = ("broad", "saving")                          # how much the tall picture shows: as much as a tall window of its own, or only what costs next to nothing
SHAPES = {"tall": (), "wide": ("16:9", "21:9", "bars")}      # 21:9: a window as broad as the cinema, so there is room for a layout under it; bars: that in a window of 16:9, between black bars
DEFAULTS = {
    "tall": {"on": False, "cam": "none", "at": [0.55, 0.06, 0.4, 0.2], "shows": "all", "look": "broad", "whole": True},      # whole: as large as the stream
    "wide": {"on": False, "cam": "none", "at": [0.72, 0.72, 0.25, 0.25], "shows": "plain", "look": "broad", "whole": True, "shape": "16:9"},
}
GAMES: dict = {}                                     # those that can be open side by side and share these settings: hosted.Played, in TikNova
windows = None                                       # see above
_changing = threading.Lock()                         # two changes of one picture at the same moment: the second begins with what the first has made of it
_LEAST = (0.1, 0.05)                                 # a webcam narrower or lower than this is no webcam


def _area(at) -> list[float] | None:
    """Where the webcam goes, as shares of the picture: left, top, width, height."""
    if not isinstance(at, (list, tuple)) or len(at) != 4 or not all(type(share) in (int, float) and -9 < share < 9 for share in at):
        return None
    width, height = min(1.0, max(_LEAST[0], at[2])), min(1.0, max(_LEAST[1], at[3]))
    return [round(share, 4) for share in (min(1 - width, max(0.0, at[0])), min(1 - height, max(0.0, at[1])), width, height)]


def clean(kind: str, data: dict) -> dict:
    """What of a request, or of something stored, is a setting of this picture."""
    good = {key: bool(data[key]) for key in ("on", "whole") if key in data}
    good.update({key: data[key] for key, known in (("cam", CAMS[kind]), ("shows", SHOWS), ("look", LOOKS), ("shape", SHAPES[kind])) if data.get(key) in known})
    if area := _area(data.get("at")):
        good["at"] = area
    return good


def size(kind: str, picture: dict) -> tuple[int, int]:
    """How big the window is, in dots of the stream."""
    return (1080, 1920) if kind == "tall" else (1920, 810 if picture["shape"] == "21:9" else 1080)


def config() -> dict:
    """Every picture with its settings. Needs an app context."""
    stored = cfg_get("play_pictures")
    return {kind: {**DEFAULTS[kind], **clean(kind, stored[kind] if isinstance(stored.get(kind), dict) else {})} for kind in KINDS}


def _waits(game: str) -> bool:
    """Is this game only still open, while the streamer plays another one of them? Then a window of its that is closed says nothing about the
    settings, which are those of the other game, too; and a picture that is switched on opens there and not twice."""
    return game in GAMES and not GAMES[game].config()["enabled"] and any(other.open() and other.config()["enabled"] for key, other in GAMES.items() if key != game)


@app.route("/api/play/pictures", methods=["GET", "POST"])
def api_play_pictures():
    """GET: the settings. POST: changes of one of them, which an open game follows at once. With ``game`` it is the page of that
    game, whose other window was closed by hand; "waits": nothing was changed, because another game is being played."""
    if request.method == "GET":
        return ok(pictures=config(), app=windows.shows_windows())
    data = body()
    kind = data.get("kind")
    if kind not in KINDS:
        return fail("There is no such picture.", 404)
    if data.get("on") is False and _waits(str(data.get("game") or "")):
        return ok(pictures=config(), waits=True)
    with _changing:
        before = config()[kind]
        after = {**before, **clean(kind, data)}
        if after != before:
            cfg_update("play_pictures", {kind: after})
    if after != before:
        emit("play_pictures", {"pictures": config()})
        if after["whole"] != before["whole"] or size(kind, after) != size(kind, before):
            windows.resize_pictures(kind, size(kind, after), after["whole"])
    return ok(pictures=config())


@app.route("/api/play/picture", methods=["POST"])
def api_play_picture():
    """The window of a game is about to open one of its other pictures: the program it belongs to is told where.
    "waits": not now, because another game is being played."""
    data = body()
    game, kind = str(data.get("game") or ""), data.get("kind")
    if game not in windows.PLAYABLE or kind not in KINDS:
        return fail("There is no such picture.", 404)
    if _waits(game):
        return ok(waits=True)
    picture = config()[kind]
    answer = windows.expect_picture(game, kind, size(kind, picture), picture["whole"])
    if answer["window"] == "none":
        notify("The other pictures of the game cannot be shown on this computer. The game itself goes on as before.", "error")
        return fail("No window can be opened here.", 409)
    return ok(**answer)
