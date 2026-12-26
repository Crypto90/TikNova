"""How a packed copy got onto this computer, and the folder it lies in on Linux: what belongs to the program, and what the streamer
put next to it.

Imports nothing of the app, because the launcher needs it before the data folder is known: that folder may be one of the
things that have to be moved first.
"""
import os
import sys

from .program import THIS

PROGRAM = (THIS.name, "_internal")                  # all that a download brings
KIND = "package"                                    # a file next to the program in the packages .deb and .rpm (scripts/build_desktop.py): it says which of them this is
UNINSTALL = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\%s_is1"      # where Windows reads what is installed, for this account only (desktop/VacuumAdventure.iss)


def package(program: str) -> str:
    """Which of the Linux packages this copy came in: "appimage", "deb", "rpm", or "" for a folder of its own."""
    mounted, whole = os.environ.get("APPDIR") or "", os.environ.get("APPIMAGE") or ""
    if mounted and os.path.isfile(whole) and program.startswith(os.path.realpath(mounted) + os.sep):      # another program that came as an AppImage may have started this one
        return "appimage"
    try:
        with open(os.path.join(os.path.dirname(program), KIND), encoding="ascii") as handle:
            said = handle.read().strip()
    except (OSError, ValueError):
        return ""
    return said if said in ("deb", "rpm") else ""


def say_version(version: str) -> None:
    """The list of installed programs in Windows' settings shows the version the installer brought. After an update it is another one."""
    if sys.platform != "win32" or not os.path.isfile(os.path.join(os.path.dirname(sys.executable), "unins000.exe")):
        return
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINSTALL % THIS.name, 0, winreg.KEY_READ | winreg.KEY_WRITE) as entry:
            if winreg.QueryValueEx(entry, "DisplayVersion")[0] != version:
                winreg.SetValueEx(entry, "DisplayVersion", 0, winreg.REG_SZ, version)
                winreg.SetValueEx(entry, "DisplayName", 0, winreg.REG_SZ, THIS.name)
    except OSError:                                 # it was installed by hand into a folder where another installer has been
        pass


def take_along(old: str, new: str, stay: tuple = PROGRAM) -> list[str]:
    """Move what the streamer keeps in the folder ``old`` (recordings, notes, a data folder of their own) into the folder ``new``
    that takes its place. Two folders of one name are put together. Returns what could not be moved; nothing is ever overwritten."""
    left = []
    try:
        names = sorted(os.listdir(old))
    except OSError:
        return [old]
    for name in names:
        if name in stay:
            continue
        source, target = os.path.join(old, name), os.path.join(new, name)
        if not os.path.lexists(target):
            try:
                os.rename(source, target)
            except OSError:
                left.append(source)
        elif os.path.isdir(source) and os.path.isdir(target) and not os.path.islink(source) and not os.path.islink(target):
            left += take_along(source, target, ())
        else:
            left.append(source)
    return left
