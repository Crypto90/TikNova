"""Updates: looks for a newer release, tells the dashboard, and can install it.

How an update is installed (packaged app only):

1. The download for this system is fetched from the release into the data folder.
2. Its SHA-256 checksum is compared with the one published with the release.
   Without a matching checksum nothing is installed.
3. It is unpacked into a folder next to the installed app.
4. The installed app is moved aside, the new one takes its place, the new one
   is started and this one exits.
5. On its first start the new version removes the copy that was moved aside.

Nothing here runs with more rights than the app already has. If the app's
folder cannot be written, the dashboard offers the download page instead.
"""
import hashlib
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import zipfile
from urllib.parse import urlsplit

import requests

from . import paths
from .core import VERSION, app, body, cfg_get, cfg_set, cfg_update, emit, fail, logger, notify, ok

REPO = "Crypto90/TikNova"
FEED = f"https://api.github.com/repos/{REPO}/releases/latest"
RELEASES_PAGE = f"https://github.com/{REPO}/releases"
DOWNLOAD_PREFIX = f"https://github.com/{REPO}/releases/download/"
ASSET_NAMES = {"win32": "TikNova-Windows.zip", "darwin": "TikNova-macOS.zip", "darwin-intel": "TikNova-macOS-Intel.zip",
               "linux": "TikNova-Linux.tar.gz"}
CHECK_EVERY = 6 * 3600           # seconds between automatic checks
MAX_BYTES = 800 * 1024 * 1024    # no download for this app is anywhere near this size
DEFAULTS = {"auto_check": True}
AFTER_UPDATE_FLAG = "--after-update"

_lock = threading.RLock()
_FRESH = {"checked_at": 0.0, "latest": "", "notes": "", "page": RELEASES_PAGE, "available": False, "download": None,
          "error": "", "stage": "idle", "percent": 0, "announced": ""}
_state = dict(_FRESH)


class UpdateError(RuntimeError):
    """Something the streamer can be told in plain words."""


def _platform() -> str:
    """Which download belongs to this computer. A Mac with an Intel processor has its own."""
    if sys.platform == "win32":
        return "win32"
    if sys.platform == "darwin":
        return "darwin-intel" if platform.machine().lower() in ("x86_64", "amd64", "i386") else "darwin"
    return "linux"


def _feed_url() -> str:
    """The release to compare with. ``TIKNOVA_UPDATE_FEED`` points the updater at
    another address; the release build uses it to rehearse an update."""
    return os.environ.get("TIKNOVA_UPDATE_FEED") or FEED


def _allowed_download(url: str) -> bool:
    override = os.environ.get("TIKNOVA_UPDATE_FEED")
    if override:
        feed, target = urlsplit(override), urlsplit(url)
        return (feed.scheme, feed.netloc) == (target.scheme, target.netloc)
    return url.startswith(DOWNLOAD_PREFIX)


# ── Versions ─────────────────────────────────────────────────────────────────

def version_key(text: str) -> tuple:
    """``v2.1.0`` -> a value that sorts by version. A pre-release (``2.1.0-rc1``) sorts before its release."""
    match = re.match(r"\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(.*)$", str(text or ""))
    if not match:
        return (0, 0, 0, 0, "")
    suffix = match.group(4).strip()
    return (int(match.group(1)), int(match.group(2) or 0), int(match.group(3) or 0), 0 if suffix else 1, suffix)


def is_newer(candidate: str, current: str = VERSION) -> bool:
    return version_key(candidate) > version_key(current)


# ── Where the app is installed ───────────────────────────────────────────────

def install_target() -> dict:
    """What an update replaces: ``kind`` is "file" (the Windows program), "folder"
    (the macOS app or the Linux folder) or None, with the ``reason`` why not."""
    if not paths.IS_FROZEN:
        return {"kind": None, "path": "", "reason": "You are running TikNova from its source code. Update it with git pull."}
    program = os.path.realpath(sys.executable)
    if sys.platform == "win32":
        target = {"kind": "file", "path": program, "reason": ""}
    elif sys.platform == "darwin":
        marker = ".app/Contents/MacOS/"
        if marker not in program:
            return {"kind": None, "path": "", "reason": "This copy of TikNova is not an app bundle, so it cannot replace itself."}
        target = {"kind": "folder", "path": program[: program.index(marker) + 4], "reason": ""}
        if "/AppTranslocation/" in program:
            target["reason"] = ("macOS is running TikNova from a protected temporary place. Move TikNova into your Applications "
                                "folder, start it from there and update again.")
    else:
        target = {"kind": "folder", "path": os.path.dirname(program), "reason": ""}
    parent = os.path.dirname(target["path"])
    if not target["reason"] and not os.access(parent, os.W_OK):
        target["reason"] = f"TikNova may not write to the folder it is installed in ({parent})."
    return target


# ── State for the dashboard ──────────────────────────────────────────────────

def public() -> dict:
    with _lock:
        target = install_target()
        return {
            "current": VERSION, "latest": _state["latest"], "available": _state["available"], "notes": _state["notes"],
            "page": _state["page"], "checked_at": _state["checked_at"], "error": _state["error"],
            "has_download": bool(_state["download"]), "can_install": bool(target["kind"]) and not target["reason"],
            "reason": target["reason"], "stage": _state["stage"], "percent": _state["percent"],
            "auto_check": bool(cfg_get("updates", DEFAULTS)["auto_check"]), "last_update": cfg_get("last_update") or None,
        }


def _stage(stage: str, percent: int = 0, error: str = "") -> None:
    with _lock:
        _state.update(stage=stage, percent=percent)
        if error or stage != "failed":
            _state["error"] = error
    with app.app_context():
        emit("update_status", public())


# ── Looking for an update ────────────────────────────────────────────────────

def check(force: bool = False) -> dict:
    """Ask for the latest release. Never raises; problems end up in ``error``. Needs an app context."""
    with _lock:
        if not force and time.time() - _state["checked_at"] < 300:
            return public()
    found = {"latest": "", "notes": "", "page": RELEASES_PAGE, "available": False, "download": None, "error": ""}
    try:
        response = requests.get(_feed_url(), headers={"Accept": "application/vnd.github+json", "User-Agent": f"TikNova/{VERSION}"}, timeout=10)
        if response.status_code != 404:            # 404: no release has been published yet
            response.raise_for_status()
            release = response.json()
            tag = str(release.get("tag_name") or "")
            assets = {str(a.get("name")): a for a in release.get("assets") or [] if isinstance(a, dict)}
            wanted = ASSET_NAMES[_platform()]
            asset, sums = assets.get(wanted), assets.get(wanted + ".sha256")
            page = str(release.get("html_url") or "")
            found.update(latest=tag.lstrip("vV"), notes=str(release.get("body") or "")[:20000], available=bool(tag) and is_newer(tag),
                         page=page if page.startswith("https://github.com/") else RELEASES_PAGE)
            if asset and _allowed_download(str(asset.get("browser_download_url") or "")):
                digest = str(asset.get("digest") or "")
                found["download"] = {"name": wanted, "url": asset["browser_download_url"], "size": int(asset.get("size") or 0),
                                     "sha256": digest[7:].lower() if digest.startswith("sha256:") else "",
                                     "sha256_url": str((sums or {}).get("browser_download_url") or "")}
    except (requests.RequestException, ValueError, TypeError, AttributeError) as error:
        logger.warning("Could not look for updates: %s", error)
        found["error"] = "Could not look for updates. Is this computer online?"
    with _lock:
        if found["error"]:
            _state.update(error=found["error"], checked_at=time.time())       # keep what an earlier check found
        elif _state["stage"] in ("idle", "failed"):
            _state.update(found, checked_at=time.time(), stage="idle", percent=0)
        announce = found["available"] and _state["announced"] != found["latest"]
        if announce:
            _state["announced"] = found["latest"]
    if announce:
        logger.info("TikNova %s is available (this is %s)", found["latest"], VERSION)
        notify(f"TikNova {found['latest']} is available. Open Settings to update.", "info")
    emit("update_status", public())
    return public()


# ── Installing ───────────────────────────────────────────────────────────────

def _updates_dir() -> str:
    folder = os.path.join(paths.DATA_DIR, "updates")
    os.makedirs(folder, exist_ok=True)
    return folder


def _download(download: dict) -> str:
    if not _allowed_download(download["url"]):
        raise UpdateError("The update does not come from TikNova's release page, so it was not downloaded.")
    target = os.path.join(_updates_dir(), download["name"])
    part = target + ".part"
    try:
        with requests.get(download["url"], stream=True, timeout=(10, 60), headers={"User-Agent": f"TikNova/{VERSION}"}) as response:
            response.raise_for_status()
            total = int(response.headers.get("Content-Length") or download.get("size") or 0)
            if total > MAX_BYTES:
                raise UpdateError("The update is unexpectedly large, so it was not downloaded.")
            done, shown = 0, -1
            with open(part, "wb") as handle:
                for chunk in response.iter_content(chunk_size=256 * 1024):
                    handle.write(chunk)
                    done += len(chunk)
                    if done > MAX_BYTES:
                        raise UpdateError("The update is unexpectedly large, so the download was stopped.")
                    percent = int(done * 100 / total) if total else 0
                    if percent >= shown + 2:
                        shown = percent
                        _stage("downloading", min(99, percent))
    except requests.RequestException as error:
        raise UpdateError("The download did not finish. Check the internet connection and try again.") from error
    if download.get("size") and os.path.getsize(part) != download["size"]:
        raise UpdateError("The download is incomplete. Try again.")
    os.replace(part, target)
    return target


def _expected_checksum(download: dict) -> str:
    if download.get("sha256_url") and _allowed_download(download["sha256_url"]):
        try:
            response = requests.get(download["sha256_url"], timeout=15, headers={"User-Agent": f"TikNova/{VERSION}"})
            response.raise_for_status()
            match = re.search(r"\b[0-9a-fA-F]{64}\b", response.text[:2000])
            if match:
                return match.group(0).lower()
        except requests.RequestException as error:
            raise UpdateError("The checksum of the update could not be loaded. Try again.") from error
    return download.get("sha256") or ""


def _verify(archive: str, download: dict) -> None:
    expected = _expected_checksum(download)
    if not expected:
        raise UpdateError("This release was published without a checksum, so TikNova will not install it by itself. Use the download page.")
    digest = hashlib.sha256()
    with open(archive, "rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != expected:
        os.unlink(archive)
        raise UpdateError("The downloaded update does not match its checksum, so it was thrown away. Try again.")


def _safe_names(names: list[str]) -> None:
    for name in names:
        clean = name.replace("\\", "/")
        if clean.startswith("/") or re.match(r"^[A-Za-z]:", clean) or ".." in clean.split("/"):
            raise UpdateError("The update archive contains a file outside its own folder, so it was not unpacked.")


def _unpack(archive: str, target: dict) -> str:
    """Unpack next to the installed app and return the path of the new copy."""
    parent = os.path.dirname(target["path"])
    stage = os.path.join(parent, f".{paths.APP_NAME}-update")
    if os.path.isdir(stage):
        shutil.rmtree(stage)                       # left over from an update that did not finish
    os.makedirs(stage)
    if target["kind"] == "file":                   # Windows: the archive holds the one program file
        wanted = os.path.basename(target["path"]).lower()
        with zipfile.ZipFile(archive) as bundle:
            member = next((n for n in bundle.namelist() if n.replace("\\", "/").split("/")[-1].lower() in (wanted, "tiknova.exe")), None)
            if not member:
                raise UpdateError("The update archive does not contain the program.")
            new = os.path.join(stage, os.path.basename(target["path"]))
            with bundle.open(member) as source, open(new, "wb") as handle:
                shutil.copyfileobj(source, handle)
        return new
    name = os.path.basename(target["path"])
    if archive.endswith(".zip"):                   # macOS: ditto keeps the links and permissions an app needs
        with zipfile.ZipFile(archive) as bundle:
            _safe_names(bundle.namelist())
        subprocess.run(["/usr/bin/ditto", "-x", "-k", archive, stage], check=True, timeout=600, capture_output=True)
        expected = f"{paths.APP_NAME}.app"
        program = os.path.join(stage, expected, "Contents", "MacOS", paths.APP_NAME)
    else:                                          # Linux: a folder with the program in it
        with tarfile.open(archive) as bundle:
            _safe_names(bundle.getnames())
            if hasattr(tarfile, "data_filter"):
                bundle.extractall(stage, filter="data")
            else:
                bundle.extractall(stage)           # names were checked above
        expected = paths.APP_NAME
        program = os.path.join(stage, expected, paths.APP_NAME)
    if not os.path.isfile(program):
        raise UpdateError("The update archive does not contain the program.")
    new = os.path.join(stage, name)
    if expected != name:                           # the streamer renamed the app; keep their name
        os.rename(os.path.join(stage, expected), new)
    return new


def previous_path(target_path: str) -> str:
    return target_path + ".previous"


def _remove(path: str) -> None:
    if os.path.isdir(path) and not os.path.islink(path):
        shutil.rmtree(path)
    elif os.path.lexists(path):
        os.unlink(path)


def _swap(target: dict, new: str) -> str:
    """Move the installed app aside and put the new one in its place. Returns where the old one went."""
    previous = previous_path(target["path"])
    _remove(previous)
    os.rename(target["path"], previous)            # works for a running program on every system
    try:
        os.rename(new, target["path"])
    except OSError:
        os.rename(previous, target["path"])        # put the old one back
        raise
    try:
        os.rmdir(os.path.dirname(new))
    except OSError:
        pass
    return previous


def _undo_swap(target: dict, previous: str) -> None:
    try:
        _remove(target["path"])
        os.rename(previous, target["path"])
    except OSError as error:
        logger.error("Could not put the previous version back: %s", error)


def _relaunch(target: dict) -> None:
    """Start the new copy with the options this one was started with."""
    arguments = [a for a in sys.argv[1:] if a != AFTER_UPDATE_FLAG] + [AFTER_UPDATE_FLAG]
    environment = {k: v for k, v in os.environ.items() if not k.startswith("_PYI_") and k != "_MEIPASS2"}
    environment["PYINSTALLER_RESET_ENVIRONMENT"] = "1"   # the new copy must unpack itself, not reuse this one's files
    if "LD_LIBRARY_PATH_ORIG" in environment:
        environment["LD_LIBRARY_PATH"] = environment.pop("LD_LIBRARY_PATH_ORIG")
    else:
        environment.pop("LD_LIBRARY_PATH", None)
    quiet = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "close_fds": True}
    if sys.platform == "darwin":
        subprocess.Popen(["/usr/bin/open", "-n", target["path"], "--args", *arguments], env=environment, **quiet)
    elif sys.platform == "win32":
        detached = 0x00000008 | 0x00000200             # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
        subprocess.Popen([target["path"], *arguments], env=environment, cwd=os.path.dirname(target["path"]), creationflags=detached, **quiet)
    else:
        subprocess.Popen([os.path.join(target["path"], paths.APP_NAME), *arguments], env=environment, cwd=target["path"],
                         start_new_session=True, **quiet)


def _quit() -> None:
    os._exit(0)


def _install_job(download: dict, target: dict, version: str) -> None:
    previous = ""
    try:
        archive = _download(download)
        _stage("checking", 100)
        _verify(archive, download)
        _stage("installing", 100)
        new = _unpack(archive, target)
        with app.app_context():
            cfg_set("last_update", {"from": VERSION, "to": version, "at": time.time(), "previous": previous_path(target["path"]), "seen": False})
        _stage("restarting", 100)
        time.sleep(1.2)                                # time for the dashboard to show the message
        previous = _swap(target, new)
        _relaunch(target)
    except UpdateError as error:
        _stage("failed", 0, str(error))
        return
    except Exception as error:  # noqa: BLE001 - a failed update must leave a working app behind
        logger.exception("The update could not be installed")
        if previous:
            _undo_swap(target, previous)
        with app.app_context():
            cfg_set("last_update", {})
        _stage("failed", 0, f"The update could not be installed ({error.__class__.__name__}). Your version keeps running; details are in the app log.")
        return
    logger.info("Update to %s is in place; restarting", version)
    try:
        os.unlink(os.path.join(_updates_dir(), download["name"]))
    except OSError:
        pass
    _quit()


def install() -> str | None:
    """Install the update the last check found. Returns why not, or None once it has started."""
    with _lock:
        if _state["stage"] not in ("idle", "failed"):
            return "An update is already being installed."
        if not _state["available"]:
            return "There is no newer version to install."
        if not _state["download"]:
            return "This release has no download for your system. Use the download page."
        target = install_target()
        if not target["kind"] or target["reason"]:
            return target["reason"]
        download, version = dict(_state["download"]), _state["latest"]
    _stage("downloading", 0)
    threading.Thread(target=_install_job, args=(download, target, version), name="tiknova-update", daemon=True).start()
    return None


# ── After an update, and in the background ───────────────────────────────────

def _clean_up_previous() -> None:
    """Remove the copy the last update moved aside. The old program may need a moment to end."""
    with app.app_context():
        last = cfg_get("last_update")
    previous = str(last.get("previous") or "")
    installed = install_target()["path"]
    if not previous or not installed or previous != previous_path(installed):   # only ever the copy next to this installation
        return
    for _ in range(20):
        try:
            _remove(previous)
        except OSError:
            time.sleep(1.5)
            continue
        break
    if not os.path.lexists(previous):
        with app.app_context():
            last["previous"] = ""
            cfg_set("last_update", last)


def _watch() -> None:
    _clean_up_previous()
    time.sleep(20)                                     # let the app settle before going online
    while True:
        try:
            with app.app_context():
                if cfg_get("updates", DEFAULTS)["auto_check"]:
                    check()
        except Exception:  # noqa: BLE001
            logger.exception("The update check failed")
        time.sleep(CHECK_EVERY)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-updates", daemon=True).start()


# ── Routes ───────────────────────────────────────────────────────────────────

@app.route("/api/update")
def api_update():
    state = public()
    last = state["last_update"]
    if last and not last.get("seen") and last.get("to") == VERSION:       # tell the streamer once that the update worked
        cfg_set("last_update", dict(last, seen=True))
        state["just_updated"] = True
    return ok(update=state)


@app.route("/api/update/check", methods=["POST"])
def api_update_check():
    return ok(update=check(force=True))


@app.route("/api/update/install", methods=["POST"])
def api_update_install():
    problem = install()
    return fail(problem) if problem else ok(update=public())


@app.route("/api/update/config", methods=["POST"])
def api_update_config():
    data = body()
    if "auto_check" in data:
        cfg_update("updates", {"auto_check": bool(data["auto_check"])}, DEFAULTS)
    return ok(update=public())

