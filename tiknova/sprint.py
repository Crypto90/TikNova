"""Brain Sprint, the first of the quiz games: quick tasks without words that the game makes itself.

Twenty-seven kinds of task in four families: numbers (a sum, a gap, the next
number of a row, dice, a clock, fractions, Roman numerals …), shapes (the odd
one out, counting, corners, a figure that was turned or mirrored …), memory (a
pattern, a number, what was not there, what is gone, the order of lights) and
logic (what a shape is worth, a table with a gap, a balance, the number that
does not belong, a chain of bigger and smaller). Every kind has several ways
of its own and all of them are drawn from chance, so there is no end to the
tasks and no two rounds are alike. Nothing in a task is written in a language.
How hard the tasks are follows the chat: when most answers are right the level
rises, when few are it falls.

The rounds, the scoring, the meter and the podium are what all quiz games
share (tiknova/rounds.py). This module makes the tasks. A task is a small
description made of "pieces" (numbers, shapes, dots, a clock …) that the page
draws (templates/overlays/sprint.html):

    show = {"ask": which question is asked, "family": …,
            "view": a piece or None, "picks": four pieces to choose from (answers are A to D) or None,
            "look": seconds the view is shown before it is taken away (memory), "watch": what to remember,
            "then": the piece that stands there afterwards, "nth": a number in the question}
"""
import json
import math
import re
import zlib

from . import rounds
from .core import as_int

FAMILIES = {
    "numbers": ("sum", "gap", "row", "biggest", "dice", "clock", "fraction", "middle", "roman"),
    "shapes": ("odd", "dots", "corners", "shapes", "most", "turned", "mirror", "nextshape"),
    "memory": ("pattern", "digits", "newcomer", "gone", "order"),
    "logic": ("symbols", "table", "balance", "stranger", "chain"),
}
KINDS = tuple(kind for kinds in FAMILIES.values() for kind in kinds)
FAMILY_OF = {kind: family for family, kinds in FAMILIES.items() for kind in kinds}
LETTERS = "ABCD"
DEFAULTS = {
    "questions": 8, "answer_seconds": 15, "reward": 100, "start_word": "sprint",
    "level": 1,                     # how hard the tasks start, from 1 to 10
    **{family: True for family in FAMILIES},        # the families of task that come: one switch each
}
MORE_SECONDS = 5                    # what a full meter adds to the time of a task
LOOK_SECONDS = 3                    # how long something to remember is shown
RISES, FALLS = 0.6, 0.3             # the level rises when this share of the answers is right, and falls under this one
PAST, SEEN = 24, 400                # how many kinds and how many tasks the game remembers, so nothing comes back soon
SHAPES = ("circle", "square", "triangle", "diamond", "hexagon", "star")
TINTS = ("#22d3ee", "#f472b6", "#fbbf24", "#34d399", "#a78bfa", "#fb923c")
PRIMES = (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97)
ROMAN = ((1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I"))
NUMBER = re.compile(r"^-?\d{1,9}$")
# What can make a number the odd one among four, besides what a task means (the number that does not belong).
TRAITS = (lambda n: n % 2 == 0, lambda n: n % 3 == 0, lambda n: n % 5 == 0, lambda n: n % 10 == 0, lambda n: math.isqrt(n) ** 2 == n,
          lambda n: n in PRIMES, lambda n: n < 10, lambda n: n < 100)


def turned(cells: list[int], size: int, times: int) -> list[int]:
    """A figure on a square grid, turned a quarter to the right so many times."""
    for _ in range(times % 4):
        cells = [(cell % size) * size + (size - 1 - cell // size) for cell in cells]
    return sorted(cells)


def mirrored(cells: list[int], size: int) -> list[int]:
    return sorted((cell // size) * size + (size - 1 - cell % size) for cell in cells)


def roman(number: int) -> str:
    text = ""
    for value, sign in ROMAN:
        while number >= value:
            text, number = text + sign, number - value
    return text


def lonely(values: list[int], trait) -> int | None:
    """The place of the one number that a trait sets apart from the other three, if there is exactly one."""
    marks = [bool(trait(value)) for value in values]
    return marks.index(True) if marks.count(True) == 1 else marks.index(False) if marks.count(False) == 1 else None


class Sprint(rounds.Rounds):
    boost = "again"                 # a gift is a second try

    @staticmethod
    def families(settings: dict) -> list[str]:
        return [family for family in FAMILIES if settings.get(family)] or list(FAMILIES)

    def level(self, settings: dict, game: dict) -> float:
        return game.setdefault("level", float(as_int(settings["level"], 1, 1, 10)))

    def kind(self, settings: dict, game: dict) -> str:
        """Which kind of task comes now: another family than the last one, and of that family a kind that was not there for long."""
        families, past = self.families(settings), game.setdefault("past", [])
        last = FAMILY_OF.get(past[-1]) if past else None
        family = self.rng.choice([one for one in families if one != last] or families)
        kinds = list(FAMILIES[family])
        self.rng.shuffle(kinds)
        kinds.sort(key=lambda kind: max((at for at, one in enumerate(past) if one == kind), default=-1))        # longest ago first
        kind = self.rng.choice(kinds[:(len(kinds) + 1) // 2])
        past.append(kind)
        del past[:-PAST]
        return kind

    def make(self, settings: dict, game: dict) -> dict:
        kind, level = self.kind(settings, game), max(1, min(10, round(self.level(settings, game))))
        seen = game.setdefault("seen", [])
        for _ in range(12):                               # the very same task does not come back soon
            show, answer = getattr(self, "task_" + kind)(level)
            mark = zlib.crc32(json.dumps(show, sort_keys=True).encode())
            if mark not in seen:
                break
        seen.append(mark)
        del seen[:-SEEN]
        show = {"family": FAMILY_OF[kind], "view": None, "picks": None, "look": 0, **show}
        question = {"kind": kind, "show": show, "answer": str(answer)}
        if show["look"]:
            question["seconds"] = as_int(settings["answer_seconds"], 15, 5) + math.ceil(show["look"])        # looking is not answering time
        return question

    def lettered(self, right, wrong: list) -> tuple[list, str]:
        """Four things to choose from in a chance order, and the letter of the right one."""
        place = self.rng.randrange(4)
        picks = list(wrong[:3])
        picks.insert(place, right)
        return picks, LETTERS[place]

    # ── Numbers ─────────────────────────────────────────────────────────────
    def term(self, level: int) -> tuple[str, int]:
        """A sum and what it makes: the higher the level, the more is in it."""
        rng = self.rng
        if level <= 2:
            a, b = rng.randint(2, 6 + level * 4), rng.randint(2, 6 + level * 4)
            return (f"{a} + {b}", a + b) if rng.random() < 0.7 or a == b else (f"{max(a, b)} − {min(a, b)}", abs(a - b))
        if level <= 4:
            a, b = rng.randint(12, 30 + level * 12), rng.randint(5, 20 + level * 8)
            return (f"{a} + {b}", a + b) if rng.random() < 0.5 else (f"{a + b} − {b}", a)
        if level <= 6:
            a, b = rng.randint(3, 9), rng.randint(3, 6 + level)
            return rng.choice(((f"{a} × {b}", a * b), (f"{a * b} ÷ {a}", b), (f"{a} × {b} + {a}", a * b + a)))
        if level <= 8:
            a, b, c = rng.randint(4, 12), rng.randint(3, 9), rng.randint(5, 30)
            less = min(c, a * b - 1)
            return rng.choice(((f"{a} × {b} + {c}", a * b + c), (f"{a} × {b} − {less}", a * b - less), (f"({a} + {b}) × {c % 7 + 2}", (a + b) * (c % 7 + 2)), (f"{a} × {a} − {b}", a * a - b)))
        a, b, c, d = rng.randint(8, 14), rng.randint(8, 12), rng.randint(3, 7), rng.randint(3, 7)
        return rng.choice(((f"{a} × {b} − {c} × {d}", a * b - c * d), (f"({a} + {b}) × ({c} + {d})", (a + b) * (c + d)), (f"{a * b * c} ÷ {c} − {d}", a * b - d), (f"{a} × {a} + {c} × {c}", a * a + c * c)))

    def task_sum(self, level: int):
        text, value = self.term(level)
        return {"ask": "result", "view": {"t": "text", "text": text + " = ?"}}, value

    def task_gap(self, level: int):
        rng = self.rng
        if level <= 3:
            a, b = rng.randint(3, 10 + level * 6), rng.randint(3, 10 + level * 6)
            text, value = rng.choice(((f"{a} + ? = {a + b}", b), (f"? + {b} = {a + b}", a), (f"{a + b} − ? = {a}", b), (f"? − {a} = {b}", a + b)))
        elif level <= 7:
            a, b = rng.randint(3, 6 + level), rng.randint(3, 9)
            text, value = rng.choice(((f"{a} × ? = {a * b}", b), (f"? × {b} = {a * b}", a), (f"{a * b} ÷ ? = {a}", b), (f"? − {a * b} = {b}", a * b + b), (f"? ÷ {a} = {b}", a * b)))
        else:
            a, b, c = rng.randint(4, 12), rng.randint(3, 9), rng.randint(4, 40)
            text, value = rng.choice(((f"{a} × ? + {c} = {a * b + c}", b), (f"? × {b} − {c} = {a * b - c}", a), (f"({a} + ?) × {b} = {(a + c) * b}", c), (f"{a} × {b} = ? − {c}", a * b + c)))
        return {"ask": "gap", "view": {"t": "text", "text": text}}, value

    def task_row(self, level: int):
        rng = self.rng
        way = rng.choice(("add", "add", "times", "less") if level <= 3 else ("add", "times", "two", "grow", "less", "half") if level <= 6
                         else ("two", "grow", "sum", "square", "prime", "cube", "twice", "half"))
        if way == "add":
            start, step = rng.randint(1, 9 + level * 3), rng.randint(2, 3 + level * 2)
            row = [start + step * i for i in range(5)]
        elif way == "less":
            end, step = rng.randint(1, 20), rng.randint(2, 3 + level * 2)
            row = [end + step * (4 - i) for i in range(5)]
        elif way == "times":
            start, factor = rng.randint(1, 4), rng.choice((2, 2, 3))
            row = [start * factor ** i for i in range(5)]
        elif way == "half":
            end = rng.randint(1, 6)
            row = [end * 2 ** (4 - i) for i in range(5)]
        elif way == "two":                                # two steps that take turns
            a, b = rng.randint(2, 6), rng.randint(7, 12)
            row = [rng.randint(1, 12)]
            for i in range(5):
                row.append(row[-1] + (a if i % 2 == 0 else b))
        elif way == "grow":                               # the step grows by one each time
            step = rng.randint(1, 4)
            row = [rng.randint(1, 10)]
            for i in range(5):
                row.append(row[-1] + step + i)
        elif way == "sum":                                # every number is the sum of the two before it
            row = [rng.randint(1, 4), rng.randint(2, 6)]
            while len(row) < 6:
                row.append(row[-1] + row[-2])
        elif way == "twice":                              # double it and add one
            row = [rng.randint(1, 5)]
            for _ in range(4):
                row.append(row[-1] * 2 + 1)
        elif way == "prime":
            start = rng.randrange(len(PRIMES) - 6)
            row = list(PRIMES[start:start + 6])
        elif way == "cube":
            start = rng.randint(1, 3)
            row = [(start + i) ** 3 for i in range(5)]
        else:
            start = rng.randint(1, 6)
            row = [(start + i) ** 2 for i in range(5)]
        return {"ask": "next", "view": {"t": "row", "items": row[:-1] + ["?"]}}, row[-1]

    def task_biggest(self, level: int):
        least = self.rng.random() < 0.35
        while True:
            terms = [self.term(max(1, level - 1)) for _ in range(4)]
            values = [value for _text, value in terms]
            wanted = min(values) if least else max(values)
            if values.count(wanted) == 1 and len({text for text, _value in terms}) == 4:
                return {"ask": "smallest" if least else "biggest", "picks": [{"t": "text", "text": text} for text, _value in terms]}, LETTERS[values.index(wanted)]

    def task_dice(self, level: int):
        faces = [self.rng.randint(1, 6) for _ in range(min(7, 2 + level // 2))]
        return {"ask": "pips", "view": {"t": "dice", "faces": faces}}, sum(faces)

    def task_clock(self, level: int):
        rng = self.rng
        hour, minute = rng.randint(1, 12), rng.choice((0, 30) if level <= 3 else (0, 15, 30, 45) if level <= 6 else tuple(range(0, 60, 5)))

        def said(hours: int, minutes: int) -> str:
            return f"{(hours - 1) % 12 + 1}:{minutes % 60:02d}"

        wrong = {said(hour + 1, minute), said(hour - 1, minute), said(hour, minute + 15), said(hour, minute + 30), said(minute // 5, hour * 5), said(hour + 6, minute)} - {said(hour, minute)}
        picks, letter = self.lettered({"t": "text", "text": said(hour, minute)}, [{"t": "text", "text": text} for text in rng.sample(sorted(wrong), 3)])
        return {"ask": "time", "view": {"t": "clock", "h": hour, "m": minute}, "picks": picks}, letter

    def task_fraction(self, level: int):
        rng, least = self.rng, self.rng.random() < 0.35
        while True:
            parts = [(rng.randint(1, bottom - 1), bottom) for bottom in (rng.randint(2, 4 + level) for _ in range(4))]
            values = sorted(top / bottom for top, bottom in parts)
            apart = values[1] - values[0] if least else values[-1] - values[-2]
            if min(b - a for a, b in zip(values, values[1:])) > 1e-9 and (apart > 0.08 or level > 4):
                wanted = values[0] if least else values[-1]
                place = [top / bottom for top, bottom in parts].index(wanted)
                piece = "pie" if level <= 3 else "fraction"          # drawn as a cake first, written as a fraction later
                return {"ask": "smallest" if least else "biggest", "picks": [{"t": piece, "top": top, "bottom": bottom} for top, bottom in parts]}, LETTERS[place]

    def task_middle(self, level: int):
        low, half = self.rng.randint(1, 10 + level * 12), self.rng.randint(2, 4 + level * 5)
        return {"ask": "middle", "view": {"t": "row", "items": [low, "?", low + half * 2]}}, low + half

    def task_roman(self, level: int):
        rng = self.rng
        if level > 6 and rng.random() < 0.5:
            a, b = rng.randint(3, 10 + level * 4), rng.randint(3, 10 + level * 4)
            return {"ask": "result", "view": {"t": "text", "text": f"{roman(a)} + {roman(b)} = ?"}}, a + b
        number = rng.randint(2, 12 + level * 6) if level <= 3 else rng.randint(20, 100 + level * 40) if level <= 6 else rng.randint(300, 3999)
        return {"ask": "roman", "view": {"t": "text", "text": roman(number) + " = ?"}}, number

    # ── Shapes ──────────────────────────────────────────────────────────────
    def shape(self, **changes) -> dict:
        return {"t": "shape", "shape": self.rng.choice(SHAPES), "tint": self.rng.choice(TINTS), "size": 1.0, "turn": 0, **changes}

    def different(self, count: int, taken: list | None = None, forms: bool = False) -> list[dict]:
        """So many shapes that all differ in form or colour, from each other and from those taken already. With ``forms``
        every one has a form of its own: where a shape stands for something, colour alone must not tell two apart."""
        pieces = list(taken or [])
        while len(pieces) < count + len(taken or []):
            piece = self.shape()
            if not any(piece["shape"] == one["shape"] and (forms or piece["tint"] == one["tint"]) for one in pieces):
                pieces.append(piece)
        return pieces[len(taken or []):]

    def task_odd(self, level: int):
        rng = self.rng
        same = self.shape(turn=rng.choice((0, 0, 15, 30)))
        other = dict(same)
        way = rng.choice(("shape", "tint") if level <= 3 else ("shape", "tint", "size", "turn") if level <= 6 else ("size", "turn", "shade"))
        if way == "shape":
            other["shape"] = rng.choice([one for one in SHAPES if one != same["shape"] and {one, same["shape"]} != {"circle", "hexagon"}])
        elif way == "tint":
            other["tint"] = rng.choice([one for one in TINTS if one != same["tint"]])
        elif way == "size":
            other["size"] = round(1 - (0.34 - level * 0.02), 2)          # the higher the level, the smaller the difference
        elif way == "turn":
            same["shape"] = other["shape"] = rng.choice(("square", "triangle", "diamond", "star"))      # a circle looks the same turned
            other["turn"] = same["turn"] + (40 - level * 2)
        else:
            other["shade"] = round(0.45 + level * 0.03, 2)               # a little paler
        picks, letter = self.lettered(other, [dict(same), dict(same), dict(same)])
        return {"ask": "different", "picks": picks}, letter

    def spots(self, count: int, wide: int = 8, high: int = 6) -> list[list[float]]:
        """Places for so many things in a picture, none on top of another: a grid, each a little off its place."""
        cells = self.rng.sample(range(wide * high), count)
        return [[round((cell % wide + 0.5 + self.rng.uniform(-0.24, 0.24)) / wide, 3), round((cell // wide + 0.5 + self.rng.uniform(-0.24, 0.24)) / high, 3)] for cell in cells]

    def task_dots(self, level: int):
        rng = self.rng
        tints = rng.sample(TINTS, 2 if level <= 5 else 3)
        dots = [spot + [rng.randrange(len(tints))] for spot in self.spots(8 + level * 3 + rng.randint(0, 4))]
        asked = rng.randrange(len(tints))
        dots[0][2] = asked
        return {"ask": "dots", "view": {"t": "dots", "dots": dots, "tints": tints, "sample": asked}}, sum(1 for dot in dots if dot[2] == asked)

    def task_corners(self, level: int):
        rng = self.rng
        way = rng.choice(("even",) if level <= 2 else ("even", "star", "stairs"))
        if way == "even":                                 # all sides the same, turned by chance
            count, start = rng.randint(3, min(9, 5 + level // 2)), rng.uniform(0, math.tau)
            ring = [[50 + 42 * math.cos(start + math.tau * i / count), 50 + 42 * math.sin(start + math.tau * i / count)] for i in range(count)]
        elif way == "star":                               # every point is a corner, and so is every notch
            count, start = rng.randint(3, 4 + level // 2) * 2, rng.uniform(0, math.tau)
            inner = 43 * math.cos(math.tau / count) * rng.uniform(0.36, 0.5)        # well inside the line from point to point, or a notch would be no corner
            ring = [[50 + (43 if i % 2 == 0 else inner) * math.cos(start + math.tau * i / count), 50 + (43 if i % 2 == 0 else inner) * math.sin(start + math.tau * i / count)] for i in range(count)]
        else:                                             # stairs: two corners a step, and the two at the foot
            steps = rng.randint(2, 2 + level // 2)
            size, ring = 76 / steps, [[12, 88], [88, 88]]
            for step in range(1, steps + 1):
                ring += [[88 - size * (step - 1), 88 - size * step], [88 - size * step, 88 - size * step]]
            count, quarter = len(ring), rng.randrange(4)
            ring = [[x, y] if quarter == 0 else [100 - y, x] if quarter == 1 else [100 - x, 100 - y] if quarter == 2 else [y, 100 - x] for x, y in ring]
        return {"ask": "corners", "view": {"t": "polygon", "points": [[round(x, 1), round(y, 1)] for x, y in ring], "tint": rng.choice(TINTS)}}, count

    def task_shapes(self, level: int):
        rng = self.rng
        while True:
            kinds = rng.sample(SHAPES, 3 if level <= 6 else 4)
            if not {"circle", "hexagon"} <= set(kinds):   # too alike when they are small
                break
        items = [spot + [rng.choice(kinds), rng.choice(TINTS), round(rng.uniform(0.8, 1.1), 2)] for spot in self.spots(7 + level * 2 + rng.randint(0, 3), 7, 5)]
        asked = rng.choice(kinds)
        items[0][2] = asked
        return {"ask": "shapes", "view": {"t": "shapes", "items": items, "sample": asked}}, sum(1 for item in items if item[2] == asked)

    def task_most(self, level: int):
        rng, least = self.rng, self.rng.random() < 0.35
        base, apart = rng.randint(3, 5 + level), max(2, 5 - level // 2)
        counts = [base + apart * step for step in rng.sample(range(7), 4)]
        tint = rng.choice(TINTS)
        picks = [{"t": "dots", "dots": [spot + [0] for spot in self.spots(count, 7, 6)], "tints": [tint]} for count in counts]
        return {"ask": "fewest" if least else "most", "picks": picks}, LETTERS[counts.index(min(counts) if least else max(counts))]

    def figure(self, size: int, count: int) -> list[int]:
        """Some fields of a grid that hang together and look different in a mirror, however they are turned."""
        rng = self.rng
        while True:
            cells = {rng.randrange(size * size)}
            while len(cells) < count:
                cell = rng.choice(sorted(cells))
                col, row = cell % size, cell // size
                across, down = rng.choice(((1, 0), (-1, 0), (0, 1), (0, -1)))
                if 0 <= col + across < size and 0 <= row + down < size:
                    cells.add((row + down) * size + col + across)
            figure = sorted(cells)
            turns, flips = [turned(figure, size, times) for times in range(4)], [turned(mirrored(figure, size), size, times) for times in range(4)]
            if len({tuple(one) for one in turns}) == 4 and len({tuple(one) for one in flips}) == 4 and not any(one in turns for one in flips):
                return figure

    def task_turned(self, level: int):
        rng = self.rng
        size = 3 if level <= 5 else 4
        cells = self.figure(size, 4 if level <= 3 else 5 if level <= 7 else 6)
        right = {"t": "cells", "n": size, "lit": turned(cells, size, rng.randint(1, 3))}
        wrong = [{"t": "cells", "n": size, "lit": turned(mirrored(cells, size), size, times)} for times in rng.sample(range(4), 3)]
        picks, letter = self.lettered(right, wrong)
        return {"ask": "turned", "view": {"t": "cells", "n": size, "lit": cells}, "picks": picks}, letter

    def task_mirror(self, level: int):
        rng = self.rng
        size = 3 if level <= 5 else 4
        cells = self.figure(size, 4 if level <= 3 else 5 if level <= 7 else 6)
        right = {"t": "cells", "n": size, "lit": turned(mirrored(cells, size), size, 0 if level <= 6 else rng.randrange(4))}       # higher up the mirror image is turned as well
        wrong = [{"t": "cells", "n": size, "lit": turned(cells, size, times)} for times in (1, 2, 3)]
        picks, letter = self.lettered(right, wrong)
        return {"ask": "mirror", "view": {"t": "cells", "n": size, "lit": cells}, "picks": picks}, letter

    def task_nextshape(self, level: int):
        rng = self.rng
        unit = self.different(2 if level <= 3 else 3 if level <= 7 else 4)
        if level > 5 and rng.random() < 0.5:
            unit.insert(1, dict(unit[0]))                 # one of them comes twice in the pattern
        shown = len(unit) * 2 + rng.randrange(len(unit))
        right = dict(unit[shown % len(unit)])
        others = [piece for index, piece in enumerate(unit) if piece != right and piece not in unit[:index]][:2]
        wrong = others + self.different(3 - len(others), unit)
        picks, letter = self.lettered(right, wrong)
        return {"ask": "nextshape", "view": {"t": "strip", "items": [dict(unit[i % len(unit)]) for i in range(shown)] + ["?"]}, "picks": picks}, letter

    # ── Memory ──────────────────────────────────────────────────────────────
    def task_pattern(self, level: int):
        rng = self.rng
        size = 4 if level <= 6 else 5
        lit = sorted(rng.sample(range(size * size), 3 + level // 2 + (2 if size == 5 else 0)))
        wrong: list[list[int]] = []
        while len(wrong) < 3:
            other = list(lit)
            other[rng.randrange(len(other))] = rng.choice([cell for cell in range(size * size) if cell not in lit])       # one field is somewhere else
            other.sort()
            if other not in wrong:
                wrong.append(other)
        picks, letter = self.lettered({"t": "cells", "n": size, "lit": lit}, [{"t": "cells", "n": size, "lit": other} for other in wrong])
        return {"ask": "pattern", "watch": "pattern", "view": {"t": "cells", "n": size, "lit": lit}, "picks": picks, "look": LOOK_SECONDS}, letter

    def task_digits(self, level: int):
        rng = self.rng
        number = [rng.randint(1, 9)] + [rng.randint(0, 9) for _ in range(min(8, 3 + level // 2) - 1)]
        wrong: list[list[int]] = []
        while len(wrong) < 3:
            other, place = list(number), rng.randrange(len(number))
            if rng.random() < 0.5 and place:
                other[place - 1], other[place] = other[place], other[place - 1]      # two neighbours changed places
            else:
                other[place] = rng.randint(1, 9)                                     # one digit is another
            if other != number and other not in wrong and other[0]:
                wrong.append(other)
        picks, letter = self.lettered({"t": "text", "text": " ".join(map(str, number))}, [{"t": "text", "text": " ".join(map(str, other))} for other in wrong])
        return {"ask": "digits", "watch": "number", "view": {"t": "text", "text": " ".join(map(str, number))}, "picks": picks, "look": LOOK_SECONDS + (1 if len(number) > 5 else 0)}, letter

    def task_newcomer(self, level: int):
        there = self.different(min(8, 4 + level // 2))
        new = self.different(1, there)[0]
        picks, letter = self.lettered(new, self.rng.sample(there, 3))
        return {"ask": "newcomer", "watch": "shapes", "view": {"t": "strip", "items": there}, "picks": picks, "look": LOOK_SECONDS + (1 if len(there) > 5 else 0)}, letter

    def task_gone(self, level: int):
        there = self.different(min(8, 4 + level // 2))
        place = self.rng.randrange(len(there))
        picks, letter = self.lettered(there[place], self.different(3, there))      # the others to choose from were never there
        after = [piece if index != place else "?" for index, piece in enumerate(there)]
        return {"ask": "gone", "watch": "shapes", "view": {"t": "strip", "items": there}, "then": {"t": "strip", "items": after}, "picks": picks,
                "look": LOOK_SECONDS + (1 if len(there) > 5 else 0)}, letter

    def task_order(self, level: int):
        rng = self.rng
        tints = rng.sample(TINTS, 4)
        order = [rng.randrange(4)]
        while len(order) < min(7, 3 + level // 2):
            order.append(rng.choice([light for light in range(4) if light != order[-1]]))      # never the same light twice running
        show = {"watch": "lights", "view": {"t": "lights", "tints": tints, "order": order, "step": 0.7}, "look": round(len(order) * 0.7 + 0.6, 1)}
        if level > 3 and rng.random() < 0.4:              # how often one of them lit up
            light = rng.choice(order)
            return {**show, "ask": "often", "then": {"t": "sums", "rows": [[{"t": "swatch", "tint": tints[light]}, "×", "?"]]}}, order.count(light)
        nth = rng.randrange(len(order))
        return {**show, "ask": "order", "nth": nth + 1, "picks": [{"t": "swatch", "tint": tint} for tint in tints]}, LETTERS[order[nth]]

    # ── Logic ───────────────────────────────────────────────────────────────
    def task_symbols(self, level: int):
        rng = self.rng
        first, second, third = self.different(3, forms=True)
        a, b, c = rng.randint(2, 4 + level * 2), rng.randint(2, 4 + level * 2), rng.randint(2, 9)
        if level <= 4:
            rows, value = rng.choice((
                ([[first, "+", first, "=", str(a * 2)], [first, "+", second, "=", str(a + b)], [second, "=", "?"]], b),
                ([[first, "+", first, "+", first, "=", str(a * 3)], [first, "+", second, "=", str(a + b)], [second, "=", "?"]], b),
                ([[first, "+", first, "=", str(a * 2)], [second, "−", first, "=", str(b)], [second, "=", "?"]], a + b),
            ))
        elif level <= 7:
            rows, value = rng.choice((
                ([[first, "+", first, "=", str(a * 2)], [first, "×", second, "=", str(a * b)], [second, "+", third, "=", str(b + c)], [third, "=", "?"]], c),
                ([[first, "×", first, "=", str(a * a)], [first, "+", second, "=", str(a + b)], [second, "×", third, "=", str(b * c)], [third, "=", "?"]], c),
            ))
        else:
            less = min(c, b - 1)
            rows, value = rng.choice((
                ([[first, "×", first, "=", str(a * a)], [second, "−", first, "=", str(b)], [second, "×", third, "=", str((a + b) * c)], [third, "=", "?"]], c),
                ([[first, "+", first, "=", str(a * 2)], [first, "+", second, "=", str(a + b)], [second, "−", third, "=", str(b - less)], [first, "+", second, "×", third, "=", "?"]],
                 a + b * less),                           # the times comes before the plus
            ))
        return {"ask": "line", "view": {"t": "sums", "rows": rows}}, value

    def task_table(self, level: int):
        rng = self.rng
        way = rng.choice(("step",) if level <= 3 else ("step", "plus") if level <= 6 else ("plus", "times"))
        if way == "step":                                 # every row goes on by the same step
            step = rng.randint(2, 3 + level * 2)
            rows = [[start + step * i for i in range(3)] for start in rng.sample(range(1, 21), 3)]       # three different starts: the step is all the rows share
            row, col = rng.randrange(3), rng.randrange(3)
        else:                                             # the third of a row is made of the first two
            firsts = rng.sample(range(3, 21 + level * 4) if way == "plus" else range(3, 10), 3)                # never 2 and 2: that is 4 both ways
            rows = [[a, b, a + b if way == "plus" else a * b] for a, b in ((a, rng.randint(2, 20 + level * 4) if way == "plus" else rng.randint(2, 4 + level)) for a in firsts)]
            row, col = 2, 2 if level <= 7 else rng.randrange(3)
        value, rows[row][col] = rows[row][col], "?"
        return {"ask": "gap", "view": {"t": "table", "rows": rows}}, value

    def task_balance(self, level: int):
        rng = self.rng
        light, middle, heavy = self.different(3, forms=True)
        a, b, many = rng.randint(2, 3 if level <= 5 else 4), rng.randint(2, 3 if level <= 5 else 4), rng.randint(1, 3)
        if level <= 3:
            rows, value = [[middle, "=", *[light] * a], [*[middle] * (many + 1), "=", "?", "×", light]], a * (many + 1)
        else:
            rows, value = [[middle, "=", *[light] * a], [heavy, "=", *[middle] * b], [*[heavy] * many, "=", "?", "×", light]], a * b * many
        return {"ask": "line", "view": {"t": "sums", "rows": rows}}, value

    def task_stranger(self, level: int):
        rng = self.rng
        while True:
            way = rng.choice(("even", "ends", "five") if level <= 3 else ("times", "square", "even") if level <= 7 else ("times", "square", "prime"))
            top = 20 + level * 20
            if way == "even":
                rest = rng.randrange(2)
                trait, pool = (lambda n, rest=rest: n % 2 == rest), range(2, top)
            elif way == "ends":
                digit = rng.randrange(10)
                trait, pool = (lambda n, digit=digit: n % 10 == digit), range(10, top + 60)
            elif way in ("five", "times"):
                factor = rng.choice((5, 10)) if way == "five" else rng.randint(3, 9)
                trait, pool = (lambda n, factor=factor: n % factor == 0), range(factor, factor * (8 + level * 2))
            elif way == "square":
                trait, pool = (lambda n: math.isqrt(n) ** 2 == n), range(2, 30 + level * 20)
            else:
                trait, pool = (lambda n: n in PRIMES), range(3, 99, 2)       # odd numbers only: the even ones would give it away
            inside, outside = [n for n in pool if trait(n)], [n for n in pool if not trait(n)]
            if len(inside) < 3 or not outside:
                continue
            numbers, letter = self.lettered(rng.choice(outside), rng.sample(inside, 3))
            if all(lonely(numbers, other) in (None, LETTERS.index(letter)) for other in TRAITS):      # nothing else may set another number apart
                return {"ask": "stranger", "picks": [{"t": "text", "text": str(number)} for number in numbers]}, letter

    def task_chain(self, level: int):
        rng = self.rng
        chain = self.different(4, forms=True)             # from the biggest to the smallest
        rows = [[chain[i], ">", chain[i + 1]] if level <= 3 or rng.random() < 0.5 else [chain[i + 1], "<", chain[i]] for i in range(3)]
        if level > 2:
            rng.shuffle(rows)
        least = rng.random() < 0.5
        picks, letter = self.lettered(chain[3 if least else 0], rng.sample(chain[:3] if least else chain[1:], 3))
        return {"ask": "smallest" if least else "biggest", "view": {"t": "sums", "rows": rows}, "picks": picks}, letter

    # ── Answers ─────────────────────────────────────────────────────────────
    def read(self, question: dict, word: str):
        picks = question["show"].get("picks")
        if picks:
            place = rounds.chosen(word, [pick.get("text", "") if isinstance(pick, dict) else "" for pick in picks])
            return None if place is None else LETTERS[place]
        word = rounds.plain(word).removeprefix("=").lstrip()
        return str(int(word)) if NUMBER.match(word) else None

    def shown(self, question: dict, results: list[dict]) -> dict:
        spread: dict = {}
        for result in results:
            spread[result["value"]] = spread.get(result["value"], 0) + 1
        most = sorted(spread.items(), key=lambda item: -item[1])[:6]
        return {"answer": question["answer"], "spread": [{"value": value, "count": count} for value, count in most]}

    def reveal(self, now: float) -> None:
        super().reveal(now)
        settings, game = self.config(), self.load()
        result = game["question"]["result"]
        if result["answered"]:                            # the tasks follow how well the chat does
            share = result["right"] / result["answered"]
            game["level"] = max(1.0, min(10.0, self.level(settings, game) + (0.5 if share >= RISES else -0.5 if share < FALLS else 0)))

    def joker(self, settings: dict, game: dict, question: dict) -> dict | None:
        game["ends_at"] += MORE_SECONDS
        question["seconds"] += MORE_SECONDS
        return {"what": "time", "seconds": MORE_SECONDS}

    def extra(self, settings: dict, game: dict) -> dict:
        return {"level": round(self.level(settings, game)), "families": self.families(settings)}

    def settings(self, data: dict, current: dict, changes: dict) -> str | None:
        for family in FAMILIES:
            if family in data:
                changes[family] = bool(data[family])
        if not any(changes.get(family, current[family]) for family in FAMILIES):
            return "Choose at least one family of tasks."
        if "level" in changes and changes["level"] != as_int(current["level"], 1, 1, 10):
            with self.lock:
                self.load()["level"] = float(changes["level"])            # a new starting level counts at once
        return None

    def act_reset(self, data: dict) -> str | None:
        problem = super().act_reset(data)
        self.load().pop("level", None)
        return problem


game = Sprint("sprint", "Brain Sprint", DEFAULTS, {"level": (1, 10), "answer_seconds": (5, 120)})
config, public, forget, tick, start_background = game.config, game.public, game.forget, game.tick, game.start_background
on_chat, on_like, on_gift, on_support = game.on_chat, game.on_like, game.on_gift, game.on_support
