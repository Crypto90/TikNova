"""TikNova launcher.

Starts the local server and opens the dashboard in its own window. Run with
``--no-window`` to get only the server (the dashboard then opens in the
browser), which is also how the app runs where no window toolkit exists.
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


def _on_a_screen(webview, x, y, width) -> bool:
    """Whether the title bar of a window at this place can be reached on one of the screens there are now."""
    if x is None or y is None:
        return False
    try:
        return any(s.x - width + 120 <= x <= s.x + s.width - 120 and s.y - 10 <= y <= s.y + s.height - 60 for s in webview.screens)
    except Exception:  # noqa: BLE001 - no toolkit: there will be no window either
        return False


def _open_window(url: str, splash) -> bool:
    """Show the dashboard in a native window. Returns False if that is not possible here."""
    try:
        import webview
    except Exception:  # noqa: BLE001 - pywebview missing or no GUI backend
        return False
    from tiknova.core import app, db, get_settings, logger

    with app.app_context():
        settings = get_settings()
        width, height = settings.window_width or 1280, settings.window_height or 800
        x, y = settings.window_x, settings.window_y
    if width < 400 or height < 300:
        width, height = 1280, 800
    if not _on_a_screen(webview, x, y, width):      # a screen that is gone, or a place stored while the window was minimised
        x = y = None                                # centred
    shown = threading.Event()
    try:
        webview.settings["ALLOW_DOWNLOADS"] = True  # for "Save setup to a file"
        window = webview.create_window(WINDOW_TITLE, url, width=width, height=height, x=x, y=y, min_size=(480, 360), text_select=True)
    except Exception as error:  # noqa: BLE001
        logger.warning("No window can be opened here (%s); using the browser", error)
        return False

    def on_shown():
        shown.set()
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
                width, height, x, y = window.width, window.height, window.x, window.y
                if width < 400 or height < 300 or x <= -10000:      # minimised: Windows then says -32000 and 160 by 28
                    return
                settings = get_settings()
                settings.window_width, settings.window_height, settings.window_x, settings.window_y = width, height, x, y
                db.session.commit()
        except Exception as error:  # noqa: BLE001
            logger.error("Could not save the window position: %s", error)

    window.events.shown += on_shown
    window.events.closing += on_closing
    splash.update(100, "Ready!")
    time.sleep(0.3)
    splash.close()
    try:
        webview.start()
    except Exception as error:  # noqa: BLE001 - e.g. Linux without GTK or Qt for Python
        if shown.is_set():
            logger.error("The window closed with an error: %s", error)
            return True
        logger.warning("No window can be opened here (%s); using the browser", error)
        return False
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="TikNova - TikTok LIVE companion")
    parser.add_argument("--no-window", action="store_true", help="run the server only and use the browser")
    parser.add_argument("--port", type=int, default=None, help="port to serve on (default: 5000 or the next free one)")
    parser.add_argument("--data-dir", default=None, help="folder for the database and files (default: the user's app data folder)")
    parser.add_argument("--after-update", action="store_true", help=argparse.SUPPRESS)  # set by the updater when it restarts the app
    args, _unknown = parser.parse_known_args()
    if args.data_dir:
        os.environ["TIKNOVA_DATA_DIR"] = args.data_dir

    _usable_output()
    lock = _single_instance(wait_seconds=40 if args.after_update else 0)  # noqa: F841 - must stay referenced
    splash = _splash(not args.no_window)
    splash.update(10, "Starting...")

    from tiknova import server
    from tiknova.core import logger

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
        if not args.no_window:
            webbrowser.open(url)
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            pass
    logger.info("TikNova shut down.")


if __name__ == "__main__":
    main()
