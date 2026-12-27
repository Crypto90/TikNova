"""Makes the programs in which the games open on Windows (VacuumAdventure.exe, StationShine.exe, Lamplighter.exe) and the one that shows the
preview of the Live page (TikNovaPreview.exe), and puts them into the folder libs/games, from where the build takes them along.
tiknova/gamewindow.py and tiknova/previewwindow.py say what they are for. Run it once before a build, or to have them when TikNova runs
from its source; it does nothing on other systems:

    python scripts/build_game_windows.py
    python scripts/build_game_windows.py vacuumadventure      only what VacuumAdventure as a game of its own needs

Nothing has to be installed for it: the compiler belongs to Windows, and the part of the browser engine comes with pywebview.
"""
import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from tiknova import program  # noqa: E402

program.choose(sys.argv[1] if len(sys.argv) > 1 and __name__ == "__main__" else "tiknova")

from tiknova import gamewindow, previewwindow  # noqa: E402
from tiknova.core import VERSION  # noqa: E402

SOURCE = os.path.join(ROOT, "windows")
TARGET = os.path.join(ROOT, "libs", gamewindow.FOLDER)


def command(compiler: str, name: str, names_file: str, folder: str) -> list[str]:
    icon = os.path.join(SOURCE, gamewindow.program(name) + ".ico")
    if not os.path.isfile(icon):
        icon = os.path.join(ROOT, "static", "icon.ico")
    return [compiler, "/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/warnaserror+", "/codepage:65001", "/win32icon:" + icon, "/reference:System.Drawing.dll",
            "/reference:" + os.path.join(folder, gamewindow.BROWSER[0]), "/out:" + os.path.join(folder, gamewindow.program(name) + ".exe"), names_file, os.path.join(SOURCE, "PreviewWindow.cs" if name == previewwindow.NAME else "GameWindow.cs")]


def names(name: str) -> str:
    """What the source leaves open."""
    return f'static class Game {{ public const string Name = "{name}", Program = "{gamewindow.program(name)}", Version = "{VERSION}.0"; }}\n'


def _all() -> list[str]:
    if program.THIS is program.VACUUMADVENTURE:
        return [program.THIS.name]                      # both of its games play in one window, and it has no Live page
    from tiknova import play
    return [*play.PLAYABLE.values(), previewwindow.NAME]


ALL = _all()


def main() -> None:
    if sys.platform != "win32":
        print("Only on Windows the games and the preview have programs of their own.")
        return
    compiler = os.path.join(os.environ["SystemRoot"], "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe")
    engine = os.path.join(importlib.util.find_spec("webview").submodule_search_locations[0], "lib")
    os.makedirs(TARGET, exist_ok=True)
    shutil.copyfile(os.path.join(engine, gamewindow.BROWSER[0]), os.path.join(TARGET, gamewindow.BROWSER[0]))
    shutil.copyfile(os.path.join(engine, "runtimes", "win-x64", "native", gamewindow.BROWSER[1]), os.path.join(TARGET, gamewindow.BROWSER[1]))
    with tempfile.TemporaryDirectory() as folder:
        for name in ALL:
            names_file = os.path.join(folder, "Game.cs")
            with open(names_file, "w", encoding="utf-8") as handle:
                handle.write(names(name))
            subprocess.run(command(compiler, name, names_file, TARGET), check=True)
            print("made", os.path.join("libs", gamewindow.FOLDER, gamewindow.program(name) + ".exe"))


if __name__ == "__main__":
    main()
