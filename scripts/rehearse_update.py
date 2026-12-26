"""Checks a freshly built TikNova and rehearses an update with it.

The release workflow runs this on Windows, macOS and Linux after packing:

    python scripts/rehearse_update.py --version 2.0.0 --archive TikNova-Linux.tar.gz

The build in dist/ first has to load everything it needs by itself (--self-test,
the same check an installed copy makes before it lets a new version take its
place). Then it is started and asked for its version and its pages. Then it is
told that a newer release exists: the archive that was just packed, served from
this machine as version 99.0.0. The app has to download it, check its checksum,
replace itself, start again and remove the copy it moved aside.
A build that cannot do that is not released. Uses only the standard library.

VacuumAdventure as a game of its own is checked the same way, in each package that scripts/build_desktop.py makes:

    python scripts/rehearse_update.py --program vacuumadventure --version 1.0.0 --archive dist/vacuumadventure/packages/VacuumAdventure-macOS.zip
        --from VacuumAdventure-macOS.dmg             the copy that updates itself comes out of this image, moved into a folder as its window says
        --from VacuumAdventure-Windows-Setup.exe     or was put there by this installer, which also has to remove it again without a trace

An AppImage is the download and the installed copy at once. For a .deb and an .rpm --from names the same package with an older version
(scripts/build_desktop.py --older), because the system replaces only that. They are installed into the system for this, so do it only on a
machine that is thrown away, as root (then nobody has to type a password).
"""
import argparse
import contextlib
import functools
import http.client
import http.server
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

APP_PORT, FEED_PORT = 5123, 5124
APP = f"http://127.0.0.1:{APP_PORT}"
NAME, FILES = "TikNova", "tiknova"                  # what it is called, and what its files in the data folder are called; main() changes this for the game
PAGES = ("/", "/overlay/alerts", "/dock/controls", "/license", "/static/css/output.css", "/static/vendor/fontawesome/css/all.min.css")
GAME_PAGES = ("/", "/play/shine", "/play/home?view=tall", "/alone-words.js", "/static/js/alone/menu.js", "/static/css/alone.css", "/static/vendor/three/three.module.js", "/static/img/apps/vacuumadventure.png")


def run(*command) -> None:
    done = subprocess.run(command, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace")
    if done.returncode:
        raise SystemExit(f"FAILED: {command[0]} ended with {done.returncode}\n{done.stdout[-2000:]}{done.stderr[-2000:]}")


def unpacked(archive: str, source: str, work: str) -> tuple[str, str]:
    """The same for the game, which is installed first as somebody would do it who has downloaded it."""
    folder = os.path.join(work, "installed")
    os.makedirs(folder)
    if source.endswith(".exe"):
        run(source, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/DIR=" + folder)
        program = os.path.join(folder, NAME + "App.exe")
        print("ok   the installer put it in place")
        return program, program
    if source.endswith(".dmg"):
        place = os.path.join(work, "image")
        os.makedirs(place)
        run("/usr/bin/hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", place, source)
        try:
            if os.readlink(os.path.join(place, "Applications")) != "/Applications":
                raise SystemExit("FAILED: the image does not show where the app belongs")
            run("/usr/bin/ditto", os.path.join(place, NAME + ".app"), os.path.join(folder, NAME + ".app"))
        finally:
            run("/usr/bin/hdiutil", "detach", place)
    elif sys.platform == "darwin":
        run("/usr/bin/ditto", "-x", "-k", archive, folder)
    elif sys.platform == "win32":
        shutil.unpack_archive(archive, folder)
        program = os.path.join(folder, NAME + "App.exe")
        return program, program
    elif archive.endswith(".AppImage"):
        program = shutil.copy(archive, os.path.join(folder, "My game.AppImage"))      # people call it as they like
        os.chmod(program, 0o755)
        return program, program
    elif archive.endswith((".deb", ".rpm")):
        run(*({"deb": ["apt-get", "install", "-y"], "rpm": ["dnf", "install", "-y"]}[archive[-3:]]), os.path.abspath(source or archive))
        run(FILES, "--self-test")                    # the command that comes with it
        print("ok   the system installed it")
        return "/opt/" + NAME, f"/opt/{NAME}/{NAME}"
    else:
        shutil.unpack_archive(archive, folder)
    if sys.platform == "darwin":
        bundle = os.path.join(folder, NAME + ".app")
        return bundle, os.path.join(bundle, "Contents", "MacOS", NAME)
    return os.path.join(folder, NAME), os.path.join(folder, NAME, NAME)


def in_the_system(kind: str) -> str:
    """The version of the package as the system knows it."""
    ask = ["dpkg-query", "-W", "-f", "${Version}", FILES] if kind == "deb" else ["rpm", "-q", "--qf", "%{VERSION}", FILES]
    return subprocess.run(ask, capture_output=True, text=True).stdout.strip()


def removed(target: str, data_dir: str) -> None:
    """The installer for Windows brings a way to remove the game. What the player has stays."""
    folder = os.path.dirname(target)
    subprocess.run(["taskkill", "/F", "/T", "/IM", os.path.basename(target)], capture_output=True)
    time.sleep(3)
    run(os.path.join(folder, "unins000.exe"), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART")
    wait_for("the removal of the game", lambda: not os.path.exists(folder) or not os.listdir(folder), 60)
    if not os.path.isfile(os.path.join(data_dir, FILES + ".db")):
        raise SystemExit("FAILED: the progress of the player went with the game")
    print("ok   it can be removed, and the progress of the player stays")


def installed() -> tuple[str, str]:
    """(what an update replaces, the program to start) inside dist/."""
    if sys.platform == "win32":
        program = os.path.abspath(os.path.join("dist", "TikNova.exe"))
        return program, program
    if sys.platform == "darwin":
        bundle = os.path.abspath(os.path.join("dist", "TikNova.app"))
        return bundle, os.path.join(bundle, "Contents", "MacOS", "TikNova")
    folder = os.path.abspath(os.path.join("dist", "TikNova"))
    return folder, os.path.join(folder, "TikNova")


def call(path: str, method: str = "GET") -> dict:
    request = urllib.request.Request(APP + path, method=method, data=b"{}" if method == "POST" else None, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:        # the app answers problems with a status and a JSON body
        return json.loads(error.read())


def wait_for(what: str, test, seconds: float):
    """Call ``test`` until it returns something true. The app may be away for a moment, so errors count as "not yet"."""
    deadline = time.time() + seconds
    while time.time() < deadline:
        try:
            result = test()
            if result:
                return result
        except (OSError, ValueError, http.client.HTTPException):       # the last one: it ended in the middle of an answer
            pass
        time.sleep(1)
    raise SystemExit(f"FAILED: {what} did not happen within {int(seconds)} seconds")


def check_parts(program: str, work: str) -> None:
    """Everything the app loads only when it is needed: the TikTok library, the song search, the voices, the window, the keys and
    more. A download that lacks one of them would start, pass every other check and then never connect to TikTok."""
    report = os.path.join(work, "self-test.txt")
    code = subprocess.run([program, "--self-test", report], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=300, check=False).returncode
    with open(report, encoding="utf-8") as handle:
        said = handle.read()
    print("     " + said.strip().replace("\n", "\n     "))
    fine = {"window", "keys"} if sys.platform == "linux" else set()       # the machine that builds for Linux has no screen
    if code or set(re.findall(r"^missing (\w+)", said, re.M)) - fine:
        raise SystemExit(f"FAILED: a part of the app is not inside the build (it ended with {code})")
    print("ok   every part of the app can be loaded")


def check_window(program: str, data_dir: str, environment: dict) -> None:
    """Only the game: start the new copy as the player does. Its own window has to open, the page in it has to take its place as the one that
    plays, and "Quit" in its menu has to end everything."""
    if sys.platform == "linux" and not os.environ.get("DISPLAY"):
        print("     (no screen here, so the window is not tried)")
        return
    call("/api/alone/quit", "POST")
    wait_for("the end of the game", lambda: not answers(), 40)
    own = "ProgramFrame" if sys.platform == "win32" else "Frame"
    game = subprocess.Popen([program, "--data-dir", data_dir], env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    wait_for("the game answering", answers, 60)
    said = wait_for("the game playing in its window", lambda: (now := answers()) and now["plays"] and now, 90)
    if said["window"] != own:
        raise SystemExit(f"FAILED: the game is played in {said['window'] or 'a browser'}, not in its own window")
    time.sleep(3)
    call("/api/alone/quit", "POST")
    try:
        code = game.wait(40)
    except subprocess.TimeoutExpired:
        raise SystemExit("FAILED: the game does not end when it is told to") from None
    if code:
        raise SystemExit(f"FAILED: the game ended with {code}")
    print("ok   it is played in a window of its own, and ends when it is told to")


def answers():
    """What the game says of itself, None while it does not run."""
    try:
        return call("/api/app")
    except (OSError, http.client.HTTPException):
        return None


def check_pages() -> None:
    for page in PAGES:
        with urllib.request.urlopen(APP + page, timeout=10) as response:
            if response.status != 200 or not response.read(1):
                raise SystemExit(f"FAILED: {page} is missing from the build")
    print("ok   pages and files are inside the build")


def show_what_is_running() -> None:
    """For reading a failure afterwards: the copies of the app that run, and who holds its port."""
    if sys.platform == "win32":
        commands = (["tasklist"], ["netstat", "-ano", "-p", "TCP"])
    else:
        commands = (["sh", "-c", f"ps ax -o pid,etime,command | grep -i '[{NAME[0]}]{NAME[1:]}' | cut -c1-220"], ["sh", "-c", f"lsof -nP -iTCP:{APP_PORT} || true"])
    for command in commands:
        result = subprocess.run(command, capture_output=True, text=True)
        lines = [line for line in result.stdout.splitlines() if sys.platform != "win32" or str(APP_PORT) in line or NAME in line]
        print("--- " + " ".join(command[:1] if command[0] != "sh" else command[2].split()[:1]) + " ---")
        print("\n".join(lines[:25]) or "(nothing)")


def stop_app(program: str, data_dir: str) -> None:
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/F", "/T", "/IM", os.path.basename(program)], capture_output=True)
    else:
        subprocess.run(["pkill", "-f", program], capture_output=True)
        subprocess.run(["pkill", "-f", data_dir], capture_output=True)      # an AppImage runs out of a folder of its own, but it was told this one


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--version", required=True, help="the version the build must report, e.g. 2.0.0")
    parser.add_argument("--archive", required=True, help="the packed download; its .sha256 file lies next to it")
    parser.add_argument("--program", choices=("tiknova", "vacuumadventure"), default="tiknova")
    parser.add_argument("--from", dest="source", default="", help="only for the game: the installer, the disk image or the older package the first copy comes from")
    args = parser.parse_args()
    global NAME, FILES, PAGES
    game = args.program != "tiknova"
    if game:
        NAME, FILES, PAGES = "VacuumAdventure", "vacuumadventure", GAME_PAGES
    sys.stdout.reconfigure(line_buffering=True)    # every line shows up in the build log as it happens
    name = os.path.basename(args.archive)
    work = os.path.realpath(tempfile.mkdtemp(prefix=FILES + "-rehearsal-"))
    target, program = unpacked(args.archive, args.source, work) if game else installed()
    data_dir, feed = os.path.join(work, "data"), os.path.join(work, "feed")
    os.makedirs(feed)
    os.makedirs(data_dir)
    # An installed copy starts without --port and remembers its own. It has to find that one again after the update, or every overlay link in OBS is dead.
    with contextlib.closing(sqlite3.connect(os.path.join(data_dir, FILES + ".db"))) as stored:
        stored.execute("CREATE TABLE key_value (key VARCHAR(64) NOT NULL PRIMARY KEY, value TEXT NOT NULL)")
        stored.execute("INSERT INTO key_value VALUES ('server', ?)", (json.dumps({"port": APP_PORT}),))
        stored.commit()

    # A release that exists only on this machine: the same build, called version 99.0.0.
    for file in (args.archive, args.archive + ".sha256"):
        shutil.copy(file, feed)
    origin = f"http://127.0.0.1:{FEED_PORT}"
    with open(os.path.join(feed, "release.json"), "w", encoding="utf-8") as handle:
        json.dump({"tag_name": "v99.0.0", "body": "Rehearsal of an update.", "html_url": f"https://github.com/Crypto90/{NAME}/releases",
                   "assets": [{"name": name, "browser_download_url": f"{origin}/{name}", "size": os.path.getsize(args.archive)},
                              {"name": name + ".sha256", "browser_download_url": f"{origin}/{name}.sha256", "size": 100}]}, handle)
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=feed)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", FEED_PORT), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    check_parts(program, work)
    belongings = os.path.join(target, "my recordings", "notes.txt")       # on Linux the app is a folder like any other, so people keep things in it
    keeps = sys.platform == "linux" and os.path.isdir(target) and not target.startswith("/opt/")
    if keeps:
        os.makedirs(os.path.dirname(belongings), exist_ok=True)
        with open(belongings, "w", encoding="utf-8") as handle:
            handle.write("mine")

    environment = dict(os.environ, **{FILES.upper() + "_UPDATE_FEED": f"{origin}/release.json"})
    subprocess.Popen([program, "--no-window", "--data-dir", data_dir], env=environment,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        about = wait_for("the built app answering", lambda: call("/api/app"), 120)
        if about["version"] != args.version:
            raise SystemExit(f"FAILED: the build says it is version {about['version']}, but the tag is {args.version}. "
                             + ("The version stands in tiknova/program.py." if game else "Set VERSION in tiknova/core.py to the version of the tag."))
        print(f"ok   the build starts and reports version {about['version']}")
        check_pages()

        update = call("/api/update/check", "POST")["update"]
        if not (update["available"] and update["has_download"] and update["can_install"]):
            raise SystemExit(f"FAILED: the app would not update itself: {update.get('reason') or update.get('error') or update}")
        print("ok   the app sees the newer release and can install it")
        started = call("/api/update/install", "POST")
        if not started.get("success"):
            raise SystemExit(f"FAILED: the update did not start: {started.get('error')}")

        def restarted():
            try:
                now = call("/api/app")
            except (OSError, http.client.HTTPException):
                return False                       # between the two copies
            if now["started_at"] != about["started_at"]:
                return now
            state = call("/api/update")["update"]
            if state["stage"] == "failed":
                raise SystemExit(f"FAILED: the update stopped: {state['error']}")
            return False
        wait_for("the app coming back after the update", restarted, 300)
        print("ok   the app replaced itself and came back")

        last = call("/api/update")["update"]["last_update"] or {}
        if last.get("to") != "99.0.0":
            raise SystemExit(f"FAILED: the new copy does not know it was updated: {last}")
        wait_for("the removal of the previous copy", lambda: not (call("/api/update")["update"]["last_update"] or {}).get("previous"), 120)
        if os.path.exists(target + ".previous"):
            raise SystemExit("FAILED: the previous copy is still next to the app")
        print("ok   the previous copy is gone")
        if keeps and not os.path.exists(belongings):
            raise SystemExit("FAILED: a file of the streamer in the app's folder is gone after the update")
        check_pages()
        if args.source.endswith((".deb", ".rpm")):
            if in_the_system(args.source[-3:]) != args.version:
                raise SystemExit(f"FAILED: the system still has version {in_the_system(args.source[-3:])} of the package")
            print("ok   the system has replaced the package")
        if game:
            check_window(program, data_dir, environment)
        if args.source.endswith(".exe"):
            removed(target, data_dir)
        print("The build is fine and can update itself.")
    except SystemExit:
        show_what_is_running()
        log = os.path.join(data_dir, FILES + ".log")
        if os.path.exists(log):
            with open(log, encoding="utf-8", errors="replace") as handle:
                print("--- the end of the app's log ---")
                print("".join(handle.readlines()[-60:]))
        raise
    finally:
        stop_app(program, data_dir)
        server.shutdown()


if __name__ == "__main__":
    main()
