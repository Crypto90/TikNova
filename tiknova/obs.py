"""OBS Studio control over obs-websocket 5 (built into OBS 28 and later)."""
import threading

from .core import get_settings, logger
from .obs_socket import ObsPasswordError, ObsRefused, ObsSocket

_lock = threading.RLock()
_client = None
_client_key = None
_hide_timers: dict[str, threading.Timer] = {}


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
    if isinstance(error, (ConnectionError, TimeoutError)):
        return "OBS is not reachable. Start OBS and enable Tools > WebSocket Server Settings."
    return str(error) or error.__class__.__name__


def disconnect() -> None:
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
                    disconnect()
                    _client = _new_client(key)
                    _client_key = key
                return operation(_client)
            except (ObsError, ObsRefused) as error:                 # OBS answered: asking again would not change it
                raise ObsError(str(error)) from error
            except Exception as error:  # noqa: BLE001 - a connection can break in many ways
                disconnect()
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
        except ObsRefused:                                          # not in this scene
            continue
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
