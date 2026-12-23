"""Best Guess: questions whose answer is a number. Nobody has to know it: whoever comes closest scores most.

The questions come from three places, so there is no end to them:

* The library of facts that Nova Quiz uses (static/quiz): how many million people live in a country, how high a
  mountain is, how long a river, in which year a film or a game came out, how many kilometres a planet is across.
* Pictures the game draws by chance and that are over too fast to count: how many dots, how many lit squares,
  how many per cent of a bar are filled; and sums that are too big to work out in the time, where a good
  estimate wins.
* The streamer: a question typed into the dashboard, with its answer or without. Without, the streamer gives the
  answer afterwards ("How many push-ups can I do?").

Scoring: every question says what counts as near (``near``: one year, five per cent of a number …). A guess that
hits the number exactly gets 150 points, one that is near 100, and then 70, 40 and 20 for twice, four and eight
times as far. The closest guess of all gets 50 on top. Likes fill a meter that gives a hint: between which two
numbers the answer lies. A gift is a second guess for its sender.

What a question looks like for the page (templates/overlays/guess.html):
    show = {"ask": which sentence, "subject": what is asked about, "text": the streamer's question,
            "view": a picture to estimate from or None, "plain": True for years (written without dots)}
"""
import re
import statistics
import zlib

from . import quiz, rounds
from .core import as_int

DEFAULTS = {"questions": 8, "answer_seconds": 25, "reward": 100, "start_word": "guess", "facts": True, "pictures": True, "sums": True}
SOURCES_OF = ("facts", "pictures", "sums")
ASKED, KINDS_KEPT = 1200, 24
EXACT, NEAR, STEPS = 150, 100, ((2, 70), (4, 40), (8, 20))       # points for a guess that is so many times "near" away
CLOSEST = 50                                             # on top for the closest guess of all
TEXT_MOST = 180
HOLD_SECONDS = 600                                       # so long a question of the streamer's waits for its answer
THOUSANDS = re.compile(r"^\d{1,3}([.,' ]\d{2,3})*[.,' ]\d{3}$")                    # in Hindi 142,984 is written 1,42,984
NUMBER = re.compile(r"^\d{1,12}([.,]\d{1,2})?$")
ABOUT = re.compile(r"^(?:~|≈|ca\.?|circa|=)\s*(?=\d)|^[$€£¥]\s*(?=\d)")            # what people write in front of an estimate …
UNIT = re.compile(r"(?<=\d)\s*(?:(?:km|км)(?:\^?2)?|m|м|[$€£¥])$")                # … and behind it
MILLION = re.compile(r"(?<=\d)\s*(?:m|mio|mln|mill|mil(?:h|i|j|y|li|lo)\w*|млн|мил\w*|міл\w*|εκατ\w*|juta|triệu|ล้าน)\.?$")      # the word of the question, said once more …
THOUSAND = re.compile(r"(?<=\d)\s*(?:k|tsd|thousand|tausend|mil|mille|mila|duizend|tusen|tys\w*|tis\w*|тыс\w*|тис\w*|bin|ribu|nghìn)\.?(?:\s*(?:km|км)\^?2)?$")
ASKED_IN = {"people": MILLION, "city_people": MILLION, "area": THOUSAND}      # … where it asks for millions, or for thousands of square kilometres
TINTS = ("#22d3ee", "#f472b6", "#fbbf24", "#34d399", "#a78bfa", "#fb923c")


def number(word: str) -> int | float | None:
    """What a viewer means by a number: 1440, 1,440 and 1.440 are the same, 83,5 is eighty-three and a half."""
    word = word.strip()
    if THOUSANDS.match(word):
        return int(re.sub(r"[.,' ]", "", word))
    if not NUMBER.match(word):
        return None
    value = float(word.replace(",", "."))
    return int(value) if value == int(value) else value


def estimate(word: str, ask: str = "") -> int | float | None:
    """A guess as people write it in chat: "~50", "8848 m", "357 km²", "$20", "83%", and "83 million" where the question asks for
    millions. The per cent sign only where the question is about per cent or is the streamer's own: "100%" is also what people
    write when they agree."""
    word = rounds.plain(word).casefold()
    if ask in ("filled", ""):
        word = re.sub(r"(?<=\d)\s*%$", "", word)
    bare = UNIT.sub("", ABOUT.sub("", word))
    value = number(ASKED_IN[ask].sub("", bare) if ask in ASKED_IN else bare)
    return value * 1000 if value is not None and ask == "height" and word.endswith("km") else value       # a mountain is asked in metres


def made(mark: str, ask: str, answer: float, near: float, subject: str | None = None, view: dict | None = None, plain: bool = False) -> dict:
    return {"mark": mark, "ask": ask, "answer": answer, "near": near, "subject": subject, "view": view, "plain": plain}


# ── Questions from the library of facts ──
def measure(table: str, field: str, ask: str, share: float, least: float = 0, per: float = 1, floor: float = 1):
    """How much of something a thing has. ``share`` of the answer counts as near (at least ``floor``); the number is asked in units of ``per``."""
    def make(lib: quiz.Library, rng):
        rows = [row for row in lib.rows(table, field) if row[field] / per >= least]
        if len(rows) < 8:
            return None
        row = rng.choice(rows)
        answer = round(row[field] / per)
        return made(f"{ask}:{row['id']}", ask, answer, max(floor, round(answer * share)), lib.name(row["id"]))
    return make


def when(table: str, ask: str):
    """In which year. One year off still counts as near; with old things, a few."""
    def make(lib: quiz.Library, rng):
        rows = lib.rows(table, "year")
        if len(rows) < 10:
            return None
        row = rng.choice(rows)
        return made(f"{ask}:{row['id']}", ask, row["year"], 1 if row["year"] >= 1980 else 3 if row["year"] >= 1900 else 10, lib.name(row["id"]), plain=True)
    return make


def games_once(lib: quiz.Library, rng):
    """In which year the Summer Olympics were in a city that had them once."""
    rows = lib.rows("olympics", "city")
    once = [row for row in rows if sum(1 for other in rows if other["city"] == row["city"]) == 1]
    if len(once) < 8:
        return None
    row = rng.choice(once)
    return made(f"olympics_year:{row['year']}", "olympics_year", row["year"], 4, lib.name(row["city"]), plain=True)


def atomic(lib: quiz.Library, rng):
    rows = lib.rows("elements")[:92]
    if len(rows) < 50:
        return None
    row = rng.choice(rows)
    return made(f"atomic:{row['id']}", "atomic", row["number"], 2, lib.name(row["id"]))


# ── Pictures to estimate from, and sums ──
def dots(_lib, rng):
    count = rng.randint(24, 190)
    cells = rng.sample(range(24 * 12), count)             # a grid, each dot a little off its place: none on top of another
    spots = [[round((cell % 24 + 0.5 + rng.uniform(-0.3, 0.3)) / 24, 3), round((cell // 24 + 0.5 + rng.uniform(-0.3, 0.3)) / 12, 3)] for cell in cells]
    return made(f"dots:{count}:{cells[0]}", "dots", count, max(2, round(count * 0.06)), view={"t": "dots", "dots": spots, "tint": rng.choice(TINTS)})


def filled(_lib, rng):
    share = rng.randint(4, 96)
    return made(f"filled:{share}:{rng.randrange(1000)}", "filled", share, 3, view={"t": "bar", "share": share, "tint": rng.choice(TINTS), "round": rng.random() < 0.5})


def squares(_lib, rng):
    wide, high = rng.choice(((14, 8), (16, 9), (18, 10)))
    count = rng.randint(wide * high // 8, wide * high * 2 // 3)
    lit = sorted(rng.sample(range(wide * high), count))
    return made(f"squares:{count}:{lit[0]}:{lit[-1]}", "squares", count, max(2, round(count * 0.06)), view={"t": "cells", "wide": wide, "high": high, "lit": lit, "tint": rng.choice(TINTS)})


def product(_lib, rng):
    a, b = rng.randint(12, 99), rng.randint(12, 99)
    way = rng.choice(("times", "times", "plus", "square"))
    if way == "times":
        return made(f"times:{a}:{b}", "sum", a * b, max(1, round(a * b * 0.03)), f"{a} × {b}")
    if way == "square":
        return made(f"square:{a}", "sum", a * a, max(1, round(a * a * 0.03)), f"{a} × {a}")
    c, d = rng.randint(100, 999), rng.randint(100, 999)
    total = a * 10 + b * 10 + c + d
    return made(f"plus:{a}:{b}:{c}:{d}", "sum", total, max(1, round(total * 0.02)), f"{a * 10} + {c} + {b * 10} + {d}")


SOURCES = {
    "facts": {
        "people": measure("countries", "people", "people", 0.08, least=3, per=1e6), "area": measure("countries", "area", "area", 0.08, least=10, per=1e3),
        "city_people": measure("cities", "people", "city_people", 0.1, least=2, per=1e6), "height": measure("mountains", "height", "height", 0.03),
        "length": measure("rivers", "length", "length", 0.06), "planet_size": measure("planets", "size", "planet_size", 0.06),
        "film_year": when("films", "film_year"), "game_year": when("games", "game_year"), "series_year": when("series", "series_year"),
        "olympics_year": games_once, "atomic": atomic,
    },
    "pictures": {"dots": dots, "filled": filled, "squares": squares},
    "sums": {"sum": product},
}
# How often a source comes, next to the others: the facts are many, a sum is a sum.
WEIGHTS = {"facts": 6, "pictures": 3, "sums": 1}


class Guess(rounds.Rounds):
    boost = "again"                 # a gift is a second guess
    seconds_to_show = 10

    def sources(self, settings: dict) -> list[str]:
        return [source for source in SOURCES_OF if settings.get(source)] or list(SOURCES_OF)

    def make(self, settings: dict, game: dict) -> dict:
        lib, sources = quiz.library(), self.sources(settings)
        asked, kinds, left_out = game.setdefault("asked", []), game.setdefault("kinds", []), set(self.left_out())
        question, name = None, ""
        for attempt in range(60):
            source = self.rng.choices(sources, [WEIGHTS[one] for one in sources])[0] if attempt < 40 else "pictures"
            names = list(SOURCES[source])
            self.rng.shuffle(names)
            names.sort(key=lambda one: max((at for at, kind in enumerate(kinds) if kind == one), default=-1))      # the kind that was longest ago first
            name = self.rng.choice(names[:(len(names) + 1) // 2])
            question = SOURCES[source][name](lib, self.rng)
            if question and question["mark"] not in left_out and zlib.crc32(question["mark"].encode()) not in asked:
                break
            question = None
        if question is None:                              # a picture can always be drawn
            name, question = "dots", dots(lib, self.rng)
        asked.append(zlib.crc32(question["mark"].encode()))
        kinds.append(name)
        del asked[:-ASKED], kinds[:-KINDS_KEPT]
        return self.asked(question)

    @staticmethod
    def asked(question: dict) -> dict:
        return {"kind": "number", "mark": question["mark"], "near": question["near"], "answer": question["answer"],
                "show": {"ask": question["ask"], "subject": question.get("subject"), "text": question.get("text", ""), "view": question.get("view"), "plain": bool(question.get("plain"))}}

    def read(self, question: dict, word: str):
        return estimate(word, question["show"].get("ask") or "")

    def score(self, settings: dict, game: dict, question: dict) -> list[dict]:
        """Points for how close a guess is. A question whose answer the streamer has not given yet scores nothing."""
        answer, near, results = question["answer"], question["near"], []
        if answer is None:
            return [{"username": username, "value": guess["value"], "right": False, "points": 0, "at": guess["at"]} for username, guess in game["answers"].items()]
        for username, guess in game["answers"].items():
            off = abs(guess["value"] - answer)
            points = EXACT if off == 0 else NEAR if off <= near else next((points for times, points in STEPS if off <= near * times), 0)
            results.append({"username": username, "value": guess["value"], "right": off <= near, "points": points, "at": guess["at"], "off": off})
        if results:
            least = min(result["off"] for result in results)
            for result in results:
                if result["off"] == least:
                    result["points"] += CLOSEST         # the closest of all, whoever shares that place
        return results

    def shown(self, question: dict, results: list[dict]) -> dict:
        guesses = sorted(result["value"] for result in results)
        step = max(1, len(guesses) // 60)
        return {"answer": question["answer"], "near": question["near"], "middle": statistics.median(guesses) if guesses else None,
                "guesses": guesses[::step][:60], "low": guesses[0] if guesses else None, "high": guesses[-1] if guesses else None}

    def joker(self, settings: dict, game: dict, question: dict) -> dict | None:
        """The hint: between which two numbers the answer lies. The answer is somewhere in that stretch, not in its middle."""
        if question["answer"] is None:
            return None
        wide = max(4, question["near"] * 8)
        low = question["answer"] - self.rng.randint(1, max(1, int(wide) - 1))
        question["cut"] = [max(0, low) if question["answer"] >= 0 else low, low + wide]
        return {"what": "hint", "cut": question["cut"]}

    def extra(self, settings: dict, game: dict) -> dict:
        question = game["question"]
        return {"sources": self.sources(settings), "open": bool(question and question["answer"] is None and game["phase"] in ("ask", "hold"))}

    def settings(self, data: dict, current: dict, changes: dict) -> str | None:
        for source in SOURCES_OF:
            if source in data:
                changes[source] = bool(data[source])
        if not any(changes.get(source, current[source]) for source in SOURCES_OF):
            return "Choose at least one kind of question."
        return None

    # ── The streamer's own question ─────────────────────────────────────────
    def reveal(self, now: float) -> None:
        """The time is up. A question of the streamer's that has no answer yet waits ten minutes for it: nothing is shown or scored."""
        game = self.load()
        if game["question"]["answer"] is None:
            game.update(phase="hold", next_at=now + HOLD_SECONDS)
            self.marks.update(dirty=True)
            self.announce("hold")
            return
        super().reveal(now)

    def tick(self, now: float | None = None) -> None:
        with self.lock:
            game, at = self.load(), now or self.clock()
            if game["phase"] == "hold" and at >= game["next_at"] and self.config()["enabled"]:
                self.drop(at)                             # the streamer never said it: the round goes on without this question
                return
        super().tick(now)

    def public(self) -> dict:
        state = super().public()
        game = self.load()
        if game["phase"] == "hold" and game["question"]:    # the question stays on the screen while everybody waits for the answer
            question = game["question"]
            state["question"] = {"n": question["n"], "take": question.get("take", 0), "kind": question["kind"], "show": question["show"], "cut": question.get("cut", []), "seconds": question["seconds"], "result": None}
            state["answered"] = len(game["answers"])
        return state

    def act_ask(self, data: dict) -> str | None:
        """One question from the streamer, asked now. With ``answer`` it is solved when the time is up, without it when the streamer says the answer."""
        text = str(data.get("text") or "").strip()[:TEXT_MOST]
        answer = estimate(str(data.get("answer") or "")) if str(data.get("answer") or "").strip() else None
        if not text or (answer is None and str(data.get("answer") or "").strip()):
            return "A question needs its text. The answer is a number, or you leave it open and give it afterwards."
        if not self.config()["enabled"]:
            return "Switch the game on first."
        game = self.load()
        near = max(1, round(abs(answer) * 0.05)) if answer is not None else 1
        asked = {**self.asked({"mark": None, "ask": "", "text": text, "answer": answer, "near": near}), "live": True}
        if game["phase"] == "idle":
            self.begin(self.clock(), queue=[asked])
        elif game["phase"] in ("ready", "ask", "show"):
            game["queue"].insert(0, asked)
            game["count"] += 1
            self.marks.update(dirty=True)
            self.announce("config")
        else:
            return "Wait until the question that is open is over."
        return None

    def act_solve(self, data: dict) -> str | None:
        """The streamer says the answer of a question that was left open."""
        game = self.load()
        question, answer = game["question"], estimate(str(data.get("answer") or ""))
        if not question or question["answer"] is not None or game["phase"] not in ("ask", "hold"):
            return "No question is waiting for its answer."
        if answer is None:
            return "The answer is a number."
        question.update(answer=answer, near=max(1, round(abs(answer) * 0.05)))
        game["phase"] = "ask"
        rounds.Rounds.reveal(self, self.clock())
        return None

    def act_skip(self, data: dict) -> str | None:
        game = self.load()
        if game["phase"] == "hold":
            self.drop(self.clock())                       # no answer comes: only this question is dropped, not the points of the round
            return None
        return super().act_skip(data)


game = Guess("guess", "Best Guess", DEFAULTS, {"answer_seconds": (8, 120)})
game.actions.update(ask=game.act_ask, solve=game.act_solve)
config, public, forget, tick, start_background = game.config, game.public, game.forget, game.tick, game.start_background
on_chat, on_like, on_gift, on_support = game.on_chat, game.on_like, game.on_gift, game.on_support
