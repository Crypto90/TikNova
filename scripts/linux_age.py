"""The oldest Linux a finished build runs on, measured in the build itself, and what would keep it from running on a new one.

    python scripts/linux_age.py dist/TikNova

A Linux program does not start on a system whose C library is older than the one it was built with. TikNova 2.4.1 was built on the newest
Ubuntu (glibc 2.43), because the build asked for "ubuntu-latest": too new for Ubuntu 24.04, Mint and Debian. So the build names an old
Ubuntu, and this script stops a release that needs more than that one has.

Two libraries must not come with the build: PyInstaller packs the C++ library of the old Ubuntu, and the graphics driver of a newer system
cannot be loaded with it ("Could not initialize GLX", no window, seen on a Fedora 43 on 26 Dec 2026). Every system from OLDEST on has them.
"""
import re
import sys
from pathlib import Path

OLDEST = (2, 35)                                     # Ubuntu 22.04, Mint 21, Debian 12, Fedora 36
OF_THE_SYSTEM = ("libstdc++.so.6", "libgcc_s.so.1")


def needed_glibc(folder: Path) -> tuple[tuple[int, int], str]:
    """The C library this build needs, and the file that asks for it."""
    most, where = (0, 0), ""
    for path in sorted(folder.rglob("*")):
        if path.is_symlink() or not path.is_file():
            continue
        with open(path, "rb") as handle:
            if handle.read(4) != b"\x7fELF":
                continue
            data = handle.read()
        for found in re.finditer(rb"\0GLIBC_(\d+)\.(\d+)(?:\.\d+)?(?=\0)", data):
            if (version := (int(found[1]), int(found[2]))) > most:
                most, where = version, str(path.relative_to(folder))
    return most, where


if __name__ == "__main__":
    needed, by = needed_glibc(Path(sys.argv[1]))
    print(f"needs glibc {needed[0]}.{needed[1]} or newer ({by})")
    if not (0, 0) < needed <= OLDEST:
        sys.exit(f"This build is meant to run from glibc {OLDEST[0]}.{OLDEST[1]} on: build it on an older Linux.")
    if packed := [name for name in OF_THE_SYSTEM if (Path(sys.argv[1]) / "_internal" / name).exists()]:
        sys.exit(f"These have to be those of the system, take them out of the build: {', '.join(packed)}")
