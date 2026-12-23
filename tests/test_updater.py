"""The updater: finding a newer release, refusing what it cannot trust, and swapping the installed app."""
import hashlib
import io
import os
import tarfile
import zipfile

import pytest

from tiknova import server, updater
from tiknova.core import VERSION, app, cfg_get

BASE = "https://github.com/Crypto90/TikNova/releases/download/v9.9.9/"


class Reply:
    """What requests.get returns, as far as the updater uses it."""
    def __init__(self, status=200, data=None, content=b""):
        self.status_code, self._data, self.content = status, data, content
        self.text = content.decode("utf-8", "replace")
        self.headers = {"Content-Length": str(len(content))}

    def json(self):
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise updater.requests.HTTPError(str(self.status_code))

    def iter_content(self, chunk_size=1):
        for start in range(0, len(self.content), chunk_size):
            yield self.content[start:start + chunk_size]

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def release(tag="v9.9.9", files=None, checksums=True):
    assets = []
    for name, content in (files or {}).items():
        assets.append({"name": name, "browser_download_url": BASE + name, "size": len(content)})
        if checksums:
            assets.append({"name": name + ".sha256", "browser_download_url": BASE + name + ".sha256", "size": 80})
    return {"tag_name": tag, "body": "- Faster alerts\n- A new game", "html_url": "https://github.com/Crypto90/TikNova/releases/tag/" + tag, "assets": assets}


@pytest.fixture()
def web(monkeypatch):
    """Serve a made-up release instead of going online. web(release, files) sets what is served."""
    served = {}

    def get(url, **_kwargs):
        if url not in served:
            return Reply(404)
        value = served[url]
        return Reply(data=value) if isinstance(value, dict) else Reply(content=value)

    def serve(data, files=None, wrong_checksum=False):
        served.clear()
        served[updater.FEED] = data
        for name, content in (files or {}).items():
            served[BASE + name] = content
            digest = "0" * 64 if wrong_checksum else hashlib.sha256(content).hexdigest()
            served[BASE + name + ".sha256"] = f"{digest}  {name}\n".encode()
    monkeypatch.setattr(updater.requests, "get", get)
    monkeypatch.setattr(updater.time, "sleep", lambda _seconds: None)
    monkeypatch.delenv("TIKNOVA_UPDATE_FEED", raising=False)
    return serve


def test_versions_compare_as_numbers_and_a_pre_release_comes_first():
    assert updater.is_newer("v2.10.0", "2.9.9") and updater.is_newer("3.0", "2.99.99") and updater.is_newer("2.1.0", "2.1.0-rc1")
    assert not updater.is_newer("v2.0.0", "2.0.0") and not updater.is_newer("2.1.0-rc1", "2.1.0") and not updater.is_newer("nonsense", "2.0.0")


def test_a_newer_release_is_found_and_announced_once(api, web, sockets):
    dashboard = sockets("dashboard")
    name = updater.ASSET_NAMES[updater._platform()]
    web(release(files={name: b"archive"}))
    state = api.post("/api/update/check")["update"]
    assert (state["available"], state["latest"], state["current"], state["has_download"]) == (True, "9.9.9", VERSION, True)
    assert state["notes"].startswith("- Faster alerts") and state["page"].endswith("/v9.9.9")
    assert state["can_install"] is False and "source code" in state["reason"]          # the tests do not run a packaged app
    api.post("/api/update/check")
    toasts = [data["message"] for event, data in dashboard.events() if event == "toast"]
    assert toasts == ["TikNova 9.9.9 is available. Open Settings to update."]
    assert api.post("/api/update/install")["error"].startswith("You are running TikNova from its source code")


def test_no_update_when_the_release_is_not_newer_or_there_is_none(api, web):
    web(release(tag="v" + VERSION))
    assert api.post("/api/update/check")["update"]["available"] is False
    web({})                                                     # GitHub answers 404 while no release exists
    updater.requests.get = lambda url, **_k: Reply(404)
    state = api.post("/api/update/check")["update"]
    assert (state["available"], state["error"]) == (False, "")


def test_being_offline_is_reported_and_downloads_from_elsewhere_are_ignored(api, web, monkeypatch):
    name = updater.ASSET_NAMES[updater._platform()]
    data = release(files={name: b"archive"})
    data["assets"][0]["browser_download_url"] = "https://example.test/" + name          # not our release page
    data["html_url"] = "https://example.test/phishing"
    web(data)
    state = api.post("/api/update/check")["update"]
    assert (state["available"], state["has_download"], state["page"]) == (True, False, updater.RELEASES_PAGE)

    def offline(url, **_kwargs):
        raise updater.requests.ConnectionError("no network")
    monkeypatch.setattr(updater.requests, "get", offline)
    assert api.post("/api/update/check")["update"]["error"] == "Could not look for updates. Is this computer online?"


def test_looking_for_updates_can_be_switched_off(api):
    assert api.get("/api/update")["update"]["auto_check"] is True
    assert api.post("/api/update/config", {"auto_check": False})["update"]["auto_check"] is False


# ── Installing, on a made-up installation in a temporary folder ──────────────

def folder_archive(marker: bytes) -> bytes:
    """A Linux-style download: a folder TikNova with the program in it."""
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as bundle:
        for name, content in (("TikNova/TikNova", marker), ("TikNova/_internal/data.txt", b"files of the new version")):
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(content), 0o755
            bundle.addfile(info, io.BytesIO(content))
    return buffer.getvalue()


@pytest.fixture()
def installed(tmp_path, monkeypatch):
    """A folder installation of the running version, and a record of what the updater did at the end."""
    home = tmp_path / "apps" / "TikNova"
    (home / "_internal").mkdir(parents=True)
    (home / "TikNova").write_bytes(b"old program")
    target = {"kind": "folder", "path": str(home), "reason": ""}
    done = []
    monkeypatch.setattr(updater, "install_target", lambda: dict(target))
    monkeypatch.setattr(updater, "_platform", lambda: "linux")
    monkeypatch.setattr(updater, "_try_out", lambda _target, _new: None)                # its programs are only words
    monkeypatch.setattr(updater, "_relaunch", lambda t: done.append(("relaunch", t["path"])))
    monkeypatch.setattr(updater, "_quit", lambda: done.append(("quit",)))
    monkeypatch.setattr(server, "save_everything", lambda: None)
    monkeypatch.setattr(updater.threading, "Thread", lambda target, args, **_k: type("Now", (), {"start": staticmethod(lambda: target(*args))})())
    return home, done


def test_an_update_replaces_the_installation_and_restarts(api, web, installed):
    home, done = installed
    archive = folder_archive(b"new program")
    web(release(files={"TikNova-Linux.tar.gz": archive}), {"TikNova-Linux.tar.gz": archive})
    assert api.post("/api/update/check")["update"]["can_install"] is True
    assert api.post("/api/update/install")["success"] is True
    assert (home / "TikNova").read_bytes() == b"new program" and (home / "_internal" / "data.txt").exists()
    previous = home.parent / "TikNova.previous"
    assert (previous / "TikNova").read_bytes() == b"old program"                      # kept until the new version has started
    assert done == [("relaunch", str(home)), ("quit",)]
    assert not (home.parent / ".TikNova-update").exists()
    with app.app_context():
        last = cfg_get("last_update")
    assert (last["from"], last["to"], last["previous"]) == (VERSION, "9.9.9", str(previous))
    updater._clean_up_previous()                                                      # what the new version does on its first start
    assert not previous.exists() and (home / "TikNova").exists()


def test_a_download_that_does_not_match_its_checksum_is_thrown_away(api, web, installed):
    home, done = installed
    archive = folder_archive(b"tampered program")
    web(release(files={"TikNova-Linux.tar.gz": archive}), {"TikNova-Linux.tar.gz": archive}, wrong_checksum=True)
    api.post("/api/update/check")
    api.post("/api/update/install")
    state = api.get("/api/update")["update"]
    assert state["stage"] == "failed" and "does not match its checksum" in state["error"]
    assert (home / "TikNova").read_bytes() == b"old program" and done == []
    assert not os.path.exists(os.path.join(updater._updates_dir(), "TikNova-Linux.tar.gz"))


def test_a_release_without_a_checksum_is_not_installed(api, web, installed):
    home, done = installed
    archive = folder_archive(b"new program")
    web(release(files={"TikNova-Linux.tar.gz": archive}, checksums=False), {"TikNova-Linux.tar.gz": archive})
    api.post("/api/update/check")
    api.post("/api/update/install")
    state = api.get("/api/update")["update"]
    assert state["stage"] == "failed" and "without a checksum" in state["error"] and done == []
    assert (home / "TikNova").read_bytes() == b"old program"


def test_a_failed_restart_puts_the_old_version_back(api, web, installed, monkeypatch):
    home, done = installed

    def broken(_target):
        raise OSError("cannot start")
    monkeypatch.setattr(updater, "_relaunch", broken)
    archive = folder_archive(b"new program")
    web(release(files={"TikNova-Linux.tar.gz": archive}), {"TikNova-Linux.tar.gz": archive})
    api.post("/api/update/check")
    api.post("/api/update/install")
    state = api.get("/api/update")["update"]
    assert state["stage"] == "failed" and "Your version keeps running" in state["error"]
    assert (home / "TikNova").read_bytes() == b"old program" and not (home.parent / "TikNova.previous").exists() and done == []


def test_the_windows_program_file_is_swapped(tmp_path, monkeypatch):
    program = tmp_path / "TikNova.exe"
    program.write_bytes(b"old exe")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as bundle:
        bundle.writestr("TikNova.exe", b"new exe")
    archive = tmp_path / "TikNova-Windows.zip"
    archive.write_bytes(buffer.getvalue())
    target = {"kind": "file", "path": str(program), "reason": ""}
    new = updater._unpack(str(archive), target)
    previous = updater._swap(target, new)
    assert program.read_bytes() == b"new exe" and open(previous, "rb").read() == b"old exe" and previous == str(program) + ".previous"


def test_archives_that_reach_outside_their_folder_are_refused():
    for names in (["../evil"], ["/etc/passwd"], ["TikNova/../../evil"], ["C:\\Windows\\evil.exe"]):
        with pytest.raises(updater.UpdateError):
            updater._safe_names(names)
    updater._safe_names(["TikNova/TikNova", "TikNova/_internal/lib..so"])


def test_the_port_is_awaited_after_an_update_and_a_busy_port_is_an_error():
    import socket
    import threading

    from tiknova import server
    old_copy = socket.socket()
    old_copy.bind(("127.0.0.1", 0))
    old_copy.listen(1)
    port = old_copy.getsockname()[1]
    with pytest.raises(OSError):
        server.listen(port)                                    # in use, and nobody said to wait
    threading.Timer(0.7, old_copy.close).start()               # the previous copy lets go a moment later
    listener = server.listen(port, wait_seconds=15)
    assert listener.getsockname()[1] == port
    listener.close()


def test_each_kind_of_computer_gets_its_own_download(monkeypatch):
    for system, processor, name in (("win32", "AMD64", "TikNova-Windows.zip"), ("darwin", "arm64", "TikNova-macOS.zip"),
                                    ("darwin", "x86_64", "TikNova-macOS-Intel.zip"), ("linux", "x86_64", "TikNova-Linux.tar.gz")):
        monkeypatch.setattr(updater.sys, "platform", system)
        monkeypatch.setattr(updater.platform, "machine", lambda processor=processor: processor)
        assert updater.ASSET_NAMES[updater._platform()] == name
