"""Wheel of fortune. The server picks the winner; every overlay shows the same spin."""
import json
import queue
import random
import re
import threading
import time

from .core import LiveEvent, app, as_int, body, cfg_get, cfg_set, db, emit, fail, logger, ok

DEFAULTS = {
    "segments": [
        {"label": "100 Coins", "color": "#f5b301", "weight": 1},      # deep colours: they carry the golden trim of the wheel
        {"label": "Free Song", "color": "#0ea5a4", "weight": 1},
        {"label": "Shoutout", "color": "#2563eb", "weight": 1},
        {"label": "Try Again", "color": "#e11d48", "weight": 1},
        {"label": "VIP Role", "color": "#7c3aed", "weight": 1},
        {"label": "Spin Again", "color": "#0891b2", "weight": 1},
    ],
    "auto_hide": False,
    "spin_seconds": 6,
    "announce": False,
    "look": "gold",
}
LOOKS = ("gold", "neon", "candy", "wood", "minimal")     # how the wheel is drawn; templates/overlays/wheel.html knows each of them
RESULT_HOLD_SECONDS = 4
_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")

_spins: "queue.Queue[str | None]" = queue.Queue()
_rng = random.SystemRandom()
_state = {"spinning": False}


def config() -> dict:
    return cfg_get("wheel", DEFAULTS)


def _clean_segments(raw) -> list[dict]:
    segments = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        label = str(item.get("label", "")).strip()[:40]
        if not label:
            continue
        color = item.get("color") if _COLOR.match(str(item.get("color", ""))) else "#6366f1"
        segments.append({"label": label, "color": color, "weight": as_int(item.get("weight"), 1, 1, 100),
                         "rule_id": as_int(item.get("rule_id"), 0, 0) or None,
                         "coins": as_int(item.get("coins"), 0, 0, 1_000_000_000)})
    return segments[:24]


def save(data: dict) -> dict:
    current = config()
    if "segments" in data:
        segments = _clean_segments(data["segments"])
        if len(segments) < 2:
            raise ValueError("The wheel needs at least two segments.")
        current["segments"] = segments
    if "auto_hide" in data:
        current["auto_hide"] = bool(data["auto_hide"])
    if "announce" in data:
        current["announce"] = bool(data["announce"])
    if "spin_seconds" in data:
        current["spin_seconds"] = as_int(data["spin_seconds"], 6, 2, 20)
    if data.get("look") in LOOKS:
        current["look"] = data["look"]
    cfg_set("wheel", current)
    emit("wheel_updated", current)
    return current


def pick(segments: list[dict]) -> tuple[int, float]:
    """Choose a segment by weight. Returns its index and the angle (degrees,
    clockwise from the start of segment 0) the pointer comes to rest on."""
    total = sum(s["weight"] for s in segments)
    roll = _rng.uniform(0, total)
    start = 0.0
    for index, segment in enumerate(segments):
        end = start + segment["weight"]
        if roll <= end or index == len(segments) - 1:
            span = segment["weight"] / total * 360
            begin = start / total * 360
            return index, begin + span * _rng.uniform(0.15, 0.85)
        start = end
    return 0, 0.0


def spin(triggered_by: str | None = None, username: str | None = None) -> None:
    """Queue a spin. Spins run one after another, never on top of each other.
    ``username`` is the viewer who gets a segment's coin prize."""
    _spins.put((triggered_by or "", username or ""))


def _run_spin(triggered_by: str, username: str = "") -> None:
    from . import tts  # late import: tts is optional for a spin

    with app.app_context():
        current = config()
        segments = current["segments"]
        index, angle = pick(segments)
        winner = segments[index]
        duration = as_int(current.get("spin_seconds"), 6, 2, 20)
        _state["spinning"] = True
        emit("wheel_spin", {
            "segments": segments,
            "index": index,
            "label": winner["label"],
            "color": winner["color"],
            "target_angle": round(angle, 3),
            "turns": _rng.randint(5, 8),
            "duration_ms": duration * 1000,
            "hold_ms": RESULT_HOLD_SECONDS * 1000,
            "triggered_by": triggered_by,
            "auto_hide": current["auto_hide"],
            "look": current.get("look") if current.get("look") in LOOKS else "gold",
        })
    time.sleep(duration + 0.2)
    with app.app_context():
        result = {"label": winner["label"], "color": winner["color"], "triggered_by": triggered_by}
        emit("wheel_result", result)
        db.session.add(LiveEvent(event_type="wheel", username=triggered_by or None, data_json=json.dumps(result)))
        db.session.commit()
        emit("live_event", {"type": "wheel", "username": triggered_by, "nickname": triggered_by, "label": winner["label"]})
        if current.get("announce"):
            tts.speak(f"The wheel landed on {winner['label']}")
        if winner.get("coins") and username:  # a coin prize for the viewer who spun
            from . import economy
            economy.earn(username, winner["coins"], "wheel prize", counts_for_level=False)
            db.session.commit()
        if winner.get("rule_id"):  # Wheel of Actions: the segment runs one of the streamer's rules
            from . import actions
            actions.run_rule(winner["rule_id"], {"type": "wheel", "username": triggered_by, "nickname": triggered_by or "The wheel",
                                                 "avatar_url": "", "roles": {}, "message": winner["label"]})
    time.sleep(RESULT_HOLD_SECONDS)
    _state["spinning"] = False


def _worker() -> None:
    while True:
        triggered_by, username = _spins.get()
        try:
            _run_spin(triggered_by, username)
        except Exception:  # noqa: BLE001
            logger.exception("Wheel spin failed")
            _state["spinning"] = False


def start_background() -> None:
    threading.Thread(target=_worker, name="tiknova-wheel", daemon=True).start()


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/wheel", methods=["GET", "POST"])
def api_wheel():
    from flask import request
    if request.method == "POST":
        try:
            return ok(wheel=save(body()))
        except ValueError as error:
            return fail(str(error))
    return ok(wheel=config(), spinning=_state["spinning"])


@app.route("/api/wheel/spin", methods=["POST"])
def api_wheel_spin():
    spin(str(body().get("triggered_by") or "")[:60])
    return ok(queued=_spins.qsize())
