"""Wheel of fortune. The server picks the winner; every overlay shows the same spin.

Spins run one after another. The ones that wait are stored, because viewers paid for them: after a restart the wheel goes on
with them. What waited since the last stream is not spun into the next one: a price in coins goes back by itself, and spins
without one (a gift paid for them) wait until the streamer spins or clears them.
"""
import json
import random
import re
import threading
import time

from . import economy, i18n
from .core import SECOND_DOOR, LiveEvent, app, as_int, body, cfg_get, cfg_set, db, emit, fail, logger, ok
from .state import avatar_for

DEFAULTS = {
    "segments": [
        {"label": "100 Coins", "color": "#f5b301", "weight": 1, "coins": 100},      # deep colours: they carry the golden trim of the wheel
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
CHANCE_MOST = 100_000
PHONE_MOST = 20                                          # spins that wait: a phone adds none beyond them, each one takes ten seconds
STILL_WANTED_SECONDS = 600      # closed for longer than this: the waiting spins belong to a stream that is over
_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")

_lock = threading.RLock()       # the list of waiting spins
_more = threading.Event()       # there may be something to spin
_rng = random.SystemRandom()
_state = {"spinning": False, "running": 0}      # running: the number of the spin that is on show, which is still in the list


def config() -> dict:
    return cfg_get("wheel", DEFAULTS)


def _chance(value) -> int | float:
    """How likely a segment is next to the others. 0 means never; 0.5 is half as likely as 1."""
    try:
        number = round(min(CHANCE_MOST, max(0.0, float(value))), 3)
    except (TypeError, ValueError):
        return 1
    return int(number) if number == int(number) else number


def _clean_segments(raw) -> list[dict]:
    segments = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        label = str(item.get("label", "")).strip()[:40]
        if not label:
            continue
        color = item.get("color") if _COLOR.match(str(item.get("color", ""))) else "#6366f1"
        segments.append({"label": label, "color": color, "weight": _chance(item.get("weight", 1)),
                         "rule_id": as_int(item.get("rule_id"), 0, 0) or None,
                         "coins": as_int(item.get("coins"), 0, 0, 1_000_000_000)})
    return segments[:24]


def save(data: dict) -> dict:
    current = config()
    if "segments" in data:
        segments = _clean_segments(data["segments"])
        if len(segments) < 2:
            raise ValueError("The wheel needs at least two segments.")
        if not any(segment["weight"] for segment in segments):
            raise ValueError("At least one segment needs a chance above 0.")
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


def drop_rule(rule_id: int) -> None:
    """A rule was deleted: no segment runs it any more. Needs an app context."""
    segments = cfg_get("wheel").get("segments") or []
    if any(segment.get("rule_id") == rule_id for segment in segments):
        save({"segments": [dict(segment, rule_id=None) if segment.get("rule_id") == rule_id else segment for segment in segments]})


def pick(segments: list[dict]) -> tuple[int, float]:
    """Choose a segment by weight. Returns its index and the angle (degrees,
    clockwise from the start of segment 0) the pointer comes to rest on."""
    total = sum(s["weight"] for s in segments)
    roll = _rng.uniform(0, total)
    start = 0.0
    last = max((index for index, segment in enumerate(segments) if segment["weight"]), default=0)
    for index, segment in enumerate(segments):
        end = start + segment["weight"]
        if segment["weight"] and (roll <= end or index == last):
            span = segment["weight"] / total * 360
            begin = start / total * 360
            return index, begin + span * _rng.uniform(0.15, 0.85)
        start = end
    return 0, 0.0


def _stored() -> dict:
    return cfg_get("wheel_waiting", {"list": [], "at": 0.0})


def waiting() -> list[dict]:
    return _stored()["list"]


def _store_waiting(spins: list[dict]) -> None:
    cfg_set("wheel_waiting", {"list": spins, "at": time.time()})       # at: while spins wait, one is taken out every few seconds
    emit("wheel_waiting", queue_state(), to="dashboard")


def queue_state() -> dict:
    """How many spins wait behind the one on show, and who is left over from the last time."""
    behind = [entry for entry in waiting() if entry["id"] != _state["running"]]
    left = [entry for entry in behind if entry.get("left_over")]
    return {"count": len(behind) - len(left), "left_over": len(left), "names": [entry["by"] for entry in left if entry["by"]][:20]}


def spin(triggered_by: str | None = None, username: str | None = None, paid: int = 0) -> None:
    """Queue a spin. Spins run one after another, never on top of each other. ``username`` is the viewer who gets a segment's
    coin prize, ``paid`` what the spin cost them in coins, which they get back if it never happens. Needs an app context."""
    with _lock:
        spins = waiting()
        number = max([entry["id"] for entry in spins] + [_state["running"]]) + 1
        _store_waiting(spins + [{"id": number, "by": triggered_by or "", "username": username or "", "paid": paid}])
    _more.set()


def _give_back(spins: list[dict]) -> None:
    for entry in spins:
        if entry.get("paid") and entry["username"]:
            economy.earn(entry["username"], entry["paid"], "wheel", counts_for_level=False)
    db.session.commit()


def _take_out(number: int) -> dict | None:
    """A spin leaves the list, once: whoever gets it back here may pay its prize or its price."""
    with _lock:
        spins = waiting()
        entry = next((entry for entry in spins if entry["id"] == number), None)
        if entry:
            _store_waiting([other for other in spins if other is not entry])
        return entry


def leave(usernames) -> None:
    """These viewers are ignored or removed: their waiting spins are not spun, and who paid gets the price back."""
    with _lock:
        spins = waiting()
        gone = [entry for entry in spins if entry["username"] in usernames and entry["id"] != _state["running"]]
        if gone:
            _store_waiting([entry for entry in spins if entry not in gone])
    _give_back(gone)


def clear_waiting() -> int:
    """Nobody wants the waiting spins any more. The one on show is played to its end. Returns how many are gone."""
    with _lock:
        spins = waiting()
        gone = [entry for entry in spins if entry["id"] != _state["running"]]
        _store_waiting([entry for entry in spins if entry["id"] == _state["running"]])
    _give_back(gone)
    return len(gone)


def spin_left_over() -> None:
    """The spins from the last time are wanted after all."""
    with _lock:
        _store_waiting([{key: value for key, value in entry.items() if key != "left_over"} for entry in waiting()])
    _more.set()


def _sort_out(at: float) -> None:
    """After a start. A short break (an update, a crash): the wheel goes on where it was. Otherwise whoever paid in coins gets
    them back, and the spins a gift paid for are left over."""
    with _lock:
        if at - _stored()["at"] <= STILL_WANTED_SECONDS:
            return
        spins = waiting()
        paid = [entry for entry in spins if entry.get("paid") and entry["username"]]
        rest = [dict(entry, left_over=True) for entry in spins if entry not in paid]
        if rest != spins:
            _store_waiting(rest)
    _give_back(paid)


def _run_spin(triggered_by: str, username: str = "", number: int = 0) -> None:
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
        if number:
            _take_out(number)      # from here on it has happened: its prize follows, and it is not spun again after a restart
        if winner.get("coins") and username:  # a coin prize for the viewer who spun
            economy.earn(username, winner["coins"], "wheel prize", counts_for_level=False)
        db.session.add(LiveEvent(event_type="wheel", username=username or triggered_by or None, data_json=json.dumps(result)))
        db.session.commit()
        emit("live_event", {"type": "wheel", "username": username or triggered_by, "nickname": triggered_by, "label": winner["label"]})
        if current.get("announce"):
            tts.speak(i18n.said("The wheel landed on {0}").replace("{0}", winner["label"]))
        if winner.get("rule_id"):  # Wheel of Actions: the segment runs one of the streamer's rules
            from . import actions
            actions.run_rule(winner["rule_id"], {"type": "wheel", "username": username, "nickname": triggered_by or "The wheel",
                                                 "avatar_url": avatar_for(username, None) if username else "", "roles": {}, "message": winner["label"]})
    time.sleep(RESULT_HOLD_SECONDS)
    _state["spinning"] = False


def _next() -> dict | None:
    """The spin that has waited longest."""
    with _lock:
        _more.clear()
        entry = next((entry for entry in waiting() if not entry.get("left_over")), None)
        _state["running"] = entry["id"] if entry else 0
        emit("wheel_waiting", queue_state(), to="dashboard")
        return entry


def _worker() -> None:
    try:
        with app.app_context():
            _sort_out(time.time())
    except Exception:  # noqa: BLE001
        logger.exception("The waiting spins could not be read")
    while True:
        entry = None
        try:
            with app.app_context():
                entry = _next()
            if not entry:
                _more.wait()
                continue
            _run_spin(entry["by"], entry["username"], entry["id"])
        except Exception:  # noqa: BLE001
            logger.exception("Wheel spin failed")
            _state["spinning"] = False
            time.sleep(1)
            if entry:
                _failed(entry["id"])


def _failed(number: int) -> None:
    """A spin that broke off is not tried again and again. If it never came to a prize, its price goes back."""
    try:
        with app.app_context():
            entry = _take_out(number)
            if entry:
                _give_back([entry])
    except Exception:  # noqa: BLE001
        logger.exception("A failed spin could not be taken out")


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
    return ok(wheel=config(), spinning=_state["spinning"], waiting=queue_state(), currency=economy.config_dict()["currency_name"])


@app.route("/api/wheel/spin", methods=["POST"])
def api_wheel_spin():
    from flask import request
    if SECOND_DOOR in request.environ and queue_state()["count"] >= PHONE_MOST:
        return fail("That was too much at once. Try again in a moment.")
    spin(str(body().get("triggered_by") or "")[:60])
    return ok(queued=queue_state()["count"])


@app.route("/api/wheel/waiting/<action>", methods=["POST"])
def api_wheel_waiting(action):
    if action == "clear":
        clear_waiting()
    elif action == "spin":
        spin_left_over()
    else:
        return fail("Unknown action.", 404)
    return ok(waiting=queue_state())
