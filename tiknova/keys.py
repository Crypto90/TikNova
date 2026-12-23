"""Keystroke simulation: let an event press keys in the focused window (a game).

A keystroke is written like ``f9``, ``ctrl+shift+a`` or as several steps
separated by commas: ``w, w, space``.
"""
import importlib
import sys
import threading
import time

_MODIFIERS = {
    "ctrl": "ctrl", "control": "ctrl", "strg": "ctrl",
    "shift": "shift", "umschalt": "shift", "maj": "shift", "mayús": "shift", "mayus": "shift", "maiusc": "shift",      # as other keyboards name it
    "alt": "alt", "option": "alt",
    "cmd": "cmd", "win": "cmd", "super": "cmd", "meta": "cmd", "windows": "cmd",
}
_SPECIAL = {
    "enter": "enter", "return": "enter", "space": "space", "spacebar": "space",
    "leertaste": "space", "espace": "space", "espacio": "space", "espaço": "space", "spazio": "space", "tab": "tab",
    "esc": "esc", "escape": "esc", "backspace": "backspace", "delete": "delete", "del": "delete",
    "insert": "insert", "ins": "insert", "home": "home", "end": "end",
    "pageup": "page_up", "pgup": "page_up", "pagedown": "page_down", "pgdn": "page_down",
    "up": "up", "down": "down", "left": "left", "right": "right",
    "capslock": "caps_lock", "printscreen": "print_screen", "pause": "pause",
}
_SPECIAL.update({f"f{n}": f"f{n}" for n in range(1, 25)})

_lock = threading.Lock()
_controller = None


class KeyError_(ValueError):
    """The keystroke text could not be understood."""


def parse(text: str) -> list[list[tuple[str, str]]]:
    """Turn ``"ctrl+shift+a, f9"`` into steps of ``(kind, name)`` pairs, where
    kind is ``mod``, ``special`` or ``char``. Raises ``KeyError_`` on nonsense."""
    steps = []
    for raw_step in (text or "").replace("、", ",").replace("，", ",").split(","):
        raw_step = raw_step.strip()
        if not raw_step:
            continue
        keys = []
        parts = ["+"] if raw_step == "+" else [p.strip() for p in raw_step.split("+")]
        for part in parts:
            lowered = part.lower()
            if not part:
                raise KeyError_(f'"{raw_step}" has an empty key.')
            if lowered in _MODIFIERS:
                keys.append(("mod", _MODIFIERS[lowered]))
            elif lowered in _SPECIAL:
                keys.append(("special", _SPECIAL[lowered]))
            elif len(part) == 1:
                keys.append(("char", lowered))
            else:
                raise KeyError_(f'Unknown key "{part}".')
        if not any(kind != "mod" for kind, _ in keys):
            raise KeyError_(f'"{raw_step}" needs a key besides the modifiers.')
        steps.append(keys)
    if not steps:
        raise KeyError_("No keystroke given.")
    if len(steps) > 20:
        raise KeyError_("At most 20 steps per keystroke.")
    return steps


# Whoever listens for keys or presses them looks up first which key has which letter. macOS ends the whole program when two threads
# do that at the same moment, so everybody who does holds this lock until it is over.
layout_lock = threading.Lock()


def _mac_allows(library: str, question: str) -> bool:
    """macOS gives no error when a program may not press or hear keys, it just does nothing. So ask it."""
    if sys.platform != "darwin":
        return True
    try:
        return bool(getattr(importlib.import_module(library), question)())
    except Exception:  # noqa: BLE001 - an old macOS cannot be asked
        return True


def may_press() -> bool:
    return _mac_allows("HIServices", "AXIsProcessTrusted")


def may_listen() -> bool:
    """Listening is allowed by Input Monitoring or by Accessibility; this question knows both."""
    return _mac_allows("Quartz", "CGPreflightListenEventAccess")


def available() -> tuple[bool, str]:
    try:
        from pynput import keyboard  # noqa: F401
    except Exception as error:  # noqa: BLE001 - e.g. no display on Linux
        return False, f"Keystrokes are not available on this system ({error.__class__.__name__})."
    if not may_press():
        return False, "TikNova may not press keys on this Mac yet. Allow it in the System Settings under Privacy & Security, Accessibility, then start TikNova again."
    return True, ""


def press(text: str, hold_ms: int = 60) -> None:
    """Press the keystroke. Raises ``KeyError_`` for bad text or ``RuntimeError``
    when the system cannot send keys."""
    global _controller
    steps = parse(text)
    usable, reason = available()
    if not usable:
        raise RuntimeError(reason)
    from pynput.keyboard import Controller, Key

    def resolve(kind: str, name: str):
        return name if kind == "char" else getattr(Key, name)

    hold = max(10, min(5000, int(hold_ms))) / 1000
    with _lock:
        if _controller is None:
            with layout_lock:
                _controller = Controller()
        for keys in steps:
            resolved = [resolve(kind, name) for kind, name in keys]
            pressed = []
            try:
                for key in resolved:
                    _controller.press(key)
                    pressed.append(key)
                time.sleep(hold)
            finally:
                for key in reversed(pressed):
                    _controller.release(key)
            time.sleep(0.03)
