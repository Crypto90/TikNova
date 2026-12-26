"""Builds VacuumAdventure, the game of its own, for the computer this runs on, and packs it in every way it is offered there:

    python scripts/build_desktop.py                     # build it, and every package for this system
    python scripts/build_desktop.py --only zip          # only these packages (zip, setup, dmg, tar.gz, appimage, deb, rpm)
    python scripts/build_desktop.py --packed            # the game is built already, only pack it again

    Windows   VacuumAdventure-Windows.zip (one file that needs no installation), VacuumAdventure-Windows-Setup.exe
    macOS     VacuumAdventure-macOS.zip, VacuumAdventure-macOS.dmg; on a Mac with an Intel processor VacuumAdventure-macOS-Intel.*
    Linux     VacuumAdventure-Linux.tar.gz, .AppImage, .deb, .rpm

Everything lands in dist/vacuumadventure: the game itself, and in packages/ what is offered, each with its checksum (.sha256), which the
updater checks. TikNova is built from the same source by build.sh, build.bat and the workflow; this script takes only what the game needs:
the modules that vacuumadventure.py reaches, and the files its pages ask for. Only files that Git knows are taken, so nothing that is sold
can get in; and before anything is packed it is looked at once more.

It needs requirements-dev.txt and the library for controllers (scripts/fetch_sdl.py), on Windows also scripts/build_game_windows.py. The
packages are made with what the systems and GitHub's machines bring: hdiutil on a Mac, Inno Setup 6 on Windows, dpkg-deb and rpmbuild on
Linux. Only for the AppImage two things have to be there: mksquashfs (package squashfs-tools) and the small program that opens such a file
(RUNTIME below), which is fetched once and checked. A Linux build runs on systems that are at least as new as the one it was made on, so
make it on an old one; what it needs is measured and written into the packages."""
import argparse
import ast
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "scripts")]
from tiknova.program import VACUUMADVENTURE as GAME  # noqa: E402

DIST, WORK, DESKTOP = ROOT / "dist" / "vacuumadventure", ROOT / "build" / "vacuumadventure", ROOT / "desktop"
OUT = DIST / "packages"
MAC, WINDOWS = sys.platform == "darwin", sys.platform == "win32"
KINDS = ("zip", "setup") if WINDOWS else ("zip", "dmg") if MAC else ("tar.gz", "appimage", "deb", "rpm")
BUNDLE = "com.vacuumadventure.game"                     # the same as on Android
LINUX = "vacuumadventure"                               # what the packages, the command and the icon are called there
PLACE = f"/opt/{GAME.name}"                             # where .deb and .rpm put the game
UNUSED = ("aiohttp", "rich", "pygments", "zstandard", "crypt", "_crypt",     # engineio, httpx and others would take them if they were there, and do without
          "yt_dlp", "edge_tts", "numpy", "pywhispercpp", "pynput", "winrt", "jeepney", "PIL", "psutil", *(("tkinter",) if MAC or WINDOWS else ()))      # these app.py names for TikNova
VERSION = GAME.version                                  # of a package; main() makes it an older one for scripts/rehearse_update.py
OLDEST_GLIBC = (2, 35)                                  # Ubuntu 22.04, Debian 12, Fedora 36: a build that asks for more would leave many people out
# What PyInstaller leaves to the system, because it has to fit the driver for the graphics and the screen, and the package of Debian and Ubuntu it
# is in (an .rpm asks for the library itself). The packages ask for those of them that this build really uses: from_the_system().
SYSTEM = {"libGL.so.1": "libgl1", "libEGL.so.1": "libegl1", "libGLX.so.0": "libglx0", "libOpenGL.so.0": "libopengl0", "libGLESv2.so.2": "libgles2", "libGLdispatch.so.0": "libglvnd0", "libdrm.so.2": "libdrm2",
          "libxcb.so.1": "libxcb1", "libxcb-dri2.so.0": "libxcb-dri2-0", "libxcb-dri3.so.0": "libxcb-dri3-0", "libwayland-client.so.0": "libwayland-client0", "libwayland-cursor.so.0": "libwayland-cursor0",
          "libwayland-egl.so.1": "libwayland-egl1", "libwayland-server.so.0": "libwayland-server0", "libstdc++.so.6": "libstdc++6", "libgcc_s.so.1": "libgcc-s1"}
# PyInstaller packs these two, and then the driver of a newer Linux gets the older ones of the build and cannot be loaded: "Could not initialize GLX",
# no window (tried on a Fedora 43, 26 Dec 2026). Whoever has the C library of OLDEST_GLIBC has them as new as the build.
DRIVERS_NEED = ("libstdc++.so.6", "libgcc_s.so.1")
ABOUT = "A little robot vacuum cleans whole worlds, a calm 3D game for one player"
SITE = "https://vacuumadventure.com"
# The program at the beginning of an AppImage, which opens the rest of the file (https://github.com/AppImage/type2-runtime, MIT; it holds musl, libfuse, squashfuse and zstd).
RUNTIME = ("https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64", "2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d")


def run(*command, **more) -> None:
    print("$", " ".join(str(part) for part in command)[:200], flush=True)
    subprocess.run([str(part) for part in command], check=True, **more)


# ── What belongs to the game ─────────────────────────────────────────────────


def _imports(path: Path) -> set[str]:
    """The modules of tiknova that this file names, also those it loads later. A class called _TikNova is left out: the game has one of its own instead."""
    found, tree = set(), ast.parse(path.read_text(encoding="utf-8"))
    tree.body = [part for part in tree.body if not (isinstance(part, ast.ClassDef) and part.name == "_TikNova")]
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and (node.level or (node.module or "").split(".")[0] == "tiknova"):
            inner = (node.module or "").removeprefix("tiknova").strip(".")
            found |= {inner.split(".")[0]} if inner else {name.name for name in node.names}
    return found


def modules() -> tuple[set[str], set[str]]:
    """(what vacuumadventure.py reaches of tiknova, the rest of it). app.py is not followed: it helps both programs to start, and names all that TikNova has."""
    every = {path.stem for path in (ROOT / "tiknova").glob("*.py")} - {"__init__"}
    needed, todo = {"install"}, ["install", *(_imports(ROOT / "vacuumadventure.py") & every)]      # the first one: app.py asks it after an update
    needed |= set(todo)
    while todo:
        for name in _imports(ROOT / "tiknova" / f"{todo.pop()}.py") & every - needed:
            needed.add(name)
            todo.append(name)
    return needed, every - needed


def templates(*first: str) -> set[str]:
    """These templates and all that they are made of."""
    found, todo = set(), list(first)
    while todo:
        name = todo.pop()
        if name not in found:
            found.add(name)
            todo += re.findall(r'{%-?\s*(?:extends|include|import|from)\s+"([^"]+)"', (ROOT / "templates" / name).read_text(encoding="utf-8"))
    return {"templates/" + name for name in found}


def files() -> list[str]:
    import phone
    pages = [page for how in ({"alone": True}, {"calm": True}) for page in phone.pages(**how).values()]
    texts = {name for name in phone.tracked() if name.startswith("static/i18n/") and not name.endswith("/_texts.json")}
    return phone.files(pages, (*texts, *templates(*(f"overlays/{world}.html" for world in phone.WORLDS))))


def gather(stage: Path) -> None:
    """Put those files into a folder of their own."""
    for name in files():
        target = stage / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, target)
    libraries = [path for path in (ROOT / "libs").glob("*SDL3*") if path.is_file()]
    if not libraries:
        raise SystemExit("The library for controllers is not there: python scripts/fetch_sdl.py")
    (stage / "libs").mkdir()
    for path in libraries:
        shutil.copyfile(path, stage / "libs" / path.name)
    if WINDOWS:
        from tiknova import gamewindow
        (stage / "libs" / gamewindow.FOLDER).mkdir()
        for name in (GAME.name + ".exe", *gamewindow.BROWSER):
            shutil.copyfile(ROOT / "libs" / gamewindow.FOLDER / name, stage / "libs" / gamewindow.FOLDER / name)


def nothing_sold(folder: Path) -> None:
    """No level that is sold may be in what everybody can download."""
    from tiknova import levels_info as info
    sold = {f"home_{level}" for level in info.DECKS if level not in info.FREE}
    for path in folder.rglob("*"):
        if path.name == "paid" or path.name.split(".")[0] in sold or path.name.endswith((".kit.js", ".key", ".keystore")):
            raise SystemExit(f"This must not be in the download: {path}")


# ── The game itself ──────────────────────────────────────────────────────────


def version_file(path: Path) -> Path:
    """What Windows shows under Properties > Details."""
    numbers = tuple(int(part) for part in GAME.version.split(".")) + (0,)
    words = {"CompanyName": "gamernova.net", "FileDescription": GAME.name, "FileVersion": GAME.version, "InternalName": GAME.windows, "LegalCopyright": "Copyright (C) 2026 gamernova.net (Crypto90)",
             "OriginalFilename": GAME.windows + ".exe", "ProductName": GAME.name, "ProductVersion": GAME.version}
    lines = ", ".join(f"StringStruct({name!r}, {value!r})" for name, value in words.items())
    path.write_text(f"VSVersionInfo(ffi=FixedFileInfo(filevers={numbers}, prodvers={numbers}, mask=0x3f, flags=0x0, OS=0x40004, fileType=0x1, subtype=0x0, date=(0, 0)),\n"
                    f"  kids=[StringFileInfo([StringTable('040904B0', [{lines}])]), VarFileInfo([VarStruct('Translation', [1033, 1200])])])\n", encoding="utf-8")
    return path


def build() -> None:
    for folder in (DIST, WORK):
        shutil.rmtree(folder, ignore_errors=True)
    stage = WORK / "stage"
    stage.mkdir(parents=True)
    gather(stage)
    nothing_sold(stage)
    needed, needless = modules()
    print(f"{len(needed)} of the {len(needed) + len(needless)} modules, {sum(1 for path in stage.rglob('*') if path.is_file())} files", flush=True)
    options = ["--noconfirm", "--clean", "--windowed", "--onefile" if WINDOWS else "--onedir", "--name", GAME.windows if WINDOWS else GAME.name, "--distpath", DIST, "--workpath", WORK, "--specpath", WORK,
               "--copy-metadata", "pywebview", "--copy-metadata", "TikTokLive"]
    if WINDOWS:
        options += ["--icon", DESKTOP / f"{GAME.name}.ico", "--version-file", version_file(WORK / "version.txt")]
    elif MAC:
        from PIL import Image
        Image.open(DESKTOP / "icon-mac.png").save(WORK / "icon.icns")
        options += ["--icon", WORK / "icon.icns", "--osx-bundle-identifier", BUNDLE]
    for top in sorted(path.name for path in stage.iterdir()):
        options += ["--add-binary" if top == "libs" else "--add-data", f"{stage / top}{os.pathsep}{top if (stage / top).is_dir() else '.'}"]
    for name in sorted(needed):
        options += ["--hidden-import", f"tiknova.{name}"]
    for name in (*(f"tiknova.{name}" for name in sorted(needless)), *UNUSED):
        options += ["--exclude-module", name]
    subprocess.run([sys.executable, "-m", "PyInstaller", *map(str, options), str(ROOT / "vacuumadventure.py")], check=True, cwd=ROOT)
    if MAC:
        finish_app(DIST / f"{GAME.name}.app")
        shutil.rmtree(DIST / GAME.name)                 # the same once more, without the app around it
    elif not WINDOWS:
        slim(DIST / GAME.name / "_internal")


def _asks_for(path: Path) -> list[str]:
    """The libraries that this program or library of Linux needs to start."""
    said = subprocess.run(["objdump", "-p", path], check=True, capture_output=True, text=True, errors="replace").stdout
    return re.findall(r"^\s+NEEDED\s+(\S+)$", said, re.M)


def _is_program(path: Path) -> bool:
    if path.is_symlink() or not path.is_file():
        return False
    with open(path, "rb") as handle:
        return handle.read(4) == b"\x7fELF"


def from_the_system(folder: Path) -> list[str]:
    """The libraries of SYSTEM that something in here needs. An optional part may ask for more than that, and is left out where it is lacking."""
    programs = [path for path in folder.rglob("*") if _is_program(path)]
    asked = {name for path in programs for name in _asks_for(path)} - {path.name for path in programs}
    print("from the system:", *sorted(asked & SYSTEM.keys()), "| only if they are there:", *sorted(name for name in asked - SYSTEM.keys() if not re.match(r"(lib(c|m|dl|rt|pthread|util|resolv|anl)|ld-linux.*)\.so", name)), flush=True)
    return sorted(asked & SYSTEM.keys())


def slim(internal: Path) -> None:
    """On Linux the window is Qt's web view, and with it comes all of Qt: 3D, films, a keyboard for the screen and more, twice the size of
    everything else. One page in one window needs none of that. What goes is the folder for programs written in Qt's own language, and then
    every library of Qt that nothing asks for any more. --check-window and scripts/rehearse_update.py show whether the window still opens."""
    qt, before = internal / "PySide6" / "Qt", _weight(internal)
    shutil.rmtree(qt / "qml", ignore_errors=True)
    for path in [path for path in internal.rglob("*.so*") if path.name in DRIVERS_NEED]:
        path.unlink()
    libraries = {path.name: path for path in (qt / "lib").iterdir()}
    todo, needed = [path for path in internal.rglob("*") if path.parent != qt / "lib" and _is_program(path)], set()
    while todo:
        for name in _asks_for(todo.pop()):
            if name in libraries and name not in needed:
                needed.add(name)
                todo.append(libraries[name])
    for name in libraries.keys() - needed:
        libraries[name].unlink()
    for path in list(internal.rglob("*")):
        if path.is_symlink() and not path.exists():     # PyInstaller links to them from another folder
            path.unlink()
    print(f"{len(needed)} of the {len(libraries)} libraries of Qt, {before / 1e6:.0f} MB are {_weight(internal) / 1e6:.0f} MB now", flush=True)


def _weight(folder: Path) -> int:
    return sum(path.lstat().st_size for path in folder.rglob("*") if path.is_symlink() or path.is_file())


def finish_app(app: Path) -> None:
    """What macOS shows about it. Changing the bundle breaks its signature, so it is signed again (for no one in particular, as PyInstaller does it)."""
    for key, value in {"CFBundleShortVersionString": GAME.version, "CFBundleVersion": GAME.version, "LSApplicationCategoryType": "public.app-category.games", "NSHumanReadableCopyright": "Copyright (C) 2026 gamernova.net (Crypto90)"}.items():
        subprocess.run(["plutil", "-replace", key, "-string", value, app / "Contents" / "Info.plist"], check=True)
    run("codesign", "--force", "--deep", "--sign", "-", app)
    run("codesign", "--verify", "--deep", app)


# ── The packages ─────────────────────────────────────────────────────────────


def offered(kind: str) -> Path:
    """The name of a package. Those the updater asks for are named in tiknova/program.py."""
    if kind == "setup":
        return OUT / f"{GAME.name}-Windows-Setup.exe"
    from tiknova import updater                          # imports the data folder: main() has chosen one of its own
    names = dict(GAME.downloads)
    if kind == "dmg":
        return OUT / (Path(names[updater._platform()]).stem + ".dmg")
    return OUT / names[{"zip": updater._platform(), "tar.gz": "linux"}.get(kind) or "linux-" + kind]


def readable(folder: Path) -> list[Path]:
    """The licence and what others have made, for whoever looks for them beside the game."""
    made = []
    for name, source in (("LICENSE.txt", "LICENSE"), ("NOTICE.txt", "NOTICE.md")):
        shutil.copyfile(ROOT / source, folder / name)
        made.append(folder / name)
    return made


def pack_zip(target: Path, work: Path) -> None:
    if MAC:
        run("ditto", "-c", "-k", "--keepParent", DIST / f"{GAME.name}.app", target)      # keeps the links and permissions an app needs
        return
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as bundle:
        for path in (DIST / f"{GAME.windows}.exe", *readable(work)):
            bundle.write(path, path.name)


def pack_setup(target: Path, work: Path) -> None:
    compiler = shutil.which("ISCC") or next((path for path in (Path(os.environ.get(name, "C:\\")) / "Inno Setup 6" / "ISCC.exe" for name in ("ProgramFiles(x86)", "ProgramFiles")) if path.is_file()), None)
    if not compiler:
        raise SystemExit("Inno Setup 6 is not installed: https://jrsoftware.org/isdl.php")
    shutil.copyfile(DIST / f"{GAME.windows}.exe", work / f"{GAME.windows}.exe")
    readable(work)
    run(compiler, "/Qp", f"/DVersion={GAME.version}", f"/DFolder={work}", f"/DIcon={DESKTOP / (GAME.name + '.ico')}", f"/DOutput={target.parent}", DESKTOP / f"{GAME.name}.iss")


def pack_dmg(target: Path, work: Path) -> None:
    """A window with the app and the folder it is to be moved into."""
    run("ditto", DIST / f"{GAME.name}.app", work / f"{GAME.name}.app")
    os.symlink("/Applications", work / "Applications")
    for pause in (5, 15, 30, 0):      # GitHub's Macs refuse it now and then, while something else still looks into the new folder
        try:
            run("hdiutil", "create", "-volname", GAME.name, "-srcfolder", work, "-fs", "HFS+", "-format", "UDZO", "-imagekey", "zlib-level=9", "-ov", target)
            return
        except subprocess.CalledProcessError as problem:
            print(f"hdiutil gave up ({problem.returncode}), its reason is above. " + (f"Again in {pause} s." if pause else "That was the last time."), flush=True)
            time.sleep(pause)
    raise SystemExit("The disk image could not be made.")


def _nobodys(entry: tarfile.TarInfo) -> tarfile.TarInfo:
    entry.uid = entry.gid = 0
    entry.uname = entry.gname = "root"
    return entry


def pack_tar(target: Path, _work: Path) -> None:
    with tarfile.open(target, "w:gz") as bundle:
        bundle.add(DIST / GAME.name, GAME.name, filter=_nobodys)


def around(root: Path, place: str, kind: str) -> None:
    """The game as a system wants to have it: the program in ``place``, a command, an entry in the menu and an icon."""
    game, shared = root / place.lstrip("/"), root / "usr" / "share"
    shutil.copytree(DIST / GAME.name, game, symlinks=True)
    if kind:
        (game / "package").write_text(kind + "\n", encoding="ascii")      # tiknova/install.py reads it
    for folder in (root / "usr" / "bin", shared / "applications", shared / "icons" / "hicolor" / "512x512" / "apps", shared / "doc" / LINUX):
        folder.mkdir(parents=True)
    os.symlink(os.path.relpath(game / GAME.name, root / "usr" / "bin"), root / "usr" / "bin" / LINUX)
    shutil.copyfile(DESKTOP / f"{LINUX}.desktop", shared / "applications" / f"{LINUX}.desktop")
    shutil.copyfile(ROOT.joinpath(*GAME.icon), shared / "icons" / "hicolor" / "512x512" / "apps" / f"{LINUX}.png")
    shutil.copyfile(ROOT / "LICENSE", shared / "doc" / LINUX / "copyright")
    shutil.copyfile(ROOT / "NOTICE.md", shared / "doc" / LINUX / "NOTICE.md")


def pack_appimage(target: Path, work: Path) -> None:
    folder = work / "AppDir"
    around(folder, f"usr/lib/{LINUX}", "")
    os.symlink(f"usr/lib/{LINUX}/{GAME.name}", folder / "AppRun")
    os.symlink(f"usr/share/applications/{LINUX}.desktop", folder / f"{LINUX}.desktop")
    os.symlink(f"usr/share/icons/hicolor/512x512/apps/{LINUX}.png", folder / f"{LINUX}.png")
    os.symlink(f"{LINUX}.png", folder / ".DirIcon")
    run("mksquashfs", folder, work / "files", "-root-owned", "-noappend", "-comp", "zstd", "-Xcompression-level", "19", "-no-progress", "-quiet")
    with open(target, "wb") as whole:
        whole.write(runtime())
        with open(work / "files", "rb") as part:
            shutil.copyfileobj(part, whole)
    target.chmod(0o755)


def runtime() -> bytes:
    address, checksum = RUNTIME
    with urllib.request.urlopen(address, timeout=120) as answer:
        data = answer.read()
    if hashlib.sha256(data).hexdigest() != checksum:
        raise SystemExit("The program for the AppImage is not the file it should be.")
    return data


def control(size: int, glibc: tuple[int, int], needs: list[str]) -> str:
    """The facts about the .deb. ``size`` is in kilobytes, ``needs`` what from_the_system() says."""
    return (f"Package: {LINUX}\nVersion: {VERSION}\nArchitecture: amd64\nMaintainer: gamernova.net <noreply@gamernova.net>\nInstalled-Size: {size}\n"
            f"Depends: libc6 (>= {glibc[0]}.{glibc[1]}), {', '.join(SYSTEM[name] for name in needs)}\nRecommends: pkexec | policykit-1\nSection: games\nPriority: optional\nHomepage: {SITE}\nDescription: {ABOUT}\n"
            " Living room, garden and Station Shine are free. It can be played with a\n controller, and it updates itself.\n")


def pack_deb(target: Path, work: Path) -> None:
    root = work / "root"
    around(root, PLACE, "deb")
    (root / "DEBIAN").mkdir()
    size = sum(path.lstat().st_size for path in root.rglob("*")) // 1024
    (root / "DEBIAN" / "control").write_text(control(size, needed_glibc(DIST / GAME.name), from_the_system(DIST / GAME.name)), encoding="utf-8")
    plain(root)
    run("dpkg-deb", "--root-owner-group", *(("-Zxz", "-z6") if VERSION == GAME.version else ("-Zgzip", "-z1")), "--build", root, target)      # the older one is only for a try


def spec(root: Path, glibc: tuple[int, int], needs: list[str]) -> str:
    """What rpmbuild is told. The files are ready already, and nothing in them may be changed: that would break the program."""
    packing = f"w6T{os.cpu_count() or 1}.xzdio" if VERSION == GAME.version else "w1.gzdio"
    requires = "".join(f"Requires: {name}\n" for name in (f"glibc >= {glibc[0]}.{glibc[1]}", *(f"{name}()(64bit)" for name in needs)))
    return (f"%global __os_install_post %{{nil}}\n%global debug_package %{{nil}}\n%global _build_id_links none\n%global _binary_payload {packing}\n"
            f"Name: {LINUX}\nVersion: {VERSION}\nRelease: 1\nSummary: {ABOUT}\nLicense: PolyForm-Noncommercial-1.0.0\nURL: {SITE}\nVendor: gamernova.net\nAutoReqProv: no\n{requires}Recommends: polkit\n"
            "%description\nLiving room, garden and Station Shine are free. It can be played with a\ncontroller, and it updates itself.\n"
            f"%install\nmkdir -p %{{buildroot}}\ncp -a {root}/. %{{buildroot}}/\n"
            f"%files\n%defattr(-,root,root,-)\n{PLACE}\n/usr/bin/{LINUX}\n/usr/share/applications/{LINUX}.desktop\n/usr/share/icons/hicolor/512x512/apps/{LINUX}.png\n%doc /usr/share/doc/{LINUX}\n")


def pack_rpm(target: Path, work: Path) -> None:
    root = work / "root"
    around(root, PLACE, "rpm")
    plain(root)
    (work / "game.spec").write_text(spec(root, needed_glibc(DIST / GAME.name), from_the_system(DIST / GAME.name)), encoding="utf-8")
    run("rpmbuild", "-bb", "--target", "x86_64", "--define", f"_topdir {work / 'rpm'}", "--define", f"_tmppath {work}", work / "game.spec", stdout=subprocess.DEVNULL)
    shutil.move(next((work / "rpm" / "RPMS").rglob("*.rpm")), target)


def plain(root: Path) -> None:
    """Rights as they are usual in a package: everybody may read, nobody else may write."""
    for path in root.rglob("*"):
        if not path.is_symlink():
            path.chmod(0o755 if path.is_dir() or path.stat().st_mode & 0o100 else 0o644)


def needed_glibc(folder: Path) -> tuple[int, int]:
    """The oldest C library this build runs with. Whoever has an older one gets no window but an error, so it stands in the packages."""
    most, where = (0, 0), None
    for path in folder.rglob("*"):
        if path.is_symlink() or not path.is_file():
            continue
        with open(path, "rb") as handle:
            if handle.read(4) != b"\x7fELF":
                continue
            data = handle.read()
        for found in re.finditer(rb"\0GLIBC_(\d+)\.(\d+)(?:\.\d+)?(?=\0)", data):
            if (version := (int(found[1]), int(found[2]))) > most:
                most, where = version, path
    print(f"needs glibc {most[0]}.{most[1]} or newer ({where and where.name})", flush=True)
    return most


PACK = {"zip": pack_zip, "setup": pack_setup, "dmg": pack_dmg, "tar.gz": pack_tar, "appimage": pack_appimage, "deb": pack_deb, "rpm": pack_rpm}


def checksum(path: Path) -> None:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    with open(f"{path}.sha256", "w", encoding="ascii", newline="\n") as handle:
        handle.write(f"{digest.hexdigest()}  {path.name}\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--only", default=",".join(KINDS), help="which packages, with commas between them")
    parser.add_argument("--packed", action="store_true", help="the game is built already")
    parser.add_argument("--any-glibc", action="store_true", help=argparse.SUPPRESS)      # for a try on a newer Linux
    parser.add_argument("--older", action="store_true", help="for scripts/rehearse_update.py: the same .deb and .rpm once more, as if they were an older version, into dist/vacuumadventure/older")
    args = parser.parse_args()
    if args.older:                                      # a package manager replaces a package only by a newer one
        global OUT, VERSION
        OUT, VERSION, args.packed, args.only = DIST / "older", "0.0.1", True, "deb,rpm"
    kinds = [kind for kind in args.only.split(",") if kind]
    if strange := set(kinds) - set(KINDS):
        raise SystemExit(f"Not made on this system: {', '.join(sorted(strange))}. Here there are {', '.join(KINDS)}.")
    if not args.packed:
        build()
    folder = DIST / (f"{GAME.name}.app" if MAC else "" if WINDOWS else GAME.name)
    nothing_sold(folder)
    if not MAC and not WINDOWS and needed_glibc(folder) > OLDEST_GLIBC and not args.any_glibc:
        raise SystemExit(f"This build does not run where glibc is {OLDEST_GLIBC[0]}.{OLDEST_GLIBC[1]}. Make it on an older system.")
    OUT.mkdir(parents=True, exist_ok=True)
    for kind in kinds:
        target = offered(kind)
        target.unlink(missing_ok=True)
        with tempfile.TemporaryDirectory(prefix="vacuumadventure-pack-") as work:
            PACK[kind](target, Path(work))
        checksum(target)
        print(f"made {target.relative_to(ROOT)}, {target.stat().st_size / 1e6:.0f} MB", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as aside:      # tiknova wants a data folder as soon as it is loaded: never the player's
        os.environ["VACUUMADVENTURE_DATA_DIR"] = os.environ["TIKNOVA_DATA_DIR"] = aside
        main()
