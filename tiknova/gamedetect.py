"""Find the game that is running, for the "Now playing" overlay.

Steam and Epic games are recognised from the folder their program runs in,
which gives the proper title and (for Steam) cover art. A name typed in by
hand always wins, so every other game and platform works too.
"""
import glob
import json
import os
import re
import sys
import threading
import time

from .core import app, cfg_get, emit, logger

DEFAULTS = {"enabled": True, "manual_name": "", "manual_image": ""}
SCAN_SECONDS = 5

_STEAM_MARKER = "/steamapps/common/"
_NOT_GAMES = {"steamworks common redistributables", "steamvr", "steam controller configs", "wallpaper_engine"}
_ACF = {name: re.compile(r'"%s"\s+"([^"]*)"' % name, re.I) for name in ("appid", "name", "installdir")}

_lock = threading.Lock()
_current = {"name": "", "image_url": "", "fallback_image_url": "", "source": ""}
_manifest_cache: dict[str, tuple[float, dict]] = {}


def _norm(path: str) -> str:
    return path.replace("\\", "/")


def steam_manifests(steamapps_dir: str) -> dict[str, dict]:
    """Map install folder (lower case) to ``{appid, name}`` for one Steam library."""
    try:
        stamp = os.path.getmtime(steamapps_dir)
    except OSError:
        return {}
    cached = _manifest_cache.get(steamapps_dir)
    if cached and cached[0] == stamp:
        return cached[1]
    games: dict[str, dict] = {}
    for manifest in glob.glob(os.path.join(steamapps_dir, "appmanifest_*.acf")):
        try:
            with open(manifest, "r", encoding="utf-8", errors="ignore") as handle:
                text = handle.read()
        except OSError:
            continue
        found = {key: pattern.search(text) for key, pattern in _ACF.items()}
        if found["appid"] and found["installdir"]:
            games[found["installdir"].group(1).lower()] = {
                "appid": found["appid"].group(1),
                "name": found["name"].group(1) if found["name"] else found["installdir"].group(1),
            }
    _manifest_cache[steamapps_dir] = (stamp, games)
    return games


def steam_game_for(exe_path: str) -> dict | None:
    """The Steam game an executable belongs to, or None."""
    path = _norm(exe_path)
    index = path.lower().find(_STEAM_MARKER)
    if index < 0:
        return None
    folder = path[index + len(_STEAM_MARKER):].split("/")[0]
    if not folder or folder.lower() in _NOT_GAMES:
        return None
    info = steam_manifests(os.path.normpath(path[:index] + "/steamapps")).get(folder.lower())
    if not info:
        return {"name": folder, "image_url": "", "fallback_image_url": "", "source": "steam"}
    base = f"https://cdn.cloudflare.steamstatic.com/steam/apps/{info['appid']}"
    return {"name": info["name"], "image_url": base + "/library_600x900.jpg",
            "fallback_image_url": base + "/header.jpg", "source": "steam"}


def epic_manifest_dir() -> str | None:
    if sys.platform == "win32":
        base = os.environ.get("PROGRAMDATA", r"C:\ProgramData")
        return os.path.join(base, "Epic", "EpicGamesLauncher", "Data", "Manifests")
    if sys.platform == "darwin":
        return os.path.expanduser("~/Library/Application Support/Epic/EpicGamesLauncher/Data/Manifests")
    return None


def epic_games(manifest_dir: str | None = None) -> list[dict]:
    """Installed Epic games as ``{name, location}``."""
    manifest_dir = manifest_dir or epic_manifest_dir()
    if not manifest_dir or not os.path.isdir(manifest_dir):
        return []
    games = []
    for item in glob.glob(os.path.join(manifest_dir, "*.item")):
        try:
            with open(item, "r", encoding="utf-8", errors="ignore") as handle:
                data = json.load(handle)
        except (OSError, ValueError):
            continue
        location, name = data.get("InstallLocation"), data.get("DisplayName")
        if location and name:
            games.append({"name": name, "location": _norm(location).rstrip("/").lower() + "/"})
    return games


def epic_game_for(exe_path: str, games: list[dict]) -> dict | None:
    path = _norm(exe_path).lower()
    for game in games:
        if path.startswith(game["location"]):
            return {"name": game["name"], "image_url": "", "fallback_image_url": "", "source": "epic"}
    return None


def scan_processes() -> dict | None:
    """Look at running programs and return the newest one that is a known game."""
    try:
        import psutil
    except ImportError:
        return None
    epic = epic_games()
    best, best_started = None, -1.0
    for process in psutil.process_iter(["exe", "create_time"]):
        try:
            exe = process.info.get("exe")
            if not exe:
                continue
            game = steam_game_for(exe) or (epic_game_for(exe, epic) if epic else None)
            started = process.info.get("create_time") or 0
            if game and started > best_started:
                best, best_started = game, started
        except Exception:  # noqa: BLE001 - processes vanish and deny access all the time
            continue
    return best


def detect() -> dict:
    """What should the overlay show right now? Needs an app context."""
    config = cfg_get("game", DEFAULTS)
    manual = (config.get("manual_name") or "").strip()
    if manual:
        return {"name": manual, "image_url": config.get("manual_image") or "", "fallback_image_url": "", "source": "manual"}
    if config.get("enabled"):
        found = scan_processes()
        if found:
            return found
    return {"name": "", "image_url": "", "fallback_image_url": "", "source": ""}


def current() -> dict:
    with _lock:
        return dict(_current)


def refresh() -> dict:
    """Detect now and tell the overlays if it changed. Needs an app context."""
    found = detect()
    with _lock:
        changed = found != _current
        if changed:
            _current.clear()
            _current.update(found)
    if changed:
        emit("game_changed", found)
        if found["name"]:
            logger.info("Now playing: %s (%s)", found["name"], found["source"])
    return found


def _loop() -> None:
    while True:
        try:
            with app.app_context():
                refresh()
        except Exception:  # noqa: BLE001
            logger.exception("Game detection failed")
        time.sleep(SCAN_SECONDS)


def start_background() -> None:
    threading.Thread(target=_loop, name="tiknova-game", daemon=True).start()
