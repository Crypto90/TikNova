"""Updates: looks for a newer release, tells the dashboard, and can install it.

How an update is installed (packaged app only):

1. The download for this system is fetched from the release into the data folder.
2. Its SHA-256 checksum is compared with the one published with the release.
   Without a matching checksum nothing is installed.
3. It is unpacked into a folder next to the installed app and tried out there
   (``--self-test``, see app.py). A version that cannot start on this computer
   does not take the place of one that can.
4. The installed app is moved aside, the new one takes its place, the new one
   is started and this one exits. On Linux, where the app is a folder, what the
   streamer keeps in that folder moves along.
5. On its first start the new version removes the copy that was moved aside.

Nothing here runs with more rights than the app already has. If the app's
folder cannot be written, the dashboard offers the download page instead.

VacuumAdventure as a game of its own updates itself with the same code. program.py says where its releases are and which file is for
which computer; ``host`` is what the updater has to ask of the program. On Linux it comes in more kinds of packages: an AppImage is one
file and is replaced like the program on Windows. What was installed as .deb or .rpm belongs to the system, so there the new package is
handed to the package manager, and the system asks for the password (``_hand_over``).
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
from .install import PROGRAM, package, say_version, take_along
from .program import THIS
from .signature import is_signed, statement

REPO = THIS.repository
FEED = f"https://api.github.com/repos/{REPO}/releases/latest"
RELEASES_PAGE = f"https://github.com/{REPO}/releases"
DOWNLOAD_PREFIX = f"https://github.com/{REPO}/releases/download/"
OTHER_FEED = THIS.files.upper() + "_UPDATE_FEED"      # an environment variable, see _feed_url
ASSET_NAMES = dict(THIS.downloads)
PUBLIC_KEY = ""                  # the owner's key (scripts/sign_release.py). Once it is here, only signed updates are installed: docs/signing.md
CHECK_EVERY = 6 * 3600           # seconds between automatic checks
MAX_BYTES = 800 * 1024 * 1024    # no download for this app is anywhere near this size
DEFAULTS = {"auto_check": True}
AFTER_UPDATE_FLAG = "--after-update"
FIRST_START = f"## Starting {THIS.name} for the first time"      # from here on the page of a release speaks to new users (docs/first-start.md, desktop/first-start.md)
TRY_OUT_SECONDS = 240            # a slow computer whose virus scanner reads every file of the new version first
SYSTEM_SECONDS = 900             # a password has to be typed, and another program may be installing something right now
SYSTEM = {"deb": (("apt-get", "install", "-y"), ("dpkg", "-i")),       # who installs a package there; the first one that this computer has
          "rpm": (("dnf", "install", "-y"), ("zypper", "--non-interactive", "install", "--allow-unsigned-rpm"), ("rpm", "-U"))}
SYSTEM_NONE, SYSTEM_DENIED, SYSTEM_FAILED = "system:none", "system:denied", "system:failed"      # only the game of its own comes as such a package, so its page has the sentences for these (static/js/alone/updates.js)

_lock = threading.RLock()
_FRESH = {"checked_at": 0.0, "latest": "", "notes": "", "page": RELEASES_PAGE, "available": False, "download": None,
          "error": "", "stage": "idle", "percent": 0, "announced": ""}
_state = dict(_FRESH)


class UpdateError(RuntimeError):
    """Something the streamer can be told in plain words."""


class _TikNova:
    """What the updater asks of the program it belongs to."""

    @staticmethod
    def announce(version: str) -> None:
        notify(f"TikNova {version} is available. Open Settings to update.", "info")

    @staticmethod
    def save() -> None:
        """Before the new copy reads the database."""
        from . import server                       # late: server.py loads this module
        server.save_everything()

    @staticmethod
    def leave() -> None:
        """The new copy waits for this one to end."""
        from . import pads, play, server, state, tiktok
        tiktok.shut_down()             # the new copy goes on with this stream
        play.remember_all()
        state.finish()
        server.save_everything()       # once more: the stream went on while the new copy was put in place, and that one waits for this one to end
        pads.stop()                    # its process uses the files of this copy
        os._exit(0)


host = _TikNova                                    # the game of its own puts something else here (alone.py)


def _platform() -> str:
    """Which download belongs to this computer. A Mac with an Intel processor has its own, and so has each kind of package on Linux."""
    if sys.platform == "win32":
        return "win32"
    if sys.platform == "darwin":
        return "darwin-intel" if platform.machine().lower() in ("x86_64", "amd64", "i386") else "darwin"
    kind = package(os.path.realpath(sys.executable))
    return "linux-" + kind if "linux-" + kind in ASSET_NAMES else "linux"


def _feed_url() -> str:
    """The release to compare with. ``TIKNOVA_UPDATE_FEED`` points the updater at
    another address; the release build uses it to rehearse an update. The game has a variable of its own."""
    return os.environ.get(OTHER_FEED) or FEED


def _allowed_download(url: str) -> bool:
    override = os.environ.get(OTHER_FEED)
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
    """What an update replaces: ``kind`` is "file" (the Windows program, an AppImage), "folder"
    (the macOS app or the Linux folder), "system" (a package that the system has installed) or None, with the ``reason`` why not."""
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
        if "/AppTranslocation/" in program or program.startswith("/Volumes/") and not os.access(os.path.dirname(target["path"]), os.W_OK):      # the second one: started from the disk image it came in
            target["reason"] = ("macOS is running TikNova from a protected temporary place. Move TikNova into your Applications "
                                "folder, start it from there and update again.")
    else:
        kind = _platform().partition("-")[2]
        if kind in SYSTEM:
            return {"kind": "system", "path": os.path.dirname(program), "reason": "" if _system_command(kind, "") else SYSTEM_NONE}
        target = {"kind": "file", "path": os.path.realpath(os.environ["APPIMAGE"]), "reason": ""} if kind else {"kind": "folder", "path": os.path.dirname(program), "reason": ""}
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
            "reason": target["reason"], "system": target["kind"] == "system", "stage": _state["stage"], "percent": _state["percent"],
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
        response = requests.get(_feed_url(), headers={"Accept": "application/vnd.github+json", "User-Agent": f"{THIS.name}/{VERSION}"}, timeout=10)
        if response.status_code != 404:            # 404: no release has been published yet
            response.raise_for_status()
            release = response.json()
            tag = str(release.get("tag_name") or "")
            assets = {str(a.get("name")): a for a in release.get("assets") or [] if isinstance(a, dict)}
            wanted = ASSET_NAMES[_platform()]
            asset, sums = assets.get(wanted), assets.get(wanted + ".sha256")
            page = str(release.get("html_url") or "")
            found.update(latest=tag.lstrip("vV"), notes=str(release.get("body") or "").split(FIRST_START)[0].strip()[:20000], available=bool(tag) and is_newer(tag),
                         page=page if page.startswith("https://github.com/") else RELEASES_PAGE)
            if asset and _allowed_download(str(asset.get("browser_download_url") or "")):
                digest = str(asset.get("digest") or "")
                found["download"] = {"name": wanted, "url": asset["browser_download_url"], "size": int(asset.get("size") or 0),
                                     "sha256": digest[7:].lower() if digest.startswith("sha256:") else "",
                                     "sha256_url": str((sums or {}).get("browser_download_url") or ""),
                                     "signature_url": str((assets.get(wanted + ".sig") or {}).get("browser_download_url") or ""), "version": tag.lstrip("vV")}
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
        logger.info("%s %s is available (this is %s)", THIS.name, found["latest"], VERSION)
        host.announce(found["latest"])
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
        with requests.get(download["url"], stream=True, timeout=(10, 60), headers={"User-Agent": f"{THIS.name}/{VERSION}"}) as response:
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


def _check_signature(download: dict, checksum: str) -> None:
    """The checksum lies next to the download, so whoever can change one can change both. A signature needs the owner's key."""
    if not PUBLIC_KEY or os.environ.get(OTHER_FEED):      # the release build rehearses an update before anything is signed
        return
    signature = b""
    if download.get("signature_url") and _allowed_download(download["signature_url"]):
        try:
            response = requests.get(download["signature_url"], timeout=15, headers={"User-Agent": f"{THIS.name}/{VERSION}"})
            response.raise_for_status()
            signature = bytes.fromhex(response.text.strip()[:200])
        except requests.RequestException as error:
            raise UpdateError("The signature of the update could not be loaded. Try again.") from error
        except ValueError:
            pass
    if not is_signed(PUBLIC_KEY, statement(download["name"], download.get("version", ""), checksum), signature):
        raise UpdateError("This update is not signed by the maker of TikNova, so it was not installed. Try again later or use the download page.")


def _expected_checksum(download: dict) -> str:
    if download.get("sha256_url") and _allowed_download(download["sha256_url"]):
        try:
            response = requests.get(download["sha256_url"], timeout=15, headers={"User-Agent": f"{THIS.name}/{VERSION}"})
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
    try:
        _check_signature(download, expected)
    except UpdateError:
        os.unlink(archive)
        raise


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
    if archive.endswith(".AppImage"):              # Linux: the download is the program
        new = os.path.join(stage, os.path.basename(target["path"]))
        shutil.copyfile(archive, new)
        os.chmod(new, 0o755)
        return new
    if target["kind"] == "file":                   # Windows: the archive holds the one program file
        wanted = os.path.basename(target["path"]).lower()
        with zipfile.ZipFile(archive) as bundle:
            member = next((n for n in bundle.namelist() if n.replace("\\", "/").split("/")[-1].lower() in (wanted, f"{THIS.windows or THIS.name}.exe".lower())), None)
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


def _clean_environment() -> dict:
    """The environment for a second copy of the app: it must unpack itself and not reuse the files of this one."""
    environment = {k: v for k, v in os.environ.items() if not k.startswith("_PYI_") and k not in ("_MEIPASS2", "APPDIR", "APPIMAGE", "ARGV0", "OWD")}      # the last four: what an AppImage says about itself
    environment["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
    return environment


def _program_in(kind: str, copy: str) -> str:
    """The file to start in a copy of the app."""
    if kind == "file":
        return copy
    if sys.platform == "darwin":
        return os.path.join(copy, "Contents", "MacOS", paths.APP_NAME)
    return os.path.join(copy, paths.APP_NAME)


def _runs(program: str) -> bool:
    """Start the unpacked copy once with ``--self-test``."""
    report = os.path.join(_updates_dir(), "self-test.txt")
    if os.path.exists(report):
        os.unlink(report)
    quiet = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "close_fds": True}
    try:
        code = subprocess.run([program, "--self-test", report], env=_clean_environment(), timeout=TRY_OUT_SECONDS, check=False, **quiet).returncode
    except (OSError, subprocess.SubprocessError) as error:
        code = repr(error)
    said = ""
    if os.path.exists(report):
        with open(report, encoding="utf-8", errors="replace") as handle:
            said = handle.read().strip()
        os.unlink(report)
    if code == 0 and said:
        return True
    logger.error("The new version does not run on this computer (%s):\n%s", code, said or "it said nothing")
    return False


def _try_out(target: dict, new: str) -> None:
    """A version that cannot run here must not replace one that can."""
    if _runs(_program_in(target["kind"], new)):
        return
    shutil.rmtree(os.path.dirname(new), ignore_errors=True)
    raise UpdateError("The new version does not run on this computer, so nothing was changed and your version keeps running. Details are in the app log.")


def previous_path(target_path: str) -> str:
    return target_path + ".previous"


def _remove(path: str) -> None:
    if os.path.isdir(path) and not os.path.islink(path):
        shutil.rmtree(path)
    elif os.path.lexists(path):
        os.unlink(path)


def _empty(path: str) -> bool:
    """Whether this is a folder with nothing but empty folders in it."""
    return os.path.isdir(path) and not os.path.islink(path) and all(_empty(os.path.join(path, name)) for name in os.listdir(path))


def _kept_in(folder: str) -> list[str]:
    """What the streamer has in a folder of the app, besides the program itself."""
    if not os.path.isdir(folder):
        return []
    return sorted(name for name in os.listdir(folder) if name not in PROGRAM and not _empty(os.path.join(folder, name)))


def _is_plain_folder(target: dict) -> bool:
    """Whether the app is a folder in which a streamer may keep things of their own (Linux; a macOS app is closed)."""
    return target["kind"] == "folder" and not target["path"].endswith(".app")


def _put_in_place(new: str, place: str) -> None:
    """The new version has just run for its trial, and on Windows a virus scanner may hold its file for a moment longer."""
    for attempt in range(10):
        try:
            os.rename(new, place)
            return
        except PermissionError:
            if attempt == 9:
                raise
            time.sleep(0.5)


_swapping = threading.Lock()


def let_it_finish() -> None:
    """Before TikNova ends: while the new version is being put in place there is a moment without any program on the disk."""
    if _swapping.acquire(timeout=15):
        _swapping.release()


def _swap(target: dict, new: str) -> str:
    """Move the installed app aside and put the new one in its place. Returns where the old one went."""
    with _swapping:
        return _exchange(target, new)


def _exchange(target: dict, new: str) -> str:
    previous = previous_path(target["path"])
    if _is_plain_folder(target) and _kept_in(previous):
        os.rename(previous, f"{previous}-{int(time.time())}")      # an earlier update left it because it holds things of the streamer
    _remove(previous)
    os.rename(target["path"], previous)            # works for a running program on every system
    try:
        _put_in_place(new, target["path"])
    except OSError:
        os.rename(previous, target["path"])        # put the old one back
        raise
    try:
        os.rmdir(os.path.dirname(new))
    except OSError:
        pass
    if _is_plain_folder(target):                   # before the new copy starts: the data folder may be in there
        for path in take_along(previous, target["path"]):
            logger.warning("This could not be moved into the new version's folder and stays where it is: %s", path)
    return previous


def _undo_swap(target: dict, previous: str) -> None:
    try:
        if _is_plain_folder(target):
            take_along(target["path"], previous)       # what belongs to the streamer moved along already
        _remove(target["path"])
        os.rename(previous, target["path"])
    except OSError as error:
        logger.error("Could not put the previous version back: %s", error)


def _relaunch(target: dict) -> None:
    """Start the new copy with the options this one was started with."""
    arguments = [a for a in sys.argv[1:] if a != AFTER_UPDATE_FLAG] + [AFTER_UPDATE_FLAG]
    if any(a.split("=")[0] == "--data-dir" for a in arguments) and paths.DATA_DIR not in arguments:
        arguments += ["--data-dir", paths.DATA_DIR]    # the last one counts: a name like "data" means another folder where the new copy starts
    environment = _clean_environment()
    if environment.get(THIS.folder_variable):
        environment[THIS.folder_variable] = paths.DATA_DIR
    quiet = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "close_fds": True}
    if sys.platform == "darwin":
        subprocess.Popen(["/usr/bin/open", "-n", target["path"], "--args", *arguments], env=environment, **quiet)
    elif sys.platform == "win32":
        detached = 0x00000008 | 0x00000200             # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
        subprocess.Popen([target["path"], *arguments], env=environment, cwd=os.path.dirname(target["path"]), creationflags=detached, **quiet)
    else:
        program = _program_in(target["kind"], target["path"])
        subprocess.Popen([program, *arguments], env=environment, cwd=os.path.dirname(program), start_new_session=True, **quiet)


def _quit() -> None:
    host.leave()


# ── A package that the system has installed (.deb, .rpm) ─────────────────────

def _system_command(kind: str, archive: str) -> list[str]:
    """What installs this package with the rights of the system. [] if this computer has nothing for it."""
    ask = [] if os.geteuid() == 0 else [shutil.which("pkexec")]            # it shows the window of the system that asks for the password
    tool = next(([shutil.which(name), *options] for name, *options in SYSTEM[kind] if shutil.which(name)), None)
    return [*ask, *tool, archive] if tool and all(ask) else []


def _look_inside(kind: str, archive: str) -> None:
    """Try the new version out of its package, before the system is asked to put it in the place of this one."""
    folder, unpack = os.path.join(_updates_dir(), "trial"), shutil.which({"deb": "dpkg-deb", "rpm": "rpm2cpio"}[kind])
    shutil.rmtree(folder, ignore_errors=True)
    if not unpack or kind == "rpm" and not shutil.which("cpio"):
        return                                         # then the package manager alone decides whether it fits
    os.makedirs(folder)
    try:
        if kind == "deb":
            subprocess.run([unpack, "-x", archive, folder], check=True, timeout=600, capture_output=True)
        else:
            with subprocess.Popen([unpack, archive], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as opened:
                subprocess.run([shutil.which("cpio"), "-idm", "--quiet"], stdin=opened.stdout, cwd=folder, check=True, timeout=600, capture_output=True)
        program = os.path.join(folder, os.path.dirname(os.path.realpath(sys.executable)).lstrip("/"), paths.APP_NAME)
        if not os.path.isfile(program):
            raise UpdateError("The update archive does not contain the program.")
        if not _runs(program):
            raise UpdateError("The new version does not run on this computer, so nothing was changed and your version keeps running. Details are in the app log.")
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def _hand_over(kind: str, archive: str) -> None:
    done = subprocess.run(_system_command(kind, archive), stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace", env=_clean_environment(), timeout=SYSTEM_SECONDS, check=False)
    if done.returncode:
        logger.error("The package manager did not install the update (%s):\n%s%s", done.returncode, done.stdout[-3000:], done.stderr[-3000:])
        raise UpdateError(SYSTEM_DENIED if done.returncode in (126, 127) else SYSTEM_FAILED)      # 126 and 127: pkexec says that nobody typed the password


def _install_job(download: dict, target: dict, version: str) -> None:
    previous = ""
    try:
        archive = _download(download)
        _stage("checking", 100)
        _verify(archive, download)
        system = target["kind"] == "system"
        if system:
            _stage("testing", 100)
            _look_inside(_platform().partition("-")[2], archive)
            _stage("installing", 100)
            _hand_over(_platform().partition("-")[2], archive)
        else:
            _stage("installing", 100)
            new = _unpack(archive, target)
            _stage("testing", 100)
            _try_out(target, new)
        with app.app_context():
            cfg_set("last_update", {"from": VERSION, "to": version, "at": time.time(), "previous": "" if system else previous_path(target["path"]), "seen": False})
        _stage("restarting", 100)
        time.sleep(1.2)                                # time for the dashboard to show the message
        host.save()
        previous = "" if system else _swap(target, new)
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
    if os.path.isdir(previous) and _is_plain_folder(install_target()):
        take_along(previous, installed)
        kept = _kept_in(previous)
        if kept:                                       # not ours to delete
            logger.warning("The previous version stays in %s, because these things of yours are in it and could not be moved: %s", previous, ", ".join(kept))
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
    say_version(VERSION)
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

