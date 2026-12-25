"""Goals: progress bars that fill from likes, follows, gift coins, shares or subscribers."""
import collections
import threading
import time

from flask import request

from .core import GoalConfig, app, as_int, body, db, emit, fail, ok

# "viewers" follows the live viewer count, "points" adds up the coins viewers earn,
# "custom" only moves by hand or through a rule (use several as a poll).
TYPES = ("like", "follow", "gift", "share", "subscribe", "viewers", "points", "custom")
STYLES = (
    "modern_cyan", "modern_pink", "minimalist_white", "gradient_fire",
    "gradient_ocean", "pixel_art", "glassmorphism", "cyberpunk", "anime_style", "candy_pop",
)
ON_COMPLETE = ("stay", "repeat", "raise")
# What was counted goes into the database and to the pages at once, but in a rush (a like storm) at most this often. The rest
# waits here for the next event or for the housekeeping, a second at most.
STEPS, STEPS_SECONDS = 8, 2
_lock = threading.Lock()
_waiting: "collections.Counter[str]" = collections.Counter()        # goal type -> counted, but not stored yet
_earlier: "collections.Counter[str]" = collections.Counter()        # the same for what a stream had before TikNova listened
_steps: "collections.deque[float]" = collections.deque(maxlen=STEPS)
_celebrated: dict[int, int] = {}     # goals for the viewer count that were reached and have not dropped clearly since -> the target that was


def serialize(goal: GoalConfig) -> dict:
    return {
        "id": goal.id,
        "name": goal.name or "Goal",
        "goal_type": goal.goal_type,
        "target_value": goal.target_value or 1,
        "current_value": goal.current_value or 0,
        "active": bool(goal.active),
        "style": goal.overlay_style_json if goal.overlay_style_json in STYLES else STYLES[0],
        "on_complete": _on_complete(goal),
        "rule_id": goal.on_reach_rule or 0,
        "hide_done": bool(goal.hide_done),
        "each_stream": bool(goal.each_stream),
    }


def _on_complete(goal: GoalConfig) -> str:
    """What happens at the target. The viewer count is a number that is, not one that adds up, so it cannot start again from zero."""
    chosen = goal.on_complete if goal.on_complete in ON_COMPLETE else "stay"
    return "stay" if chosen == "repeat" and goal.goal_type == "viewers" else chosen


def all_goals() -> list[dict]:
    return [serialize(g) for g in GoalConfig.query.order_by(GoalConfig.created_at.desc(), GoalConfig.id.desc()).all()]


def broadcast() -> None:
    emit("goals_updated", {"goals": all_goals()})


def _hold(goal_id: int) -> GoalConfig | None:
    """The goal as it is at this moment. Nobody else can change it until this is committed: writing to the row, even without a
    change, makes this the one writer SQLite allows. Rules, games and events move goals at the same time."""
    if not GoalConfig.query.filter_by(id=goal_id).update({GoalConfig.current_value: GoalConfig.current_value}, synchronize_session=False):
        return None
    return GoalConfig.query.filter_by(id=goal_id).populate_existing().first()


def _move(goal: GoalConfig, after: int) -> dict | None:
    """Give a goal a new value and apply what happens at its target. Returns a
    notice if the target was reached just now."""
    target = max(1, goal.target_value or 1)
    before = goal.current_value or 0
    mode = _on_complete(goal)
    if mode == "repeat" and before >= target:      # left above its target by an older version: go on from the rest
        rounds = before - before % target
        before, after = before - rounds, after - rounds if after >= rounds else after
    reached = None
    if before < target <= after:
        reached = {"id": goal.id, "name": goal.name, "target": target, "rule_id": goal.on_reach_rule}
        if mode == "repeat":
            after %= target                          # one gift can be worth several rounds
        elif mode == "raise":
            step = max(1, goal.base_target or target)
            if goal.target_value <= after:           # the next step above it, calculated: many small ones would hold up everybody who wants to write
                goal.target_value += ((after - goal.target_value) // step + 1) * step
    goal.current_value = max(0, after)
    return reached


def _finish(reached: list[dict]) -> None:
    db.session.commit()
    _tell(reached)


def _tell(reached: list[dict]) -> None:
    broadcast()
    for item in reached:
        emit("goal_reached", {"id": item["id"], "name": item["name"], "target": item["target"]})
        if item["rule_id"]:  # "when reached, run this rule"
            from . import actions
            actions.run_rule(item["rule_id"], {"type": "goal", "username": "", "nickname": item["name"], "avatar_url": "", "roles": {},
                                               "message": item["name"]})


def add(goal_type: str, amount: int, earlier: int = 0) -> None:
    """Advance every active goal of this type. ``earlier`` is what this stream had before TikNova listened; only a goal that is
    about one stream takes it. Needs an app context."""
    if amount <= 0 and earlier <= 0:
        return
    with _lock:
        _waiting[goal_type] += amount
        _earlier[goal_type] += earlier
        if len(_steps) == STEPS and time.monotonic() - _steps[0] < STEPS_SECONDS:
            return
        _steps.append(time.monotonic())
    settle()


def later(goal_type: str, amount: int) -> None:
    """Like ``add``, for whoever is in the middle of something that must be stored in one go: it is stored within a second."""
    with _lock:
        _waiting[goal_type] += amount


def settle() -> None:
    """Store and show what was counted. Needs an app context."""
    with _lock:
        counted, before = dict(_waiting), dict(_earlier)
        _waiting.clear()
        _earlier.clear()
    if not counted:
        return
    try:
        found = db.session.query(GoalConfig.id, GoalConfig.goal_type).filter(GoalConfig.goal_type.in_(list(counted)), GoalConfig.active.is_(True)).all()
        reached = [_move(goal, (goal.current_value or 0) + counted[goal_type] + (before.get(goal_type, 0) if goal.each_stream else 0)) for goal_id, goal_type in found if (goal := _hold(goal_id))]
        if found:
            db.session.commit()
    except Exception:
        with _lock:
            _waiting.update(counted)
            _earlier.update(before)                   # nothing was stored, so it is counted the next time
        raise
    if found:
        _tell([notice for notice in reached if notice])


def _follow(goal: GoalConfig, value: int) -> dict | None:
    """Show the viewer count. It wavers around its target for hours, so reaching it is celebrated once, and again only
    after it was clearly below."""
    target = max(1, goal.target_value or 1)
    if value < max(1, min(target * 9 // 10, target - 3)):
        _celebrated.pop(goal.id, None)
    elif value >= target:
        if _celebrated.get(goal.id) == target:
            goal.current_value = value
            return None
        if _on_complete(goal) == "stay":              # a raised target is a new one, so that may be celebrated soon
            _celebrated[goal.id] = target
    return _move(goal, value)


def _to_zero(goal: GoalConfig) -> None:
    goal.current_value = 0
    _celebrated.pop(goal.id, None)
    if goal.base_target:
        goal.target_value = goal.base_target


def new_stream() -> None:
    """Another stream has begun: the goals that count one stream only start again. Needs an app context."""
    settle()                                      # what still waits belongs to the stream before
    goals = GoalConfig.query.filter_by(each_stream=True).all()
    for goal in goals:
        _to_zero(goal)
    if goals:
        db.session.commit()
        broadcast()


def set_value(goal_type: str, value: int) -> None:
    """For goals that follow a number instead of adding up (the viewer count). Needs an app context."""
    goals = GoalConfig.query.filter_by(goal_type=goal_type, active=True).all()
    changed = [g for g in goals if (g.current_value or 0) != value]
    if changed:
        _finish([notice for notice in (_follow(g, value) for g in changed) if notice])


def change(goal_id: int, mode: str, amount: int) -> dict | None:
    """Move one goal by hand or from a rule: add, subtract or set. Needs an app context."""
    settle()
    goal = _hold(goal_id)
    if not goal:
        db.session.rollback()
        return None
    current = goal.current_value or 0
    after = amount if mode == "set" else current - amount if mode == "subtract" else current + amount
    notice = _move(goal, max(0, after))
    _finish([notice] if notice else [])
    return serialize(goal)


def _apply(goal: GoalConfig, data: dict) -> str | None:
    if "name" in data:
        goal.name = str(data["name"]).strip()[:80] or "Goal"
    if "goal_type" in data:
        if data["goal_type"] not in TYPES:
            return "Unknown goal type."
        goal.on_complete = _on_complete(goal)         # what the editor showed, not what an older version stored for the viewer count
        goal.goal_type = data["goal_type"]
    if "target_value" in data:
        target = as_int(data["target_value"], 100, 1, 2_000_000_000)
        if target != goal.target_value or not goal.base_target:      # a goal that raised its target goes on by the steps it began with
            goal.target_value = goal.base_target = target
    if "current_value" in data:
        goal.current_value = as_int(data["current_value"], 0, 0, 2_000_000_000)
    if "active" in data:
        goal.active = bool(data["active"])
    if "style" in data:
        goal.overlay_style_json = data["style"] if data["style"] in STYLES else STYLES[0]
    if "on_complete" in data:
        goal.on_complete = data["on_complete"] if data["on_complete"] in ON_COMPLETE else "stay"
    if "rule_id" in data:
        goal.on_reach_rule = as_int(data["rule_id"], 0, 0) or None
    if "hide_done" in data:
        goal.hide_done = bool(data["hide_done"])
    if "each_stream" in data:
        goal.each_stream = bool(data["each_stream"])
    return None


@app.route("/api/goals", methods=["GET", "POST"])
def api_goals():
    if request.method == "POST":
        goal = GoalConfig(name="New Goal", goal_type="like", target_value=100, current_value=0,
                          active=True, overlay_style_json=STYLES[0], on_complete="stay", base_target=100)
        error = _apply(goal, body())
        if error:
            return fail(error)
        settle()                                      # what was counted before is not for this goal
        db.session.add(goal)
        db.session.commit()
        broadcast()
        return ok(goal=serialize(goal))
    settle()
    return ok(goals=all_goals())


@app.route("/api/goals/<int:goal_id>", methods=["GET", "PUT", "DELETE"])
def api_goal(goal_id):
    settle()
    goal = db.session.get(GoalConfig, goal_id)
    if not goal:
        return fail("Goal not found.", 404)
    if request.method == "DELETE":
        _celebrated.pop(goal_id, None)                # the next goal may get its number
        db.session.delete(goal)
        db.session.commit()
        broadcast()
        return ok()
    if request.method == "PUT":
        error = _apply(goal, body())
        if error:
            return fail(error)
        db.session.commit()
        broadcast()
    return ok(goal=serialize(goal))


@app.route("/api/goals/<int:goal_id>/change", methods=["POST"])
def api_goal_change(goal_id):
    data = body()
    mode = data.get("mode") if data.get("mode") in ("add", "subtract", "set") else "add"
    goal = change(goal_id, mode, as_int(data.get("amount"), 1, 0, 2_000_000_000))
    return ok(goal=goal) if goal else fail("Goal not found.", 404)


@app.route("/api/goals/<int:goal_id>/reset", methods=["POST"])
def api_goal_reset(goal_id):
    settle()
    goal = db.session.get(GoalConfig, goal_id)
    if not goal:
        return fail("Goal not found.", 404)
    _to_zero(goal)
    db.session.commit()
    broadcast()
    return ok(goal=serialize(goal))


@app.route("/api/goals/reset", methods=["POST"])
def api_goals_reset():
    settle()                                          # what was counted a moment ago belongs to the old numbers
    for goal in GoalConfig.query.all():
        _to_zero(goal)
    db.session.commit()
    broadcast()
    return ok(goals=all_goals())
