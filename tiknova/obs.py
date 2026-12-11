"""OBS Studio control over obs-websocket 5 (built into OBS 28 and later)."""
import threading

from .core import get_settings, logger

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
    import obsws_python
    host, port, password = key
    return obsws_python.ReqClient(host=host, port=port, password=password, timeout=3)


def _friendly(error: Exception) -> str:
    text = str(error) or error.__class__.__name__
    if "refused" in text.lower() or "timed out" in text.lower() or "10061" in text:
        return "OBS is not reachable. Start OBS and enable Tools > WebSocket Server Settings."
    if "authentication" in text.lower() or "password" in text.lower():
        return "OBS refused the password."
    return text


def disconnect() -> None:
    global _client, _client_key
    with _lock:
        if _client is not None:
            try:
                _client.disconnect()
            except Exception:  # noqa: BLE001
                pass
        _client = None
        _client_key = None


def _call(operation):
    """Run ``operation(client)``. Reconnects once if the connection went stale."""
    global _client, _client_key
    with _lock:
        key = _key()
        last_error: Exception | None = None
        for attempt in range(2):
            try:
                if _client is None or _client_key != key:
                    disconnect()
                    _client = _new_client(key)
                    _client_key = key
                return operation(_client)
            except Exception as error:  # noqa: BLE001 - the library raises many types
                last_error = error
                disconnect()
                if attempt == 0:
                    continue
        raise ObsError(_friendly(last_error))


def status() -> dict:
    try:
        version = _call(lambda c: c.get_version())
        return {"connected": True, "version": getattr(version, "obs_version", "")}
    except ObsError as error:
        return {"connected": False, "error": str(error)}


def scenes() -> list[str]:
    result = _call(lambda c: c.get_scene_list())
    return [s["sceneName"] for s in reversed(result.scenes)]


def sources() -> list[str]:
    result = _call(lambda c: c.get_input_list())
    return sorted(s["inputName"] for s in result.inputs)


def set_scene(name: str) -> None:
    if not name:
        raise ObsError("No scene chosen.")
    _call(lambda c: c.set_current_program_scene(name))


def _locate(client, source: str) -> tuple[str, int]:
    """Find the scene item for ``source``: the live scene first, then any scene."""
    current = client.get_current_program_scene().current_program_scene_name
    names = [current] + [s["sceneName"] for s in client.get_scene_list().scenes if s["sceneName"] != current]
    for scene in names:
        try:
            return scene, client.get_scene_item_id(scene, source).scene_item_id
        except Exception:  # noqa: BLE001 - not in this scene
            continue
    raise ObsError(f'Source "{source}" was not found in any scene.')


def source_visibility(source: str, mode: str = "toggle", seconds: float = 5) -> bool:
    """Show, hide or toggle a source. ``show_for`` shows it and hides it again
    after ``seconds``. Returns the new visibility."""
    if not source:
        raise ObsError("No source chosen.")

    def operation(client):
        scene, item_id = _locate(client, source)
        if mode == "toggle":
            visible = not client.get_scene_item_enabled(scene, item_id).scene_item_enabled
        else:
            visible = mode in ("show", "show_for")
        client.set_scene_item_enabled(scene, item_id, visible)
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
                    _call(lambda c: c.set_scene_item_enabled(scene, item_id, False))
            except ObsError as error:
                logger.warning("OBS: could not hide %s again: %s", source, error)
        timer = threading.Timer(max(0.5, float(seconds)), hide_again)
        timer.daemon = True
        _hide_timers[source] = timer
        timer.start()
    return visible
