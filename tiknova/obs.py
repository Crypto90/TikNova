"""OBS Studio control over obs-websocket 5 (built into OBS 28 and later)."""
import logging
import threading
import time
from urllib.parse import urlsplit

from .core import cfg_get, cfg_set, get_settings, logger, role_counts

logging.getLogger("obsws_python").setLevel(logging.CRITICAL)      # it logs every detail of the connection, and a long error for each scene that does not have a source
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
    import obsws_python
    host, port, password = key
    return obsws_python.ReqClient(host=host, port=port, password=password, timeout=3)


def _friendly(error: Exception) -> str:
    text = str(error) or error.__class__.__name__
    if "authentication" in text.lower() or "password" in text.lower() or "failed to identify" in text.lower():      # OBS hangs up on a wrong password
        return "OBS refused the password."
    if isinstance(error, OSError) or type(error).__module__.startswith("websocket") or any(sign in text.lower() for sign in ("refused", "timed out", "timeout", "10061")):
        return "OBS is not reachable. Start OBS and enable Tools → WebSocket Server Settings."
    return text


def _connect(key: tuple):
    """Open a connection. When OBS does not answer, the next few seconds are refused at once: otherwise every gift with a
    rule for OBS waits its three seconds, and the scene changes of a gift rush still arrive minutes later."""
    if _silent["key"] == key and time.monotonic() < _silent["until"]:
        raise ObsError(_silent["why"])
    try:
        return _new_client(key)
    except Exception as error:  # noqa: BLE001 - the library raises many types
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
                    _drop()
                    _client = _connect(key)
                    _client_key = key
                    if not cfg_get("obs").get("worked"):
                        cfg_set("obs", {"worked": True})      # so OBS control is set up here, with or without a password
                return operation(_client)
            except ObsError:                           # our own answer, for example "not found": a new connection changes nothing
                raise
            except Exception as error:  # noqa: BLE001 - the library raises many types
                last_error = error
                _drop()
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
        except Exception:  # noqa: BLE001 - not in this scene, but maybe in one of its groups, and a group works like a scene
            pass
        for item in client.get_scene_item_list(scene).scene_items:
            if item.get("isGroup"):
                for inside in client.get_group_scene_item_list(item["sourceName"]).scene_items:
                    if inside.get("sourceName") == source:
                        return item["sourceName"], inside["sceneItemId"]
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


# ── Overlays that OBS loaded before TikNova was running ──────────────────────

AT_START = 15              # seconds after a start: pages that were connected to the last run have come back by then


def _overlay_of(url: str, port: int) -> str:
    """The name under which the page of this address would be connected, or "" if it is none of ours."""
    try:
        parts = urlsplit(url)
        ours = parts.scheme == "http" and (parts.hostname or "") in ("127.0.0.1", "localhost", "::1") and (parts.port or 80) == port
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
        for item in client.get_input_list("browser_source").inputs:
            overlay = _overlay_of(str((client.get_input_settings(item["inputName"]).input_settings or {}).get("url") or ""), port)
            if overlay:
                sources.setdefault(overlay, []).append(item["inputName"])
        counts, pressed = role_counts(), 0
        for overlay, names in sources.items():
            open_pages = sum(count for role, count in counts.items() if role == overlay or (role.startswith(overlay) and not role[len(overlay)].isalpha()))
            if open_pages == 0 or (by_hand and open_pages < len(names)):       # which one of several is empty cannot be told
                for name in names:
                    client.press_input_properties_button(name, "refreshnocache")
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
