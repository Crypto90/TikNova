"""TikNova launcher.

Starts the local server and opens the dashboard in its own window. With
``--no-window`` there is only the server, and the dashboard is looked at in a
browser. How the window comes about on Linux is written in tiknova/window.py.
"""
import argparse
import os
import sys
import threading
import time
import webbrowser

WINDOW_TITLE = "TikNova"


def _single_instance(wait_seconds: float = 0):
    """Only one copy of the packaged app may run. Returns a handle to keep alive.
    After an update the new copy starts while the old one is still closing, so it
    waits up to ``wait_seconds`` for its turn."""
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
    handle = open(os.path.join(paths.DATA_DIR, "tiknova.lock"), "w")  # noqa: SIM115 - held for the app's lifetime
    while True:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return handle
        except OSError:
            if time.time() >= deadline:
                break
            time.sleep(0.4)
    print("TikNova is already running.")
    os._exit(0)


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


def _serve(server, listener, logger) -> None:
    try:
        server.serve(listener)
    except BaseException as error:  # noqa: BLE001 - the reason has to reach the log
        logger.exception("The server stopped: %r", error)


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
    with app.app_context():
        settings = get_settings()
        width, height = settings.window_width or 1280, settings.window_height or 800
        x, y = settings.window_x, settings.window_y
    shown = threading.Event()
    try:
        webview.settings["ALLOW_DOWNLOADS"] = True  # for "Save setup to a file"
        window = webview.create_window(WINDOW_TITLE, url, width=width, height=height, x=x, y=y, text_select=True)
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

    def on_closing():
        try:
            with app.app_context():
                settings = get_settings()
                settings.window_width, settings.window_height = window.width, window.height
                settings.window_x, settings.window_y = window.x, window.y
                db.session.commit()
        except Exception as error:  # noqa: BLE001
            logger.error("Could not save the window position: %s", error)

    window.events.shown += on_shown
    window.events.closing += on_closing
    splash.update(100, "Ready!")
    time.sleep(0.3)
    splash.close()
    try:
        webview.start(**desktop.start_options())
    except Exception as error:  # noqa: BLE001 - e.g. Linux without GTK or Qt for Python
        if shown.is_set():
            logger.error("The window closed with an error: %s", error)
            return True
        logger.warning("No window can be opened here: %s", error)
        webview.windows.clear()  # there is none, and tiknova/play.py goes by this list
        return False
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="TikNova - TikTok LIVE companion")
    parser.add_argument("--no-window", action="store_true", help="run the server only and use the browser")
    parser.add_argument("--port", type=int, default=None, help="port to serve on (default: 5000 or the next free one)")
    parser.add_argument("--data-dir", default=None, help="folder for the database and files (default: the user's app data folder)")
    parser.add_argument("--after-update", action="store_true", help=argparse.SUPPRESS)  # set by the updater when it restarts the app
    parser.add_argument("--window-probe", action="store_true", help=argparse.SUPPRESS)  # tiknova/window.py tries out whether a window can be opened
    parser.add_argument("--check-window", action="store_true", help="only find out whether TikNova can open its own window here")
    args, _unknown = parser.parse_known_args()
    if args.data_dir:
        os.environ["TIKNOVA_DATA_DIR"] = args.data_dir

    _usable_output()
    if args.window_probe or args.check_window:
        from tiknova import window
        if args.window_probe:
            window.probe()
        good = window.ready("")
        print("TikNova can open its own window here." if good else "TikNova cannot open its own window here.")
        sys.exit(0 if good else 1)
    lock = _single_instance(wait_seconds=40 if args.after_update else 0)  # noqa: F841 - must stay referenced
    splash = _splash(not args.no_window)
    splash.update(10, "Starting...")

    from tiknova import server, window
    from tiknova.core import app, get_settings, logger

    window.use_system_browser()
    splash.update(35, "Preparing the database...")
    server.init()
    port = server.choose_port(args.port)
    url = f"http://127.0.0.1:{port}"

    splash.update(60, "Starting the server...")
    threading.excepthook = lambda failure: logger.error("A background task stopped: %s", failure.exc_value, exc_info=(failure.exc_type, failure.exc_value, failure.exc_traceback))
    try:  # after an update the previous copy may still be letting go of the port
        listener = server.listen(port, wait_seconds=40 if args.after_update else 3)
    except OSError as error:
        splash.close()
        logger.error("Port %s cannot be opened (%s). Is another program using it?", port, error)
        sys.exit(1)
    threading.Thread(target=_serve, args=(server, listener, logger), name="tiknova-server", daemon=True).start()

    splash.update(85, "Connecting to TikTok...")
    server.start_background()

    splash.update(95, "Opening TikNova...")
    if args.no_window or not _open_window(url, splash):
        splash.close()
        print(f"TikNova is running: {url}  (press Ctrl+C to stop)")
        try:
            if not args.no_window:
                with app.app_context():
                    settings = get_settings()
                    size = settings.window_width or 1280, settings.window_height or 800
                if window.show_in_browser_window(url, *size):
                    logger.info("The window was closed. TikNova shut down.")
                    os._exit(0)
                webbrowser.open(url)
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            pass
    logger.info("TikNova shut down.")
    if window.IS_LINUX:
        os._exit(0)  # Qt's engine and the server's threads would otherwise get in each other's way while Python ends


if __name__ == "__main__":
    main()
