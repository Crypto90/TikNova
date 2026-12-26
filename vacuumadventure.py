"""VacuumAdventure launcher: the game of its own, without TikNova.

Starts the small local server of the game (tiknova/alone.py) and shows the game in a window. With ``--no-window`` there is only the
server, and the game is played in a browser. Both programs are made from one source; tiknova/program.py says what tells them apart, and
what they have in common on the way to a window is in app.py.
"""
import argparse
import logging
import os
import re
import sys
import threading
import time
import webbrowser

from tiknova import program

program.choose("vacuumadventure")                   # before anything else is loaded: app.py and paths.py read it

import app as launcher  # noqa: E402

PLACE = "window"                                    # where the window was, how big, and whether it filled the screen


class Frame:
    """The window of the game, as tiknova/alone.py wants it. How it stands is asked and never counted along: the system has buttons and
    keys of its own that move it or let it fill the screen."""

    REST = 1.0                                      # seconds without a change until its place is written down, so that a crash forgets nothing

    def __init__(self, toolkit, window):
        self.toolkit, self.window, self.place, self.later, self.lock, self.closing = toolkit, window, None, None, threading.Lock(), False
        for change in (window.events.moved, window.events.resized, window.events.maximized, window.events.restored):
            change += self.changed
        window.events.closing += self.closes
        window.events.closed += self.closed

    def fullscreen(self) -> None:
        self.window.toggle_fullscreen()
        self.changed()

    def close(self) -> None:
        self.closes()
        self.window.destroy()

    def closes(self) -> None:
        from tiknova import picturewindow
        if not self.closing:                        # what the system does to it from here on is not how the player left it
            self.closing = True
            self.remember()
            picturewindow.keep_all()

    def closed(self) -> None:
        from tiknova import picturewindow
        picturewindow.close(self.window)            # the other pictures for a stream go with the game, and come back with it

    def look(self) -> dict | None:
        """Where it is. While it fills the screen or is minimised that says nothing, and the place it had before counts."""
        from tiknova import window as desktop
        self.place = desktop.place_of(self.toolkit, self.window) or self.place
        return self.place

    def changed(self, *_) -> None:
        if self.closing:
            return
        try:
            self.look()
        except Exception:  # noqa: BLE001 - a window that cannot say where it is right now is asked again when it closes
            return
        with self.lock:
            if self.later:
                self.later.cancel()
            self.later = threading.Timer(self.REST, self.remember)
            self.later.daemon = True
            self.later.start()

    def remember(self) -> None:
        """Keep where the window is, so that the next start looks like this one."""
        from tiknova import window as desktop
        from tiknova.core import app, cfg_get, cfg_update, logger
        with self.lock:
            if self.later:
                self.later.cancel()
        try:
            place = self.look()
            wanted = {**({"place": place} if place else {}), "full": desktop.fills_the_screen(self.window.native)}
            with app.app_context():
                kept = cfg_get(PLACE)
                if any(kept.get(name) != value for name, value in wanted.items()):
                    cfg_update(PLACE, wanted)
        except Exception as error:  # noqa: BLE001 - closing must always work
            logger.warning("Could not keep the place of the window: %s", error)


class ProgramFrame:
    """The same on Windows, where the window belongs to a program with the name of the game (tiknova/gamewindow.py), as it does when TikNova
    opens it: a streaming program finds it by that name in both, and the other pictures for a stream can only be opened from there. It
    says by itself where it is. Only this side lets it fill the screen, so that is known here."""

    def __init__(self, toolkit, program_: str, url: str, place: dict, full: bool):
        from tiknova import alone, gamewindow
        self.toolkit, self.full, self.gone = toolkit, full, threading.Event()
        self.window = gamewindow.GameWindow(program_, url, place, self.moved, lambda _window: self.gone.set(), alone.picture_moved)

    def appeared(self) -> bool:
        """Wait until the game is shown, and let it fill the screen if it did so the last time."""
        shown = self.window.appeared()
        if shown and self.full:
            self.window.toggle_fullscreen()
        return shown

    def fullscreen(self) -> None:
        self.window.toggle_fullscreen()
        self.full = not self.full
        self.remember()

    def close(self) -> None:
        self.window.destroy()

    def moved(self, window) -> None:
        self.remember(window.place)

    def remember(self, place: dict | None = None) -> None:
        """At once: it says where it is when somebody has let go of it, and not while it is being dragged."""
        from tiknova.core import app, cfg_get, cfg_update, logger
        try:
            wanted = {**({"place": place} if place else {}), "full": self.full}
            with app.app_context():
                if any(cfg_get(PLACE).get(name) != value for name, value in wanted.items()):
                    cfg_update(PLACE, wanted)
        except Exception as error:  # noqa: BLE001 - the game goes on
            logger.warning("Could not keep the place of the window: %s", error)


def _open_program(toolkit, url: str, place: dict, full: bool) -> bool:
    """Show the game in that program until it is closed. False: there is none, or it cannot show the game."""
    from tiknova import alone, gamewindow
    from tiknova.core import logger
    path = gamewindow.installed(program.THIS.name)
    if not path:
        return False
    try:
        alone.frame = frame = ProgramFrame(toolkit, path, url, place, full)        # known from the first moment on: the page asks for its other pictures while it still loads
    except OSError as error:                        # an antivirus program may not let it start
        logger.warning("The program for the window does not start: %s", error)
        return False
    if not frame.appeared():
        alone.frame = None
        return False
    frame.gone.wait()
    return True


def _open_window(url: str) -> bool:
    """Show the game in a window of its own, as it was the last time. Returns False if that is not possible here."""
    from tiknova import alone, paths, window as desktop
    from tiknova.core import VERSION, app, cfg_get, logger
    if not desktop.ready(VERSION):
        logger.warning("Qt cannot open a window here")
        return False
    try:
        import webview
    except Exception:  # noqa: BLE001 - pywebview missing or no GUI backend
        return False
    with app.app_context():
        kept = cfg_get(PLACE, {"place": None, "full": False})
    shown = threading.Event()
    try:
        place = desktop.as_it_was(webview, kept["place"]) if kept["place"] else {"width": 1280, "height": 720}
        if _open_program(webview, url + "?app=1", place, bool(kept["full"])):
            time.sleep(0.4)                         # the last word of the page may still be on its way
            return True
        window = webview.create_window(launcher.WINDOW_TITLE, url + "?app=1", **place, fullscreen=bool(kept["full"]), min_size=(360, 360), background_color="#1b1733")
    except Exception as error:  # noqa: BLE001
        logger.warning("No window can be opened here: %s", error)
        return False
    alone.frame = Frame(webview, window)

    def on_shown():
        shown.set()
        desktop.worked(VERSION)

    window.events.shown += on_shown
    try:
        webview.start(private_mode=False, storage_path=os.path.join(paths.DATA_DIR, "webview"), **desktop.start_options())
    except Exception as error:  # noqa: BLE001 - e.g. Linux without GTK or Qt for Python
        webview.windows.clear()
        if not shown.is_set():
            alone.frame = None
            logger.warning("No window can be opened here: %s", error)
            return False
        logger.error("The window closed with an error: %s", error)
    time.sleep(0.4)                                 # the last word of the page may still be on its way
    return True


def _self_test(report: str) -> int:
    """Whether this copy can run on this computer, as in app.py: the updater asks a new version, and the build asks every package."""
    def start():
        from tiknova import alone, pictures
        from tiknova.core import app
        alone.init()
        with app.test_client() as page:
            asked = {"/alone-words.js"}
            for path in [f"/play/{world}{view}" for world in alone.WORLDS for view in ("", *("?view=" + kind for kind in pictures.KINDS))]:
                shown = page.get(path)
                if shown.status_code != 200:
                    raise RuntimeError(f"{path} cannot be shown ({shown.status_code})")
                asked |= {found.split("?")[0] for found in re.findall(r'(?:src|href)="(/[^"]+)"', shown.get_data(as_text=True))}
            if len(asked) < 20:
                raise RuntimeError(f"a page is missing, only {sorted(asked)} is asked for")
            for path in sorted(asked):
                if page.get(path).status_code != 200:
                    raise RuntimeError(f"{path} is missing")

    def tiktok():
        from types import SimpleNamespace

        from tiknova import tiktok
        tiktok._build_client(SimpleNamespace(username="vacuumadventure", on_connect=None, on_gift=None, on_end=None))      # connects to nothing yet

    return launcher._trial(report, [("server", True, start), ("TikTok", True, tiktok), *launcher._shown_parts(lambda: [program.THIS.name])])


def main() -> None:
    parser = argparse.ArgumentParser(description="VacuumAdventure")
    parser.add_argument("--no-window", action="store_true", help="run the server only and play in the browser")
    parser.add_argument("--port", type=int, default=None, help="port to serve on (default: 5300 or the next free one)")
    parser.add_argument("--data-dir", default=None, help="folder for the player's progress (default: the user's app data folder)")
    parser.add_argument("--window-probe", action="store_true", help=argparse.SUPPRESS)  # tiknova/window.py tries out whether a window can be opened
    parser.add_argument("--gamepad", action="store_true", help=argparse.SUPPRESS)  # tiknova/pads.py: the part that speaks with controllers, in a process of its own
    parser.add_argument("--after-update", action="store_true", help=argparse.SUPPRESS)  # set by the updater when it restarts the game
    parser.add_argument("--check-window", action="store_true", help="only find out whether the game can open its own window here")
    parser.add_argument("--self-test", nargs="?", const="", default=None, metavar="FILE", help="only check whether the game can run on this computer")
    args, _unknown = parser.parse_known_args()
    launcher._usable_output()
    if args.gamepad:
        from tiknova import gamepad
        sys.exit(gamepad.main())
    launcher._give_libraries_back()
    if args.self_test is not None:
        code = _self_test(args.self_test)
        sys.stdout.flush()
        os._exit(code)                              # whatever a library left running
    if args.data_dir:
        os.environ[program.THIS.folder_variable] = args.data_dir
    if args.window_probe or args.check_window:
        from tiknova import window
        if args.window_probe:
            window.probe()
        good = window.ready("")
        print("VacuumAdventure can open its own window here." if good else "VacuumAdventure cannot open its own window here.")
        sys.exit(0 if good else 1)
    if args.after_update:
        launcher._bring_belongings_along()
    try:
        _run(args, launcher._single_instance(wait_seconds=40 if args.after_update else 0, show=not args.no_window))
    except Exception as error:  # noqa: BLE001
        launcher._start_failed(error, show=not args.no_window)
        sys.exit(1)


def _run(args, lock) -> None:
    from tiknova import alone, audience, levels, pads, updater, window
    from tiknova.core import VERSION, logger
    logger.info("%s %s, Python %s", program.THIS.name, VERSION, sys.version.split()[0])
    threading.excepthook = lambda failure: logger.error("A background task stopped: %s", failure.exc_value, exc_info=(failure.exc_type, failure.exc_value, failure.exc_traceback))
    window.use_system_browser()
    alone.init()
    port = alone.choose_port(args.port)
    listener = alone.listen(port, wait_seconds=40 if args.after_update else 3)      # after an update the previous copy may still be letting go of the port
    launcher._remember_port(lock, port)
    threading.Thread(target=launcher._serve, args=(alone, listener, logger), name="vacuumadventure-server", daemon=True).start()
    levels.start_background()                       # once a day, and only for somebody who has bought something: newer versions of the levels, a membership's next key
    audience.start_background()                     # listens to the player's TikTok LIVE, if they have switched that on
    updater.start_background()                      # removes the copy that the last update moved aside, and looks for a newer version
    url = f"http://127.0.0.1:{port}/"
    if args.no_window or not _open_window(url):
        print(f"VacuumAdventure is running: {url}  (press Ctrl+C to stop)", flush=True)
        if not args.no_window:
            again = args.after_update and alone.somebody_plays(12)      # the page of the version before is open still, and has loaded itself again
            if again or not window.show_in_browser_window(url, 1280, 720):
                if not again:
                    webbrowser.open(url)
                args.no_window = True
        try:
            while args.no_window and not alone.over.wait(3600):
                pass
        except KeyboardInterrupt:
            pass
    pads.stop()
    audience.shut_down()
    updater.let_it_finish()
    logger.info("%s shut down.", program.THIS.name)
    logging.shutdown()
    if window.IS_LINUX:
        os._exit(0)                                 # Qt's engine and the server's threads would otherwise get in each other's way while Python ends


if __name__ == "__main__":
    main()
