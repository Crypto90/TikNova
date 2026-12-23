"""Where TikNova keeps its files.

Two roots matter:

* ``RESOURCE_DIR`` holds the read-only files shipped with the app (templates,
  static). In a PyInstaller build this is a temp folder that is deleted on
  exit, so nothing may ever be written there.
* ``DATA_DIR`` holds everything the user creates (database, sounds, images,
  logs). It lives in the per-user application data folder of the platform.
"""
import os
import shutil
import sys

APP_NAME = "TikNova"
LEGACY_APP_NAME = "LiveNova"  # the app's name before version 2


def _default_data_dir() -> str:
    override = os.environ.get("TIKNOVA_DATA_DIR")
    if override:
        return os.path.abspath(override)
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    elif sys.platform == "darwin":
        base = os.path.join(os.path.expanduser("~"), "Library", "Application Support")
    else:
        base = os.environ.get("XDG_DATA_HOME") or os.path.join(os.path.expanduser("~"), ".local", "share")
    target = os.path.join(base, APP_NAME)
    legacy = os.path.join(base, LEGACY_APP_NAME)
    if not os.path.exists(target) and os.path.isdir(legacy):
        try:
            os.rename(legacy, target)  # take the old installation's sounds, pictures and settings along
        except OSError:
            return legacy  # the folder is in use; keep working in it
    return target


def _resource_dir() -> str:
    if getattr(sys, "frozen", False):
        return getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


IS_FROZEN = bool(getattr(sys, "frozen", False))
RESOURCE_DIR = _resource_dir()
DATA_DIR = _default_data_dir()

DB_FILE = os.path.join(DATA_DIR, "tiknova.db")
LOG_FILE = os.path.join(DATA_DIR, "tiknova.log")
AVATARS_DIR = os.path.join(DATA_DIR, "avatars")
SOUNDS_DIR = os.path.join(DATA_DIR, "sounds")
MEDIA_DIR = os.path.join(DATA_DIR, "overlays")
TTS_CACHE_DIR = os.path.join(DATA_DIR, "tts_cache")

_ours = not os.path.isdir(DATA_DIR) or not os.environ.get("TIKNOVA_DATA_DIR")      # a folder somebody chose and had before keeps its rights
for _d in (DATA_DIR, AVATARS_DIR, SOUNDS_DIR, MEDIA_DIR, TTS_CACHE_DIR):
    os.makedirs(_d, exist_ok=True)
if _ours and sys.platform != "win32":
    try:
        os.chmod(DATA_DIR, 0o700)       # the database holds logins: nobody else on this computer reads it
    except OSError:
        pass


def resource(*parts: str) -> str:
    """Path of a file shipped with the app."""
    return os.path.join(RESOURCE_DIR, *parts)


def safe_join(directory: str, filename: str) -> str | None:
    """Join ``filename`` onto ``directory`` and refuse anything that escapes it."""
    if not filename:
        return None
    name = os.path.basename(filename.replace("\\", "/"))
    if not name or name in (".", ".."):
        return None
    full = os.path.abspath(os.path.join(directory, name))
    if os.path.dirname(full) != os.path.abspath(directory):
        return None
    return full


def migrate_legacy_database() -> str | None:
    """Earlier versions kept the database in ``instance/tiktok_sr.db`` below the
    folder the app was started from. Copy it once so nobody loses their data.
    Returns the path it was copied from, if any."""
    if os.path.exists(DB_FILE):
        return None
    candidates = [os.path.join(os.getcwd(), "instance", "tiktok_sr.db")]
    if IS_FROZEN:
        candidates.append(os.path.join(os.path.dirname(sys.executable), "instance", "tiktok_sr.db"))
    else:
        candidates.append(os.path.join(RESOURCE_DIR, "instance", "tiktok_sr.db"))
    for old in candidates:
        if os.path.isfile(old):
            shutil.copy2(old, DB_FILE)
            return old
    return None


def seed_bundled_files() -> None:
    """Copy sounds and alert images shipped with the app into the data folder
    on first run, without overwriting anything the user already has."""
    for sub, target in (("sounds", SOUNDS_DIR), ("overlays", MEDIA_DIR)):
        src_dir = resource("static", sub)
        if not os.path.isdir(src_dir):
            continue
        for name in os.listdir(src_dir):
            src = os.path.join(src_dir, name)
            dst = os.path.join(target, name)
            if os.path.isfile(src) and not os.path.exists(dst):
                try:
                    shutil.copy2(src, dst)
                except OSError:
                    pass
