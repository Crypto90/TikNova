"""OBS Studio control over obs-websocket 5 (built into OBS 28 and later), and pictures of what OBS shows (preview.py)."""
import base64
import re
import threading
import time
from urllib.parse import urlsplit

from .core import OVERLAY_HOST, cfg_get, cfg_set, get_settings, logger, role_counts
from .obs_socket import ObsPasswordError, ObsRefused, ObsSocket

_lock = threading.RLock()
_client = None
_client_key = None
_hide_timers: dict[str, threading.Timer] = {}
SILENT_SECONDS = 5
REFUSED = "OBS refused the password."
_silent = {"key": None, "until": 0.0, "why": ""}      # an OBS that did not answer, and until when it is left alone


class ObsError(RuntimeError):
    pass


def _key() -> tuple:
    settings = get_settings()
    return (settings.obs_ws_host or "localhost", int(settings.obs_ws_port or 4455), settings.obs_ws_password or "")


def _new_client(key: tuple):
    host, port, password = key
    return ObsSocket(host, port, password, timeout=3)


def _friendly(error: Exception) -> str:
    if isinstance(error, ObsPasswordError):
        return REFUSED
    if isinstance(error, OSError):
        return "OBS is not reachable. Start OBS and enable Tools → WebSocket Server Settings."
    return str(error) or error.__class__.__name__


def _connect(key: tuple, silent: dict = _silent):
    """Open a connection. When OBS does not answer, the next few seconds are refused at once: otherwise every gift with a
    rule for OBS waits its three seconds, and the scene changes of a gift rush still arrive minutes later."""
    if silent["key"] == key and time.monotonic() < silent["until"]:
        raise ObsError(silent["why"])
    try:
        client = _new_client(key)
    except Exception as error:  # noqa: BLE001 - the library can fail in many ways
        silent.update(key=key, until=time.monotonic() + SILENT_SECONDS, why=_friendly(error))
        raise
    if not cfg_get("obs").get("worked"):
        cfg_set("obs", {"worked": True})                      # so OBS control is set up here, with or without a password
    return client


def disconnect() -> None:
    """End the connections; the next call opens a new one and asks OBS again in any case."""
    _silent["until"] = 0.0
    _drop()
    eye.forget()


def _drop() -> None:
    global _client, _client_key
    with _lock:
        if _client is not None:
            try:
                _client.close()
            except Exception:  # noqa: BLE001
                pass
        _client = None
        _client_key = None


def _call(operation):
    """Run ``operation(client)``. Connects again once if the connection had gone stale (OBS was restarted)."""
    global _client, _client_key
    with _lock:
        key = _key()
        while True:
            used = _client is not None and _client_key == key
            try:
                if not used:
                    _drop()
                    _client = _connect(key)
                    _client_key = key
                return operation(_client)
            except (ObsError, ObsRefused) as error:                 # OBS answered, or it has just been silent: asking again would not change it
                raise ObsError(str(error)) from error
            except Exception as error:  # noqa: BLE001 - a connection can break in many ways
                _drop()
                if not used:
                    raise ObsError(_friendly(error)) from error


def status() -> dict:
    try:
        return {"connected": True, "version": _call(lambda c: c.request("GetVersion")).get("obsVersion", "")}
    except ObsError as error:
        return {"connected": False, "error": str(error)}


def scenes() -> list[str]:
    found = _call(lambda c: c.request("GetSceneList"))["scenes"]
    return [s["sceneName"] for s in reversed(found)]                # OBS counts them from the bottom


def sources() -> list[str]:
    return sorted(s["inputName"] for s in _call(lambda c: c.request("GetInputList"))["inputs"])


def set_scene(name: str) -> None:
    if not name:
        raise ObsError("No scene chosen.")
    _call(lambda c: c.request("SetCurrentProgramScene", {"sceneName": name}))


def _locate(client, source: str) -> tuple[str, int]:
    """Find the scene item for ``source``: the live scene first, then any scene."""
    found = client.request("GetSceneList")
    current = found["currentProgramSceneName"]
    for scene in [current] + [s["sceneName"] for s in found["scenes"] if s["sceneName"] != current]:
        try:
            return scene, client.request("GetSceneItemId", {"sceneName": scene, "sourceName": source})["sceneItemId"]
        except ObsRefused:                                          # not in this scene, but maybe in one of its groups, and a group works like a scene
            pass
        for item in client.request("GetSceneItemList", {"sceneName": scene})["sceneItems"]:
            if item.get("isGroup"):
                for inside in client.request("GetGroupSceneItemList", {"sceneName": item["sourceName"]})["sceneItems"]:
                    if inside.get("sourceName") == source:
                        return item["sourceName"], inside["sceneItemId"]
    raise ObsError(f'Source "{source}" was not found in any scene.')


def _enable(client, scene: str, item_id: int, visible: bool) -> None:
    client.request("SetSceneItemEnabled", {"sceneName": scene, "sceneItemId": item_id, "sceneItemEnabled": visible})


def source_visibility(source: str, mode: str = "toggle", seconds: float = 5) -> bool:
    """Show, hide or toggle a source. ``show_for`` shows it and hides it again
    after ``seconds``. Returns the new visibility."""
    if not source:
        raise ObsError("No source chosen.")

    def operation(client):
        scene, item_id = _locate(client, source)
        if mode == "toggle":
            visible = not client.request("GetSceneItemEnabled", {"sceneName": scene, "sceneItemId": item_id})["sceneItemEnabled"]
        else:
            visible = mode in ("show", "show_for")
        _enable(client, scene, item_id, visible)
        return scene, item_id, visible

    scene, item_id, visible = _call(operation)
    pending = _hide_timers.pop(source, None)
    if pending:
        pending.cancel()
    if mode == "show_for":
        def hide_again():
            try:
                from .core import app
                with app.app_context():
                    _call(lambda c: _enable(c, scene, item_id, False))
            except ObsError as error:
                logger.warning("OBS: could not hide %s again: %s", source, error)
        timer = threading.Timer(max(0.5, float(seconds)), hide_again)
        timer.daemon = True
        _hide_timers[source] = timer
        timer.start()
    return visible


# ── Overlays that OBS loaded before TikNova was running ──────────────────────

AT_START = 15              # seconds after a start: pages that were connected to the last run have come back by then


def _overlay_of(url: str, port: int) -> str:
    """The name under which the page of this address would be connected, or "" if it is none of ours."""
    try:
        parts = urlsplit(url)
        ours = parts.scheme == "http" and (parts.hostname or "") in ("127.0.0.1", "localhost", "::1", OVERLAY_HOST) and (parts.port or 80) == port
    except ValueError:
        return ""
    path = parts.path.strip("/").split("/")
    if not ours:
        return ""
    from .pages import _LEGACY                          # links from older versions lead to overlays with another name
    return "songs" if path == ["widget"] else _LEGACY.get(path[1], path[1]) if len(path) > 1 and path[0] == "overlay" else ""


def refresh_overlays(port: int, by_hand: bool = False) -> int:
    """Press "Refresh cache of current page" on every browser source that should show an overlay but whose page is not
    connected. An overlay that works is left alone, it would flicker. Returns how many were loaded again."""
    def operation(client):
        sources: dict[str, list[str]] = {}
        for item in client.request("GetInputList", {"inputKind": "browser_source"})["inputs"]:
            overlay = _overlay_of(str((client.request("GetInputSettings", {"inputName": item["inputName"]}).get("inputSettings") or {}).get("url") or ""), port)
            if overlay:
                sources.setdefault(overlay, []).append(item["inputName"])
        counts, pressed = role_counts(), 0
        for overlay, names in sources.items():
            open_pages = sum(count for role, count in counts.items() if role == overlay or (role.startswith(overlay) and not role[len(overlay)].isalpha()))
            if open_pages == 0 or (by_hand and open_pages < len(names)):       # which one of several is empty cannot be told
                for name in names:
                    client.request("PressInputPropertiesButton", {"inputName": name, "propertyName": "refreshnocache"})
                    pressed += 1
        return pressed
    return _call(operation)


def refresh_at_start(port: int) -> None:
    """OBS shows an error page where it was started before TikNova, and tries again only after minutes or never."""
    from .core import app
    time.sleep(AT_START)
    with app.app_context():
        if not (_key()[2] or cfg_get("obs").get("worked")):
            return                                      # OBS control was never set up
        try:
            count = refresh_overlays(port)
            if count:
                logger.info("OBS: loaded %s overlays again that were opened before TikNova", count)
        except ObsError as error:
            logger.info("OBS: overlays could not be checked at the start: %s", error)


# ── Pictures of what OBS shows ───────────────────────────────────────────────

NOT_READY, UNKNOWN_REQUEST = 207, 204                # why OBS refuses: it is still starting, or it is older than the request
MAIN_CANVAS = "6c69626f-6273-4c00-9d88-c5136d61696e"      # the number OBS gives its own canvas in every installation
CHOICE = re.compile(r"(?:scene|source):.{1,300}|canvas:[0-9A-Za-z-]{8,64}:.{1,300}", re.S)      # what may be chosen for a picture: see Eye.choices


class NoPicture(Exception):  # noqa: N818 - it is an answer, not a fault
    """There is nothing to show now. ``state`` is the word of preview.py for it, ``wait`` when it is worth asking again, in seconds."""

    def __init__(self, state: str, wait: float, why: str = ""):
        super().__init__(why or state)
        self.state, self.wait, self.why = state, wait, why


class Eye:
    """Looks at what OBS shows, picture by picture, for the card "Preview" of the Live page.

    It has a connection of its own, so no rule and no change of a scene ever waits for a picture. How often it looks follows how long OBS
    takes for one, and it looks less often as soon as OBS leaves out pictures of the stream."""

    IDLE = 10.0                                      # seconds after the last question until the connection is closed
    SCENE, CANVAS, STATS, SOUND = 1.0, 10.0, 5.0, 2.0      # how long the answer to a question is good for
    MICROPHONE = "wasapi_input_capture"              # what OBS on Windows calls an input of sound (win-wasapi.cpp). The sound of a capture card, of the computer or of a game has other names
    LEAST, MOST, SLOWEST = 0.1, 1.0, 4.0             # seconds between two pictures, and how much longer it may get for an OBS that has no time
    WIDTHS = (160, 960)

    def __init__(self):
        self._lock = threading.Lock()                # one question at a time; nobody who changes something in OBS waits for it
        self._client, self._key, self._rest = None, None, {"key": None, "until": 0.0, "why": ""}
        self._asked, self._slow, self._counted, self._known, self._pictures = 0.0, 1.0, None, {}, {}

    # The connection

    def _ask(self, kind: str, data: dict | None = None) -> dict:
        key = _key()
        while True:
            used = self._client is not None and self._key == key
            try:
                if not used:
                    self._close()
                    self._client, self._key = _connect(key, self._rest), key
                return self._client.request(kind, data)
            except (ObsError, ObsRefused):
                raise
            except Exception as error:  # noqa: BLE001 - a connection can break in many ways
                self._close()
                if not used:                         # else OBS may only have been started again
                    raise ObsError(_friendly(error)) from error

    def _close(self) -> None:
        if self._client is not None:
            try:
                self._client.close()
            except Exception:  # noqa: BLE001
                pass
        self._client, self._counted, self._known, self._pictures = None, None, {}, {}

    def forget(self) -> None:
        """Other settings: the next question goes out in any case. It does not wait for a question that is under way: that one notices by itself."""
        self._rest["until"], self._slow = 0.0, 1.0
        if self._lock.acquire(timeout=.2):
            try:
                self._close()
            finally:
                self._lock.release()

    def tidy(self) -> None:
        """Once a second: nobody looks any more."""
        if self._client is not None and time.monotonic() - self._asked > self.IDLE and self._lock.acquire(blocking=False):
            try:
                self._close()
            finally:
                self._lock.release()

    def _fresh(self, what: str, seconds: float, ask):
        """What OBS answered to this lately, or now."""
        kept = self._known.get(what)
        if kept is None or time.monotonic() - kept[0] >= seconds:
            answer = ask()                           # a connection made for this forgets what was known
            kept = self._known[what] = (time.monotonic(), answer)
        return kept[1]

    # What there is to see

    def _size(self) -> tuple[int, int]:
        """How big the picture is that OBS puts together."""
        def ask():
            found = self._ask("GetVideoSettings")
            return max(1, int(found.get("baseWidth") or 1920)), max(1, int(found.get("baseHeight") or 1080))
        return self._fresh("size", self.CANVAS, ask)

    def _natural(self) -> str:
        width, height = self._size()
        return "tall" if height > width else "wide"

    def _canvases(self) -> list[dict]:
        """The further canvases of OBS (since obs-websocket 5.7), without the one everybody has."""
        def ask():
            try:
                found = self._ask("GetCanvasList").get("canvases") or []
            except ObsRefused as error:
                if error.code != UNKNOWN_REQUEST:
                    raise
                return []
            canvases = []
            for one in found:
                flags, video = one.get("canvasFlags"), one.get("canvasVideoSettings") or {}
                if one.get("canvasUuid") and one["canvasUuid"] != MAIN_CANVAS and not (isinstance(flags, dict) and flags.get("MAIN")):
                    canvases.append({"uuid": str(one["canvasUuid"]), "name": str(one.get("canvasName") or ""), "size": (int(video.get("baseWidth") or 0), int(video.get("baseHeight") or 0))})
            return canvases
        return self._fresh("canvases", self.CANVAS, ask)

    def _live_scene(self) -> str:
        def ask():
            found = self._ask("GetCurrentProgramScene")
            return str(found.get("sceneName") or found.get("currentProgramSceneName") or "")
        return self._fresh("scene", self.SCENE, ask)

    def _view(self, kind: str, chosen: str) -> tuple[dict, tuple[int, int] | None]:
        """What to ask OBS for, and the size of that picture where it is known."""
        if not chosen:                               # what is on stream, which has only one of the two formats
            if kind != self._natural():
                raise NoPicture("choose", 2.0)
            return {"sourceName": self._live_scene()}, self._size()
        group, _, name = chosen.partition(":")
        if group == "canvas":
            uuid, _, name = name.partition(":")
            canvas = next((one for one in self._canvases() if one["uuid"] == uuid), None)
            if canvas is None:
                raise NoPicture("gone", 2.0)
            return {"canvasUuid": uuid, "sourceName": name}, canvas["size"] if all(canvas["size"]) else None
        return {"sourceName": name}, self._size() if group == "scene" else None

    # What is asked from outside

    def look(self, kind: str, chosen: str, width: int) -> tuple[bytes, float, float]:
        """One picture as JPEG, the seconds until the next question, and how many there are a second. ``kind`` is "tall" or "wide", ``chosen``
        one of ``choices`` or "" for what is on stream. NoPicture: there is none, and why. Needs an app context."""
        width = min(self.WIDTHS[1], max(self.WIDTHS[0], width))
        self._asked = time.monotonic()
        with self._lock:
            kept = self._pictures.get(kind)
            if kept and kept["chosen"] == chosen and kept["width"] >= width and time.monotonic() < kept["until"]:      # two pages at once share one
                return kept["picture"], kept["until"] - time.monotonic(), kept["rate"]
            try:
                self._look_at_load()
                view, size = self._view(kind, chosen)
                began = time.monotonic()
                wish = {**view, "imageFormat": "jpg", "imageWidth": width, "imageCompressionQuality": 60}
                if size:                             # the page of the protocol does not say that one of the two is enough
                    wish["imageHeight"] = min(4096, max(8, round(width * size[1] / size[0])))
                picture = base64.b64decode(str(self._ask("GetSourceScreenshot", wish).get("imageData") or "").rpartition(",")[2])
                took = time.monotonic() - began
            except ObsRefused as error:              # what is on stream may just have got another name: then it is asked for anew
                self._known.pop("scene", None)
                raise NoPicture("gone" if chosen and error.code != NOT_READY else "off", 2.0, str(error)) from error
            except (ObsError, ValueError) as error:      # also while it is left alone for a moment, so the sentence decides and not the kind of error
                raise NoPicture("password" if str(error) == REFUSED else "off", SILENT_SECONDS, str(error)) from error
            if not picture:
                raise NoPicture("off", 2.0, "OBS sent an empty picture")
            wait = min(self.MOST, max(self.LEAST, 8 * took)) * self._slow
            self._pictures[kind] = {"picture": picture, "chosen": chosen, "width": width, "until": time.monotonic() + wait, "rate": 1 / (took + wait)}
            return picture, wait, 1 / (took + wait)

    def _look_at_load(self) -> None:
        """Ask less often as long as OBS leaves out pictures, whatever the reason is: the stream comes first."""
        stats = self._fresh("stats", self.STATS, lambda: self._ask("GetStats"))
        now, before = (int(stats.get("renderSkippedFrames") or 0), int(stats.get("renderTotalFrames") or 0)), self._counted
        if now == before:
            return
        self._counted = now
        if before and now[1] > before[1] and now[0] >= before[0]:
            left_out = (now[0] - before[0]) / (now[1] - before[1])
            self._slow = min(self.SLOWEST, self._slow * 2) if left_out > .01 else max(1.0, self._slow * .8)

    def natural(self) -> str:
        """The format of what is on stream: "tall" or "wide". ObsError: OBS does not answer. Needs an app context."""
        self._asked = time.monotonic()
        with self._lock:
            try:
                return self._natural()
            except ObsRefused as error:
                raise ObsError(str(error)) from error

    def choices(self) -> list[dict]:
        """Everything a picture can show instead of what is on stream. Needs an app context."""
        self._asked = time.monotonic()
        with self._lock:
            try:
                scenes = [str(one["sceneName"]) for one in reversed(self._ask("GetSceneList")["scenes"])]
                found = [{"id": "scene:" + name, "name": name, "group": "scenes", "canvas": ""} for name in scenes]
                self._known.pop("canvases", None)
                for canvas in self._canvases():
                    inside = self._ask("GetSceneList", {"canvasUuid": canvas["uuid"]}).get("scenes") or []
                    found += [{"id": f"canvas:{canvas['uuid']}:{one['sceneName']}", "name": str(one["sceneName"]), "group": "canvas", "canvas": canvas["name"]} for one in reversed(inside)]
                inputs = [one for one in self._ask("GetInputList")["inputs"] if one.get("inputKindCaps") is None or int(one["inputKindCaps"]) & 1]      # 1: it has a picture and not only sound
                return found + [{"id": "source:" + name, "name": name, "group": "sources", "canvas": ""} for name in sorted(str(one["inputName"]) for one in inputs)]
            except ObsRefused as error:
                raise ObsError(str(error)) from error

    def microphones(self) -> str:
        """"on" if a microphone in OBS is open, "off" if there are some and all of them are muted, "" if there is none or OBS does not say. Needs an app context."""
        def ask():
            muted = []
            for one in self._ask("GetInputList", {"inputKind": self.MICROPHONE}).get("inputs") or []:
                try:
                    muted.append(self._ask("GetInputMute", {"inputName": one["inputName"]}).get("inputMuted"))
                except ObsRefused:                   # it has just been taken out of OBS
                    pass
            return "on" if False in muted else "off" if True in muted else ""
        self._asked = time.monotonic()
        with self._lock:
            try:
                return self._fresh("microphones", self.SOUND, ask)
            except (ObsError, ObsRefused):
                return ""

    def project(self, kind: str, chosen: str) -> None:
        """Let OBS open a window of its own with this picture. Needs an app context."""
        self._asked = time.monotonic()
        with self._lock:
            try:
                view, _size = self._view(kind, chosen)
                if chosen:
                    self._ask("OpenSourceProjector", {**view, "monitorIndex": -1})
                else:
                    self._ask("OpenVideoMixProjector", {"videoMixType": "OBS_WEBSOCKET_VIDEO_MIX_TYPE_PROGRAM", "monitorIndex": -1})
            except NoPicture as error:
                raise ObsError("Choose a scene for this picture first." if error.state == "choose" else "The scene you chose is no longer in OBS.") from error
            except ObsRefused as error:
                raise ObsError(str(error)) from error


eye = Eye()
