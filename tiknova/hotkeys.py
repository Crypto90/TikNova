"""Global hotkeys: press a key combination anywhere on the computer to run a rule,
for example to play a sound like on a soundboard.

Uses the same key names as the keystroke action (``ctrl+alt+1``). Where the
system does not allow listening to keys, the list is still kept and the
dashboard says why it is not active.
"""
import sys
import threading

from flask import request

from . import actions, keys
from .core import app, as_int, body, cfg_get, cfg_set, fail, logger, ok

READY_SECONDS = 3
_lock = threading.Lock()
_listener = None
_status = {"active": False, "reason": "No hotkeys set."}

_PYNPUT = {"ctrl": "<ctrl>", "shift": "<shift>", "alt": "<alt>", "cmd": "<cmd>"}


def to_pynput(text: str) -> str:
    """``ctrl+alt+1`` -> ``<ctrl>+<alt>+1`` (one combination, no sequences)."""
    steps = keys.parse(text)
    if len(steps) != 1:
        raise keys.KeyError_("A hotkey is one combination, without commas.")
    parts = []
    for kind, name in steps[0]:
        parts.append(_PYNPUT[name] if kind == "mod" else name if kind == "char" else "<" + name + ">")
    return "+".join(parts)


def entries() -> list[dict]:
    return cfg_get("hotkeys").get("list") or []


def _run(rule_id: int) -> None:
    with app.app_context():
        actions.run_rule(rule_id, actions.by_hand("hotkey"))


def _wait_for(listener) -> None:
    """Until it really listens. One that is stopped before that does not notice it and would go on beside the next one."""
    waiting = threading.Thread(target=listener.wait, name="tiknova-hotkeys-ready", daemon=True)
    waiting.start()
    waiting.join(READY_SECONDS)


def restart() -> dict:
    """(Re)start listening with the stored list. Needs an app context."""
    global _listener
    with _lock:
        if _listener is not None:
            try:
                _listener.stop()
            except Exception:  # noqa: BLE001
                pass
            _listener = None
        wanted = entries()
        if not wanted:
            _status.update(active=False, reason="No hotkeys set.")
            return dict(_status)
        try:
            from pynput import keyboard
            mapping = {to_pynput(item["keys"]): (lambda rule_id=item["rule_id"]: _run(rule_id)) for item in wanted}
            _listener = keyboard.GlobalHotKeys(mapping)
            _listener.daemon = True
            with keys.layout_lock:
                _listener.start()
                _wait_for(_listener)
            _status.update(active=True, reason="")
        except Exception as error:  # noqa: BLE001 - no display, no permission, missing package
            logger.warning("Hotkeys are not active: %s", error)
            _listener = None
            _status.update(active=False, reason=f"This system does not allow listening for keys ({error.__class__.__name__}).")
        if sys.platform == "darwin" and not keys.may_listen():       # the listener runs all the same, but hears nothing
            _status.update(active=False, reason="TikNova may not hear keys on this Mac yet. Allow it in the System Settings under Privacy & Security, "
                                                "Input Monitoring (or Accessibility), then start TikNova again.")
        return dict(_status)


def status() -> dict:
    """Whether hotkeys work right now. On a Mac the permission may come while TikNova runs. Needs an app context."""
    if _listener is not None and _status["active"] != keys.may_listen():
        return restart()
    return dict(_status)


def drop_rule(rule_id: int) -> None:
    """A rule was deleted: its keys are free again. Needs an app context."""
    kept = [item for item in entries() if item["rule_id"] != rule_id]
    if len(kept) < len(entries()):
        cfg_set("hotkeys", {"list": kept})
        restart()


def start_background() -> None:
    with app.app_context():
        if entries():
            restart()


@app.route("/api/hotkeys", methods=["GET", "POST"])
def api_hotkeys():
    if request.method == "POST":
        cleaned, seen = [], set()
        for item in body().get("list") or []:
            if not isinstance(item, dict):
                continue
            text, rule_id = str(item.get("keys") or "").strip().lower(), as_int(item.get("rule_id"), 0, 0)
            if not text or not rule_id:
                continue
            try:
                combo = to_pynput(text)
            except keys.KeyError_ as error:
                return fail(f'"{text}": {error}')
            if combo in seen:
                return fail(f'"{text}" is used twice.')
            seen.add(combo)
            cleaned.append({"keys": text, "rule_id": rule_id})
        cfg_set("hotkeys", {"list": cleaned[:40]})
        restart()
    return ok(list=entries(), status=status())
