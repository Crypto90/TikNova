"""Opens real windows with pywebview, moves them, fills the screen with one, and says whether they come back where they were.

Run by test_round2_app.py in a process of its own, because the toolkit wants the main thread. Ends with 0 when all is well, 1 when a
window came back somewhere else, and 3 where no window can be opened."""
import os
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import webview  # noqa: E402

from tiknova import window as desktop  # noqa: E402

PAGE = "<body style='background:#050917'></body>"
result = {"code": 3, "said": "nothing was shown within 60 seconds"}


def settled(window, size=None):
    """Its place once it has stopped changing: a system may move a new window a moment after it is shown, and a slow one takes a while to
    begin with what it was told, so after a change it is waited for the size it was given."""
    last = None
    for _ in range(60):
        time.sleep(.25)
        now = desktop.place_of(webview, window)
        if now and now == last and (not size or abs(now["width"] - size[0]) <= 2 and abs(now["height"] - size[1]) <= 2):
            return now
        last = now
    return last


def opened(**place):
    window = webview.create_window("A game", html=PAGE, min_size=(360, 360), background_color="#050917", **place)
    assert window.events.shown.wait(40), "a second window did not appear"
    return window, settled(window)


def check(main):
    try:
        if not main.events.shown.wait(40):
            return
        result.update(code=1, said="it took too long")
        window, _place = opened(width=640, height=480)
        window.move(90, 80)
        window.resize(560, 420)
        place = settled(window, (560, 420))
        print("moved to", place, "screens", desktop._screens(webview))
        assert place and abs(place["width"] - 560) <= 2 and abs(place["height"] - 420) <= 2, "it did not take the size it was given"
        for turn in range(3):
            window.destroy()
            time.sleep(.5)
            window, again = opened(**desktop.as_it_was(webview, place))
            print("again", turn, again)
            assert again and all(abs(again[key] - place[key]) <= 1 for key in place), f"it was at {place} and came back at {again}"
            place = again
        window.toggle_fullscreen()
        time.sleep(3)
        filled = desktop.place_of(webview, window)
        print("filling the screen", window.width, window.height, filled)
        assert filled is None, "a window that fills the screen was taken for one with a place"
        result.update(code=0, said="all windows came back")
    except Exception as error:  # noqa: BLE001 - told below
        result.update(code=1, said=repr(error))
    finally:
        leave()


def leave():
    print(result["said"], flush=True)
    os._exit(result["code"])                      # without waiting for the toolkit, which may hang while a window fills the screen


if __name__ == "__main__":
    threading.Timer(200, leave).start()
    try:
        first = webview.create_window("TikNova", html=PAGE, width=500, height=400)
        webview.start(check, first, **desktop.start_options())
    except Exception as error:  # noqa: BLE001 - a Linux without a window toolkit
        result["said"] = repr(error)
    leave()
