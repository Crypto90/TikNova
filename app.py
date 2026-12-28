"""TikNova launcher.

Starts the local server and opens the dashboard in its own window. With
``--no-window`` there is only the server, and the dashboard is looked at in a
browser. How the window comes about on Linux is written in tiknova/window.py.
"""
import argparse
import logging
import multiprocessing
import os
import sys
import threading
import time
import traceback
import webbrowser
from urllib.parse import urlsplit

WINDOW_TITLE = "TikNova"


def _give_libraries_back() -> None:
    """A packed TikNova on Linux runs with the folder of its own libraries in LD_LIBRARY_PATH. Every program it starts (the
    browser, Spotify, ffmpeg) would get that folder too, and may not start with libraries that are older or newer than the ones it
    was built for. TikNova itself needs the setting only while it starts, so put back what was there before."""
    if not (getattr(sys, "frozen", False) and sys.platform.startswith("linux")):
        return
    mine = getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    now = [folder for folder in os.environ.get("LD_LIBRARY_PATH", "").split(":") if folder and folder != mine]
    before = os.environ.pop("LD_LIBRARY_PATH_ORIG", None) or ":".join(now)
    if before:
        os.environ["LD_LIBRARY_PATH"] = before
    else:
        os.environ.pop("LD_LIBRARY_PATH", None)


def _bring_belongings_along() -> None:
    """The first start after an update on Linux: what the streamer kept in the program's folder still lies in the folder that was
    moved aside, if the version before this one made the update. Fetch it before anything asks for the data folder."""
    if not (getattr(sys, "frozen", False) and sys.platform.startswith("linux")):
        return
    from tiknova.install import take_along
    folder = os.path.dirname(os.path.realpath(sys.executable))
    if os.path.isdir(folder + ".previous"):
        take_along(folder + ".previous", folder)


def _single_instance(wait_seconds: float = 0, show: bool = True):
    """Only one copy of the packaged app may run. Returns a handle to keep alive.
    After an update the new copy starts while the old one is still closing, so it
    waits up to ``wait_seconds`` for its turn. Where TikNova has no window of its own,
    a second start opens the running copy in the browser (``show``)."""
    if not getattr(sys, "frozen", False):
        return None
    deadline = time.time() + wait_seconds
    if sys.platform == "win32":
        import ctypes
        while True:
            mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "TikNova_SingleInstance_Mutex_v5")
            if ctypes.windll.kernel32.GetLastError() != 183:  # 183 = ERROR_ALREADY_EXISTS
                return mutex
            ctypes.windll.kernel32.CloseHandle(mutex)
            if time.time() >= deadline:
                break
            time.sleep(0.4)
        if len(sys.argv) == 1:
            ctypes.windll.user32.MessageBoxW(0, "TikNova is already running!\nPlease check your taskbar.", WINDOW_TITLE, 0x10 | 0x1000)
        os._exit(0)
    import fcntl
    from tiknova import paths
    handle = open(os.path.join(paths.DATA_DIR, "tiknova.lock"), "a+")  # noqa: SIM115 - held for the app's lifetime
    while True:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            handle.truncate(0)
            return handle
        except OSError:
            if time.time() >= deadline:
                break
            time.sleep(0.4)
    handle.seek(0)
    port = handle.read().strip()
    address = f"http://127.0.0.1:{port}" if port.isdigit() else ""
    print("TikNova is already running.", address, flush=True)
    if address and show:
        webbrowser.open(address)
    os._exit(0)


def _remember_port(lock, port: int) -> None:
    """Write into the lock file where this copy answers, for a second start (see ``_single_instance``)."""
    if hasattr(lock, "write"):                      # Windows holds a system object instead of a file
        lock.write(str(port))
        lock.flush()


class _NoSplash:
    def update(self, _progress, _text=""):
        pass

    def close(self):
        pass


def _splash(enabled: bool):
    if not enabled:
        return _NoSplash()
    try:
        from tiknova.splash_screen import SplashScreen
        return SplashScreen()
    except Exception as error:  # noqa: BLE001 - the splash is decoration only
        print(f"Splash unavailable: {error}")
        return _NoSplash()


def _usable_output() -> None:
    """A packaged app may be started without a place to print to. Printing must never be what stops it."""
    for name in ("stdout", "stderr"):
        stream = getattr(sys, name)
        try:
            stream.write("")
            stream.flush()
        except Exception:  # noqa: BLE001 - missing, closed or broken
            setattr(sys, name, open(os.devnull, "w", encoding="utf-8"))  # noqa: SIM115 - for the app's lifetime


def _tell(message: str) -> None:
    """Say something before there is a dashboard to say it in. Without this a start that fails looks as if nothing happened."""
    print(message)
    try:
        if sys.platform == "win32":
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, message, WINDOW_TITLE, 0x10 | 0x1000)
        elif sys.platform == "darwin":
            import subprocess
            subprocess.run(["/usr/bin/osascript", "-e", "on run texts", "-e", "display alert (item 1 of texts) message (item 2 of texts)", "-e", "end run",
                            WINDOW_TITLE, message], capture_output=True, timeout=600, check=False)
        else:
            import tkinter
            from tkinter import messagebox
            root = tkinter.Tk()
            root.withdraw()
            messagebox.showerror(WINDOW_TITLE, message)
            root.destroy()
    except Exception as error:  # noqa: BLE001 - no screen: it is in the log
        print(f"No message can be shown here: {error}")


def _start_failed(error: BaseException, show: bool) -> None:
    """TikNova could not start: the reason goes into the app log, and the streamer hears where that is."""
    details, where = "".join(traceback.format_exception(error)), ""
    try:
        from tiknova import paths
        logger = logging.getLogger("tiknova")
        if logger.handlers:
            logger.critical("TikNova could not start: %r", error, exc_info=error)
        else:                                       # it failed before the log was opened
            with open(paths.LOG_FILE, "a", encoding="utf-8") as log:
                log.write(time.strftime("%Y-%m-%d %H:%M:%S") + " [CRITICAL] TikNova could not start:\n" + details)
        where = f"\n\nThe details are at the end of this file:\n{paths.LOG_FILE}"
    except OSError:                                 # there is no data folder: a full disk, a drive that is not there, a folder that may not be written
        print(details)
        where = "\n\nTikNova keeps its data in a folder it cannot use right now. Is the disk full, or is a drive missing?"
    message = f"TikNova could not start.\n\n{getattr(error, 'orig', None) or error or error.__class__.__name__}{where}"      # .orig: the database's own words
    if show:
        _tell(message)
    else:
        print(message)


def _serve(server, listener, logger) -> None:
    try:
        server.serve(listener)
    except BaseException as error:  # noqa: BLE001 - the reason has to reach the log
        logger.exception("The server stopped: %r", error)


def _in_words(text: str) -> str:
    """A text of the start screen in the app's language, as soon as that much is running."""
    try:
        from tiknova import i18n
        from tiknova.core import app
        with app.app_context():
            return i18n.t(text)
    except Exception:  # noqa: BLE001 - the first start: there is no database yet
        return text


def _stream_would_notice() -> bool:
    """Whether TikNova ending now would take something off a stream: TikTok is connected, or an overlay or a dock is open."""
    from tiknova import tiktok
    from tiknova.core import role_counts
    return tiktok.status()["state"] in ("connected", "paused") or any(role not in ("dashboard", "preview", "bar") for role in role_counts())      # the bar over a game is seen by nobody but the streamer


def _open_window(url: str, splash) -> bool:
    """Show the dashboard in a native window. Returns False if that is not possible here."""
    from tiknova import window as desktop
    from tiknova.core import VERSION, app, db, get_settings, logger

    if not desktop.ready(VERSION):
        logger.warning("Qt cannot open a window here")
        return False
    try:
        import webview
    except Exception:  # noqa: BLE001 - pywebview missing or no GUI backend
        return False
    from tiknova import cockpit, i18n, panelwindow, paths, play, preview, server

    with app.app_context():
        settings = get_settings()
        width, height = settings.window_width or 1280, settings.window_height or 800
        x, y = settings.window_x, settings.window_y
    if width < 400 or height < 300:
        width, height = 1280, 800
    if not desktop.on_a_screen(webview, x, y, width):      # a screen that is gone, or a place stored while the window was minimised
        x = y = None                                # centred
    shown = threading.Event()
    try:
        webview.settings["ALLOW_DOWNLOADS"] = True  # for "Save setup to a file"
        page = url if urlsplit(url).path.strip("/") else url.rstrip("/") + "/?app=1"      # so the dashboard knows that it is this window and not a browser (tiknova/preview.py)
        window = webview.create_window(WINDOW_TITLE, page, width=width, height=height, x=x, y=y, min_size=(480, 360), text_select=True)
    except Exception as error:  # noqa: BLE001
        logger.warning("No window can be opened here: %s", error)
        return False

    def on_shown():
        shown.set()
        desktop.worked(VERSION)
        if sys.platform != "win32":
            return
        try:
            import ctypes
            hwnd = ctypes.windll.user32.FindWindowW(None, WINDOW_TITLE)
            if hwnd:
                ctypes.windll.user32.SetForegroundWindow(hwnd)
        except Exception:  # noqa: BLE001
            pass

    def words():                                    # the ones of "Quit TikNova" in the Settings
        with app.app_context():
            window.localization.update({"global.quit": i18n.t("Quit"), "global.cancel": i18n.t("Cancel"), "global.quitConfirmation":
                                        i18n.t("Quit TikNova?") + "\n\n" + i18n.t("Alerts, overlays and everything else stop until you start TikNova again.")})

    def on_closing():
        if cockpit.leave():                         # it is the control panel beside a game just now: only that closes. A question here would stand on the stream
            window.confirm_close = False
            return False
        try:                                        # the window asks by itself after this, on every system, if it is told to
            window.confirm_close = _stream_would_notice()
            words()                                 # the language may have been changed since
        except Exception as error:  # noqa: BLE001 - closing must always work
            logger.error("Could not ask before closing: %s", error)
        server.save_everything()                    # here as well: Cmd+Q on a Mac ends the process without coming back to main()
        play.remember_all()                         # the windows of the games go with this one
        try:
            with app.app_context():
                width, height, x, y = window.width, window.height, window.x, window.y
                if (own := panelwindow.before()) is not None:      # never the size it has beside a game
                    width, height, x, y = (own.get(name, 0) for name in ("width", "height", "x", "y"))
                if width < 400 or height < 300 or x <= -10000:      # minimised: Windows then says -32000 and 160 by 28
                    return None
                settings = get_settings()
                settings.window_width, settings.window_height, settings.window_x, settings.window_y = width, height, x, y
                db.session.commit()
        except Exception as error:  # noqa: BLE001
            logger.error("Could not save the window position: %s", error)
        return None

    try:
        words()                                     # on a Mac the window reads them before it calls on_closing
    except Exception as error:  # noqa: BLE001
        logger.error("The window keeps its own words: %s", error)

    def on_closed():                                # a game in a window of its own would keep the app running, without a dashboard to stop it from
        cockpit.close()
        preview.close()
        play.close_all()
        for other in list(webview.windows):
            other.destroy()

    window.events.shown += on_shown
    window.events.closing += on_closing
    window.events.closed += on_closed
    splash.update(100, _in_words("Ready!"))
    time.sleep(0.3)
    splash.close()
    try:                                            # not private: the dashboard remembers its last tab, the translator's language and more
        webview.start(private_mode=False, storage_path=os.path.join(paths.DATA_DIR, "webview"), **desktop.start_options())
    except Exception as error:  # noqa: BLE001 - e.g. Linux without GTK or Qt for Python
        webview.windows.clear()                     # what never opened must not be taken for a window (tiknova/play.py)
        if shown.is_set():
            logger.error("The window closed with an error: %s", error)
            return True
        logger.warning("No window can be opened here: %s", error)
        return False
    return True


def _shown_by_a_browser(url: str, no_window: bool) -> bool:
    """Without a window of TikNova's own. True when an installed browser showed the dashboard like an app and that window was closed
    again; otherwise the dashboard is a page in the browser, and TikNova runs until it is stopped."""
    if no_window:
        return False
    from tiknova import window
    from tiknova.core import app, get_settings
    with app.app_context():
        settings = get_settings()
        size = settings.window_width or 1280, settings.window_height or 800
    if window.show_in_browser_window(url, *size):
        return True
    webbrowser.open(url)
    return False


def _self_test(report: str) -> int:
    """Whether this copy can run on this computer: everything is loaded and one page is made, with an empty data folder that is
    thrown away. No window, no port, no question whether another copy runs. The updater asks a new version this before it takes
    the place of the old one, and the release build asks every download. Writes one line per part into the file ``report``."""
    import importlib.util
    import shutil
    import tempfile
    folder = tempfile.mkdtemp(prefix="tiknova-self-test-")
    os.environ["TIKNOVA_DATA_DIR"] = folder
    lines, failed = [], False

    def start():
        from tiknova import server
        from tiknova.core import app
        server.init()
        with app.test_client() as page:
            for path in ("/", "/overlay/alerts", "/static/css/output.css"):
                if page.get(path).status_code != 200:
                    raise RuntimeError(f"{path} is missing")

    def tiktok():
        from types import SimpleNamespace

        from TikTokLive.client.ws.ws_client import WebcastWSClient

        from tiknova import livepage, tiktok
        client = tiktok._build_client(SimpleNamespace(username="tiknova", on_connect=None, on_gift=None, on_end=None))      # connects to nothing yet
        if not isinstance(client._ws, WebcastWSClient) or not issubclass(livepage._socket(), WebcastWSClient):      # where the messages of TikTok's page are put in
            raise RuntimeError(type(client._ws))

    def spotify():
        if sys.platform == "win32":                 # the first one is only asked for while the others work, so PyInstaller would not find it by itself
            import winrt.windows.foundation.collections
            import winrt.windows.media.control
            import winrt.windows.storage.streams  # noqa: F401
        elif sys.platform != "darwin":              # macOS brings what it takes
            import jeepney  # noqa: F401

    def window():
        importlib.import_module({"win32": "webview.platforms.winforms", "darwin": "webview.platforms.cocoa"}.get(sys.platform, "webview"))
        from tiknova import window as desktop
        if desktop.IS_LINUX and importlib.util.find_spec(desktop.ENGINE):
            os.environ.setdefault("QT_API", desktop.ENGINE.lower())
            import qtpy.QtWebEngineWidgets  # noqa: F401

    def page():
        """The program that opens TikTok's page answers. No page is opened."""
        from tiknova import livepage
        if sys.platform == "darwin":
            import tiknova.livepage_mac  # noqa: F401
            helper = livepage.Helper(livepage.ORIGIN, lambda _line, _by: None, lambda _why, _by: None)
            helper.start()
            until = time.monotonic() + 30
            while not (helper.ready or helper.over.is_set()) and time.monotonic() < until:
                time.sleep(0.05)
            livepage.shut_down()
            if not helper.ready:
                raise RuntimeError(helper._why or "it does not answer")

    def games():
        import subprocess

        from tiknova import gamewindow, livepage, panelwindow, play, previewwindow
        if sys.platform == "win32":
            panelwindow.front()                     # every function of Windows it needs is there
        for name in (*play.PLAYABLE.values(), previewwindow.NAME, livepage.NAME) if sys.platform == "win32" else ():
            program = gamewindow.installed(name)
            # Without an address, or a window it belongs to, it says that it failed. That it can say so is what counts: the browser engine may be missing here.
            said = program and subprocess.run([program], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60).stdout
            if not said or not said.startswith("failed "):
                raise RuntimeError(name, program, said)

    def views():
        from tiknova import picturewindow
        from tiknova import window as desktop
        if sys.platform == "darwin":
            import AppKit  # noqa: F401
            import objc  # noqa: F401
            import WebKit  # noqa: F401
            import PyObjCTools.AppHelper  # noqa: F401
        if sys.platform == "darwin" or desktop.IS_LINUX and importlib.util.find_spec(desktop.ENGINE):
            picturewindow._system().ready()          # the window toolkit is built the way the other pictures of a game need it

    def controllers():
        from tiknova import gamepad
        gamepad.Sdl().quit()

    def dictation():
        import numpy  # noqa: F401 - the helper process of the microphone buttons needs both
        import pywhispercpp.model  # noqa: F401

    parts = [("server", True, start), ("TikTok", True, tiktok), ("songs", True, lambda: importlib.import_module("yt_dlp")),
             ("speech", True, lambda: importlib.import_module("edge_tts")), ("OBS", True, lambda: importlib.import_module("wsproto")),
             ("window", False, window), ("TikTok's page", False, page), ("games", False, games), ("other pictures of a game", False, views),      # the app works without these: it uses the browser, has no hotkeys ...
             ("keys", False, lambda: importlib.import_module("pynput.keyboard")), ("Spotify", False, spotify),
             ("controllers", False, controllers), ("dictation", False, dictation), ("programs", False, lambda: importlib.import_module("psutil")), ("pictures", False, lambda: importlib.import_module("PIL.Image"))]
    for name, needed, test in parts:
        try:
            test()
            lines.append(f"ok {name}")
        except BaseException as error:  # noqa: BLE001 - whatever it is, it is the answer
            failed = failed or needed
            lines.append(f"{'failed' if needed else 'missing'} {name}: {error!r}")
            lines += traceback.format_exc().splitlines() if needed else []
    text = "\n".join(lines) + "\n"
    print(text)
    if report:
        with open(report, "w", encoding="utf-8") as handle:
            handle.write(text)
    logging.shutdown()
    try:                                            # Windows does not delete a folder with an open file in it
        from tiknova.core import app, db
        with app.app_context():
            db.engine.dispose()
    except Exception as error:  # noqa: BLE001 - this copy does not run at all, as the report says
        print(f"Not everything of the trial could be deleted: {error!r}")
    shutil.rmtree(folder, ignore_errors=True)
    return 1 if failed else 0


def _live_page_trial(args) -> int:
    """In a folder of its own that is thrown away, so a TikNova that runs beside it keeps its browser and its data to itself."""
    import shutil
    import tempfile
    folder = "" if args.data_dir else tempfile.mkdtemp(prefix="tiknova-live-page-")
    if folder:
        os.environ["TIKNOVA_DATA_DIR"] = folder
    from tiknova import livepage_trial
    try:
        return livepage_trial.main(args.live_page_trial, args.hours * 3600 or args.minutes * 60, args.report)
    finally:
        logging.shutdown()                          # Windows does not delete a folder with an open file in it
        if folder:
            shutil.rmtree(folder, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="TikNova - TikTok LIVE companion")
    parser.add_argument("--no-window", action="store_true", help="run the server only and use the browser")
    parser.add_argument("--port", type=int, default=None, help="port to serve on (default: 5000 or the next free one)")
    parser.add_argument("--data-dir", default=None, help="folder for the database and files (default: the user's app data folder)")
    parser.add_argument("--after-update", action="store_true", help=argparse.SUPPRESS)  # set by the updater when it restarts the app
    parser.add_argument("--window-probe", action="store_true", help=argparse.SUPPRESS)  # tiknova/window.py tries out whether a window can be opened
    parser.add_argument("--gamepad", action="store_true", help=argparse.SUPPRESS)  # tiknova/pads.py: the part that speaks with controllers, in a process of its own
    parser.add_argument("--live-page", default=None, metavar="ORIGIN", help=argparse.SUPPRESS)  # tiknova/livepage.py: the part that has TikTok's page open on a Mac, in a process of its own
    parser.add_argument("--live-page-trial", default=None, metavar="NAME", help=argparse.SUPPRESS)  # tiknova/livepage_trial.py: how that page does on this computer, with --minutes or --hours and --report
    for name, kind, most in (("--minutes", float, 3.0), ("--hours", float, 0.0), ("--report", str, "")):
        parser.add_argument(name, type=kind, default=most, help=argparse.SUPPRESS)
    parser.add_argument("--check-window", action="store_true", help="only find out whether TikNova can open its own window here")
    parser.add_argument("--self-test", nargs="?", const="", default=None, metavar="FILE", help="only check whether TikNova can run on this computer")
    args, _unknown = parser.parse_known_args()
    _usable_output()
    if args.gamepad:
        from tiknova import gamepad
        sys.exit(gamepad.main())
    if args.live_page:
        from tiknova import livepage_mac
        sys.exit(livepage_mac.main(args.live_page))
    _give_libraries_back()
    if args.self_test is not None:
        code = _self_test(args.self_test)
        sys.stdout.flush()
        os._exit(code)                              # whatever a library left running
    if args.data_dir:
        os.environ["TIKNOVA_DATA_DIR"] = args.data_dir
    if args.live_page_trial:
        sys.exit(_live_page_trial(args))
    if args.window_probe or args.check_window:
        from tiknova import window
        if args.window_probe:
            window.probe()
        good = window.ready("")
        print("TikNova can open its own window here." if good else "TikNova cannot open its own window here.")
        sys.exit(0 if good else 1)
    if args.after_update:
        _bring_belongings_along()
    splash = _NoSplash()
    try:
        lock = _single_instance(wait_seconds=40 if args.after_update else 0, show=not args.no_window)
        splash = _splash(not args.no_window)
        _run(args, lock, splash)
    except Exception as error:  # noqa: BLE001
        splash.close()
        _start_failed(error, show=not args.no_window)
        sys.exit(1)


def _run(args, lock, splash) -> None:
    splash.update(10, "Starting...")

    from tiknova import misc, pads, server, state, updater, window
    from tiknova.core import logger

    logger.info("%s", misc.about_this_copy())
    threading.excepthook = lambda failure: logger.error("A background task stopped: %s", failure.exc_value, exc_info=(failure.exc_type, failure.exc_value, failure.exc_traceback))
    window.use_system_browser()
    splash.update(35, _in_words("Preparing the database..."))
    server.init()
    port = server.choose_port(args.port)
    url = f"http://127.0.0.1:{port}"

    splash.update(60, _in_words("Starting the server..."))
    try:  # after an update the previous copy may still be letting go of the port
        listener = server.listen(port, wait_seconds=40 if args.after_update else 3)
    except OSError as error:
        splash.close()
        logger.error("Port %s cannot be opened (%s). Is another program using it?", port, error)
        if not args.no_window:
            _tell(f"TikNova cannot open port {port}. Is another program using it?")
        sys.exit(1)
    _remember_port(lock, port)
    threading.Thread(target=_serve, args=(server, listener, logger), name="tiknova-server", daemon=True).start()

    splash.update(85, _in_words("Connecting to TikTok..."))
    server.start_background()

    splash.update(95, _in_words("Opening TikNova..."))
    if args.no_window or not _open_window(url, splash):
        splash.close()
        print(f"TikNova is running: {url}  (press Ctrl+C to stop)")
        try:
            if not _shown_by_a_browser(url, args.no_window):
                while True:
                    time.sleep(3600)
        except KeyboardInterrupt:
            pass
    pads.stop()
    server.companion.shut_down()
    server.tiktok.shut_down()
    state.finish()                                  # a song that is being looked up may have to be given back
    server.save_everything()
    updater.let_it_finish()
    logger.info("TikNova shut down.")
    if window.IS_LINUX:
        os._exit(0)  # Qt's engine and the server's threads would otherwise get in each other's way while Python ends


if __name__ == "__main__":
    multiprocessing.freeze_support()                # the helper process of tiknova/dictation.py starts here in a packed copy
    main()
