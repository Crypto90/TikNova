"""Nova Quiz: questions with four answers, in rounds (tiknova/rounds.py).

The questions come from four places:

* The library of facts (static/quiz, built by scripts/quiz_build.py from Wikidata, which is in the public
  domain): countries, capitals, cities, mountains, rivers, chemical elements, films, series, books, paintings,
  video games, bands and football clubs, each with its name in every language of the app. A question is made
  from the facts when it is asked: "Which city is the capital of this country?" with three wrong capitals from
  the same part of the world, "Which of these films is the oldest?" with four films drawn by chance. So the
  same fact never looks the same twice, and there are more questions than a streamer can ask in years.
* Numbers the game works out itself (prime numbers, hours and minutes, per cent).
* Sets written by hand (static/quiz/sets/<language>.txt) in the languages that have one.
* The streamer's own questions, typed into the dashboard.

A question never comes back soon: the game remembers what it asked last (ASKED) and which kinds of question
came lately. Likes fill the 50:50 joker, which takes two wrong answers away for everybody; a gift doubles its
sender's points for one question.

What a question looks like for the page (templates/overlays/quiz.html):
    show = {"topic": …, "ask": which sentence is asked or None, "value": a number in that sentence or None,
            "text": the question itself (hand-written ones), "subject": what is asked about, "picks": four answers}
The sentences live in the page, where they are translated; names of things are never translated by the app.
"""
import json
import math
import os
import zlib

from . import i18n, paths, rounds
from .core import app, as_int, body, cfg_get, cfg_set, fail, ok

TOPICS = ("world", "science", "screen", "arts", "sport", "general", "own")
DEFAULTS = {"questions": 10, "answer_seconds": 20, "reward": 100, "start_word": "quiz", **{topic: True for topic in TOPICS}}
LETTERS = "ABCD"
ASKED = 1500                        # how many questions the game remembers, so none comes back soon
KINDS_KEPT = 40                     # and how many kinds of question
OWN_MOST, TEXT_MOST, ANSWER_MOST = 2000, 180, 70
PRIMES = [n for n in range(2, 200) if all(n % d for d in range(2, int(n ** 0.5) + 1))]
# How often a topic comes, next to the others: about as often as it has things to ask, so a small one is not used up early.
WEIGHTS = {"world": 600, "screen": 600, "arts": 600, "sport": 500, "science": 400, "own": 300}
_facts: dict | None = None
_libraries: dict = {}


def parse(text: str) -> tuple[list[dict], list[int]]:
    """Questions written by hand. One question is a block of five lines: the question, then four answers, the
    right one marked with a star in front. Blocks are divided by an empty line; a line that starts with # is a
    note. Returns the questions and the numbers of the lines where a block is not a question."""
    questions, problems, block, first = [], [], [], 0
    for number, line in enumerate((text or "").splitlines() + [""], 1):
        line = line.strip()
        if line.startswith("#"):
            continue
        if line:
            first = first or number
            block.append(line)
            continue
        if block:
            answers = block[1:]
            right = [answer[1:].strip() for answer in answers if answer.startswith("*")]
            wrong = [answer for answer in answers if not answer.startswith("*")]
            names = {answer.casefold() for answer in right + wrong}
            if (len(answers) == 4 and len(right) == 1 and len(names) == 4 and all(names) and len(block[0]) <= TEXT_MOST
                    and all(len(answer) <= ANSWER_MOST for answer in right + wrong) and len(questions) < OWN_MOST):
                questions.append({"text": block[0], "answers": right + wrong})
            else:
                problems.append(first)
        block, first = [], 0
    return questions, problems


def facts() -> dict:
    global _facts
    if _facts is None:
        try:
            with open(paths.resource("static", "quiz", "facts.json"), encoding="utf-8") as handle:
                _facts = json.load(handle)
        except (OSError, ValueError):
            _facts = {}
    return _facts


class Library:
    """The facts with their names in one language, and the hand-written set of that language."""

    def __init__(self, code: str):
        self.code = code
        try:
            with open(paths.resource("static", "quiz", "names", code + ".json"), encoding="utf-8") as handle:
                self.names = json.load(handle)
        except (OSError, ValueError):
            self.names = {}
        try:
            with open(paths.resource("static", "quiz", "sets", code + ".txt"), encoding="utf-8") as handle:
                self.sets = parse(handle.read())[0]
        except OSError:
            self.sets = []
        self.kept: dict = {}

    def name(self, qid) -> str | None:
        """What a thing is called here, with a capital letter in front: it stands alone as an answer."""
        name = self.names.get(qid) if isinstance(qid, str) else None
        return name[0].upper() + name[1:] if name else None

    def rows(self, table: str, *fields: str) -> list[dict]:
        """The rows of a table that can be asked about: the thing has a name here, and so has everything in ``fields``
        that is a thing itself; fields that are numbers are there."""
        key = (table, fields)
        if key not in self.kept:
            def filled(row: dict) -> bool:
                return all(row.get(field) is not None and (not thing(row[field]) or row[field] in self.names) for field in fields)
            rows = [row for row in facts().get(table, []) if (row["id"] in self.names or not thing(row["id"])) and filled(row)]
            called: dict = {}
            for row in rows:
                name = (self.names.get(row["id"]) or row["id"]).casefold()
                called[name] = called.get(name, 0) + 1
            # Two things of one name (a film and its remake, two cities) cannot be asked about: nobody would know which is meant.
            self.kept[key] = [row for row in rows if called[(self.names.get(row["id"]) or row["id"]).casefold()] == 1]
        return self.kept[key]

    def size(self) -> int:
        """About how many different things there are to ask about in this language."""
        return sum(len(self.rows(table)) for table in facts()) + len(self.sets)


def thing(value) -> bool:
    """Whether a value in a table is a thing with a name (Wikidata's Q numbers) and not a number or a sign."""
    return isinstance(value, str) and value[:1] == "Q" and value[1:].isdigit()


def library(code: str | None = None) -> Library:
    code = code or i18n.audience()
    if code not in _libraries:
        _libraries[code] = Library(code)
    return _libraries[code]


def four(rng, right: str, wrong: list) -> tuple[list[str], int] | None:
    """Four answers in a chance order and the place of the right one; None if there are not three wrong ones that read differently."""
    seen, picks = {str(right).casefold()}, []
    for name in wrong:
        if name is not None and str(name).casefold() not in seen:
            seen.add(str(name).casefold())
            picks.append(str(name))
            if len(picks) == 3:
                break
    if len(picks) < 3:
        return None
    place = rng.randrange(4)
    picks.insert(place, str(right))
    return picks, place


def question(mark: str, ask: str, answers, subject: str | None = None, value=None) -> dict | None:
    return {"mark": mark, "ask": ask, "subject": subject, "value": value, "picks": answers[0], "right": answers[1]} if answers else None


def shuffled(rng, items: list) -> list:
    items = list(items)
    rng.shuffle(items)
    return items


# ── The kinds of question. Each takes the library and the dice and returns a question, or None if it cannot make one. ──
def kin(row: dict, field: str):
    """What a thing belongs to, or the family of that (studios of one house, see scripts/quiz_corrections.py): two answers of
    one family would both be right."""
    return row.get("kin") or row[field]


def belongs(table: str, field: str, ask: str, near: str | None = None, needs: tuple = ()):
    """Asked about a thing: what belongs to it (the capital of a country, the director of a film)."""
    def make(lib: Library, rng):
        rows = lib.rows(table, field, *needs)
        if len(rows) < 8:
            return None
        row = rng.choice(rows)
        others = [other for other in shuffled(rng, rows) if kin(other, field) != kin(row, field)]
        if near:
            others.sort(key=lambda other: other.get(near) != row.get(near))      # those from the same corner first: they are the hard ones
        if lib.name(row[field]) == lib.name(row["id"]):
            return None                                   # Monaco's capital is Monaco: that is no question
        return question(f"{ask}:{row['id']}", ask, four(rng, lib.name(row[field]), [lib.name(other[field]) for other in others[:12]]), lib.name(row["id"]))
    return make


def owner(table: str, field: str, ask: str, near: str | None = None):
    """Asked about what a thing belongs to: which of four is its (which country has this capital, which film is by this director)."""
    def make(lib: Library, rng):
        rows = lib.rows(table, field)
        if len(rows) < 8:
            return None
        row = rng.choice(rows)
        if lib.name(row[field]) == lib.name(row["id"]):
            return None
        others = [other for other in shuffled(rng, rows) if kin(other, field) != kin(row, field)]
        if near:
            others.sort(key=lambda other: other.get(near) != row.get(near))
        return question(f"{ask}:{row['id']}", ask, four(rng, lib.name(row["id"]), [lib.name(other["id"]) for other in others[:12]]), lib.name(row[field]))
    return make


def extreme(table: str, field: str, ask: str, most: bool, apart: float = 1.4, gap: float = 0, only=None):
    """Which of four is the biggest (or the smallest) in something. The winner is clearly ahead: by the factor ``apart``, or by ``gap``."""
    def make(lib: Library, rng):
        rows = [row for row in lib.rows(table, field) if not only or only(row)]
        if len(rows) < 12:
            return None
        for _ in range(40):
            four_rows = sorted(rng.sample(rows, 4), key=lambda row: row[field], reverse=most)
            first, second = four_rows[0][field], four_rows[1][field]
            clear = (first - second if most else second - first) >= gap and (first >= second * apart if most else second >= first * apart) if gap == 0 or apart != 1 else abs(first - second) >= gap
            if clear and min(first, second) > 0:
                return question(f"{ask}:{four_rows[0]['id']}", ask, four(rng, lib.name(four_rows[0]["id"]), [lib.name(row["id"]) for row in four_rows[1:]]))
        return None
    return make


def year(table: str, ask: str):
    """In which year: the right one among three that are not far off."""
    def make(lib: Library, rng):
        rows = lib.rows(table, "year")
        if not rows:
            return None
        row = rng.choice(rows)
        reach = 4 if row["year"] > 1990 else 12 if row["year"] > 1900 else 40
        wrong = [number for number in shuffled(rng, range(row["year"] - reach * 2, row["year"] + reach * 2 + 1)) if number != row["year"] and number <= 2026]
        return question(f"{ask}:{row['id']}", ask, four(rng, row["year"], wrong), lib.name(row["id"]))
    return make


def continent_of(table: str, ask: str):
    def make(lib: Library, rng):
        rows = lib.rows(table, "continent")
        continents = sorted({row["continent"] for row in lib.rows("countries", "continent")})
        if not rows or len(continents) < 4:
            return None
        row = rng.choice(rows)
        if row["continent"] not in continents:
            return None
        return question(f"{ask}:{row['id']}", ask, four(rng, lib.name(row["continent"]), [lib.name(other) for other in shuffled(rng, continents) if other != row["continent"]]), lib.name(row["id"]))
    return make


def on_continent(there: bool):
    """Which of four countries is on a continent, or the one that is not."""
    def make(lib: Library, rng):
        rows = lib.rows("countries", "continent")
        if len(rows) < 40:
            return None
        continent = rng.choice(rows)["continent"]
        inside, outside = [row for row in rows if row["continent"] == continent], [row for row in rows if row["continent"] != continent]
        right, wrong = (inside, outside) if there else (outside, inside)
        if len(wrong) < 3:
            return None
        row = rng.choice(right)
        ask = "on_continent" if there else "off_continent"
        return question(f"{ask}:{row['id']}", ask, four(rng, lib.name(row["id"]), [lib.name(other["id"]) for other in rng.sample(wrong, min(8, len(wrong)))]), lib.name(continent))
    return make


def a_capital(lib: Library, rng):
    """Which of four cities is the capital of a country."""
    capitals, others = lib.rows("countries", "capital"), [row for row in lib.rows("cities") if not row["capital"]]
    if len(capitals) < 20 or len(others) < 20:
        return None
    row = rng.choice(capitals)
    return question(f"a_capital:{row['id']}", "a_capital", four(rng, lib.name(row["capital"]), [lib.name(other["id"]) for other in rng.sample(others, 8)]))


def language_of(lib: Library, rng):
    rows = [row for row in lib.rows("countries") if any(lib.name(language) for language in row["languages"])]
    if len(rows) < 20:
        return None
    row = rng.choice(rows)
    right = rng.choice([language for language in row["languages"] if lib.name(language)])
    wrong = [language for other in shuffled(rng, rows) for language in other["languages"] if language not in row["languages"]]
    return question(f"language:{row['id']}", "language", four(rng, lib.name(right), [lib.name(language) for language in wrong[:20]]), lib.name(row["id"]))


def symbol_of(lib: Library, rng):
    rows = lib.rows("elements")
    if len(rows) < 30:
        return None
    row = rng.choice(rows[:92])                           # the ones that are found in nature
    alike = sorted(shuffled(rng, rows), key=lambda other: other["symbol"][0] != row["symbol"][0])        # symbols with the same first letter first
    return question(f"symbol:{row['id']}", "symbol", four(rng, row["symbol"], [other["symbol"] for other in alike if other is not row][:6]), lib.name(row["id"]))


def element_of(lib: Library, rng):
    rows = lib.rows("elements")
    if len(rows) < 30:
        return None
    row = rng.choice(rows[:92])
    return question(f"element:{row['id']}", "element", four(rng, lib.name(row["id"]), [lib.name(other["id"]) for other in rng.sample(rows[:92], 8) if other is not row]), row["symbol"])


def atomic(lib: Library, rng):
    rows = lib.rows("elements")[:20]                      # the first twenty are school knowledge
    if len(rows) < 20:
        return None
    row = rng.choice(rows)
    return question(f"atomic:{row['id']}", "atomic", four(rng, row["number"], [number for number in shuffled(rng, range(max(1, row["number"] - 6), row["number"] + 7)) if number != row["number"]]), lib.name(row["id"]))


def planet(way: str):
    def make(lib: Library, rng):
        rows = lib.rows("planets")
        if len(rows) < 8:
            return None
        if way == "nth":
            row = rng.choice(rows)
            return question(f"planet_nth:{row['place']}", "planet_nth", four(rng, lib.name(row["id"]), [lib.name(other["id"]) for other in shuffled(rng, rows) if other is not row]), value=row["place"])
        score = {"biggest": lambda row: row["size"], "smallest": lambda row: -row["size"], "closest": lambda row: -row["place"], "farthest": lambda row: row["place"], "moons": lambda row: row["moons"]}[way]
        for _ in range(30):
            chosen = sorted(rng.sample(rows, 4), key=score, reverse=True)
            if score(chosen[0]) != score(chosen[1]):
                return question(f"planet_{way}:{chosen[0]['id']}", "planet_" + way, four(rng, lib.name(chosen[0]["id"]), [lib.name(other["id"]) for other in chosen[1:]]))
        return None
    return make


def olympics(way: str):
    """The Summer Games: where they were in a year, or when they were in a city that had them once."""
    def make(lib: Library, rng):
        rows = lib.rows("olympics", "city")
        if len(rows) < 20:
            return None
        if way == "city":
            row = rng.choice(rows)
            return question(f"olympics_city:{row['year']}", "olympics_city", four(rng, lib.name(row["city"]), [lib.name(other["city"]) for other in shuffled(rng, rows) if other["city"] != row["city"]]), value=row["year"])
        row = rng.choice([row for row in rows if sum(1 for other in rows if other["city"] == row["city"]) == 1])
        near = [other["year"] for other in shuffled(rng, rows) if other["year"] != row["year"] and abs(other["year"] - row["year"]) <= 24]
        return question(f"olympics_year:{row['year']}", "olympics_year", four(rng, row["year"], near), lib.name(row["city"]))
    return make


def world_cup(way: str):
    """The men's football World Cups: who won in a year, or where it was."""
    def make(lib: Library, rng):
        rows = lib.rows("worldcups", way)
        if len(rows) < 15:
            return None
        row = rng.choice(rows)
        nations = sorted({other[field] for other in lib.rows("worldcups") for field in ("host", "winner") if other[field]})
        return question(f"worldcup_{way}:{row['year']}", "worldcup_" + way, four(rng, lib.name(row[way]), [lib.name(nation) for nation in shuffled(rng, nations) if nation != row[way]]), value=row["year"])
    return make


def team_size(lib: Library, rng):
    rows = lib.rows("sports")
    if len(rows) < 6:
        return None
    row = rng.choice(rows)
    return question(f"team_size:{row['id']}", "team_size", four(rng, row["players"], [number for number in shuffled(rng, (4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15)) if number != row["players"]]), lib.name(row["id"]))


def numbers(way: str):
    """Questions the game works out itself."""
    def make(_lib: Library, rng):
        if way == "prime":
            right = rng.choice(PRIMES[4:40])
            wrong = [number for number in shuffled(rng, range(max(9, right - 30), right + 30)) if number not in PRIMES and number % 2 and number % 5]      # odd ones that look like primes
            return question(f"prime:{right}", "prime", four(rng, right, wrong))
        if way == "times":
            unit, factor = rng.choice((("minutes_in_hours", 60), ("seconds_in_minutes", 60), ("hours_in_days", 24), ("days_in_weeks", 7), ("months_in_years", 12)))
            count = rng.randint(2, 12)
            wrong = [count * factor + step * (factor // 2 or 1) for step in shuffled(rng, (-3, -2, -1, 1, 2, 3)) if count * factor + step * (factor // 2 or 1) > 0]
            return question(f"{unit}:{count}", unit, four(rng, count * factor, wrong), value=count)
        if way == "percent":
            share, whole = rng.choice((5, 10, 20, 25, 30, 40, 50, 60, 75)), rng.choice((20, 40, 60, 80, 120, 160, 200, 240, 300, 400, 500, 800))
            right = share * whole // 100
            wrong = [number for number in shuffled(rng, {right * 2, right // 2, right + whole // 10, abs(right - whole // 10), right + whole // 20, share, right * 3}) if number != right and number > 0]
            return question(f"percent:{share}:{whole}", "percent", four(rng, right, wrong), value=[share, whole])
        root = rng.randint(4, 25)
        wrong = [number for number in shuffled(rng, (root * root + root, root * root - root, (root + 1) ** 2, (root - 1) ** 2, root * root + 10, root * root - 10)) if number != root * root]
        return question(f"square:{root}", "square", four(rng, root * root, wrong), value=root)
    return make


SOURCES = {
    "world": {
        "capital": belongs("countries", "capital", "capital", near="continent"), "capital_of": owner("countries", "capital", "capital_of", near="continent"),
        "continent": continent_of("countries", "continent"), "on_continent": on_continent(True), "off_continent": on_continent(False),
        "largest": extreme("countries", "area", "largest", True), "smallest": extreme("countries", "area", "smallest", False),
        "most_people": extreme("countries", "people", "most_people", True, 1.5), "fewest_people": extreme("countries", "people", "fewest_people", False, 1.5),
        "currency": belongs("countries", "currency", "currency", near="continent"), "language": language_of,
        "city_country": belongs("cities", "country", "city_country"), "a_capital": a_capital, "bigger_city": extreme("cities", "people", "bigger_city", True, 1.7),
        "highest": extreme("mountains", "height", "highest", True, 1.08), "longest": extreme("rivers", "length", "longest", True, 1.15),
        "mountain_country": belongs("mountains", "country", "mountain_country"),
    },
    "science": {
        "symbol": symbol_of, "element": element_of, "atomic": atomic,
        "planet_nth": planet("nth"), "planet_biggest": planet("biggest"), "planet_smallest": planet("smallest"), "planet_closest": planet("closest"), "planet_farthest": planet("farthest"),
        "planet_moons": planet("moons"), "prime": numbers("prime"), "times": numbers("times"), "percent": numbers("percent"), "square": numbers("square"),
    },
    "screen": {
        "director": belongs("films", "maker", "director"), "film_of": owner("films", "maker", "film_of"), "film_year": year("films", "film_year"),
        "film_oldest": extreme("films", "year", "film_oldest", False, 1, 4), "film_newest": extreme("films", "year", "film_newest", True, 1, 4),
        "series_year": year("series", "series_year"), "series_oldest": extreme("series", "year", "series_oldest", False, 1, 3),
        "game_year": year("games", "game_year"), "game_oldest": extreme("games", "year", "game_oldest", False, 1, 3), "game_newest": extreme("games", "year", "game_newest", True, 1, 3),
        "studio": belongs("games", "maker", "studio"), "game_of": owner("games", "maker", "game_of"),
    },
    "arts": {
        "author": belongs("books", "maker", "author"), "book_of": owner("books", "maker", "book_of"), "painter": belongs("paintings", "maker", "painter"),
        "painting_of": owner("paintings", "maker", "painting_of"), "band_country": belongs("bands", "country", "band_country"), "band_of": owner("bands", "country", "band_of"),
    },
    "sport": {
        "club_country": belongs("clubs", "country", "club_country"), "club_of": owner("clubs", "country", "club_of"), "olympics_city": olympics("city"), "olympics_year": olympics("year"),
        "worldcup_winner": world_cup("winner"), "worldcup_host": world_cup("host"), "team_size": team_size,
    },
}


def written(questions_of):
    """A question somebody wrote: from the set of the language, or from the streamer."""
    def make(lib: Library, rng):
        questions = questions_of(lib)
        if not questions:
            return None
        one = rng.choice(questions)
        written_so = "\n".join([one["text"], *one["answers"]])      # with its answers: a question that was taken out and then corrected may come again
        made = question("text:%08x" % zlib.crc32(written_so.encode()), "", four(rng, one["answers"][0], shuffled(rng, one["answers"][1:])))
        return made and {**made, "text": one["text"]}
    return make


def own() -> dict:
    return cfg_get("quiz_own", {"text": ""})


SOURCES["general"] = {"general": written(lambda lib: lib.sets)}
SOURCES["own"] = {"own": written(lambda _lib: parse(own()["text"])[0])}


class Quiz(rounds.Rounds):
    boost = "double"                # a gift doubles its sender's points for one question

    def topics(self, settings: dict, lib: Library) -> list[str]:
        """The topics that are switched on and have something to ask in this language."""
        there = {"general": bool(lib.sets), "own": bool(parse(own()["text"])[0])}
        return [topic for topic in TOPICS if settings.get(topic) and there.get(topic, bool(facts()) or topic == "science")]

    def make(self, settings: dict, game: dict) -> dict:
        lib = library()
        topics = self.topics(settings, lib) or ["science"]          # numbers can always be asked
        asked, kinds, last, left_out = game.setdefault("asked", []), game.setdefault("kinds", []), game.get("topic"), set(self.left_out())
        made = None
        for attempt in range(60):
            open_now = [one for one in topics if one != last or attempt > 20] or topics
            topic = self.rng.choices(open_now, [WEIGHTS.get(one, min(600, 2 * len(lib.sets))) for one in open_now])[0]
            names = list(SOURCES[topic])
            self.rng.shuffle(names)
            names.sort(key=lambda name: max((at for at, one in enumerate(kinds) if one == name), default=-1))     # the kind that was longest ago first
            name = self.rng.choice(names[:(len(names) + 1) // 2])
            made = SOURCES[topic][name](lib, self.rng)
            if made and made["mark"] not in left_out and (zlib.crc32(made["mark"].encode()) not in asked or attempt > 40):
                break
            made = None
        if made is None:                                  # nothing to ask in the topics that are on: a sum can always be asked
            topic, name = "science", "square"
            made = SOURCES[topic][name](lib, self.rng)
        asked.append(zlib.crc32(made["mark"].encode()))
        kinds.append(name)
        del asked[:-ASKED], kinds[:-KINDS_KEPT]
        game["topic"] = topic
        return self.asked(topic, made)

    @staticmethod
    def asked(topic: str, made: dict) -> dict:
        return {"kind": "choice", "mark": made["mark"], "show": {"topic": topic, "ask": made["ask"], "value": made.get("value"), "text": made.get("text", ""), "subject": made.get("subject"), "picks": made["picks"]},
                "answer": LETTERS[made["right"]]}

    def read(self, question: dict, word: str):
        place = rounds.chosen(word, question["show"]["picks"])
        return None if place is None else LETTERS[place]

    def shown(self, question: dict, results: list[dict]) -> dict:
        return {"answer": question["answer"], "spread": [sum(1 for result in results if result["value"] == letter) for letter in LETTERS]}

    def joker(self, settings: dict, game: dict, question: dict) -> dict | None:
        """The 50:50 joker: two of the wrong answers are taken away."""
        question["cut"] = sorted(self.rng.sample([letter for letter in LETTERS if letter != question["answer"]], 2))
        return {"what": "half", "cut": question["cut"]}

    def extra(self, settings: dict, game: dict) -> dict:
        lib = library()
        return {"topics": self.topics(settings, lib), "language": lib.code, "size": lib.size(), "own": len(parse(own()["text"])[0])}

    def settings(self, data: dict, current: dict, changes: dict) -> str | None:
        for topic in TOPICS:
            if topic in data:
                changes[topic] = bool(data[topic])
        if not any(changes.get(topic, current[topic]) for topic in TOPICS):
            return "Choose at least one topic."
        return None

    # ── What the streamer can do besides ────────────────────────────────────
    def act_questions(self, data: dict) -> str | None:
        """The streamer's own questions, as text."""
        text = str(data.get("text") or "")[:400000]
        cfg_set("quiz_own", {"text": text})
        return None

    def act_ask(self, data: dict) -> str | None:
        """One question from the streamer, asked now: as a round of its own, or as the next question of the round that runs."""
        answers = [str(answer or "").strip()[:ANSWER_MOST] for answer in (data.get("answers") or [])][:4]
        text = str(data.get("text") or "").strip()[:TEXT_MOST]
        made = question("live", "", four(self.rng, answers[0], answers[1:]) if len(answers) == 4 and all(answers) else None)
        if not text or not made:
            return "A question needs its text and four different answers; the first one is the right one."
        if not self.config()["enabled"]:
            return "Switch the game on first."
        game, asked = self.load(), {**self.asked("own", {**made, "text": text}), "mark": None, "live": True}
        if game["phase"] == "idle":
            self.begin(self.clock(), queue=[asked])
        elif game["phase"] in ("ready", "ask", "show"):
            game["queue"].insert(0, asked)
            game["count"] += 1
            self.marks.update(dirty=True)
            self.announce("config")
        else:
            return "Wait until the podium is over."
        return None


game = Quiz("quiz", "Nova Quiz", DEFAULTS)
game.actions.update(questions=game.act_questions, ask=game.act_ask)
config, public, forget, tick, start_background = game.config, game.public, game.forget, game.tick, game.start_background
on_chat, on_like, on_gift, on_support = game.on_chat, game.on_like, game.on_gift, game.on_support


@app.route("/api/quiz/own")
def api_quiz_own():
    """The streamer's own questions as they typed them, and how many of them are complete."""
    text = own()["text"]
    questions, problems = parse(text)
    return ok(text=text, count=len(questions), problems=problems[:20])


@app.route("/api/quiz/check", methods=["POST"])
def api_quiz_check():
    """How many questions a text holds, before it is stored."""
    questions, problems = parse(str(body().get("text") or ""))
    return ok(count=len(questions), problems=problems[:20]) if len(questions) <= OWN_MOST else fail("Too many questions.")


def forget_library() -> None:
    """Read the facts from disk again (tests)."""
    global _facts
    _facts = None
    _libraries.clear()
