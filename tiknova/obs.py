"""OBS Studio control over obs-websocket 5 (built into OBS 28 and later)."""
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
        return "OBS refused the password."
    if isinstance(error, OSError):
        return "OBS is not reachable. Start OBS and enable Tools → WebSocket Server Settings."
    return str(error) or error.__class__.__name__


def _connect(key: tuple):
    """Open a connection. When OBS does not answer, the next few seconds are refused at once: otherwise every gift with a
    rule for OBS waits its three seconds, and the scene changes of a gift rush still arrive minutes later."""
    if _silent["key"] == key and time.monotonic() < _silent["until"]:
        raise ObsError(_silent["why"])
    try:
        return _new_client(key)
    except Exception as error:  # noqa: BLE001 - the library can fail in many ways
        _silent.update(key=key, until=time.monotonic() + SILENT_SECONDS, why=_friendly(error))
        raise


def disconnect() -> None:
    """End the connection; the next call opens a new one and asks OBS again in any case."""
    _silent["until"] = 0.0
    _drop()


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
                    if not cfg_get("obs").get("worked"):
                        cfg_set("obs", {"worked": True})      # so OBS control is set up here, with or without a password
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
