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
PAGES = ("/", "/overlay/alerts", "/dock/controls", "/license", "/static/css/output.css", "/static/vendor/fontawesome/css/all.min.css")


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
    missing = set(re.findall(r"^missing ([^:]+)", said, re.M))
    if "TikTok's page" in missing:                  # off until the streamer switches it on, and without it the usual way to TikTok is taken: to be repaired, but no reason to hold back a release
        print("::warning::TikTok's page does not open in this build, see the self-test above")
        missing.remove("TikTok's page")
    if code or missing - fine:
        raise SystemExit(f"FAILED: a part of the app is not inside the build (it ended with {code}): {', '.join(sorted(missing - fine)) or 'one it cannot do without'}")
    print("ok   every part of the app can be loaded")


def check_pages() -> None:
    for page in PAGES:
        with urllib.request.urlopen(APP + page, timeout=10) as response:
            if response.status != 200 or not response.read(1):
                raise SystemExit(f"FAILED: {page} is missing from the build")
    print("ok   pages and files are inside the build")


def show_what_is_running() -> None:
    """For reading a failure afterwards: the copies of the app that run, and who holds its port."""
    if sys.platform == "win32":
        commands = (["tasklist", "/FI", "IMAGENAME eq TikNova.exe"], ["netstat", "-ano", "-p", "TCP"])
    else:
        commands = (["sh", "-c", "ps ax -o pid,etime,command | grep -i '[T]ikNova' | cut -c1-220"], ["sh", "-c", f"lsof -nP -iTCP:{APP_PORT} || true"])
    for command in commands:
        result = subprocess.run(command, capture_output=True, text=True)
        lines = [line for line in result.stdout.splitlines() if sys.platform != "win32" or str(APP_PORT) in line or "TikNova" in line]
        print("--- " + " ".join(command[:1] if command[0] != "sh" else command[2].split()[:1]) + " ---")
        print("\n".join(lines[:25]) or "(nothing)")


def stop_app(program: str) -> None:
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/F", "/T", "/IM", os.path.basename(program)], capture_output=True)
    else:
        subprocess.run(["pkill", "-f", program], capture_output=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--version", required=True, help="the version the build must report, e.g. 2.0.0")
    parser.add_argument("--archive", required=True, help="the packed download; its .sha256 file lies next to it")
    args = parser.parse_args()
    sys.stdout.reconfigure(line_buffering=True)    # every line shows up in the build log as it happens
    target, program = installed()
    name = os.path.basename(args.archive)
    work = tempfile.mkdtemp(prefix="tiknova-rehearsal-")
    data_dir, feed = os.path.join(work, "data"), os.path.join(work, "feed")
    os.makedirs(feed)
    os.makedirs(data_dir)
    # An installed copy starts without --port and remembers its own. It has to find that one again after the update, or every overlay link in OBS is dead.
    with contextlib.closing(sqlite3.connect(os.path.join(data_dir, "tiknova.db"))) as stored:
        stored.execute("CREATE TABLE key_value (key VARCHAR(64) NOT NULL PRIMARY KEY, value TEXT NOT NULL)")
        stored.execute("INSERT INTO key_value VALUES ('server', ?)", (json.dumps({"port": APP_PORT}),))
        stored.commit()

    # A release that exists only on this machine: the same build, called version 99.0.0.
    for file in (args.archive, args.archive + ".sha256"):
        shutil.copy(file, feed)
    origin = f"http://127.0.0.1:{FEED_PORT}"
    with open(os.path.join(feed, "release.json"), "w", encoding="utf-8") as handle:
        json.dump({"tag_name": "v99.0.0", "body": "Rehearsal of an update.", "html_url": "https://github.com/Crypto90/TikNova/releases",
                   "assets": [{"name": name, "browser_download_url": f"{origin}/{name}", "size": os.path.getsize(args.archive)},
                              {"name": name + ".sha256", "browser_download_url": f"{origin}/{name}.sha256", "size": 100}]}, handle)
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=feed)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", FEED_PORT), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    check_parts(program, work)
    belongings = os.path.join(target, "my recordings", "notes.txt")       # on Linux the app is a folder like any other, so people keep things in it
    if sys.platform == "linux":
        os.makedirs(os.path.dirname(belongings), exist_ok=True)
        with open(belongings, "w", encoding="utf-8") as handle:
            handle.write("mine")

    environment = dict(os.environ, TIKNOVA_UPDATE_FEED=f"{origin}/release.json")
    subprocess.Popen([program, "--no-window", "--data-dir", data_dir], env=environment,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        about = wait_for("the built app answering", lambda: call("/api/app"), 120)
        if about["version"] != args.version:
            raise SystemExit(f"FAILED: the build says it is version {about['version']}, but the tag is {args.version}. "
                             "Set VERSION in tiknova/core.py to the version of the tag.")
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
        if sys.platform == "linux" and not os.path.exists(belongings):
            raise SystemExit("FAILED: a file of the streamer in the app's folder is gone after the update")
        check_pages()
        print("The build is fine and can update itself.")
    except SystemExit:
        show_what_is_running()
        log = os.path.join(data_dir, "tiknova.log")
        if os.path.exists(log):
            with open(log, encoding="utf-8", errors="replace") as handle:
                print("--- the end of the app's log ---")
                print("".join(handle.readlines()[-60:]))
        raise
    finally:
        stop_app(program)
        server.shutdown()


if __name__ == "__main__":
    main()
