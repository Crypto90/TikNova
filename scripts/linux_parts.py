"""What a finished Linux build holds of others: takes out what it does not need, and stops when something is left that must not be given away with it.

    python -m PyInstaller $(python scripts/linux_parts.py --leave-out) ...      # what PyInstaller is told to leave out
    python scripts/linux_parts.py dist/TikNova                                  # and afterwards, on Linux, what it built

On Linux the window is Qt's web view, and with it PyInstaller packs all of Qt: 3D, charts, films, a keyboard for the screen and more, twice the
size of everything else. One page in one window needs none of that. Size is not the main reason, though. Most of Qt may go along under the
LGPL, but some of its parts are only there under the GPL (or for money), and so is GNU readline, which Python takes for typing in a terminal.
The GPL would want the whole program under the GPL as well, and it is not. All three were in the downloads up to TikNova 2.5.2 and
VacuumAdventure 1.0.3 (found on 28 Dec 2026).

The same file lies in both projects. --check-window and scripts/rehearse_update.py show whether the window still opens.
"""
import re
import shutil
import subprocess
import sys
from pathlib import Path

# PyInstaller packs these two, and then the driver of a newer Linux gets the older ones of the build and cannot be loaded: "Could not initialize GLX",
# no window (tried on a Fedora 43, 26 Dec 2026). Every Linux the build is meant for has them as new as the build.
DRIVERS_NEED = ("libstdc++.so.6", "libgcc_s.so.1")
# Folders and files of Qt that only bring parts along: programs in Qt's own language, tools for whoever writes them, a keyboard on the screen.
NEEDLESS = ("qml", "plugins/qmltooling", "plugins/qmllint", "plugins/qmlls", "plugins/virtualkeyboard", "plugins/assetimporters", "plugins/vectorimageformats", "plugins/wayland-graphics-integration-server",
            "plugins/platforminputcontexts/libqtvirtualkeyboardplugin.so")
# Modules of PySide6 for parts under the GPL. PyInstaller leaves them out when it is told so: --exclude-module, see excluded().
GPL_MODULES = ("QtCanvasPainter", "QtCharts", "QtDataVisualization", "QtDesigner", "QtGraphs", "QtGraphsWidgets", "QtHttpServer", "QtNetworkAuth", "QtQuick3D")
# What must not be in a build, by the beginning of the file's name, so that new ones of the same family are found as well. First the parts of Qt
# that are offered under the GPL or for money only (https://doc.qt.io/qt-6/licensing.html, and the pages of Charts and Data Visualization, which that
# list leaves out), then what Python's own modules would bring (readline, dbm), then what has been seen in other builds on Ubuntu.
GPL = re.compile(r"libQt6(?:CanvasPainter|Charts|Coap|DataVisualization|Designer|Graphs|Grpc|HttpServer|HunspellInputMethod|InsightTracker|Lottie|Mqtt|NetworkAuth|QmlCompiler|Quick3D|QuickTimeline|VirtualKeyboard|VncServer"
                 r"|WaylandCompositor|WaylandEglCompositor)\w*\.so"
                 r"|lib\w*(?:virtualkeyboard|tvkb|quick3d|chartsqml|graphsplugin|quicktimeline|datavisualization|waylandcompositor|lottie|assimp)\w*\.so"
                 rf"|(?:{'|'.join(GPL_MODULES)})\.abi3\.so"
                 r"|(?:readline|_gdbm|_dbm)\.cpython|lib(?:readline|history|gdbm|gdbm_compat|jbig|mysqlclient|bluetooth|gpm|postproc|x264|x265)(?:-[0-9a-f]{6,})?\.so|libdb-[\d.]+\.so", re.IGNORECASE)


def excluded() -> list[str]:
    """What PyInstaller is told to leave out."""
    return ["readline", "_gdbm", "_dbm", *(f"PySide6.{name}" for name in GPL_MODULES)]


def asks_for(path: Path) -> list[str]:
    """The libraries that this program or library of Linux needs to start."""
    said = subprocess.run(["objdump", "-p", path], check=True, capture_output=True, text=True, errors="replace").stdout
    return re.findall(r"^\s+NEEDED\s+(\S+)$", said, re.M)


def is_program(path: Path) -> bool:
    if path.is_symlink() or not path.is_file():
        return False
    with open(path, "rb") as handle:
        return handle.read(4) == b"\x7fELF"


def weight(folder: Path) -> int:
    return sum(path.lstat().st_size for path in folder.rglob("*") if path.is_symlink() or path.is_file())


def slim(internal: Path) -> None:
    """Takes out what is NEEDLESS, and then every library of Qt that nothing asks for any more."""
    qt, before = internal / "PySide6" / "Qt", weight(internal)
    for name in NEEDLESS:
        path = qt / name
        shutil.rmtree(path) if path.is_dir() else path.unlink(missing_ok=True)
    for path in [path for path in internal.rglob("*.so*") if path.name in DRIVERS_NEED]:
        path.unlink()
    libraries = {path.name: path for path in (qt / "lib").glob("*")}         # none on a computer whose own Qt or GTK is used, see requirements.in
    todo, needed = [path for path in internal.rglob("*") if path.parent != qt / "lib" and is_program(path)], set()
    while todo:
        for name in asks_for(todo.pop()):
            if name in libraries and name not in needed:
                needed.add(name)
                todo.append(libraries[name])
    for name in libraries.keys() - needed:
        libraries[name].unlink()
    for path in list(internal.rglob("*")):
        if path.is_symlink() and not path.exists():     # PyInstaller links to them from another folder
            path.unlink()
    print(f"{len(needed)} of the {len(libraries)} libraries of Qt, {before / 1e6:.0f} MB are {weight(internal) / 1e6:.0f} MB now", flush=True)


def not_ours_to_give(folder: Path) -> list[str]:
    """What is under the GPL and lies in this build all the same."""
    return sorted(str(path.relative_to(folder)) for path in folder.rglob("*") if GPL.match(path.name))


def main(folder: Path) -> None:
    slim(folder / "_internal")
    if found := not_ours_to_give(folder):
        sys.exit("These are under the GPL and must not go along: " + ", ".join(found))


if __name__ == "__main__":
    if sys.argv[1] == "--leave-out":
        print(*(f"--exclude-module {name}" for name in excluded()))
    else:
        main(Path(sys.argv[1]))
