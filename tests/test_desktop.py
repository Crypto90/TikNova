"""VacuumAdventure as a download: what is packed (scripts/build_desktop.py), how each kind of package updates itself (tiknova/updater.py),
and that the names agree everywhere. The packages themselves are installed and updated by scripts/rehearse_update.py, on the build machines."""
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from tiknova import install, levels_info, program, updater
from tiknova.core import app

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_desktop  # noqa: E402
import game_repository  # noqa: E402
import linux_parts  # noqa: E402

GAME, TIKNOVA = program.VACUUMADVENTURE, program.TIKNOVA
WORKFLOW = (ROOT / ".github" / "workflows" / "vacuumadventure.yml").read_text(encoding="utf-8")
RELEASE = (ROOT / "desktop" / "release.yml").read_text(encoding="utf-8")
INSTALLER = (ROOT / "desktop" / "VacuumAdventure.iss").read_text(encoding="utf-8")
posix = pytest.mark.skipif(sys.platform == "win32", reason="Linux packages, tried out with shell scripts")


# ── What is packed ───────────────────────────────────────────────────────────


def test_only_what_the_game_reaches_is_packed(tmp_path):
    needed, needless = build_desktop.modules()
    assert {"alone", "core", "levels", "pads", "gamepad", "gamewindow", "picturewindow", "updater", "install", "signature", "program", "audience", "tiktok", "gifts", "room"} <= needed
    assert {"server", "account", "engine", "tts", "music", "companion", "keys", "home", "hosted", "cockpit", "panelwindow", "preview", "previewwindow"} <= needless and len(needed) < 30, sorted(needed)
    assert not {"TikTokLive", "TikTokLiveProto", "pydantic"} & set(build_desktop.UNUSED), "without these nobody on TikTok can play along"
    code = "import sys; sys.path[:0] = ['.', 'scripts']; import build_desktop; print('\\n'.join(build_desktop.files()))"      # in a process of its own, as when it is built: the pages of the two programs are never loaded together
    done = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env={**os.environ, "VACUUMADVENTURE_DATA_DIR": str(tmp_path), "TIKNOVA_DATA_DIR": str(tmp_path)}, capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr[-2000:]
    files = set(done.stdout.splitlines())
    assert {"static/js/alone/menu.js", "static/js/alone/updates.js", "static/i18n/de.json", "static/i18n/_alone/de.json", "templates/overlays/home.html", "templates/overlays/shine.html", "templates/alone/menu.html", "templates/dashboard/worlds.html", "static/icon.png",
            "static/vendor/three/three.module.js", "static/img/apps/vacuumadventure.png", "LICENSE", "NOTICE.md", "licences/SDL3.txt"} <= files
    assert not [name for name in files if name.startswith(("paid/", "tests/", "templates/dashboard.html", "static/js/dashboard", "static/js/companion", "templates/streambar.html", "mobile/", "desktop/"))]
    asked = {f"templates/{name}" for path in files if path.endswith(".html") for name in re.findall(r"""(?:extends|include|import|from) ["']([\w/]+\.html)["']""", (ROOT / path).read_text(encoding="utf-8"))}
    assert asked <= files, asked - files
    assert not {"static/js/alone/phone.js", "static/js/alone/first.js"} & files, "these are for phones"


def test_nothing_that_is_sold_gets_out(tmp_path):
    sold = next(level for level in levels_info.DECKS if level not in levels_info.FREE)
    build_desktop.nothing_sold(tmp_path)
    for name in (f"static/js/games/home_{sold}.js", "paid/home/x.js", "some.key", f"static/{sold}/home_{sold}.min.js"):
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x")
        with pytest.raises(SystemExit, match="must not be in the download"):
            build_desktop.nothing_sold(tmp_path)
        path.unlink()
        if name.startswith("paid"):
            shutil.rmtree(tmp_path / "paid")
    (tmp_path / "home_living.js").write_text("free")
    build_desktop.nothing_sold(tmp_path)


def test_a_build_says_how_old_a_linux_may_be(tmp_path):
    (tmp_path / "a.so").write_bytes(b"\x7fELF\0GLIBC_2.17\0GLIBC_2.4\0GLIBC_PRIVATE\0")
    (tmp_path / "b.so").write_bytes(b"\x7fELF\0GLIBC_2.34\0")
    (tmp_path / "words.txt").write_bytes(b"\0GLIBC_2.99\0")
    assert build_desktop.needed_glibc(tmp_path) == (2, 34)
    assert "ubuntu-22.04" in WORKFLOW and build_desktop.OLDEST_GLIBC == (2, 35)


@posix
def test_only_the_libraries_of_qt_that_are_needed_are_packed(tmp_path, monkeypatch):
    """What nothing asks for goes, and so does what only that has asked for."""
    asks = {"QtWidgets.so": ["libWidgets.so", "libc.so.6"], "libWidgets.so": ["libCore.so"], "libCore.so": [], "libQuick3D.so": ["libMovies.so"], "libMovies.so": ["libCore.so"], "plugin.so": ["libQuick3D.so"], "xcb.so": ["libXcb.so"], "libXcb.so": ["libCore.so"], "game": []}
    monkeypatch.setattr(linux_parts, "asks_for", lambda path: asks[path.name])
    qt = tmp_path / "PySide6" / "Qt"
    for name in ("PySide6/QtWidgets.so", "PySide6/Qt/lib/libWidgets.so", "PySide6/Qt/lib/libCore.so", "PySide6/Qt/lib/libQuick3D.so", "PySide6/Qt/lib/libMovies.so", "PySide6/Qt/lib/libXcb.so",
                 "PySide6/Qt/qml/Movies/plugin.so", "PySide6/Qt/plugins/platforms/xcb.so", "game"):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_bytes(b"\x7fELF")
    (tmp_path / "static.txt").write_text("words")
    asks["xcb.so"] += ["libwayland-client.so.0", "libpulse.so.0", "libstdc++.so.6"]
    (tmp_path / "libstdc++.so.6").write_bytes(b"\x7fELF")
    asks["libstdc++.so.6"] = ["libc.so.6"]
    for name in ("libCore.so", "libMovies.so"):
        (tmp_path / name).symlink_to(qt / "lib" / name)
    linux_parts.slim(tmp_path)
    assert {path.name for path in (qt / "lib").iterdir()} == {"libWidgets.so", "libCore.so", "libXcb.so"} and not (qt / "qml").exists()
    assert not (tmp_path / "libstdc++.so.6").exists(), "with the one of the build the driver of a newer Linux cannot be loaded"
    assert build_desktop.from_the_system(tmp_path) == ["libstdc++.so.6", "libwayland-client.so.0"], "a system without sound can do without the third one"
    assert (tmp_path / "libCore.so").exists() and not (tmp_path / "libMovies.so").is_symlink() and (tmp_path / "static.txt").exists()


@posix
def test_a_linux_package_is_laid_out_as_the_system_wants_it(tmp_path, monkeypatch):
    game = tmp_path / "dist" / GAME.name
    (game / "_internal").mkdir(parents=True)
    (game / GAME.name).write_text("#!/bin/sh\n")
    (game / GAME.name).chmod(0o755)
    (game / "_internal" / "data").write_text("x")
    (game / "_internal" / "data").chmod(0o600)
    monkeypatch.setattr(build_desktop, "DIST", tmp_path / "dist")
    root = tmp_path / "root"
    build_desktop.around(root, build_desktop.PLACE, "deb")
    build_desktop.plain(root)
    assert (root / "usr/bin/vacuumadventure").resolve() == (root / "opt/VacuumAdventure/VacuumAdventure").resolve() and not os.path.isabs(os.readlink(root / "usr/bin/vacuumadventure"))
    assert (root / "opt/VacuumAdventure/package").read_text() == "deb\n"
    assert (root / "opt/VacuumAdventure/VacuumAdventure").stat().st_mode & 0o777 == 0o755 and (root / "opt/VacuumAdventure/_internal/data").stat().st_mode & 0o777 == 0o644
    entry = dict(line.split("=", 1) for line in (root / "usr/share/applications/vacuumadventure.desktop").read_text().splitlines() if "=" in line)
    assert entry["Exec"] == entry["Icon"] == "vacuumadventure" and (root / f"usr/share/icons/hicolor/512x512/apps/{entry['Icon']}.png").is_file()
    control = build_desktop.control(1234, (2, 35), ["libEGL.so.1", "libwayland-server.so.0"])
    assert f"Version: {GAME.version}\n" in control and "libc6 (>= 2.35), libegl1, libwayland-server0\n" in control and control.endswith("\n") and all(line.startswith(" ") or ": " in line for line in control.splitlines())
    spec = build_desktop.spec(root, (2, 35), ["libEGL.so.1", "libwayland-server.so.0"])
    listed = [line.removeprefix("%doc ") for line in spec.split("%defattr")[1].splitlines()[1:]]
    assert all((root / line.lstrip("/")).exists() or (root / line.lstrip("/")).is_symlink() for line in listed), listed
    assert "Requires: glibc >= 2.35\nRequires: libEGL.so.1()(64bit)\nRequires: libwayland-server.so.0()(64bit)\n" in spec
    assert "AutoReqProv: no" in spec and "__os_install_post %{nil}" in spec, "nothing may strip or change the finished program"
    other = tmp_path / "AppDir"
    build_desktop.around(other, "usr/lib/vacuumadventure", "")
    assert not (other / "usr/lib/vacuumadventure/package").exists(), "an AppImage says itself what it is"


# ── The names agree ──────────────────────────────────────────────────────────


@pytest.mark.skipif(sys.platform == "win32", reason="a disk image, with a link in it")
@pytest.mark.parametrize("refused, made", [(0, True), (2, True), (9, False)])
def test_a_disk_image_that_is_refused_is_tried_again(tmp_path, monkeypatch, refused, made):
    """hdiutil gives up now and then on a busy Mac. Only when it never works the build ends, and never with a package missing in silence."""
    asked, target = [], tmp_path / "game.dmg"

    def run(*command, **_more):
        if command[0] == "hdiutil":
            asked.append(command)
            if len(asked) <= refused:
                raise subprocess.CalledProcessError(1, command)
            target.write_bytes(b"image")
    monkeypatch.setattr(build_desktop, "run", run)
    monkeypatch.setattr(build_desktop.time, "sleep", lambda _seconds: None)
    if made:
        build_desktop.pack_dmg(target, tmp_path)
        assert target.exists() and len(asked) == refused + 1
    else:
        with pytest.raises(SystemExit):
            build_desktop.pack_dmg(target, tmp_path)
        assert len(asked) == 4 and not target.exists()


def test_the_updater_asks_for_what_is_made():
    names = dict(GAME.downloads)
    assert set(names) == {"win32", "darwin", "darwin-intel", "linux", "linux-appimage", "linux-deb", "linux-rpm"} and len(set(names.values())) == 7
    assert dict(TIKNOVA.downloads) == {"win32": "TikNova-Windows.zip", "darwin": "TikNova-macOS.zip", "darwin-intel": "TikNova-macOS-Intel.zip", "linux": "TikNova-Linux.tar.gz"}
    told = (ROOT / "desktop" / "first-start.md").read_text(encoding="utf-8")
    for name in names.values():
        assert name in told or name.startswith("VacuumAdventure-macOS") and name.replace(".zip", ".dmg") in told or name.rpartition(".")[2] in told, name
    assert told.startswith(f"## Starting {GAME.name} for the first time\n") and (ROOT / "docs" / "first-start.md").read_text(encoding="utf-8").startswith(updater.FIRST_START + "\n")
    assert GAME.repository == "Crypto90/VacuumAdventure" and TIKNOVA.repository == "Crypto90/TikNova"


def test_the_page_of_the_game_offers_what_is_made():
    page = (ROOT / "desktop" / "repository" / "README.md").read_text(encoding="utf-8")
    offered = set(re.findall(r"releases/latest/download/([\w.-]+)", page))
    names = {name if "macOS" not in name else name.replace(".zip", ".dmg") for name in dict(GAME.downloads).values()}
    assert offered == names | {"VacuumAdventure-Windows-Setup.exe", "VacuumAdventure-Android.apk"}
    assert "(first-start.md)" in page and re.findall(r"!\[[^\]]*\]\(([^)]+)\)", page) == ["pictures/garden.jpg", "pictures/living-room.jpg"]
    shown = re.findall(r'pictures/[\w-]+\.\w+', page)
    assert len(shown) == 3 and all(3_000 < (ROOT / "desktop" / "repository" / one).stat().st_size < 700_000 for one in shown)


def test_the_repository_of_the_game_gets_everything(tmp_path):
    """scripts/game_repository.py: what the page and the workflow there ask for, with the commit in both places. What lies there already stays."""
    commit = "0123456789" * 4
    (tmp_path / "notes").mkdir()
    (tmp_path / "notes" / "v0.9.0.md").write_text("an older version", encoding="utf-8")
    made = game_repository.fill(tmp_path, commit)
    assert {"README.md", "LICENSE", "first-start.md", ".github/workflows/release.yml", f"notes/v{GAME.version}.md"} <= set(made) and all((tmp_path / name).is_file() for name in made)
    assert (tmp_path / "notes" / "v0.9.0.md").read_text(encoding="utf-8") == "an older version"
    page = (tmp_path / "README.md").read_text(encoding="utf-8")
    for name in re.findall(r"\]\((?!https?:)([^)#]+)\)", page) + re.findall(r'src="(?!https?:)([^"]+)"', page):
        assert (tmp_path / name).is_file(), name
    workflow = (tmp_path / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
    assert f"uses: Crypto90/TikNova/.github/workflows/vacuumadventure.yml@{commit}\n" in workflow and f'source: "{commit}"' in workflow and game_repository.NOBODY not in workflow
    for wrong in ("0" * 40, "HEAD", commit[:7]):
        with pytest.raises(SystemExit):
            game_repository.fill(tmp_path, wrong)


def test_the_package_for_android_has_one_name():
    """What the workflow makes, what the page looks for in a release, and what the guide names."""
    name = re.search(r'"package": "([^"]+)"', (ROOT / "scripts" / "phone.py").read_text(encoding="utf-8"))[1]
    assert name == "VacuumAdventure-Android.apk" and f"dist/android/{name}" in WORKFLOW and f"sha256sum {name} > {name}.sha256" in WORKFLOW
    assert f"`{name}`" in (ROOT / "desktop" / "first-start.md").read_text(encoding="utf-8") and "pattern: VacuumAdventure-*" in RELEASE and "name: VacuumAdventure-Android\n" in WORKFLOW


def test_the_installer_and_the_program_know_each_other():
    """Windows' list of programs, the lock that says the game runs, and the file: each is written in the installer and in the program."""
    assert '#define Name "VacuumAdventure"' in INSTALLER and "AppId={#Name}\n" in INSTALLER and install.UNINSTALL % GAME.name == r"Software\Microsoft\Windows\CurrentVersion\Uninstall\VacuumAdventure_is1"
    assert f'#define Exe "{GAME.windows}.exe"' in INSTALLER
    assert re.search(r"^AppMutex=(.+)$", INSTALLER, re.M)[1] == GAME.lock
    assert "PrivilegesRequired=lowest" in INSTALLER, "an update writes into this folder without asking an administrator"
    removes = INSTALLER.split("[UninstallDelete]")[1]
    assert "localappdata" not in INSTALLER.lower().split("[setup]")[1] and "{app}" in removes, "the progress of the player stays"
    from tiknova import i18n
    offered = {re.sub("-.*", "", language["code"]) for language in i18n.available()}
    assert set(re.findall(r'^#emit Language\("(\w+)"', INSTALLER, re.M)) <= offered


def test_the_workflows_run_only_what_is_named_exactly():
    for text in (WORKFLOW, RELEASE):
        assert re.search(r"^permissions:\n  contents: read\b", text, re.M)
        for action, comment in re.findall(r"uses: (\S+)(.*)", text):
            assert re.search(r"@[0-9a-f]{40}$", action) and (re.match(r" # v\d", comment) or "vacuumadventure.yml@" in action), action
        assert text.count("actions/checkout@") == text.count("persist-credentials: false")
    build = (ROOT / ".github" / "workflows" / "build.yml").read_text(encoding="utf-8")
    for action in re.findall(r"uses: (actions/\S+)", WORKFLOW + RELEASE):
        assert action in build, f"{action}: another version than in build.yml"
    assert "contents: write" not in WORKFLOW
    for text, names in ((WORKFLOW, {"android-key", "android-key-pass"}), (RELEASE, {"ANDROID_KEY", "ANDROID_KEY_PASS"})):
        assert set(re.findall(r"secrets\.([\w-]+)", text)) == names, "nothing here needs any other secret"
    android = WORKFLOW[WORKFLOW.index("\n  android:"):WORKFLOW.index("\n  # The package for Fedora")]
    assert android.count("secrets.") == WORKFLOW.count("secrets.") == 2, "and only the package for Android is signed"
    assert RELEASE.index("contents: write") > RELEASE.index("needs: packages")
    for name in dict(GAME.downloads).values():
        assert name in WORKFLOW or name.startswith("VacuumAdventure-macOS"), f"{name} is never tried out"


# ── How each package updates itself ──────────────────────────────────────────


@pytest.fixture()
def packed(tmp_path, monkeypatch):
    """The updater as the packed game has it, with its files in a folder of the test."""
    monkeypatch.setattr(updater, "THIS", GAME)
    monkeypatch.setattr(updater, "ASSET_NAMES", dict(GAME.downloads))
    monkeypatch.setattr(updater.paths, "APP_NAME", GAME.name)
    monkeypatch.setattr(updater.paths, "IS_FROZEN", True)
    monkeypatch.setattr(updater.sys, "platform", "linux")
    monkeypatch.setattr(updater, "_updates_dir", lambda: str(tmp_path))
    for name in ("APPDIR", "APPIMAGE", "APPIMAGE_EXTRACT_AND_RUN"):
        monkeypatch.delenv(name, raising=False)

    def installed(place: str, kind: str = "") -> Path:
        folder = tmp_path / place
        folder.mkdir(parents=True)
        (folder / GAME.name).write_text("old")
        if kind:
            (folder / "package").write_text(kind + "\n")
        monkeypatch.setattr(updater.sys, "executable", str(folder / GAME.name))
        return folder
    return installed


def tool(folder: Path, name: str, does: str) -> None:
    folder.mkdir(exist_ok=True)
    (folder / name).write_text("#!/bin/sh\n" + does)
    (folder / name).chmod(0o755)


@posix
def test_a_folder_updates_itself_as_in_tiknova(packed):
    folder = packed("games/VacuumAdventure")
    assert updater._platform() == "linux" and updater.install_target() == {"kind": "folder", "path": os.path.realpath(folder), "reason": ""}
    (folder / "package").write_text("something else")
    assert updater._platform() == "linux", "only what this game is packed in counts"


@posix
def test_an_appimage_replaces_its_one_file(packed, tmp_path, monkeypatch):
    mount = packed("mount/usr/lib/vacuumadventure")
    whole = tmp_path / "my games" / "Robot.AppImage"
    whole.parent.mkdir()
    whole.write_bytes(b"old")
    monkeypatch.setenv("APPIMAGE", str(whole))
    assert updater._platform() == "linux", "another program that is an AppImage has started this one"
    monkeypatch.setenv("APPDIR", str(tmp_path / "mount"))
    assert mount.is_dir() and updater._platform() == "linux-appimage"
    target = updater.install_target()
    assert target == {"kind": "file", "path": os.path.realpath(whole), "reason": ""}
    archive = tmp_path / "VacuumAdventure-Linux.AppImage"
    archive.write_bytes(b"new")
    new = updater._unpack(str(archive), target)
    assert os.access(new, os.X_OK) and os.path.basename(new) == "Robot.AppImage", "it keeps the name the player gave it"
    previous = updater._swap(target, new)
    assert whole.read_bytes() == b"new" and Path(previous).read_bytes() == b"old" and sorted(path.name for path in whole.parent.iterdir()) == ["Robot.AppImage", "Robot.AppImage.previous"]
    assert not {"APPDIR", "APPIMAGE"} & set(updater._clean_environment()), "the new one says itself where it is"


@posix
@pytest.mark.parametrize("kind", ["deb", "rpm"])
def test_a_package_of_the_system_is_replaced_by_the_system(packed, tmp_path, monkeypatch, kind):
    place = packed("opt/VacuumAdventure", kind)
    tools, wrote = tmp_path / "tools", tmp_path / "wrote"
    monkeypatch.setenv("PATH", f"{tools}:/usr/bin:/bin")
    monkeypatch.setattr(updater.os, "geteuid", lambda: 1000)
    monkeypatch.setattr(updater.shutil, "which", lambda name: str(tools / name) if (tools / name).is_file() else None)
    assert updater._platform() == "linux-" + kind
    assert updater.install_target() == {"kind": "system", "path": os.path.realpath(place), "reason": "system:none"}, "nothing here can ask for the password"
    first = {"deb": "apt-get", "rpm": "dnf"}[kind]
    tool(tools, "pkexec", f'echo "$@" >> "{wrote}"\nexit $(cat "{tmp_path}/answer")\n')
    assert updater.install_target()["reason"] == "system:none"
    tool(tools, first, "exit 1\n")                       # never called by itself: pkexec would start it
    with app.app_context():
        state = updater.public()
    assert state["reason"] == "" and state["system"] is True and state["can_install"] is True
    package = tmp_path / GAME.name
    for answer, said in ((0, ""), (126, "system:denied"), (127, "system:denied"), (100, "system:failed")):
        (tmp_path / "answer").write_text(str(answer))
        try:
            updater._hand_over(kind, str(package))
            assert said == ""
        except updater.UpdateError as error:
            assert str(error) == said
    assert wrote.read_text().splitlines()[0] == f"{tools / first} install -y {package}"
    monkeypatch.setattr(updater.os, "geteuid", lambda: 0)
    assert updater._system_command(kind, "x")[0] == str(tools / first), "whoever is the system already is not asked"


@posix
def test_a_package_that_does_not_run_here_is_not_handed_over(packed, tmp_path, monkeypatch):
    place = packed("opt/VacuumAdventure", "deb")
    tools = tmp_path / "tools"
    monkeypatch.setattr(updater.shutil, "which", lambda name: str(tools / name) if (tools / name).is_file() else None)
    updater._look_inside("deb", "none")                  # nothing here can open it: the package manager decides
    inner = f'"$3"{os.path.realpath(place)}'
    tool(tools, "dpkg-deb", f"""mkdir -p {inner}\ncp "$2" {inner}/VacuumAdventure\nchmod +x {inner}/VacuumAdventure\n""")
    good, bad = tmp_path / "good.deb", tmp_path / "bad.deb"
    good.write_text('#!/bin/sh\n[ "$1" = --self-test ] && echo ok > "$2"\n')
    bad.write_text("#!/bin/sh\nexit 1\n")
    updater._look_inside("deb", str(good))
    with pytest.raises(updater.UpdateError, match="does not run on this computer"):
        updater._look_inside("deb", str(bad))
    assert not (tmp_path / "trial").exists(), "nothing is left lying there"


def test_a_mac_says_where_the_app_belongs(monkeypatch):
    monkeypatch.setattr(updater.paths, "IS_FROZEN", True)
    monkeypatch.setattr(updater.sys, "platform", "darwin")
    monkeypatch.setattr(updater.os.path, "realpath", lambda path: path)
    for place, may, moves in (("/Volumes/VacuumAdventure", False, True), ("/Volumes/My disk/Games", True, False), ("/Applications", True, False), ("/private/var/folders/x/AppTranslocation/1/d", False, True)):
        monkeypatch.setattr(updater.sys, "executable", place + "/VacuumAdventure.app/Contents/MacOS/VacuumAdventure")
        monkeypatch.setattr(updater.os, "access", lambda _path, _how, may=may: may)
        target = updater.install_target()
        assert target["path"] == place + "/VacuumAdventure.app" and ("Applications folder" in target["reason"]) is moves and bool(target["reason"]) is moves, place


def test_the_windows_program_is_found_under_the_name_the_player_gave_it(tmp_path, monkeypatch):
    monkeypatch.setattr(updater, "THIS", GAME)
    mine = tmp_path / "Robot.exe"
    mine.write_bytes(b"old")
    archive = tmp_path / "VacuumAdventure-Windows.zip"
    with zipfile.ZipFile(archive, "w") as bundle:
        bundle.writestr("LICENSE.txt", b"words")
        bundle.writestr(GAME.windows + ".exe", b"new")
    target = {"kind": "file", "path": str(mine), "reason": ""}
    new = updater._unpack(str(archive), target)
    assert Path(new).name == "Robot.exe" and Path(new).read_bytes() == b"new"


def test_the_two_programs_never_ask_for_each_other_s_updates(tmp_path):
    """The game is chosen before anything is loaded, so this needs a process of its own."""
    code = ("import json; from tiknova import program; program.choose('vacuumadventure')\n"
            "from tiknova import updater, install; print(json.dumps([updater.FEED, updater.DOWNLOAD_PREFIX, updater.OTHER_FEED, updater.FIRST_START, install.PROGRAM, updater._allowed_download('https://github.com/Crypto90/TikNova/releases/download/v9/x.zip')]))")
    env = {name: value for name, value in os.environ.items() if not name.endswith("_UPDATE_FEED")}
    done = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env={**env, "VACUUMADVENTURE_DATA_DIR": str(tmp_path / "game"), "TIKNOVA_DATA_DIR": str(tmp_path / "tiknova")}, capture_output=True, text=True, timeout=60)
    feed, prefix, other, first, brings, allowed = json.loads(done.stdout.splitlines()[-1])
    assert feed == "https://api.github.com/repos/Crypto90/VacuumAdventure/releases/latest" and prefix == "https://github.com/Crypto90/VacuumAdventure/releases/download/" and other == "VACUUMADVENTURE_UPDATE_FEED"
    assert first == "## Starting VacuumAdventure for the first time" and brings == ["VacuumAdventure", "_internal"] and allowed is False
    assert updater.FEED.endswith("/Crypto90/TikNova/releases/latest")
