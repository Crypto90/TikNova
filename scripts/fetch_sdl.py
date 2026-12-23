"""Fetches SDL, the library TikNova speaks to game controllers with (tiknova/gamepad.py), and puts it into the folder libs, from
where the builds take it along. Run it once before a build, or when you want the exact version while working on it:

    python scripts/fetch_sdl.py            # for the system it runs on
    python scripts/fetch_sdl.py --again    # even if it is there already

The files are the official ones of the SDL project, named here with their checksums; nothing else is accepted. For Windows and
macOS (one file for both kinds of Mac) they are ready to use. For Linux there is only the source, so it is built here, with the
parts for controllers and nothing else: that takes a minute and needs cmake, a C compiler and the package libudev-dev.

A new version: change VERSION in tiknova/gamepad.py and the checksums below (GitHub shows them beside every file of a release:
gh api repos/libsdl-org/SDL/releases/tags/release-<version>), then run it with --again and run the tests.
"""
import hashlib
import io
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from tiknova.gamepad import VERSION  # noqa: E402

FILES = {                          # system -> the file, its checksum, what the library is called here
    "win32": (f"SDL3-{VERSION}-win32-x64.zip", "274a51d063f1e66dc4a529af80e52e5f9de382be3f045b84f0560d76b277f417", "SDL3.dll"),
    "darwin": (f"SDL3-{VERSION}.dmg", "9f5e89a9280b25ed82fc74f647d56fc75e5aac10da3e79851db43c9725365231", "libSDL3.dylib"),
    "linux": (f"SDL3-{VERSION}.tar.gz", "60311d7eb782ba4db8dcf29c01c25e04071973a464a31dd96016dcdbe3ec9427", "libSDL3.so.0"),
}
# Only what controllers need: no window, no picture, no sound.
PARTS = ["-DCMAKE_BUILD_TYPE=Release", "-DSDL_SHARED=ON", "-DSDL_STATIC=OFF", "-DSDL_TEST_LIBRARY=OFF", "-DSDL_TESTS=OFF", "-DSDL_EXAMPLES=OFF", "-DSDL_INSTALL=OFF", "-DSDL_UNIX_CONSOLE_BUILD=ON",
         "-DSDL_AUDIO=OFF", "-DSDL_VIDEO=OFF", "-DSDL_GPU=OFF", "-DSDL_RENDER=OFF", "-DSDL_CAMERA=OFF", "-DSDL_DIALOG=OFF", "-DSDL_TRAY=OFF", "-DSDL_JOYSTICK=ON", "-DSDL_HAPTIC=ON", "-DSDL_HIDAPI=ON", "-DSDL_SENSOR=ON", "-DSDL_POWER=ON"]


def fetched(name: str, checksum: str) -> bytes:
    with urllib.request.urlopen(f"https://github.com/libsdl-org/SDL/releases/download/release-{VERSION}/{name}", timeout=120) as answer:
        data = answer.read()
    if hashlib.sha256(data).hexdigest() != checksum:
        raise SystemExit(f"{name} is not the file it should be. Nothing was changed.")
    return data


def from_zip(data: bytes, folder: str) -> str:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        return archive.extract("SDL3.dll", folder)


def from_image(data: bytes, folder: str) -> str:
    image, place = os.path.join(folder, "sdl.dmg"), os.path.join(folder, "image")
    with open(image, "wb") as handle:
        handle.write(data)
    os.mkdir(place)
    subprocess.run(["/usr/bin/hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", place, image], check=True, stdout=subprocess.DEVNULL)
    try:
        library = shutil.copyfile(os.path.join(place, "SDL3.xcframework", "macos-arm64_x86_64", "SDL3.framework", "Versions", "A", "SDL3"), os.path.join(folder, "SDL3"))
        subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", library], check=True, stderr=subprocess.DEVNULL)      # its signature spoke of the folder around it, too
        return library
    finally:
        subprocess.run(["/usr/bin/hdiutil", "detach", place], check=False, stdout=subprocess.DEVNULL)


def from_source(data: bytes, folder: str) -> str:
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        archive.extractall(folder, filter="data")
    source, made = os.path.join(folder, f"SDL3-{VERSION}"), os.path.join(folder, "made")
    subprocess.run(["cmake", "-S", source, "-B", made, *PARTS], check=True)
    subprocess.run(["cmake", "--build", made, "--config", "Release", "--parallel", str(os.cpu_count() or 2)], check=True)
    names = [name for name in os.listdir(made) if name.startswith("libSDL3.") and not os.path.islink(os.path.join(made, name)) and (".so" in name or name.endswith(".dylib"))]
    if len(names) != 1:
        raise SystemExit(f"The library was not found where it should have been built: {names}")
    library = os.path.join(made, names[0])
    if shutil.which("strip") and sys.platform.startswith("linux"):
        subprocess.run(["strip", "--strip-unneeded", library], check=True)
    return library


def main(again: bool = False) -> None:
    system = "linux" if sys.platform.startswith("linux") else sys.platform
    if system not in FILES:
        raise SystemExit(f"There is no SDL for this system here: {sys.platform}")
    name, checksum, called = FILES[system]
    target, note = os.path.join(ROOT, "libs", called), os.path.join(ROOT, "libs", ".version")
    if not again and os.path.isfile(target) and os.path.isfile(note) and open(note, encoding="utf-8").read().strip() == VERSION:
        print(f"SDL {VERSION} is there already.")
        return
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="tiknova-sdl-") as folder:
        library = {"win32": from_zip, "darwin": from_image, "linux": from_source}[system](fetched(name, checksum), folder)
        shutil.copyfile(library, target + ".new")
        os.replace(target + ".new", target)
    with open(note, "w", encoding="utf-8") as handle:
        handle.write(VERSION + "\n")
    print(f"SDL {VERSION} is in libs/{called} ({os.path.getsize(target) / 1e6:.1f} MB).")


if __name__ == "__main__":
    main("--again" in sys.argv[1:])
