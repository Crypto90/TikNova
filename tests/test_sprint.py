"""Brain Sprint, and with it the rounds every quiz game is made of (tiknova/rounds.py)."""
import math
import random

import pytest

from tiknova import economy, rounds, sprint
from tiknova.core import app


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on: three tasks in a round, ten seconds for each. The tasks to remember
    are off here, because they take longer; they have tests of their own."""
    clock = Clock()
    monkeypatch.setattr(sprint.game, "clock", clock)
    monkeypatch.setattr(sprint.game, "rng", random.Random(3))
    api.post("/api/sprint/config", {"enabled": True, "questions": 3, "answer_seconds": 10, "reward": 100, "memory": False})
    return clock


def state(api):
    return api.get("/api/sprint")["state"]


def chat(api, user, message):
    return api.sim(type="chat", username=user, nickname=user.title(), message=message)


def run(clock, seconds, step=0.25):
    with app.app_context():
        for _ in range(round(seconds / step)):
            clock.now += step
            sprint.tick()


def secret():
    with app.app_context():
        return sprint.game.load()["question"]["answer"]


def wrong():
    return "B" if secret() == "A" else "A" if secret() in "ABCD" else str(int(secret()) + 1)


def begin(api, clock):
    """A round has started and its first task is open."""
    chat(api, "mia", "sprint")
    run(clock, rounds.READY_SECONDS)
    assert state(api)["phase"] == "ask"


def test_switched_off_it_takes_no_word_from_chat(api):
    api.post("/api/sprint/config", {"enabled": False})
    chat(api, "mia", "sprint")
    assert state(api)["phase"] == "idle"


def test_a_viewer_starts_a_round_and_the_answer_stays_secret_until_the_time_is_up(api, game):
    assert state(api)["phase"] == "idle" and state(api)["start_word"] == "sprint"
    chat(api, "mia", "!Sprint")
    now = state(api)
    assert now["phase"] == "ready" and now["round"] == 1 and now["questions"] == 3
    run(game, rounds.READY_SECONDS)
    now = state(api)
    assert now["phase"] == "ask" and now["question"]["n"] == 1 and now["left"] == 10 and now["question"]["kind"] in sprint.KINDS
    assert "answer" not in now["question"] and now["question"]["result"] is None
    right = secret()
    chat(api, "mia", right)
    chat(api, "max", wrong())
    chat(api, "mia", wrong())                               # the first answer counts
    assert state(api)["answered"] == 2
    run(game, 10)
    now = state(api)
    assert now["phase"] == "show" and now["question"]["result"]["answer"] == right
    assert now["question"]["result"]["right"] == 1 and now["question"]["result"]["answered"] == 2
    assert now["question"]["result"]["best"][0]["nickname"] == "Mia" and now["question"]["result"]["best"][0]["points"] == rounds.POINTS
    assert [(player["nickname"], player["points"], player["streak"]) for player in now["players"]] == [("Mia", 100, 1), ("Max", 0, 0)]
    run(game, rounds.SHOW_SECONDS)
    assert state(api)["phase"] == "ask" and state(api)["question"]["n"] == 2


def test_right_answers_in_a_row_are_worth_more(api, game):
    begin(api, game)
    for expected in (100, 210, 330):                        # 100, then 110, then 120
        chat(api, "mia", secret())
        run(game, 10)
        assert state(api)["players"][0]["points"] == expected
        run(game, rounds.SHOW_SECONDS)


def test_the_best_three_earn_coins_and_the_next_round_starts_by_itself(api, game):
    begin(api, game)
    for number in range(3):
        chat(api, "mia", secret())
        if number < 2:
            chat(api, "max", secret())
        if number < 1:
            chat(api, "tom", secret())
        chat(api, "eva", wrong())
        run(game, 10 + rounds.SHOW_SECONDS)
    now = state(api)
    assert now["phase"] == "podium" and now["last"]["round"] == 1 and now["last"]["players"] == 4
    assert [(winner["nickname"], winner["coins"]) for winner in now["last"]["winners"]] == [("Mia", 100), ("Max", 50), ("Tom", 25)]      # eva scored nothing: no place
    assert now["champions"][0]["nickname"] == "Mia" and now["champions"][0]["wins"] == 1
    with app.app_context():
        assert (economy.balance("mia"), economy.balance("max"), economy.balance("tom"), economy.balance("eva")) == (100, 50, 25, 0)
    run(game, rounds.PAUSE_SECONDS)
    now = state(api)
    assert now["phase"] == "ready" and now["round"] == 2 and now["players"] == []       # everybody starts at zero again


def test_when_nobody_answers_the_game_waits(api, game):
    begin(api, game)
    run(game, 10 + rounds.SHOW_SECONDS)                     # the first task: nobody
    assert state(api)["phase"] == "ask"
    run(game, 10 + rounds.SHOW_SECONDS)                     # the second: nobody
    assert state(api)["phase"] == "idle"
    run(game, 120)
    assert state(api)["phase"] == "idle"                    # until somebody types the word again
    chat(api, "max", "sprint")
    assert state(api)["phase"] == "ready"


@pytest.mark.parametrize("questions", [3, 8])                # the silence comes at the end of the round, and in the middle of one
def test_a_chat_that_falls_silent_still_gets_its_podium(api, game, questions):
    api.post("/api/sprint/config", {"questions": questions})
    begin(api, game)
    chat(api, "mia", secret())
    run(game, 10 + rounds.SHOW_SECONDS)
    for _ in range(rounds.SILENT_MOST):                       # nobody answers any more
        assert state(api)["phase"] == "ask"
        run(game, 10 + rounds.SHOW_SECONDS)
    now = state(api)
    assert now["phase"] == "podium" and now["last"]["winners"][0]["nickname"] == "Mia"
    with app.app_context():
        assert economy.balance("mia") == 100
    run(game, rounds.PAUSE_SECONDS)
    assert state(api)["phase"] == "idle"                      # and then the game waits


def test_a_gift_is_a_second_try(api, game):
    begin(api, game)
    chat(api, "mia", wrong())
    chat(api, "max", wrong())
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=1)
    assert "mia" in state(api)["boosted"]
    chat(api, "mia", secret())
    chat(api, "max", secret())                              # max sent nothing: his first answer stays
    run(game, 10)
    now = state(api)
    assert [(player["nickname"], player["points"]) for player in now["players"]] == [("Mia", 100), ("Max", 0)]
    assert now["boosted"] == []                             # used up


def test_likes_fill_a_meter_that_gives_everybody_more_time_once_per_task(api, game):
    begin(api, game)
    api.sim(type="like", username="max", nickname="Max", count=rounds.FIRST_COST // 2)
    assert state(api)["meter"] == 0.5 and state(api)["left"] == 10
    api.sim(type="like", username="max", nickname="Max", count=rounds.FIRST_COST)
    now = state(api)
    assert now["meter"] == 0 and now["left"] == 10 + sprint.MORE_SECONDS
    api.sim(type="like", username="max", nickname="Max", count=rounds.FIRST_COST * 3)
    assert state(api)["meter"] == 1 and state(api)["left"] == 10 + sprint.MORE_SECONDS      # full again, but this task had its help
    run(game, 10 + sprint.MORE_SECONDS + rounds.SHOW_SECONDS)
    now = state(api)
    assert now["phase"] == "ask" and now["meter"] == 0 and now["left"] == 10 + sprint.MORE_SECONDS      # it helps with the next one at once


def test_the_level_follows_how_well_the_chat_does(api, game):
    begin(api, game)
    assert state(api)["level"] == 1
    for _ in range(2):
        chat(api, "mia", secret())
        chat(api, "max", secret())
        run(game, 10 + rounds.SHOW_SECONDS)
    assert state(api)["level"] == 2                         # two tasks everybody got right
    chat(api, "mia", wrong())
    chat(api, "max", wrong())
    run(game, 10)
    with app.app_context():
        assert sprint.game.load()["level"] == 1.5


def value(text):
    """What a sum of the game makes, worked out by Python."""
    return eval(text.replace("×", "*").replace("−", "-").replace("÷", "/"))  # noqa: S307 - sums the game itself made


def solved(kind, show):
    """The answer of a task, worked out from what the viewers see and without the game's help. None where a test
    below looks at the kind by itself."""
    view, picks = show.get("view"), show.get("picks")
    if kind == "sum" or (kind == "roman" and "+" in view["text"]):
        text = view["text"].split(" = ")[0]
        return round(value(text) if kind == "sum" else sum(ROMAN[part] for part in text.split(" + ")))
    if kind == "roman":
        return ROMAN[view["text"].split(" = ")[0]]
    if kind == "gap":
        left, right = view["text"].split(" = ")
        return next(n for n in range(1, 2000) if abs(value(left.replace("?", str(n))) - value(right.replace("?", str(n)))) < 1e-9)
    if kind == "biggest":
        values = [value(pick["text"]) for pick in picks]
        return "ABCD"[values.index(max(values) if show["ask"] == "biggest" else min(values))]
    if kind == "fraction":
        values = [pick["top"] / pick["bottom"] for pick in picks]
        return "ABCD"[values.index(max(values) if show["ask"] == "biggest" else min(values))]
    if kind == "dice":
        return sum(view["faces"])
    if kind == "clock":
        return "ABCD"[[pick["text"] for pick in picks].index(f'{view["h"]}:{view["m"]:02d}')]
    if kind == "middle":
        return (view["items"][0] + view["items"][2]) / 2
    if kind == "dots":
        return sum(1 for dot in view["dots"] if dot[2] == view["sample"])
    if kind == "shapes":
        return sum(1 for item in view["items"] if item[2] == view["sample"])
    if kind == "corners":
        return len(view["points"])
    if kind == "most":
        counts = [len(pick["dots"]) for pick in picks]
        return "ABCD"[counts.index(max(counts) if show["ask"] == "most" else min(counts))]
    if kind == "odd":
        return "ABCD"[next(index for index, pick in enumerate(picks) if picks.count(pick) == 1)]
    if kind in ("turned", "mirror"):
        turns = [sprint.turned(view["lit"], view["n"], times) for times in range(4)]
        inside = [pick["lit"] in turns for pick in picks]
        return "ABCD"[inside.index(kind == "turned")]
    if kind == "nextshape":
        items = view["items"][:-1]
        period = next(size for size in range(1, len(items)) if all(items[i] == items[i % size] for i in range(len(items))))
        return "ABCD"[picks.index(items[len(items) % period])]
    if kind in ("pattern", "digits"):
        return "ABCD"[picks.index(view)]
    if kind == "newcomer":
        return "ABCD"[next(index for index, pick in enumerate(picks) if pick not in view["items"])]
    if kind == "gone":
        return "ABCD"[picks.index(view["items"][show["then"]["items"].index("?")])]
    if kind == "order":
        if show["ask"] == "often":
            return view["order"].count(view["tints"].index(show["then"]["rows"][0][0]["tint"]))
        return "ABCD"[view["order"][show["nth"] - 1]]
    if kind == "table":
        rows = view["rows"]
        row, col = next((r, c) for r in range(3) for c in range(3) if rows[r][c] == "?")
        full = [one for index, one in enumerate(rows) if index != row]
        rules = [name for name, holds in (("step", lambda one: one[1] - one[0] == one[2] - one[1] == full[0][1] - full[0][0]), ("plus", lambda one: one[0] + one[1] == one[2]),
                                          ("times", lambda one: one[0] * one[1] == one[2])) if all(holds(one) for one in full)]
        assert len(rules) == 1, rows                       # the two full rows leave one rule only
        a, b, c = rows[row]
        if rules[0] == "step":
            step = full[0][1] - full[0][0]
            return b - step if col == 0 else a + step if col == 1 else b + step
        if rules[0] == "plus":
            return c - b if col == 0 else c - a if col == 1 else a + b
        return c // b if col == 0 else c // a if col == 1 else a * b
    if kind == "chain":
        above = {}                                         # how many shapes each one is bigger than
        pairs = [(row[0], row[2]) if row[1] == ">" else (row[2], row[0]) for row in view["rows"]]
        names = [pick for pick in picks]
        for one in names:
            below, grew = [one], True
            while grew:
                grew = False
                for big, small in pairs:
                    if big in below and small not in below:
                        below.append(small)
                        grew = True
            above[names.index(one)] = len(below)
        return "ABCD"[max(above, key=above.get) if show["ask"] == "biggest" else min(above, key=above.get)]
    return None


ROMAN = {sprint.roman(number): number for number in range(1, 4000)}


def test_every_kind_of_task_has_exactly_the_answer_a_viewer_can_work_out():
    sprint.game.rng = random.Random(11)
    with_picks = {"kind": "odd", "show": {"picks": [1, 2, 3, 4]}}
    numbers = {"kind": "sum", "show": {"picks": None}}
    assert sprint.game.read(numbers, "048") == "48" and sprint.game.read(numbers, "-3") == "-3" and sprint.game.read(numbers, "b") is None and sprint.game.read(numbers, "4 8") is None
    assert sprint.game.read(with_picks, "b") == "B" and sprint.game.read(with_picks, "e") is None and sprint.game.read(with_picks, "2") is None
    assert len(sprint.KINDS) == 27 and set(sprint.FAMILY_OF) == set(sprint.KINDS)
    for kind in sprint.KINDS:
        for level in range(1, 11):
            for _ in range(40):
                show, answer = getattr(sprint.game, "task_" + kind)(level)
                where = (kind, level, show)
                assert sprint.game.read({"kind": kind, "show": show}, str(answer).lower()) == str(answer), where
                picks = show.get("picks")
                if picks:
                    assert len(picks) == 4 and str(answer) in "ABCD" and picks.count(picks["ABCD".index(answer)]) == 1, where
                else:
                    assert int(answer) >= 0, where
                expected = solved(kind, show)
                if expected is not None:
                    assert str(expected if isinstance(expected, str) else round(expected)) == str(answer), where
                if show.get("look"):
                    assert show["watch"] in ("pattern", "number", "shapes", "lights") and show["view"], where


def test_the_number_that_does_not_belong_is_the_only_one_that_stands_apart():
    sprint.game.rng = random.Random(5)
    for level in range(1, 11):
        for _ in range(60):
            show, answer = sprint.game.task_stranger(level)
            numbers = [int(pick["text"]) for pick in show["picks"]]
            apart = {sprint.lonely(numbers, trait) for trait in sprint.TRAITS} - {None}
            assert len(set(numbers)) == 4 and apart <= {"ABCD".index(answer)}, (level, numbers, answer)


def test_every_corner_to_count_is_a_real_corner():
    sprint.game.rng = random.Random(4)
    for level in range(1, 11):
        for _ in range(80):
            show, answer = sprint.game.task_corners(level)
            points = show["view"]["points"]
            assert len(points) == int(answer) and all(0 <= x <= 100 and 0 <= y <= 100 for x, y in points)
            for index, (x, y) in enumerate(points):         # the line bends by a good angle at every point
                (ax, ay), (bx, by) = points[index - 1], points[(index + 1) % len(points)]
                before, after = math.atan2(y - ay, x - ax), math.atan2(by - y, bx - x)
                bend = abs((after - before + math.pi) % math.tau - math.pi)
                assert math.degrees(bend) > 30, (level, points)


def test_shapes_to_work_out_give_one_number():
    sprint.game.rng = random.Random(8)
    for level in range(1, 11):
        for _ in range(40):
            for make in (sprint.game.task_symbols, sprint.game.task_balance):
                show, answer = make(level)
                rows = show["view"]["rows"]
                assert sum(row.count("?") for row in rows) == 1 and rows[-1].count("?") == 1 and int(answer) > 0, (level, rows)


def test_tasks_do_not_come_back_soon_and_the_families_take_turns(api, game):
    api.post("/api/sprint/config", {"memory": True})
    with app.app_context():
        settings, state_ = sprint.config(), sprint.game.load()
        made = [sprint.game.make(settings, state_) for _ in range(400)]
    kinds = [task["kind"] for task in made]
    assert set(kinds) == set(sprint.KINDS)                  # every kind comes
    assert all(sprint.FAMILY_OF[a] != sprint.FAMILY_OF[b] for a, b in zip(kinds, kinds[1:]))
    assert all(kinds[i] not in kinds[i + 1:i + 4] for i in range(len(kinds) - 4))       # the same kind keeps away for a while
    shows = [str(task["show"]) for task in made]
    assert len(set(shows)) >= 398                           # and next to no task twice, even at the lowest level, where the numbers are small


def test_a_task_to_remember_gets_its_looking_time_on_top(api, game):
    api.post("/api/sprint/config", {"numbers": False, "shapes": False, "logic": False, "memory": True})
    begin(api, game)
    now = state(api)
    look = now["question"]["show"]["look"]
    assert now["families"] == ["memory"] and look >= sprint.LOOK_SECONDS and now["left"] == 10 + -(-look // 1)


def test_the_streamer_can_start_skip_and_stop(api, game):
    assert api.post("/api/sprint/skip")["success"] is False and api.post("/api/sprint/stop")["success"] is False
    assert api.post("/api/sprint/start")["state"]["phase"] == "ready"
    assert api.post("/api/sprint/start")["success"] is False
    run(game, rounds.READY_SECONDS)
    assert api.post("/api/sprint/skip")["state"]["phase"] == "show"            # the answer at once
    assert api.post("/api/sprint/stop")["state"]["phase"] == "idle"
    now = api.post("/api/sprint/reset")["state"]
    assert now["round"] == 1 and now["champions"] == [] and now["last"] is None
    assert api.post("/api/sprint/dance")["success"] is False
    api.post("/api/sprint/config", {"enabled": False})
    assert api.post("/api/sprint/start")["success"] is False                   # a game that is off starts nothing


def test_settings_stay_inside_their_limits(api):
    off = {family: False for family in sprint.FAMILIES if family != "logic"}
    stored = api.post("/api/sprint/config", {"questions": 0, "answer_seconds": 999, "level": 40, "start_word": " !Los ", "volume": 400, **off})["config"]
    assert (stored["questions"], stored["answer_seconds"], stored["level"], stored["start_word"], stored["shapes"], stored["volume"]) == (1, 120, 10, "los", False, 100)
    assert api.post("/api/sprint/config", {"logic": False})["success"] is False        # one family of tasks has to stay
    assert state(api)["level"] == 10 and state(api)["families"] == ["logic"]


def test_a_restart_loses_nothing(api, game):
    begin(api, game)
    chat(api, "mia", secret())
    run(game, 9)
    sprint.forget()                                         # the app starts again
    now = state(api)
    assert now["phase"] == "ask" and now["answered"] == 1 and now["question"]["n"] == 1
    run(game, 1)
    assert state(api)["players"][0]["points"] == 100


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/sprint")
    assert page.status_code == 200 and 'const KEY = "sprint"' in page.get_data(as_text=True)
    assert any(overlay["id"] == "sprint" for overlay in client.get("/api/overlays").get_json()["overlays"])
