"""Which program this is. Two are made from this source: TikNova, and VacuumAdventure as a game of its own.

Both can be installed and run on one computer at the same time, so whatever they must not share stands here and nowhere else: the
name, the folder with the player's data, the ports, the lock that keeps a second copy from starting, the version. TikNova is what
runs unless somebody says otherwise. ``vacuumadventure.py`` says otherwise, before it loads anything else:

    from tiknova import program
    program.choose("vacuumadventure")
"""
import json
import sys
from typing import NamedTuple


class Program(NamedTuple):
    key: str
    name: str                   # in the title of the window, and the name of the folder with the data
    files: str                  # what the database, the log and the lock in that folder are called
    folder_variable: str        # an environment variable that names another folder
    first_port: int             # it answers on this port, or on the next free one of the forty from here on
    lock: str                   # the name Windows knows a running copy by
    before: str = ""            # an older name of its folder, whose data it takes along
    version: str = ""           # empty: the one in core.py, which is TikNova's
    windows: str = ""           # what the program is called on Windows, without .exe; empty: like its name
    repository: str = ""        # its releases on GitHub are its updates (updater.py)
    downloads: tuple = ()       # which of their files is for which computer: (what updater.py calls it, the name of the file)
    icon: tuple = ("static", "icon.png")


TIKNOVA = Program("tiknova", "TikNova", "tiknova", "TIKNOVA_DATA_DIR", 5000, "TikNova_SingleInstance_Mutex_v5", before="LiveNova", repository="Crypto90/TikNova", downloads=(
    ("win32", "TikNova-Windows.zip"), ("darwin", "TikNova-macOS.zip"), ("darwin-intel", "TikNova-macOS-Intel.zip"), ("linux", "TikNova-Linux.tar.gz")))
# On Windows VacuumAdventure.exe is the program the window of the game belongs to, here as in TikNova (gamewindow.py). So the one that starts it has another name.
VACUUMADVENTURE = Program("vacuumadventure", "VacuumAdventure", "vacuumadventure", "VACUUMADVENTURE_DATA_DIR", 5300, "VacuumAdventure_SingleInstance_Mutex", version="1.0.0", windows="VacuumAdventureApp", repository="Crypto90/VacuumAdventure", downloads=(
    ("win32", "VacuumAdventure-Windows.zip"), ("darwin", "VacuumAdventure-macOS.zip"), ("darwin-intel", "VacuumAdventure-macOS-Intel.zip"), ("linux", "VacuumAdventure-Linux.tar.gz"),
    ("linux-appimage", "VacuumAdventure-Linux.AppImage"), ("linux-deb", "VacuumAdventure-Linux.deb"), ("linux-rpm", "VacuumAdventure-Linux.rpm")), icon=("static", "img", "apps", "vacuumadventure.png"))
PORTS = 40
FAMILY = {"tiknova": "https://github.com/Crypto90/TikNova", "controltogether": "https://controltogether.com", "cryptopad": "https://github.com/Crypto90/CryptoPad"}      # what the game points to: the sister apps

THIS = TIKNOVA


def choose(key: str) -> None:
    """Say which program this is. It has to come first: the folder with the data is chosen, and made, when ``paths`` is loaded."""
    global THIS
    wanted = next(one for one in (TIKNOVA, VACUUMADVENTURE) if one.key == key)
    if wanted is not THIS and __package__ + ".paths" in sys.modules:
        raise SystemExit(f"too late to become {wanted.name}: the folder of {THIS.name} is in use already")
    THIS = wanted


def own_words(code: str) -> dict:
    """What only VacuumAdventure as a game of its own says, in this language."""
    from . import paths                   # only now: it asks this file which program it is
    try:
        with open(paths.resource("static", "i18n", "_alone", code + ".json"), encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}                         # English, or a language that is still to come
