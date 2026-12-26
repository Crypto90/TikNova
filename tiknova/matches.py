"""The match on the Live page: who plays against whom, the points, the best helpers of each side and the time that is left.

TikTok tells everybody who watches a stream that a match begins (who plays, since when, how long), every few seconds how it stands,
and how it ended. An invitation, and whatever the streamers agree on before, was in none of the streams that were read for this.
No message tells everything, so each one adds to what is known, and what nobody told is not shown: no clock without a beginning and
a length, no name for a streamer whose name did not come, no bar while it is not clear which of them is the streamer of TikNova.

``read_…`` turn the messages (they come from ``tiktok.py``) into plain steps, ``heard`` takes a step in, ``state`` is what the page
shows. Nothing of it is stored: a match is known until the stream is over or TikNova is closed.
"""
import itertools
import random
import threading
import time
from collections import OrderedDict, deque

from . import moderation
from .badges import _picture
from .core import emit, whole_signs

SHOWN = 20.0            # seconds the result stays in sight
GRACE = 15.0            # seconds the clock may stand at 0:00. TikTok says that a match is over about 3 seconds after its end
SILENT = 30.0           # a match that is over by its clock, or has none, and of which nothing was heard for so long is gone
FRESH = 10.0            # a match that began less than this ago: nobody has points yet
AGAIN = 5.0             # points that come so long after a match was cut short: it goes on
HELPERS = 3             # shown of each side
KEPT = 12               # and known, in case some of them are ignored
PEOPLE = 5000

OPEN, FINISH, CUT_SHORT = 4, 5, 6                    # LinkMicBattleBattleAction
EACH = 3                                             # BattleType: everybody against everybody
SCORE_UPDATE, BATTLE_END, OPT_OUT_UPDATE = 1, 2, 3   # LinkMicArmiesTriggerReason
RESULTS = {0: "won", 1: "lost", 2: "draw"}           # BattleResultResult. TikTok never sends a 0: whoever won has no result in the message
TASK_START, TASK_SETTLE, REWARD_SETTLE = 0, 2, 3     # BattleTaskMessageType
FAILED, BOTH_SUCCEED = 1, 2                          # BattleTaskSettleResult
CLOSED = 2                                           # BattleSettingsBattleStatus from here on: finished, the punishment runs or is over

clock = time.monotonic                               # the time of day of this computer may be wrong, and be put right in the middle of a match

_lock = threading.RLock()
_match: dict | None = None
_before: dict | None = None                          # the one before it: its result stays in sight as long as nobody knows who plays now
_done: deque[int] = deque(maxlen=50)                 # matches that are over: after a new connection TikTok repeats messages
_people: "OrderedDict[int, dict]" = OrderedDict()    # TikTok's number of somebody -> who it is
_behind: deque[float] = deque(maxlen=50)             # how much later than TikTok says the latest messages came
_told: dict = {"what": None, "ends": 0.0}            # what the page knows
_tests = itertools.count(1)


def new_stream() -> None:
    """Another stream begins."""
    global _match, _before
    with _lock:
        _match = _before = None
        _done.clear()


def forget() -> None:
    """Drop everything that is kept in memory (tests)."""
    new_stream()
    with _lock:
        _people.clear()
        _behind.clear()
        _told.update(what=None, ends=0.0)


# ── Reading TikTok's messages ────────────────────────────────────────────────


def _int(value) -> int:
    return int(value or 0)                           # numbers of people and matches are too long for as_int


def _step(message, kind: str, **more) -> dict:
    common, settings = getattr(message, "common", None), getattr(message, "battle_settings", None)
    return {"kind": kind, "id": _int(message.battle_id) or _int(getattr(settings, "battle_id", 0)), "number": _int(getattr(common, "msg_id", 0)),
            "said": _int(getattr(common, "create_time", 0)) / 1000, "start": _int(getattr(settings, "start_time_ms", 0)) / 1000,
            "length": _int(getattr(settings, "duration", 0)), "extra": _int(getattr(settings, "extra_duration_second", 0)), "each": _int(getattr(settings, "battle_type", 0)) == EACH,
            "closed": _int(getattr(settings, "status", 0)) >= CLOSED, **more}


def _army(army) -> dict:
    """The points of one side and who gave them, the best first."""
    return {"points": _int(army.hostscore), "helpers": _helpers(army)}


def _helpers(army) -> list[dict]:
    return [{"id": _int(one.user_id), "name": whole_signs((one.nickname or "")[:80]), "avatar_url": _picture(one.avatar_thumb)}
            for one in sorted(army.user_armies if army else [], key=lambda one: -_int(one.score))[:KEPT]]


def _teams(message) -> dict:
    """How the teams stand. In a match of everybody against everybody each streamer is a team."""
    return {_int(team.team_id): {"members": [_int(one.user_id) for one in team.team_user], "points": _int(team.team_total_score), "helpers": _helpers(team.user_armies)}
            for team in message.team_armies}


def read_battle(message) -> dict | None:
    """A match begins, or it is over."""
    action = _int(message.action)
    if action not in (OPEN, FINISH, CUT_SHORT):
        return None
    hosts = {}
    for entry in message.anchors_info:
        user = entry.value and entry.value.user
        if user:
            hosts[_int(entry.key) or _int(user.user_id)] = {"username": (user.display_id or "").lower(), "name": whole_signs((user.nick_name or user.display_id or "")[:80]), "avatar_url": _picture(user.avatar_thumb)}
    armies = {_int(entry.key): _army(entry.value) for entry in message.armies if entry.value}
    teams = _teams(message)
    for team in message.team_member:
        teams.setdefault(_int(team.team_id), {})["members"] = [_int(number) for number in team.user_id]
    if action == OPEN:
        return _step(message, "open", hosts=hosts, armies=armies, teams=teams)
    results = {_int(number): _int(one.result) for number, one in message.battle_result.items()}
    for number, one in message.battle_result.items():
        armies.setdefault(_int(number), {})["points"] = _int(one.score)
    for team in message.team_battle_result:
        known = teams.setdefault(_int(team.team_id), {})
        known.update(points=_int(team.total_score), result=_int(team.result), members=known.get("members") or [_int(one.user_id) for one in team.team_user])
    return _step(message, "finish" if action == FINISH else "cut", hosts=hosts, armies=armies, teams=teams, results=results, by=_int(message.action_by_user_id))


def read_points(message) -> dict:
    """How it stands. Every second one of these messages only says that the match still runs, and some are about something else:
    as on TikTok's own page they do not say that somebody has no points or no helpers."""
    why, armies, teams = _int(message.trigger_reason), {_int(number): _army(army) for number, army in message.armies.items()}, _teams(message)
    for side in (*armies.values(), *teams.values()):
        for name in () if why == SCORE_UPDATE else ("points",) if why in (BATTLE_END, OPT_OUT_UPDATE) else ("points", "helpers"):
            if not side[name]:
                del side[name]
    return _step(message, "points", armies=armies, teams=teams, scored=why == SCORE_UPDATE)


def read_task(message) -> dict | None:
    """In a match there can be a task, and for whoever does it the points count more than once for a while."""
    kind, start, settle = _int(message.task_message_type), message.start, message.task_settle
    reward = start and start.config and start.config.reward_config
    if kind == TASK_START and reward:                # when it begins is told as the seconds that are left of the match then
        return _step(message, "offer", offer={"times": _int(reward.reward_multiple), "at": _int(reward.reward_start_time), "length": _int(reward.duration), "won": False})
    if kind == TASK_SETTLE:
        result = _int(settle and settle.result)
        return _step(message, "settled", won=result != FAILED, at=_int(settle.reward_start_time) if result == BOTH_SUCCEED else 0)
    return _step(message, "settled", won=False, at=0) if kind == REWARD_SETTLE else None


def read_card(message) -> dict | None:
    """Somebody played a card. Only the one that makes the match longer changes what is shown here."""
    card = message.use_extra_time_card and message.use_extra_time_card.card_info
    return _step(message, "longer", seconds=_int(card.extra_duration_sec)) if card else None


def read_end(message) -> dict:
    """The punishment after the match is over as well."""
    return _step(message, "end")


def met(number, username: str, name: str, avatar_url: str) -> None:
    """Somebody was heard or named in this stream. Of the helpers TikTok only tells their number and their name, so this is how an
    ignored viewer is found among them, and the streamer when TikNova came in the middle of a match."""
    if number and username:
        with _lock:
            _people[_int(number)] = {"username": username.lower(), "name": whole_signs((name or username)[:80]), "avatar_url": avatar_url}
            _people.move_to_end(_int(number))
            if len(_people) > PEOPLE:
                _people.popitem(last=False)


def said_at(moment) -> None:
    """When TikTok sent a message (milliseconds): a match counts in seconds, and the time of day of this computer may be wrong."""
    if moment:
        with _lock:
            _behind.append(clock() - _int(moment) / 1000)


# ── The match ────────────────────────────────────────────────────────────────


def _is_test(match: dict) -> bool:
    return match["id"] < 0


def _now(match: dict) -> float:
    """TikTok's clock. The message that was on its way for the shortest time comes closest to it."""
    return clock() if _is_test(match) else clock() - min(_behind) if _behind else time.time()


def _whole(match: dict) -> float:
    return match["length"] + max(match["extra"], sum(match["cards"].values()))


def _end(match: dict) -> float:
    """When it is over by its clock. 0 if TikTok did not say when it began or how long it lasts."""
    return match["start"] + _whole(match) if match["start"] and match["length"] else 0.0


def _remaining(match: dict) -> float | None:
    """Seconds until the end, below 0 after it."""
    return _end(match) - _now(match) if _end(match) else None


def _left(match: dict) -> float | None:
    remaining = _remaining(match)
    return None if remaining is None or remaining < -GRACE or match["over"] else max(remaining, 0.0)


def _gone(match: dict) -> bool:
    if match["over"]:
        return _now(match) - match["over"] > SHOWN
    remaining = _remaining(match)
    return (remaining is None or remaining < -GRACE) and _now(match) - match["heard"] > SILENT


def heard(step: dict, streamer: str) -> None:
    """Take in one step of a match in the stream of this streamer. Needs an app context."""
    global _match, _before
    with _lock:
        number, kind = step["id"], step["kind"]
        if not number or number in _done:
            return
        for host, who in (step.get("hosts") or {}).items() if number > 0 else ():
            met(host, **who)                         # the next match may say only their numbers
        known = _match if _match and _match["id"] == number else None
        if kind == "end":
            _done.append(number)
            if known and not known["over"]:
                _match = None                        # nobody told how it ended
        elif kind == "cut" and (step["each"] or known and known["each"]) and len(_sides(known) if known else ()) != 2 and _people.get(step["by"], {}).get("username") != streamer:
            return                                   # one of several left, and the others play on
        elif known:
            if known["over"] and step.get("scored") and not step["closed"] and step["said"] > known["over"] + AGAIN:
                known.update(over=0.0, result="")
            _take(known, step)
        elif kind in ("open", "points", "finish", "cut") and not (step["closed"] and kind == "points") and not (_match and 0 < step["said"] < _match["newest"]):
            if _match and _match["over"]:
                _before = _match
                _done.append(_before["id"])
            _match = {"id": number, "streamer": streamer, "start": 0.0, "length": 0, "extra": 0, "each": False, "opened": 0.0, "cards": {}, "hosts": {}, "armies": {},
                      "teams": {}, "offer": None, "result": "", "over": 0.0, "heard": 0.0, "newest": 0.0, "away": False}
            _take(_match, step)
        if kind == "finish" and number > 0:
            _done.append(number)
    _tell()


def _take(match: dict, step: dict) -> None:
    kind, said = step["kind"], step["said"] or _now(match)
    match["away"] = False
    match.update({key: step[key] for key in ("start", "length", "extra", "each") if step[key]})
    match["hosts"].update(step.get("hosts") or {})
    if step.get("scored") or not _end(match) or said < _end(match):
        match["heard"] = max(match["heard"], said)   # that it still runs is said on and on, also while the punishment runs
    if kind in ("finish", "cut") or kind in ("open", "points") and not 0 < step["said"] < match["newest"]:      # an older one is a repetition
        match["newest"] = step["said"]
        for name in ("armies", "teams"):
            for number, news in (step.get(name) or {}).items():
                side = match[name].setdefault(number, {})
                side.update({key: value for key, value in news.items() if value or not (key == "members" or key == "points" and side.get(key))})      # points only go up
    if kind == "open":
        match["opened"] = match["opened"] or clock()
    elif kind == "offer":
        match["offer"] = step["offer"]
    elif kind == "settled" and match["offer"]:
        match["offer"].update(won=step["won"], at=step["at"] or match["offer"]["at"])
    elif kind == "longer":
        match["cards"][step["number"]] = step["seconds"]
    elif kind in ("finish", "cut"):
        match["over"], match["result"] = said, _result(match, step["results"])


def _result(match: dict, results: dict) -> str:
    """How it ended for our side. In a match of teams TikTok names one streamer of each."""
    sides = _sides(match)
    if not sides:
        return ""
    (result, points), *others = [(RESULTS.get(next((results[number] for number in side["members"] if number in results), side["result"]), ""), side["points"]) for side in sides]

    def beaten(told: str, theirs: int | None) -> bool:
        return None not in (points, theirs) and points > theirs or told == "lost" and (points or 0) >= (theirs or 0)
    return "" if result == "won" and not all(beaten(*other) for other in others) else result      # a result that TikTok forgot looks the same as a win


def _fresh(match: dict) -> bool:
    """Whether TikNova heard it begin. A beginning that TikTok repeats looks like that too, until another message has told the time."""
    return bool(match["opened"] and match["start"]) and _now(match) - (clock() - match["opened"]) - match["start"] < FRESH


def _who(match: dict, number: int) -> dict:
    named = match["hosts"].get(number) or {"username": "", "name": "", "avatar_url": ""}
    return named if named["username"] else _people.get(number, named)


def _sides(match: dict) -> list[dict]:
    """The streamer's own side first, then the others by their points. Empty as long as it is not known which one is the streamer's."""
    teams = [team for team in match["teams"].values() if team.get("members")]
    if all(len(team["members"]) == 1 for team in teams):       # everybody plays alone, and a message may name only some of them
        teams += [{"members": [number]} for number in {**match["hosts"], **match["armies"]} if not any(number in team["members"] for team in teams)]
    def is_other(number: int) -> bool:
        return _who(match, number)["username"] != match["streamer"]

    sides = []
    for team in teams:
        members = sorted(team["members"], key=is_other)        # the streamer before the others of the team
        alone = match["armies"].get(members[0], {}) if len(members) == 1 else {}
        points = [one["points"] for one in (alone, team) if one.get("points") is not None]      # for somebody who plays alone they may stand at either
        sides.append({"members": members, "ours": not is_other(members[0]), "result": team.get("result"),
                      "points": max(points, default=0 if _fresh(match) else None), "helpers": alone.get("helpers") or team.get("helpers") or []})
    sides.sort(key=lambda side: (not side["ours"], -(side["points"] or 0)))
    return sides if len(sides) > 1 and sides[0]["ours"] and match["streamer"] else []


def state() -> dict | None:
    """What the Live page shows, or None. Needs an app context."""
    ignored = moderation.ignored()                   # may ask the database, so before the lock
    names = {(name or username).lower() for username, name in ignored.items()}

    def welcome(helper: dict) -> bool:
        known = _people.get(helper["id"])
        return bool(helper["name"]) and (known["username"] not in ignored if known else helper["name"].lower() not in names)

    def shown(match: dict, number: int) -> dict:         # an ignored streamer still plays: the page calls whoever has no name "Opponent"
        person = _who(match, number)
        hidden = person["username"] in ignored if person["username"] else person["name"].lower() in names
        hidden = hidden and person["username"] != match["streamer"]
        return {key: "" if hidden else person[key] for key in ("name", "avatar_url")}

    with _lock:
        for match in (_match, _before):
            if match and not match["away"] and not _gone(match) and (sides := _sides(match)):
                break
        else:
            return None
        left = _left(match)
        left = left if left is None else round(left, 1)
        return {"sides": [{"people": [shown(match, number) for number in side["members"]], "points": side["points"],
                           "helpers": [{key: helper[key] for key in ("name", "avatar_url")} for helper in side["helpers"] if welcome(helper)][:HELPERS]} for side in sides],
                "left": left, "most": _whole(match) - 1, "bonus": _bonus(match, left), "over": bool(match["over"]), "result": match["result"]}


def _bonus(match: dict, left: float | None) -> dict | None:
    """How many times the points of our side count, and in how many seconds (``in``) or for how many more (``for``)."""
    offer = match["offer"]
    if not left or not offer or not offer["won"] or offer["times"] < 2 or not offer["at"] or not offer["length"]:
        return None
    until = left - offer["at"]
    if until > 0:
        return {"times": offer["times"], "in": until}
    return {"times": offer["times"], "for": until + offer["length"]} if until + offer["length"] > 0 else None


def _tell() -> None:
    """Tell the Live page when something changed. It counts the seconds down by itself."""
    with _lock:                                      # all of it, or what one thread has to say overtakes the news of another
        now = state()
        what = {**now, "left": now["left"] is not None, "bonus": list(now["bonus"] or [])} if now else None
        ends = clock() + now["left"] if now and now["left"] else 0.0
        if what == _told["what"] and abs(ends - _told["ends"]) < 1.5:
            return
        _told.update(what=what, ends=ends)
        emit("match", now or {}, to="dashboard")


def tick() -> None:
    """Once a second: what changes without a message of TikTok. Needs an app context."""
    with _lock:
        if _match and _is_test(_match) and not _match["over"]:
            _play_on(_match)
    _tell()


def refresh() -> None:
    """Somebody is ignored from now on. Needs an app context."""
    _tell()


def away() -> None:
    """The connection is gone, or the stream is over. If it comes back in the same match, that goes on. Needs an app context."""
    with _lock:
        for match in (_match, _before):
            if match and not _is_test(match):
                match["away"] = True
    _tell()


# ── A match to try out ───────────────────────────────────────────────────────

LENGTH = 61             # TikTok's matches are one second longer than what their clock begins with
US, THEM = 1, 2
MADE_UP = {US: ("Nova Fan", "Stream Queen", "Pixel Pete"), THEM: ("Max Power", "Cozy Cat", "Night Owl")}


def _made_up(number: int, kind: str, **more) -> dict:
    return {"kind": kind, "id": number, "number": 0, "said": 0.0, "start": 0.0, "length": 0, "extra": 0, "each": False, "closed": False, **more}


def _army_of(side: int, points: int) -> dict:
    return {"points": points, "helpers": [{"id": 0, "name": name, "avatar_url": ""} for name in MADE_UP[side]]}


def try_out(streamer: str) -> bool:
    """A made-up match of a minute; asked for again, it comes to its end. Never in the middle of a real one. Needs an app context."""
    streamer = streamer or "streamer"
    with _lock:
        if _match and not _is_test(_match) and not _match["over"] and not _match["away"] and not _gone(_match):
            return False
        if _match and _is_test(_match) and not _match["over"]:
            _finish(_match)
            return True
        number = -next(_tests)
        hosts = {US: {"username": streamer, "name": streamer, "avatar_url": ""}, THEM: {"username": "luna.live", "name": "Luna Live", "avatar_url": ""}}
        heard(_made_up(number, "open", start=clock(), length=LENGTH, hosts=hosts, armies={US: _army_of(US, 480), THEM: _army_of(THEM, 390)}), streamer)
        heard(_made_up(number, "offer", offer={"times": 2, "at": LENGTH - 15, "length": 20, "won": True}), streamer)
    return True


def _play_on(match: dict) -> None:
    if not _left(match):
        _finish(match)
    elif random.random() < .5:
        side = random.choice((US, THEM))
        heard(_made_up(match["id"], "points", armies={side: _army_of(side, match["armies"][side]["points"] + random.choice((1, 5, 10, 30, 99)))}), match["streamer"])


def _finish(match: dict) -> None:
    ours, theirs = (match["armies"][side]["points"] for side in (US, THEM))
    result = 2 if ours == theirs else int(ours < theirs)
    heard(_made_up(match["id"], "finish", results={US: result}), match["streamer"])
