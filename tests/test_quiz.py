"""Nova Quiz: questions with four answers, made from a library of facts (static/quiz), from hand-written sets and
from the streamer's own questions."""
import os
import random

import pytest

from tiknova import paths, quiz, rounds
from tiknova.core import app

LANGUAGES = sorted(name[:-5] for name in os.listdir(paths.resource("static", "quiz", "names")))
MADE = [(topic, name) for topic in ("world", "science", "screen", "arts", "sport") for name in quiz.SOURCES[topic]]


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the quiz on: three questions in a round, ten seconds for each."""
    clock = Clock()
    monkeypatch.setattr(quiz.game, "clock", clock)
    monkeypatch.setattr(quiz.game, "rng", random.Random(7))
    api.post("/api/quiz/config", {"enabled": True, "questions": 3, "answer_seconds": 10, "reward": 100})
    return clock


def state(api):
    return api.get("/api/quiz")["state"]


def chat(api, user, message):
    return api.sim(type="chat", username=user, nickname=user.title(), message=message)


def run(clock, seconds, step=0.25):
    with app.app_context():
        for _ in range(round(seconds / step)):
            clock.now += step
            quiz.tick()


def secret():
    with app.app_context():
        return quiz.game.load()["question"]["answer"]


def wrong(but=()):
    return next(letter for letter in "ABCD" if letter != secret() and letter not in but)


def begin(api, clock):
    chat(api, "mia", "quiz")
    run(clock, rounds.READY_SECONDS)
    assert state(api)["phase"] == "ask"


OWN = """# what I ask my chat
Which game do I stream most?
*Minecraft
Fortnite
Roblox
Tetris

What is my cat called?
Luna
*Pixel
Milo
Coco
"""


def test_questions_written_by_hand_are_read_and_checked():
    questions, problems = quiz.parse(OWN + "\nOnly three answers?\n*one\ntwo\nthree\n\nNo right one?\na\nb\nc\nd\n\nTwo right ones?\n*a\n*b\nc\nd\n\nThe same twice?\n*a\nA\nc\nd\n")
    assert questions == [{"text": "Which game do I stream most?", "answers": ["Minecraft", "Fortnite", "Roblox", "Tetris"]},
                         {"text": "What is my cat called?", "answers": ["Pixel", "Luna", "Milo", "Coco"]}]          # the right answer first
    assert problems == [14, 19, 25, 31]                     # the lines where the blocks start that are no question
    assert quiz.parse("") == ([], []) and quiz.parse("# only a note\n\n\n") == ([], [])


@pytest.mark.parametrize("code", ["en", "de"])
def test_the_sets_written_by_hand_are_complete(code):
    with open(paths.resource("static", "quiz", "sets", code + ".txt"), encoding="utf-8") as handle:
        questions, problems = quiz.parse(handle.read())
    assert problems == [] and len(questions) >= 150
    assert len({one["text"] for one in questions}) == len(questions)      # no question twice
    assert len(questions) == len(quiz.Library("en").sets)                 # the languages have the same questions


def test_the_app_has_names_for_every_language_it_speaks():
    with open(paths.resource("static", "i18n", "de.json"), encoding="utf-8"):
        pass
    spoken = {name[:-5] for name in os.listdir(paths.resource("static", "i18n")) if not name.startswith("_")} | {"en"}
    assert set(LANGUAGES) == spoken
    assert quiz.library("en").name("Q183") == "Germany" and quiz.library("de").name("Q183") == "Deutschland" and quiz.library("ja").name("Q183") == "ドイツ"


@pytest.mark.parametrize("code", LANGUAGES)
def test_every_kind_of_question_is_sound_in_every_language(code):
    library, dice = quiz.Library(code), random.Random(21)
    made_at_all = 0
    for topic, name in MADE:
        good = 0
        for _ in range(25):
            made = quiz.SOURCES[topic][name](library, dice)
            if made is None:
                continue
            good += 1
            picks = made["picks"]
            where = (code, name, made)
            assert len(picks) == 4 and all(isinstance(pick, str) and pick.strip() for pick in picks), where
            assert len({pick.casefold() for pick in picks}) == 4 and 0 <= made["right"] < 4, where
            assert made["subject"] is None or (isinstance(made["subject"], str) and made["subject"].strip()), where
            assert made["mark"] and made["ask"] == made["mark"].split(":")[0] or name in ("times",), where
        made_at_all += 1 if good else 0
        if code in ("en", "de"):
            assert good >= 20, (code, name, good)            # in the big languages every kind works nearly always
    assert made_at_all >= len(MADE) - 6, (code, made_at_all)   # a language may miss the names for a few kinds, not for many


def test_what_a_question_says_is_true():
    """Samples of every kind that can be checked against the tables themselves."""
    library, dice, tables = quiz.Library("en"), random.Random(5), quiz.facts()
    by_name = {}
    for table, rows in tables.items():
        for row in rows:
            by_name.setdefault(library.name(row["id"]), []).append((table, row))

    def sure(topic, name):
        """A question of a kind; a kind may say no now and then (Monaco's capital is Monaco)."""
        while True:
            made = quiz.SOURCES[topic][name](library, dice)
            if made:
                return made

    for _ in range(300):
        made = sure("world", "capital")
        assert made["subject"] != made["picks"][made["right"]]
        country = next(row for table, row in by_name[made["subject"]] if table == "countries")
        assert made["picks"][made["right"]] == library.name(country["capital"])
        made = sure("world", "largest")
        areas = [next(row for table, row in by_name[pick] if table == "countries")["area"] for pick in made["picks"]]
        assert areas[made["right"]] == max(areas) and sorted(areas)[-1] >= sorted(areas)[-2] * 1.4
        made = sure("screen", "film_oldest")
        years = [next(row for table, row in by_name[pick] if table == "films")["year"] for pick in made["picks"]]
        assert years[made["right"]] == min(years) and sorted(years)[1] - sorted(years)[0] >= 4
        made = sure("science", "prime")
        assert [int(pick) in quiz.PRIMES for pick in made["picks"]].count(True) == 1 and int(made["picks"][made["right"]]) in quiz.PRIMES
        made = sure("science", "percent")
        assert int(made["picks"][made["right"]]) * 100 == made["value"][0] * made["value"][1]


def test_the_library_is_huge_and_no_question_comes_back_soon(api, game):
    assert quiz.library("en").size() > 3000 and all(quiz.Library(code).size() > 1500 for code in LANGUAGES)
    with app.app_context():
        settings, now = quiz.config(), quiz.game.load()
        made = [quiz.game.make(settings, now) for _ in range(1200)]
        assert len(now["asked"]) == 1200 and len(set(now["asked"])) == 1200          # 1,200 questions, none of them twice
    topics = [one["show"]["topic"] for one in made]
    assert set(topics) == {"world", "science", "screen", "arts", "sport", "general"}       # no own questions yet
    assert all(a != b for a, b in zip(topics, topics[1:]))  # the topics take turns
    assert len({one["show"]["ask"] for one in made}) >= 50  # and so do the kinds of question


def test_a_round_of_questions(api, game):
    assert state(api)["phase"] == "idle" and state(api)["start_word"] == "quiz"
    begin(api, game)
    now = state(api)
    show = now["question"]["show"]
    assert now["question"]["kind"] == "choice" and len(show["picks"]) == 4 and show["topic"] in now["topics"] and "answer" not in now["question"]
    right = secret()
    chat(api, "mia", right.lower())
    chat(api, "max", wrong())
    chat(api, "tom", wrong())
    chat(api, "mia", wrong())                               # the first answer counts
    run(game, 10)
    found = state(api)["question"]["result"]
    assert found["answer"] == right and found["right"] == 1 and found["answered"] == 3 and sum(found["spread"]) == 3 and found["spread"]["ABCD".index(right)] == 1
    assert [(player["nickname"], player["points"]) for player in state(api)["players"]][0] == ("Mia", 100)


def test_likes_fill_the_joker_that_takes_two_wrong_answers_away(api, game):
    begin(api, game)
    assert state(api)["question"]["cut"] == []
    api.sim(type="like", username="max", nickname="Max", count=rounds.FIRST_COST)
    cut = state(api)["question"]["cut"]
    assert len(cut) == 2 and secret() not in cut and state(api)["meter"] == 0
    chat(api, "mia", cut[0])                                # an answer that is gone is still an answer, and wrong
    chat(api, "max", secret())
    run(game, 10)
    assert [(player["nickname"], player["points"]) for player in state(api)["players"]] == [("Max", 100), ("Mia", 0)]


def test_a_gift_doubles_the_points_of_one_question(api, game):
    begin(api, game)
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=1)
    chat(api, "mia", secret())
    chat(api, "max", secret())
    api.sim(type="gift", username="max", nickname="Max", gift="Rose", diamonds=1, count=1)      # after the answer: it still counts
    chat(api, "tom", secret())
    run(game, 10)
    assert {player["nickname"]: player["points"] for player in state(api)["players"]} == {"Mia": 200, "Max": 200, "Tom": 100}
    run(game, rounds.SHOW_SECONDS)
    chat(api, "mia", secret())
    run(game, 10)
    assert state(api)["players"][0]["points"] == 200 + 110  # the next question counts once again


def test_the_streamer_adds_own_questions(api, game):
    assert "own" not in state(api)["topics"]                # the topic is on, but there is nothing in it yet
    stored = api.post("/api/quiz/questions", {"text": OWN})
    assert stored["state"]["own"] == 2 and "own" in stored["state"]["topics"]
    assert api.get("/api/quiz/own")["count"] == 2 and api.get("/api/quiz/own")["text"] == OWN
    assert api.post("/api/quiz/check", {"text": OWN + "\nHalf a question?\n*yes\n"}) ["problems"] == [14]
    api.post("/api/quiz/config", {topic: topic == "own" for topic in quiz.TOPICS})          # only my own questions
    begin(api, game)
    show = state(api)["question"]["show"]
    assert show["topic"] == "own" and show["text"] in ("Which game do I stream most?", "What is my cat called?") and show["ask"] == ""
    assert show["picks"][ "ABCD".index(secret())] in ("Minecraft", "Pixel")
    assert api.post("/api/quiz/config", {"own": False})["success"] is False        # one topic has to stay


def test_the_streamer_asks_a_question_on_the_spot(api, game):
    live = {"text": "Who wins today?", "answers": ["Chat", "Me", "Nobody", "The cat"]}
    assert api.post("/api/quiz/ask", {"text": "Who?", "answers": ["a", "a", "b", "c"]})["success"] is False
    assert api.post("/api/quiz/ask", {"text": "", "answers": ["a", "b", "c", "d"]})["success"] is False
    now = api.post("/api/quiz/ask", live)["state"]
    assert now["phase"] == "ready" and now["questions"] == 1  # a round of its own while the game waits
    run(game, rounds.READY_SECONDS)
    show = state(api)["question"]["show"]
    assert show["text"] == "Who wins today?" and sorted(show["picks"]) == sorted(live["answers"]) and show["picks"]["ABCD".index(secret())] == "Chat"
    chat(api, "mia", secret())
    run(game, 10 + rounds.SHOW_SECONDS)
    assert state(api)["phase"] == "podium"
    run(game, rounds.PAUSE_SECONDS + rounds.READY_SECONDS)   # the next round is a normal one: three questions
    assert state(api)["phase"] == "ask" and state(api)["questions"] == 3
    now = api.post("/api/quiz/ask", live)["state"]
    assert now["questions"] == 4                            # in a running round it comes next, on top of the others
    run(game, 10 + rounds.SHOW_SECONDS)
    assert state(api)["question"]["show"]["text"] == "Who wins today?" and state(api)["question"]["n"] == 2


def test_the_dock_starts_a_round_of_the_quiz_game_that_is_on(api, game):
    assert api.post("/api/rounds/start")["game"] == "Nova Quiz" and state(api)["phase"] == "ready"
    assert api.post("/api/rounds/start")["success"] is False            # a round is running already
    api.post("/api/quiz/config", {"enabled": False})
    assert api.post("/api/rounds/start")["success"] is False            # no quiz game is on


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/quiz")
    assert page.status_code == 200 and 'const KEY = "quiz"' in page.get_data(as_text=True)
    assert any(overlay["id"] == "quiz" for overlay in client.get("/api/overlays").get_json()["overlays"])
