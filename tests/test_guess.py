"""Best Guess: every answer is a number, and whoever comes closest scores most."""
import os
import random

import pytest

from tiknova import guess, paths, quiz, rounds
from tiknova.core import app

LANGUAGES = sorted(name[:-5] for name in os.listdir(paths.resource("static", "quiz", "names")))
MADE = [(source, name) for source in guess.SOURCES for name in guess.SOURCES[source]]


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on: three questions in a round, ten seconds for each."""
    clock = Clock()
    monkeypatch.setattr(guess.game, "clock", clock)
    monkeypatch.setattr(guess.game, "rng", random.Random(9))
    api.post("/api/guess/config", {"enabled": True, "questions": 3, "answer_seconds": 10, "reward": 100})
    return clock


def state(api):
    return api.get("/api/guess")["state"]


def chat(api, user, message):
    return api.sim(type="chat", username=user, nickname=user.title(), message=str(message))


def run(clock, seconds, step=0.25):
    with app.app_context():
        for _ in range(round(seconds / step)):
            clock.now += step
            guess.tick()


def asked():
    """The question that is open, with what the viewers do not see: the answer and what counts as near."""
    with app.app_context():
        return guess.game.load()["question"]


def begin(api, clock):
    chat(api, "mia", "guess")
    run(clock, rounds.READY_SECONDS)
    assert state(api)["phase"] == "ask"


def test_a_number_is_read_the_way_viewers_type_it():
    assert [guess.number(word) for word in ("42", " 1440 ", "1,440", "1.440", "12 500", "83,5", "83.5", "7.0")] == [42, 1440, 1440, 1440, 12500, 83.5, 83.5, 7]
    assert [guess.number(word) for word in ("", "abc", "-5", "1,2,3", "4 8", "1e9", "9" * 13)] == [None] * 7


@pytest.mark.parametrize("code", LANGUAGES)
def test_every_kind_of_question_is_sound_in_every_language(code):
    library, dice = quiz.Library(code), random.Random(13)
    for source, name in MADE:
        good = 0
        for _ in range(25):
            made = guess.SOURCES[source][name](library, dice)
            if made is None:
                continue
            good += 1
            where = (code, name, made["mark"])
            assert isinstance(made["answer"], int) and made["answer"] >= 0 and made["near"] >= 1, where
            assert (made["subject"] and made["subject"].strip()) or made["view"], where       # something to guess about
        assert good >= 20 or code not in ("en", "de"), (code, name, good)
    assert sum(1 for source, name in MADE if guess.SOURCES[source][name](library, dice)) >= len(MADE) - 3


def test_pictures_hold_exactly_what_is_asked():
    dice = random.Random(2)
    for _ in range(200):
        made = guess.dots(None, dice)
        assert len(made["view"]["dots"]) == made["answer"] and len({tuple(spot) for spot in made["view"]["dots"]}) == made["answer"]
        made = guess.squares(None, dice)
        assert len(made["view"]["lit"]) == made["answer"] == len(set(made["view"]["lit"])) and max(made["view"]["lit"]) < made["view"]["wide"] * made["view"]["high"]
        made = guess.filled(None, dice)
        assert made["view"]["share"] == made["answer"] and 0 < made["answer"] < 100
        made = guess.product(None, dice)
        assert eval(made["subject"].replace("×", "*")) == made["answer"]  # noqa: S307 - a sum the game itself made


def test_there_is_no_end_to_the_questions(api, game):
    with app.app_context():
        settings, now = guess.config(), guess.game.load()
        made = [guess.game.make(settings, now) for _ in range(900)]
        assert len(set(now["asked"])) == 900                # 900 questions, none of them twice
    assert len({one["show"]["ask"] for one in made}) >= 14 and all(one["near"] >= 1 for one in made)


def test_the_closer_a_guess_the_more_points(api, game):
    begin(api, game)
    question = asked()
    answer, near = question["answer"], question["near"]
    now = state(api)
    assert "answer" not in now["question"] and "near" not in now["question"] and now["question"]["kind"] == "number"
    chat(api, "mia", answer)                                # a hit
    chat(api, "max", answer + near)                         # near
    chat(api, "tom", answer + near * 2)
    chat(api, "eva", answer + near * 4)
    chat(api, "ben", answer + near * 8)
    chat(api, "kim", answer + near * 9 + 1)                 # far off
    chat(api, "mia", answer + 1)                            # the first guess counts
    run(game, 10)
    now = state(api)
    assert {player["nickname"]: player["points"] for player in now["players"]} == {"Mia": 150 + 50, "Max": 100, "Tom": 70, "Eva": 40, "Ben": 20, "Kim": 0}
    found = now["question"]["result"]
    assert found["answer"] == answer and found["right"] == 2 and found["answered"] == 6 and found["best"][0]["nickname"] == "Mia" and found["best"][0]["value"] == answer
    assert found["low"] == answer and found["high"] == answer + near * 9 + 1 and len(found["guesses"]) == 6 and found["middle"] == (answer + near * 2 + answer + near * 4) / 2


def test_the_closest_guess_gets_its_bonus_even_when_it_is_far_off(api, game):
    begin(api, game)
    question = asked()
    chat(api, "mia", question["answer"] + question["near"] * 20)
    chat(api, "max", question["answer"] + question["near"] * 30)
    run(game, 10)
    assert [(player["nickname"], player["points"]) for player in state(api)["players"]] == [("Mia", 50), ("Max", 0)]


def test_likes_buy_a_hint_and_a_gift_a_second_guess(api, game):
    begin(api, game)
    question = asked()
    api.sim(type="like", username="max", nickname="Max", count=rounds.FIRST_COST)
    low, high = state(api)["question"]["cut"]
    assert low <= question["answer"] <= high and high - low == max(4, question["near"] * 8)
    chat(api, "mia", question["answer"] + question["near"] * 50)
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=1)
    chat(api, "mia", question["answer"])                    # the second guess replaces the first
    run(game, 10)
    assert state(api)["players"][0]["points"] == 200


def test_the_streamer_asks_and_gives_the_answer_afterwards(api, game):
    assert api.post("/api/guess/ask", {"text": "", "answer": "5"})["success"] is False
    assert api.post("/api/guess/ask", {"text": "How many?", "answer": "many"})["success"] is False
    assert api.post("/api/guess/solve", {"answer": "5"})["success"] is False       # nothing is open
    now = api.post("/api/guess/ask", {"text": "How many push-ups can I do?"})["state"]
    assert now["phase"] == "ready" and now["questions"] == 1
    run(game, rounds.READY_SECONDS)
    now = state(api)
    assert now["question"]["show"]["text"] == "How many push-ups can I do?" and now["open"] is True
    chat(api, "mia", 30)
    chat(api, "max", 12)
    run(game, 10)
    now = state(api)
    assert now["phase"] == "hold" and now["question"]["result"] is None and now["question"]["show"]["text"] and now["players"][0]["points"] == 0     # everybody waits
    chat(api, "tom", 31)                                    # too late
    assert api.post("/api/guess/solve", {"answer": "x"})["success"] is False
    now = api.post("/api/guess/solve", {"answer": "31"})["state"]
    assert now["phase"] == "show" and now["question"]["result"]["answer"] == 31 and now["open"] is False
    assert [(player["nickname"], player["points"]) for player in now["players"]] == [("Mia", 150), ("Max", 0)]       # one off is near with an answer of 31; and the closest
    run(game, guess.game.seconds_to_show)
    assert state(api)["phase"] == "podium"


def test_a_question_with_its_answer_is_solved_by_itself_and_an_open_one_can_be_dropped(api, game):
    api.post("/api/guess/ask", {"text": "How old is my cat?", "answer": "7"})
    run(game, rounds.READY_SECONDS)
    chat(api, "mia", 7)
    run(game, 10)
    assert state(api)["phase"] == "show" and state(api)["question"]["result"]["answer"] == 7 and state(api)["players"][0]["points"] == 200
    api.post("/api/guess/stop")
    api.post("/api/guess/ask", {"text": "How many laps?"})
    run(game, rounds.READY_SECONDS + 10)
    assert state(api)["phase"] == "hold"
    assert api.post("/api/guess/skip")["state"]["phase"] == "idle"       # the streamer drops it
    api.post("/api/guess/ask", {"text": "How many laps?"})
    run(game, rounds.READY_SECONDS + 10 + 601)              # or forgets it: after ten minutes the game goes on waiting for a new round
    assert state(api)["phase"] == "idle"


def test_the_kinds_of_question_can_be_chosen(api, game):
    stored = api.post("/api/guess/config", {"facts": False, "sums": False})
    assert stored["state"]["sources"] == ["pictures"]
    assert api.post("/api/guess/config", {"pictures": False})["success"] is False
    begin(api, game)
    assert state(api)["question"]["show"]["ask"] in ("dots", "filled", "squares") and state(api)["question"]["show"]["view"]


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/guess")
    assert page.status_code == 200 and 'const KEY = "guess"' in page.get_data(as_text=True)
    assert any(overlay["id"] == "guess" for overlay in client.get("/api/overlays").get_json()["overlays"])
