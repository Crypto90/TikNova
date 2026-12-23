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

DEFAULTS = {"enabled": True, "manual_name": "", "manual_image": "", "not_games": []}
SCAN_SECONDS = 5

_STEAM_MARKER = "/steamapps/common/"
# What Steam installs or sells besides games and what runs beside a stream. The streamer can add more ("This is not a game").
_NOT_GAMES = {"steamworks common redistributables", "steamworks shared", "steamvr", "steam controller configs", "wallpaper_engine",
              "obs studio", "vtube studio", "animaze", "facerig", "prprlive", "warudo", "vroid studio", "soundpad", "voicemod", "voice.ai", "voiceattack",
              "streamlabs", "streamlabs desktop", "streamelements", "lossless scaling", "borderless gaming", "displayfusion", "crosshair x", "sharex",
              "ovr toolkit", "ovr advanced settings", "xsoverlay", "fpsvr", "controller companion", "rainmeter", "my dock finder", "mydockfinder"}
_PROTON = re.compile(r"(?:proton(?: ?-? ?(?:\d|experimental|hotfix|next|battleye|easyanticheat)|$)|steamlinuxruntime)", re.I)      # what runs Windows games on Linux
_OWN_PROTON = "/compatibilitytools.d/"      # where a Proton lies that people put in themselves, GE-Proton for example
_ACF = {name: re.compile(r'"%s"\s+"([^"]*)"' % name, re.I) for name in ("appid", "name", "installdir")}

_lock = threading.Lock()
_current = {"name": "", "image_url": "", "fallback_image_url": "", "source": "", "folder": ""}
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
    if not folder or folder.lower() in _NOT_GAMES or _PROTON.match(folder):
        return None
    info = steam_manifests(os.path.normpath(path[:index] + "/steamapps")).get(folder.lower())
    if not info:
        return {"name": folder, "image_url": "", "fallback_image_url": "", "source": "steam", "folder": folder}
    base = f"https://cdn.cloudflare.steamstatic.com/steam/apps/{info['appid']}"
    return {"name": info["name"], "image_url": base + "/library_600x900.jpg",
            "fallback_image_url": base + "/header.jpg", "source": "steam", "folder": folder}


def proton_game_for(exe_path: str, environment) -> dict | None:
    """The Windows game that a program of Proton runs on Linux. Its path is Proton's; which game it is stands in its environment."""
    path = _norm(exe_path)
    index = path.lower().find(_STEAM_MARKER)
    if _OWN_PROTON not in path.lower() and (index < 0 or not _PROTON.match(path[index + len(_STEAM_MARKER):])):
        return None
    variables = environment()
    folder = variables.get("STEAM_COMPAT_INSTALL_PATH")
    if folder:
        return steam_game_for(_norm(folder).rstrip("/") + "/")
    for name, info in steam_manifests(os.path.normpath(path[:index] + "/steamapps")).items() if index >= 0 else ():
        if info["appid"] == variables.get("SteamAppId"):
            return steam_game_for(path[:index] + _STEAM_MARKER + name + "/")
    return None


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
            return {"name": game["name"], "image_url": "", "fallback_image_url": "", "source": "epic", "folder": game["name"]}
    return None


def not_games() -> list[str]:
    """What the streamer said is not a game: folders of Steam, names of Epic. Needs an app context."""
    names = cfg_get("game", DEFAULTS)["not_games"]
    return [str(name) for name in names] if isinstance(names, list) else []


def scan_processes(skip: list | tuple = ()) -> dict | None:
    """Look at running programs and return the newest one that is a known game."""
    try:
        import psutil
    except ImportError:
        return None
    epic, unwanted = epic_games(), {name.lower() for name in skip}
    best, best_started = None, -1.0
    for process in psutil.process_iter(["exe", "create_time"]):
        try:
            exe = process.info.get("exe")
            if not exe:
                continue
            game = steam_game_for(exe) or proton_game_for(exe, process.environ) or (epic_game_for(exe, epic) if epic else None)
            started = process.info.get("create_time") or 0
            if game and game["folder"].lower() not in unwanted and started > best_started:
                best, best_started = game, started
        except Exception:  # noqa: BLE001 - processes vanish and deny access all the time
            continue
    return best


def detect() -> dict:
    """What should the overlay show right now? Needs an app context."""
    config = cfg_get("game", DEFAULTS)
    manual = (config.get("manual_name") or "").strip()
    if manual:
        return {"name": manual, "image_url": config.get("manual_image") or "", "fallback_image_url": "", "source": "manual", "folder": ""}
    if config.get("enabled"):
        found = scan_processes(not_games())
        if found:
            return found
    return {"name": "", "image_url": "", "fallback_image_url": "", "source": "", "folder": ""}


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
