"""TikNova's own window as the control panel beside a game, on Windows (cockpit.py): it is laid over the screen of the game, behind the game, and
put back exactly where it was.

The program of the game brings it to the front, because Windows lets only the program that is there do that (``give`` in gamewindow.py). As long
as it is the panel, Windows leaves it out of every copy of the screen. That mark only the program that owns a window can set, so it is done here
and not by one of the helpers. It is set and read back **before** the page turns into the panel (``hide``), and taken off when everything is back.
When the game goes away under the panel, TikNova stays in front, and the mark stays with it until the streamer goes somewhere else (``settle``).

What is changed of the window are two things, and only what was changed is given back: its frame (GameWindow.Fill does the same for a game that
fills the screen), and WS_POPUP. The latter because the panel covers LIVE Studio completely: a Chromium browser that finds itself covered by an
ordinary window stops drawing, and with it the phone preview would stand still (the class Cover in windows/PreviewWindow.cs exists for that).
"""
import ctypes
import os
import threading

from . import previewwindow
from .core import logger

UNSEEN = 0x11                                        # WDA_EXCLUDEFROMCAPTURE, since Windows 10 version 2004
FRAME, POPUP = 0x00CF0000, 0x80000000
SAME_SIZE, SAME_PLACE, SAME_ORDER, ASLEEP, NEW_FRAME = 0x0001, 0x0002, 0x0004, 0x0010, 0x0020
_lock = threading.RLock()                            # one move after the other. The thread of the window itself must never wait for it: a move waits for that thread
_was: dict | None = None                             # how the window was before it became the panel
_kept = 0                                            # TikNova's window, when it is no panel any more and has its mark all the same
_stuck = False                                       # because Windows did not take it off the last time


class Rect(ctypes.Structure):
    _fields_ = [("left", ctypes.c_int), ("top", ctypes.c_int), ("right", ctypes.c_int), ("bottom", ctypes.c_int)]

    def all(self) -> tuple[int, int, int, int]:
        return self.left, self.top, self.right, self.bottom


class Placement(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint), ("flags", ctypes.c_uint), ("show", ctypes.c_uint), ("least", ctypes.c_int * 2), ("most", ctypes.c_int * 2), ("normal", Rect)]


class Screen(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint), ("all", Rect), ("free", Rect), ("flags", ctypes.c_uint)]


_library = None


def _system():
    """What is needed of Windows. The tests put a made-up one here."""
    global _library
    if _library is None:
        library, window, number = ctypes.WinDLL("user32", use_last_error=True), ctypes.c_void_p, ctypes.c_int
        for name, answer, *takes in (("GetForegroundWindow", window), ("GetWindow", window, window, ctypes.c_uint), ("GetWindowDisplayAffinity", number, window, ctypes.POINTER(ctypes.c_uint)),
                                     ("GetWindowLongPtrW", ctypes.c_ssize_t, window, number), ("GetWindowPlacement", number, window, ctypes.POINTER(Placement)), ("GetWindowRect", number, window, ctypes.POINTER(Rect)),
                                     ("GetWindowThreadProcessId", ctypes.c_uint, window, ctypes.POINTER(ctypes.c_uint)), ("GetMonitorInfoW", number, window, ctypes.POINTER(Screen)), ("IsIconic", number, window),
                                     ("IsWindow", number, window), ("MonitorFromRect", window, ctypes.POINTER(Rect), ctypes.c_uint), ("MonitorFromWindow", window, window, ctypes.c_uint),
                                     ("GetDpiForWindow", ctypes.c_uint, window), ("SetWindowDisplayAffinity", number, window, ctypes.c_uint), ("SetWindowLongPtrW", ctypes.c_ssize_t, window, number, ctypes.c_ssize_t),
                                     ("DisableProcessWindowsGhosting", None), ("SetWindowPlacement", number, window, ctypes.POINTER(Placement)), ("SetWindowPos", number, window, window, number, number, number, number, ctypes.c_uint), ("ShowWindow", number, window, number)):
            function = getattr(library, name)
            function.restype, function.argtypes = answer, takes
        _library = library
    return _library


def _hidden(system, window: int) -> bool:
    """Whether Windows leaves the window out of every copy of the screen. It is asked for that, and then believed only what it says."""
    mark = ctypes.c_uint()
    return bool(system.SetWindowDisplayAffinity(window, UNSEEN) and system.GetWindowDisplayAffinity(window, ctypes.byref(mark)) and mark.value == UNSEEN)


def _screen(system, monitor) -> Screen:
    screen = Screen()
    screen.size = ctypes.sizeof(Screen)
    system.GetMonitorInfoW(monitor, ctypes.byref(screen))
    return screen


def _rect(system, window: int) -> Rect:
    box = Rect()
    system.GetWindowRect(window, ctypes.byref(box))
    return box


def handle() -> int:
    return previewwindow.owner() or 0


def front() -> int:
    """The window that has the keyboard."""
    return _system().GetForegroundWindow() or 0


def in_front() -> bool:
    """Whether a window of TikNova itself has the keyboard."""
    process, window = ctypes.c_uint(), front()
    return bool(window and _system().GetWindowThreadProcessId(window, ctypes.byref(process)) and process.value == os.getpid())


def fills(window: int) -> bool:
    """Whether a window covers its whole screen, the taskbar included."""
    system = _system()
    box, screen = _rect(system, window).all(), _screen(system, system.MonitorFromWindow(window, 2)).all.all()
    return box[0] <= screen[0] and box[1] <= screen[1] and box[2] >= screen[2] and box[3] >= screen[3]


def _behind(system, mine: int) -> int:
    """The window TikNova lies behind, 0 when it is the first. Its own small windows always lie over it and say nothing."""
    above = system.GetWindow(mine, 3) or 0
    while above and system.GetWindow(above, 4) == mine:
        above = system.GetWindow(above, 3) or 0
    return above


def _below(system, window: int, other: int) -> bool:
    """Whether ``window`` lies further back than ``other``."""
    while other:
        other = system.GetWindow(other, 2) or 0
        if other == window:
            return True
    return False


def hide(over: int) -> str:
    """The first step, before anything of the panel can be seen: remember how TikNova's window is, and take it out of every copy of the screen.
    ``over`` is the window of the game. Returns "", or why there can be no panel: "mark" (Windows does not hide it) or "gone" (one of the two is not there)."""
    global _was, _kept
    system, mine = _system(), handle()
    if not mine or not system.IsWindow(over):
        return "gone"
    with _lock:
        if _was:
            return ""
        system.DisableProcessWindowsGhosting()       # should TikNova hang, Windows would lay a copy of the panel over it that has no mark
        placement = Placement()
        placement.size = ctypes.sizeof(Placement)
        system.GetWindowPlacement(mine, ctypes.byref(placement))
        was = {"window": mine, "over": over, "box": _rect(system, mine).all(), "placement": placement, "behind": _behind(system, mine), "small": bool(system.IsIconic(mine))}
        if not _hidden(system, mine):
            _seen(system, mine)
            return "mark"
        _was, _kept = was, 0
    return ""


def lay(whole: bool) -> str:
    """After ``hide``: lay TikNova's window over the screen of the game, just behind it: over all of it, or without the taskbar. Returns "", or why not, like ``hide``."""
    with _lock:
        was, system = _was, _system()
        if not was or not system.IsWindow(was["window"]) or not system.IsWindow(was["over"]):
            return "gone"
        mine, over = was["window"], was["over"]
        if was["small"]:
            system.ShowWindow(mine, 4)               # shown again, without the keyboard
        style = system.GetWindowLongPtrW(mine, -16)
        was.update(taken=style & FRAME, given=POPUP & ~style)
        system.SetWindowLongPtrW(mine, -16, _signed(style & ~FRAME | POPUP))
        screen = _screen(system, system.MonitorFromWindow(over, 2))
        left, top, right, bottom = (screen.all if whole else screen.free).all()
        _put(system, mine, over, (left, top, right, bottom), 0)
        if not _hidden(system, mine):                # shown and changed: asked once more
            restore()
            return "mark"
    return ""


def _put(system, mine: int, behind: int, box: tuple[int, int, int, int], order: int) -> None:
    """Lay the window there. Twice, if need be: on a screen with another scaling it may take a size of its own on the way."""
    left, top, right, bottom = box
    for _ in range(2):
        system.SetWindowPos(mine, behind, left, top, right - left, bottom - top, ASLEEP | NEW_FRAME | order)
        if _rect(system, mine).all() == box:
            return


def _signed(style: int) -> int:
    """The bits of a window as Windows takes them: a number with a sign, in 32 bits."""
    style &= 0xFFFFFFFF
    return style - (1 << 32) if style & POPUP else style


def restore(stays: bool = False) -> bool:
    """Everything as it was before ``hide``, without the keyboard, and the mark goes last. ``stays``: the game is gone and the streamer is in the panel, so
    TikNova stays where she sees it, at its old place. A moment ago nobody else could see it, so then the mark stays as well, and the answer is True."""
    global _was, _kept
    with _lock:
        was, _was = _was, None
        if not was or not _system().IsWindow(was["window"]):
            return False
        system, mine = _system(), was["window"]
        if "taken" in was:                           # it was laid somewhere else
            _place(system, mine, was, stays)
        if stays:
            _kept = mine
        else:
            _seen(system, mine)
        return stays


def _place(system, mine: int, was: dict, stays: bool) -> None:
    """The frame, the old place and the old order, and minimised again if it was."""
    style = system.GetWindowLongPtrW(mine, -16)
    system.SetWindowLongPtrW(mine, -16, _signed((style | was["taken"]) & ~was["given"]))
    placement, order = was["placement"], SAME_ORDER if stays else 0
    behind = was["behind"] if was["behind"] and system.IsWindow(was["behind"]) and _below(system, was["behind"], was["over"]) else was["over"]      # never over the game
    if stays or not system.IsWindow(behind):
        behind, order = 0, SAME_ORDER
    if was["small"] or system.IsIconic(mine):        # Windows counts this place by itself, so it is given back as it came
        if not was["small"] and placement.show == 3:
            placement.flags |= 2                     # minimised only while it was the panel: opened again it fills the screen as before (WPF_RESTORETOMAXIMIZED)
        placement.show = 4 if stays else 7           # shown, for the game is gone, or minimised. The keyboard stays where it is
        if stays:
            placement.normal = Rect(*_on_a_screen(system, mine, placement.normal))
        system.SetWindowPos(mine, behind, 0, 0, 0, 0, SAME_SIZE | SAME_PLACE | ASLEEP | NEW_FRAME | order)
        system.SetWindowPlacement(mine, ctypes.byref(placement))
    else:
        _put(system, mine, behind, _on_a_screen(system, mine, Rect(*was["box"])), order)


def _seen(system, window: int) -> bool:
    """Into recordings again, like every window. If Windows does not do it, ``settle`` tries it once more."""
    global _kept, _stuck
    done, before = bool(system.SetWindowDisplayAffinity(window, 0)), _stuck
    _stuck = not done
    if not done:
        _kept = window
        if not before:
            logger.warning("The mark against recordings stays on TikNova's window for now: Windows does not take it off")
    return done


def settle() -> bool:
    """Take off the mark that is left, once the streamer is somewhere else. True when that has just happened."""
    global _kept
    with _lock:
        if not _kept or not front() or in_front():   # between two windows there is a moment without any
            return False
        if not _system().IsWindow(_kept) or _seen(_system(), _kept):
            _kept = 0
        return not _kept


def _on_a_screen(system, mine: int, box: Rect) -> tuple[int, int, int, int]:
    """The same size, where it can be reached: at its place if there is a screen, else in the middle of the one it lies on now."""
    if system.MonitorFromRect(ctypes.byref(box), 0):
        return box.all()
    left, top, right, bottom = _screen(system, system.MonitorFromWindow(mine, 2)).free.all()
    wide, high = min(box.right - box.left, right - left), min(box.bottom - box.top, bottom - top)
    return (left + (right - left - wide) // 2, top + (bottom - top - high) // 2, left + (right - left - wide) // 2 + wide, top + (bottom - top - high) // 2 + high)


def before() -> dict | None:
    """Where TikNova's window belongs while it is the panel, counted like pywebview does (in dots, divided by how much Windows enlarges them).
    Empty when it was minimised, None when it is no panel. The thread of the window asks, so it does not take the lock."""
    was = _was
    if not was:
        return None
    if was["small"]:
        return {}
    scale = max(96, _system().GetDpiForWindow(was["window"])) / 96
    left, top, right, bottom = was["box"]
    return {"x": round(left / scale), "y": round(top / scale), "width": round((right - left) / scale), "height": round((bottom - top) / scale)}


def forget() -> None:
    """The window is gone, or a test begins. The thread of the window says so, so it does not take the lock either."""
    global _was, _kept
    _was, _kept = None, 0
