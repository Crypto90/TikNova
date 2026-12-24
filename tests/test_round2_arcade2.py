"""What streamers and viewers ran into in the quiz games, Vault, Last Island, Gate Guard, Star Drop, Moon Pond, Lamplighter
and in the Arcade tab, and must not run into again."""
import json
import os
import random
import re
import shutil
import subprocess

import pytest

from tiknova import economy, guard, guess, island, lamp, pages, pond, quiz, sprint, stardrop, vault, versus
from tiknova.core import app, cfg_get, cfg_set

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture()
def clock(monkeypatch):
    """One clock for every game of this file, and dice that fall the same way each time."""
    time = Clock()
    for module in (guard, stardrop, pond, vault, island, lamp, versus):
        monkeypatch.setattr(module, "clock", time)
        monkeypatch.setattr(module, "_rng", random.Random(8), raising=False)
    for game in (quiz.game, sprint.game, guess.game):
        monkeypatch.setattr(game, "clock", time)
        monkeypatch.setattr(game, "rng", random.Random(8))
    return time


def on(api, game, **settings):
    return api.post(f"/api/{game}/config", {"enabled": True, **settings})


def state(api, game):
    return api.get("/api/" + game)["state"]


def say(api, user, message):
    return api.sim(type="chat", username=user, nickname=user.title(), message=str(message))


def give(api, user, count=1, diamonds=1, gift="Rose"):
    return api.sim(type="gift", username=user, nickname=user.title(), gift=gift, diamonds=diamonds, count=count)


def run(clock, tick, seconds, step=0.25):
    with app.app_context():
        for _ in range(round(seconds / step)):
            clock.now += step
            tick()


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as handle:
        return handle.read()


# ── Gate Guard ───────────────────────────────────────────────────────────────

def lay_out(creatures, **more):
    with app.app_context():
        guard._load().update(creatures=[{"id": 900 + at, "kind": "ogre", "most": hp, "hp": hp, "lane": lane, "at": where} for at, (lane, where, hp) in enumerate(creatures)], to_spawn=[], **more)


def test_a_bomb_that_finds_nobody_waits_for_the_next_creature(api, clock):
    on(api, "guard")
    say(api, "mia", 2)
    run(clock, guard.tick, 4)
    lay_out([(3, 0.9, 80)])                                 # somebody comes, on another lane
    give(api, "mia")
    assert state(api, "guard")["bombs"] == [0, 1, 0, 0, 0] and state(api, "guard")["creatures"][0]["hp"] == 80
    lay_out([(1, guard.BOMB_AT + 0.02, 100), (1, 0.95, 100)])
    run(clock, guard.tick, 0.25)
    assert [one["hp"] for one in state(api, "guard")["creatures"]][1] == 100       # not there yet
    run(clock, guard.tick, 0.5)
    now = state(api, "guard")
    assert now["bombs"] == [0] * 5 and all(one["hp"] <= 100 - guard.BOMB for one in now["creatures"])      # and it hits everything on the lane


def test_a_combo_is_several_bombs(api, clock):
    on(api, "guard")
    say(api, "mia", 2)
    run(clock, guard.tick, 4)
    lay_out([(1, 0.9, 70)])
    give(api, "mia", count=4)
    now = state(api, "guard")
    assert now["creatures"] == [] and now["bombs"][1] == 1  # three were enough for the ogre, the fourth waits
    give(api, "max", count=60)
    assert sum(state(api, "guard")["bombs"]) == 1 + guard.BOMBS_MOST


def test_a_bomb_still_counts_in_a_big_crowd(api, clock):
    on(api, "guard")
    say(api, "mia", 2)
    run(clock, guard.tick, 4)
    lay_out([(1, 0.9, 1000)])
    give(api, "mia")
    assert state(api, "guard")["creatures"][0]["hp"] == 750


def test_a_gift_on_an_empty_wall_starts_the_game_and_one_in_the_pause_is_kept(api, clock):
    on(api, "guard", hero_coins=100)
    give(api, "mia")
    now = state(api, "guard")
    assert (now["phase"], now["defenders"], sum(now["bombs"])) == ("rest", 1, 1)
    run(clock, guard.tick, 4)
    lay_out([(4, 0.01, 99)], gate=5, wave=2)
    run(clock, guard.tick, 1)
    assert state(api, "guard")["phase"] == "over"
    give(api, "max", diamonds=1000, gift="Galaxy")
    run(clock, guard.tick, guard.PAUSE_SECONDS)
    now = state(api, "guard")
    assert (now["phase"], now["defenders"], sum(now["bombs"]), len(now["heroes"])) == ("rest", 2, 1, 1)
    run(clock, guard.tick, guard.REST_SECONDS + guard.HERO_SECONDS - 2)
    assert len(state(api, "guard")["heroes"]) == 1          # his half minute began with the wave


def test_who_was_quiet_for_long_leaves_the_wall_and_the_game_waits(api, clock):
    on(api, "guard")
    say(api, "mia", 1)
    say(api, "max", 2)
    run(clock, guard.tick, 4)
    clock.now += guard.KEEP_SECONDS
    api.sim(type="like", username="max", nickname="Max", count=1)
    lay_out([(4, 0.01, 99)], gate=5)
    run(clock, guard.tick, 1 + guard.PAUSE_SECONDS)
    now = state(api, "guard")
    assert (now["phase"], now["defenders"], now["wall"][1]["count"]) == ("rest", 1, 1)
    clock.now += guard.KEEP_SECONDS + 1
    lay_out([(4, 0.01, 99)], gate=5, phase="wave")
    run(clock, guard.tick, 1 + guard.PAUSE_SECONDS)
    assert (state(api, "guard")["phase"], state(api, "guard")["defenders"]) == ("idle", 0)


def test_a_chat_that_only_types_its_lane_gets_a_game_of_some_length(api, clock, monkeypatch):
    monkeypatch.setattr(economy, "earn", lambda *_args, **_more: 0)
    held = []
    for seed in range(6):
        monkeypatch.setattr(guard, "_rng", random.Random(seed))
        on(api, "guard")
        api.post("/api/guard/reset")
        for number in range(4):
            say(api, f"viewer{number}", 1 + (seed + number * 2) % 5)
        with app.app_context():
            while guard._load()["phase"] != "over":
                clock.now += 0.25
                guard.tick()
            held.append(guard._load()["last"]["held"])
        run(clock, guard.tick, guard.PAUSE_SECONDS)
    assert sum(held) / len(held) >= 2.3, held                # it was 1.8 waves


def test_in_the_first_waves_creatures_come_only_where_somebody_stands(api, clock):
    game = {"wave": 2, "defenders": {"a": {"lane": 1}, "b": {"lane": 3}}}
    assert {guard._lane(game) for _ in range(80)} == {1, 3}
    assert {guard._lane({**game, "wave": 4}) for _ in range(200)} == {0, 1, 2, 3, 4}


def test_hundreds_of_defenders_are_paid_in_groups_and_nobody_is_forgotten(api, clock, monkeypatch):
    paid, looked = [], []
    monkeypatch.setattr(economy, "earn", lambda username, amount, *_rest: paid.append((username, amount)))
    on(api, "guard", reward=7)
    say(api, "mia", 1)
    run(clock, guard.tick, 4)
    with app.app_context():
        game = guard._load()
        for number in range(90):
            guard._defender(game, {"username": f"viewer{number}"}, number % 5)
        for defender in game["defenders"].values():
            defender["wave_hits"] = 1
        game.update(creatures=[], to_spawn=[])
    run(clock, guard.tick, 0.25)
    assert state(api, "guard")["phase"] == "rest" and len(paid) == guard.PAY_AT_ONCE
    api.post("/api/guard/config", {"enabled": False})       # switched off in this moment: what was earned is paid all the same
    run(clock, guard.tick, 3)
    assert len(paid) == 91 and len(set(paid)) == 91 and {coins for _name, coins in paid} == {7}
    real = guard.avatar_for
    monkeypatch.setattr(guard, "avatar_for", lambda *args: looked.append(1) or real(*args))
    assert [lane["count"] for lane in state(api, "guard")["wall"]] == [19, 18, 18, 18, 18]
    assert len(looked) <= 5 * 8 + 5 + 3                     # only for those the page shows


def test_a_restart_while_the_defenders_are_paid_pays_nobody_twice(api, clock):
    on(api, "guard", reward=7)
    say(api, "mia", 1)
    run(clock, guard.tick, 4)
    users = [f"viewer{number}" for number in range(50)]
    with app.app_context():
        game = guard._load()
        for user in users:
            guard._defender(game, {"username": user}, 2)["wave_hits"] = 1
        game.update(creatures=[], to_spawn=[])
    run(clock, guard.tick, 0.25)
    guard.forget()                                          # the app is closed at once, and once more in the middle
    run(clock, guard.tick, 0.25)
    guard.forget()
    run(clock, guard.tick, 0.25)
    api.post("/api/guard/config", {"enabled": False})
    run(clock, guard.tick, 2)
    guard.forget()                                          # and after the game was switched off
    run(clock, guard.tick, 2)
    with app.app_context():
        assert {economy.balance(user) for user in users} == {7}


def test_the_card_of_a_fallen_gate_names_the_next_game():
    """Who was there stays on the wall and the game goes on by itself: nobody has to wait to come back."""
    assert 'say("The next game starts in {0}", [left])' in read("templates", "overlays", "guard.html")


def test_a_wall_stored_by_an_older_version_still_loads(api, clock):
    with app.app_context():
        old = {key: value for key, value in guard._fresh().items() if key not in ("bombs", "pay")}
        old.update(phase="wave", wave=2, heroes={"1": clock.now + 5}, defenders={"mia": {"username": "mia", "nickname": "Mia", "avatar": "", "lane": 1, "hits": 3.0, "wave_hits": 1, "shots": 0, "fired": 0.0}})
        cfg_set("guard_game", old)
    guard.forget()
    on(api, "guard")
    run(clock, guard.tick, 1)
    now = state(api, "guard")
    assert now["bombs"] == [0] * 5 and now["defenders"] == 1


# ── Star Drop and Moon Pond ──────────────────────────────────────────────────

def test_a_combo_brings_as_many_golden_stars(api, clock):
    on(api, "stardrop", shower_coins=100)
    give(api, "mia", count=3)
    give(api, "max", count=40)
    with app.app_context():
        assert stardrop._load()["gold"] == {"mia": 3, "max": stardrop.GOLD_MOST}
    for _ in range(4):
        say(api, "mia", 5)                                  # three golden ones without waiting, then an ordinary one: too soon
    assert state(api, "stardrop")["drops"] == 3
    for _ in range(3):
        give(api, "max")                                    # a gift on top of a full hand still counts
    with app.app_context():
        assert stardrop._load()["gold"] == {"max": stardrop.GOLD_MOST + 3}


def test_a_combo_is_bait_for_several_catches_and_none_is_lost(api, clock):
    on(api, "pond", epic_coins=100)
    say(api, "mia", "cast")
    give(api, "mia", count=3)
    give(api, "mia", diamonds=1000, gift="Galaxy")          # better bait goes onto the line, the one that was there waits
    with app.app_context():
        assert pond._load()["lines"]["mia"]["bait"] == "epic" and pond._load()["bait"] == {"mia": ["rare", "rare", "rare"]}
    run(clock, pond.tick, 4 * (pond.BITE_SECONDS[1] + 1))
    now = state(api, "pond")
    assert now["catches"] == 4 and now["fishing"] == 0      # the line went out again by itself until the bait was used up
    assert all(one["rarity"] in ("rare", "epic", "legendary") for one in now["recent"])


def test_a_gift_casts_for_a_viewer_who_never_typed_the_word(api, clock):
    on(api, "pond")
    give(api, "mia")
    assert [(line["nickname"], line["bait"]) for line in state(api, "pond")["lines"]] == [("Mia", "rare")]
    run(clock, pond.tick, pond.BITE_SECONDS[1] + 1)
    assert state(api, "pond")["catches"] == 1


def test_small_gifts_that_are_worth_a_big_one_together(api, clock):
    on(api, "pond", epic_coins=100)
    give(api, "mia", count=120)
    give(api, "max", count=2, diamonds=500, gift="Corgi")
    with app.app_context():
        lines, bait = pond._load()["lines"], pond._load()["bait"]
        assert (lines["mia"]["bait"], bait["mia"]) == ("epic", ["rare"] * 4) and (lines["max"]["bait"], bait["max"]) == ("epic", ["epic"])


def test_bait_stored_by_an_older_version_is_still_there(api, clock):
    with app.app_context():
        cfg_set("pond_game", {**pond._fresh(), "bait": {"mia": "epic"}})
    pond.forget()
    on(api, "pond")
    say(api, "mia", "cast")
    assert state(api, "pond")["lines"][0]["bait"] == "epic"


def test_a_collectors_album_outlives_the_small_ones(api, clock, monkeypatch):
    monkeypatch.setattr(pond, "ALBUMS_MOST", 4)
    on(api, "pond")
    day = 86400

    def album(name, size, days):
        return {"username": name, "nickname": name.title(), "avatar": "", "got": dict.fromkeys(pond.KEYS[:size], 1), "seen": clock.now - days * day}
    with app.app_context():
        pond.albums().update({one["username"]: one for one in (album("collector", 28, 90), album("small", 3, 5), album("once", 2, 40), album("today", 1, 0.1))})
        order = []
        for number in range(3):
            before = set(pond.albums())
            pond._album({"username": f"guest{number}", "nickname": "Guest"})
            order += before - set(pond.albums())
            assert len(pond.albums()) == 4 and "collector" in pond.albums()
    assert order == ["once", "small", "guest0"]             # the one-time guest of last month, then the smallest that was not used today, then one of today's


# ── Vault ────────────────────────────────────────────────────────────────────

def test_a_code_typed_while_the_vault_answers_waits_for_its_turn(api, clock):
    on(api, "vault", cooldown=0)
    with app.app_context():
        right = list(vault._load()["code"])
    others = [[a, b, c] for a in range(1, 6) for b in range(1, 6) for c in range(1, 6) if len({a, b, c}) == 3 and [a, b, c] != right]
    clock.now += vault.STEP_SECONDS
    for number, code in enumerate([*others[:3], right, *others[3:8]]):      # nine viewers in the same moment, the fourth has worked it out
        say(api, f"viewer{number}", "".join(map(str, code)))
    now = state(api, "vault")
    assert now["tried"] == 1 and [one["username"] for one in now["waiting"]] == ["viewer1", "viewer2", "viewer3", "viewer4", "viewer5"]
    say(api, "viewer3", "".join(map(str, others[9])))       # one code waits for a viewer, not two
    assert len(state(api, "vault")["waiting"]) == vault.QUEUE_MOST
    run(clock, vault.tick, vault.STEP_SECONDS + 0.5)
    assert state(api, "vault")["tried"] == 2                # one answer after another, at the pace it had
    run(clock, vault.tick, 2 * vault.STEP_SECONDS + 0.5)
    now = state(api, "vault")
    assert now["phase"] == "cracked" and now["last"]["cracker"]["username"] == "viewer3" and now["waiting"] == []
    run(clock, vault.tick, vault.PAUSE_SECONDS + 3)
    assert state(api, "vault")["tried"] == 0                # who still waited is not judged at the next vault


def test_a_gift_the_vault_has_no_use_for_counts_at_the_next_one(api, clock, monkeypatch):
    on(api, "vault")
    give(api, "mia")                                        # three digits: one can be shown
    for _ in range(vault.EXTRA_MOST):
        give(api, "mia")
    told = []
    monkeypatch.setattr(vault, "emit", lambda event, payload=None, **_more: told.append(payload))
    give(api, "max")                                        # nothing is left that a gift could do here
    api.post("/api/vault/show")
    give(api, "eva")                                        # and this one comes while the code is shown
    assert [one["nickname"] for one in told if one.get("what") == "next"] == ["Max", "Eva"]
    run(clock, vault.tick, vault.PAUSE_SECONDS + 1)
    assert state(api, "vault")["vault"] == 2 and not state(api, "vault")["shown"]      # first everybody reads that there is a new vault
    run(clock, vault.tick, 1)
    assert len(state(api, "vault")["shown"]) == 1 and state(api, "vault")["attempts"] == 8       # max's gift shows a digit
    run(clock, vault.tick, vault.OWED_SECONDS + 0.5)
    assert state(api, "vault")["attempts"] == 9             # and eva's adds an attempt: three digits show only one


def test_kept_gifts_wait_quietly_while_a_vault_has_all_it_can_get(api, clock, monkeypatch):
    on(api, "vault")
    api.post("/api/vault/show")
    told = []
    monkeypatch.setattr(vault, "emit", lambda event, payload=None, **_more: told.append(payload.get("what")))
    for number in range(vault.OWED_MOST + 1):
        give(api, f"viewer{number}")
    assert told == ["next"] * vault.OWED_MOST + ["thanks"]  # the last one is thanked, and nothing is promised that will not happen
    told.clear()
    run(clock, vault.tick, vault.PAUSE_SECONDS + 60)
    use = 1 + vault.EXTRA_MOST                              # three digits: one is shown, then the attempts
    assert [what for what in told if what] == ["digit"] + ["attempt"] * vault.EXTRA_MOST      # and the rest does not say the same thing every other second
    with app.app_context():
        assert [one["username"] for one in vault._load()["owed"]] == [f"viewer{number}" for number in range(use, vault.OWED_MOST)]


# ── The quiz games: what counts as an answer ─────────────────────────────────

def test_a_letter_counts_however_it_is_written():
    asked = {"show": {"ask": "capital", "picks": ["Paris", "Berlin", "Rome", "São Tomé"]}}
    for word, letter in (("b", "B"), ("b)", "B"), ("(b)", "B"), ("b!", "B"), ("b.", "B"), ("b ?", "B"), ('"c"', "C"), ("ｂ", "B"), ("berlin", "B"), ("berlin!", "B"), ("b) berlin", "B"), ("b berlin", "B"), ("são tomé", "D")):
        assert quiz.game.read(asked, word) == letter, word
    for word in (":d", ":c", "d:", ";d", "e", "ab", "berlin is nice", "a berlin", "i think b", "paris or rome", "", "!!"):
        assert quiz.game.read(asked, word) is None, word      # a laugh and ordinary chat are no final answer


def test_an_answer_needs_no_accents():
    asked = {"show": {"ask": "capital", "picks": ["Bogotá", "Chișinău", "São Tomé", "Łódź"]}}
    assert [quiz.game.read(asked, word) for word in ("bogota", "chisinau!", "c) sao tome", "chișinău", "bogot")] == ["A", "B", "C", "B", None]


def test_the_words_of_a_game_count_with_a_sign_behind_them(api, clock):
    """"cast!", "join!", "quiz." and "3!" are what people type; a word of the streamer's own that has a sign keeps it."""
    on(api, "pond")
    say(api, "mia", "Cast!")
    assert state(api, "pond")["fishing"] == 1
    on(api, "island")
    say(api, "mia", "join!!")
    assert state(api, "island")["phase"] == "lobby"
    on(api, "versus")
    say(api, "mia", "4!")
    assert state(api, "versus")["voted"] == 1
    on(api, "vault")
    say(api, "mia", "123!")
    say(api, "max", "what is 123?")
    assert state(api, "vault")["tried"] == 1
    on(api, "quiz", start_word="go!")
    say(api, "mia", "!!!")
    say(api, "mia", "go")
    assert state(api, "quiz")["phase"] == "idle"
    say(api, "mia", "Go!")
    assert state(api, "quiz")["phase"] == "ready"
    api.post("/api/quiz/stop")
    on(api, "quiz", start_word="quiz")
    say(api, "mia", "Quiz.")
    assert state(api, "quiz")["phase"] == "ready"


def test_the_sprint_takes_the_same_answers():
    shapes = {"show": {"picks": [{"t": "cells"}, {"t": "cells"}, {"t": "cells"}, {"t": "cells"}]}}
    texts = {"show": {"picks": [{"t": "text", "text": text} for text in ("12", "15", "20", "21")]}}
    number = {"show": {"picks": None}}
    assert sprint.game.read(shapes, "c)") == "C" and sprint.game.read(shapes, "12") is None and sprint.game.read(shapes, "") is None
    assert sprint.game.read(texts, "15") == "B" and sprint.game.read(texts, "13") is None
    assert [sprint.game.read(number, word) for word in ("42", "42!", "= 42", "42.", "４２", "-3", "4 2", "42 lol")] == ["42", "42", "42", "42", "42", "-3", None, None]


def test_a_guess_counts_with_its_unit_and_its_signs():
    def read(word, ask="people"):
        return guess.game.read({"show": {"ask": ask}}, word)
    assert [read(word) for word in ("~50", "≈ 50", "ca. 50", "50!", "(50)", "$50", "50 €", "8,848 m", "8848m", "357 km²", "357 km2")] == [50, 50, 50, 50, 50, 50, 50, 8848, 8848, 357, 357]
    assert read("83%", "filled") == 83 and read("83 %", "") == 83
    assert read("100%") is None and read("+1") is None and read("50 or 60") is None and read("m") is None      # that is chat
    assert read("8.8 km", "height") == 8800 and read("6650 km", "length") == 6650
    millions = ("83 million", "83 Mio.", "83 Millionen", "83 millones", "83 milhões", "83 milionów", "83 миллиона", "83 млн", "83m", "~83 million")
    assert {read(word, ask) for word in millions for ask in ("people", "city_people")} == {83}      # "How many million people …"
    assert [read(word, "area") for word in ("357k", "357 thousand km²", "357 Tsd. km²", "357 тыс. км²")] == [357] * 4
    assert read("83 million", "dots") is None and read("50k", "people") is None and read("2 million people", "people") is None


def test_an_answer_with_a_sign_is_scored_and_not_handed_to_the_reading_voice(api, clock):
    on(api, "quiz", questions=1, answer_seconds=20)
    assert api.post("/api/quiz/ask", {"text": "Which one?", "answers": ["Right", "Wrong", "Worse", "Worst"]})["success"]
    run(clock, quiz.game.tick, 4.25)
    letter = quiz.game.load()["question"]["answer"]
    say(api, "mia", letter.lower() + ")")
    say(api, "max", "right!")
    assert state(api, "quiz")["answered"] == 2
    run(clock, quiz.game.tick, 20.25)
    assert state(api, "quiz")["question"]["result"]["right"] == 2


# ── The quiz games: a question that is taken out ─────────────────────────────

def open_question(api, clock, key, **settings):
    """A round of the game with its first question open."""
    game = {"quiz": quiz, "guess": guess, "sprint": sprint}[key].game
    on(api, key, answer_seconds=20, **settings)
    api.post(f"/api/{key}/start")
    run(clock, game.tick, 4.25)
    return game


@pytest.mark.parametrize("key", ["quiz", "guess", "sprint"])
def test_not_this_one_brings_another_question_and_no_points(api, clock, key):
    game = open_question(api, clock, key, questions=2)
    first = game.load()["question"]
    say(api, "mia", first["answer"])
    now = api.post(f"/api/{key}/drop")["state"]
    assert (now["phase"], now["number"], now["questions"], now["answered"]) == ("ask", 1, 2, 0)
    assert now["question"]["take"] == 1 and game.load()["question"]["show"] != first["show"]
    say(api, "mia", game.load()["question"]["answer"])
    run(clock, game.tick, 25)
    points = state(api, key)["players"][0]["points"]
    assert state(api, key)["phase"] == "show" and points > 0
    now = api.post(f"/api/{key}/drop")["state"]             # its answer turns out to be wrong: what it gave is taken back
    assert (now["phase"], now["number"], now["players"][0]["points"], now["players"][0]["streak"]) == ("ask", 1, 0, 0)
    say(api, "mia", game.load()["question"]["answer"])
    run(clock, game.tick, 60)
    assert state(api, key)["last"]["questions"] == 2        # the round is as long as it was going to be
    api.post(f"/api/{key}/stop")
    assert api.post(f"/api/{key}/drop")["success"] is False


def test_a_row_of_right_answers_and_a_gift_survive_a_question_that_is_dropped(api, clock):
    game = open_question(api, clock, "quiz", questions=5)
    say(api, "mia", game.load()["question"]["answer"])
    run(clock, game.tick, 20 + quiz.rounds.SHOW_SECONDS + 1)
    give(api, "mia")
    right = game.load()["question"]["answer"]
    say(api, "mia", next(letter for letter in "ABCD" if letter != right))
    run(clock, game.tick, 20)
    assert state(api, "quiz")["phase"] == "show" and state(api, "quiz")["players"][0]["streak"] == 0
    now = api.post("/api/quiz/drop")["state"]
    assert now["players"][0]["streak"] == 1 and now["boosted"] == ["mia"]


def test_a_gift_that_came_while_the_answer_was_shown_is_not_dropped_along(api, clock):
    game = open_question(api, clock, "quiz", questions=5)
    run(clock, game.tick, 20)
    assert state(api, "quiz")["phase"] == "show"
    give(api, "mia")
    assert api.post("/api/quiz/drop")["state"]["boosted"] == ["mia"]


def test_an_own_question_that_was_taken_out_and_corrected_comes_again(api, clock):
    text = "Which game do I stream most?\n*Fortnite\nMinecraft\nRoblox\nTetris"
    api.post("/api/quiz/questions", {"text": text})
    off = {topic: False for topic in quiz.TOPICS if topic != "own"}
    game = open_question(api, clock, "quiz", own=True, **off)
    assert game.load()["question"]["show"]["text"] == "Which game do I stream most?"
    now = api.post("/api/quiz/drop")["state"]
    assert now["left_out"] == 1 and now["question"]["show"]["topic"] != "own"
    api.post("/api/quiz/questions", {"text": text.replace("*Fortnite\nMinecraft", "Fortnite\n*Minecraft")})
    with app.app_context():
        assert game.make(game.config(), {})["show"]["topic"] == "own"


@pytest.mark.parametrize("key", ["quiz", "guess"])
def test_a_question_that_was_taken_out_does_not_come_back(api, clock, key, monkeypatch):
    game = open_question(api, clock, key)
    mark = game.load()["question"]["mark"]
    assert mark and api.post(f"/api/{key}/drop")["state"]["left_out"] == 1
    module = {"quiz": quiz, "guess": guess}[key]
    made = {"mark": mark, "ask": "x", "picks": ["1", "2", "3", "4"], "right": 0, "answer": 1, "near": 1}
    monkeypatch.setattr(module, "SOURCES", {topic: {"one": lambda _lib, _rng: dict(made)} if topic != "science" else module.SOURCES[topic] for topic in module.SOURCES})
    with app.app_context():
        fresh = {}                                          # a game that remembers nothing it asked
        assert all(game.make(game.config(), fresh)["mark"] != mark for _ in range(12))
        assert mark in cfg_get(key + "_left_out")["marks"]
    game.forget()                                           # and it stays out after a restart
    assert state(api, key)["left_out"] == 1
    assert api.post(f"/api/{key}/restore")["state"]["left_out"] == 0


def test_a_question_that_waits_for_its_answer_does_not_take_the_round_along(api, clock):
    game = open_question(api, clock, "guess", questions=3)
    say(api, "mia", game.load()["question"]["answer"])
    assert api.post("/api/guess/ask", {"text": "How many push-ups can I do?"})["state"]["questions"] == 4
    run(clock, game.tick, 20 + guess.game.seconds_to_show + 21)
    now = state(api, "guess")
    assert now["phase"] == "hold" and now["players"][0]["points"] == 200
    now = api.post("/api/guess/skip")["state"]              # a second, impatient click
    assert (now["phase"], now["questions"], now["players"][0]["points"]) == ("ask", 3, 200)
    api.post("/api/guess/ask", {"text": "How many laps?"})
    say(api, "mia", 1)
    run(clock, game.tick, 20 + guess.game.seconds_to_show + 21)
    assert state(api, "guess")["phase"] == "hold"
    run(clock, game.tick, guess.HOLD_SECONDS + 1)           # nobody says the answer: the round goes on by itself
    now = state(api, "guess")
    assert now["phase"] == "ask" and now["questions"] == 3 and now["players"][0]["points"] >= 200


def test_own_questions_are_saved_while_the_game_is_off(api):
    text = "Which one?\n*Right\nWrong\nWorse\nWorst"
    assert api.post("/api/quiz/questions", {"text": text})["success"] is True
    assert api.get("/api/quiz/own")["count"] == 1
    assert api.post("/api/quiz/restore")["success"] is True


# ── Settings ─────────────────────────────────────────────────────────────────

def test_a_starting_level_that_did_not_change_leaves_the_chat_where_it_is(api, clock):
    on(api, "sprint", level=2)
    sprint.game.load()["level"] = 6.5
    api.post("/api/sprint/config", {"volume": 30, "level": 2})      # the whole form, as an older page sends it
    assert state(api, "sprint")["level"] in (6, 7)
    api.post("/api/sprint/config", {"level": 3})
    assert state(api, "sprint")["level"] == 3


def test_a_move_keeps_its_time_when_the_volume_changes(api, clock):
    on(api, "versus", opponent="streamer", move_seconds=30, vote_seconds=10)
    say(api, "mia", 4)
    run(clock, versus.tick, 10.25)
    assert state(api, "versus")["phase"] == "you"
    run(clock, versus.tick, 20)
    left = state(api, "versus")["left"]
    now = api.post("/api/versus/config", {"volume": 30, "opponent": "streamer"})["state"]
    assert now["left"] == left and left < 11
    assert api.post("/api/versus/config", {"opponent": "computer"})["state"]["left"] < 3


# ── Lamplighter ──────────────────────────────────────────────────────────────

def test_the_ship_waits_for_the_streamer_unless_auto_mode_is_switched_on(api, clock):
    assert on(api, "lamp")["config"]["autopilot"] is False
    run(clock, lamp.tick, 8, 0.1)
    now = state(api, "lamp")
    assert (now["ship"]["x"], now["ship"]["y"], now["autopilot"]) == (now["cols"] / 2, now["rows"] / 2, False)
    api.post("/api/lamp/config", {"autopilot": True})
    run(clock, lamp.tick, 20, 0.1)
    assert state(api, "lamp")["ship"]["mode"] == "auto"
    api.post("/api/lamp/config", {"volume": 20})            # and another setting leaves it alone
    assert state(api, "lamp")["autopilot"] is True


def test_the_flare_waits_for_the_streamer_when_the_ice_melts(api, clock):
    """Without auto mode a ship that works itself free does not fly or fire by itself, not even for a moment."""
    on(api, "lamp", sky="small")
    run(clock, lamp.tick, 1, 0.1)
    with app.app_context():
        lamp._load()["flare"] = True
        lamp._ship.update(frozen=1, thaw_at=clock.now + 0.3)
    run(clock, lamp.tick, 30, 0.1)
    now = state(api, "lamp")
    assert now["flare"] is True and now["ship"]["frozen"] == 0 and now["ship"]["mode"] == "hand"


def test_who_used_the_ship_with_auto_mode_before_keeps_it(api, clock):
    with app.app_context():
        cfg_set("lamp", {"enabled": True, "coins": 20})     # stored by a version where auto mode was on unless switched off
        assert lamp.config()["autopilot"] is True
        cfg_set("lamp", {"enabled": True, "autopilot": False})
        assert lamp.config()["autopilot"] is False
        cfg_set("lamp", {"enabled": True, "coins": 20})
    assert api.post("/api/lamp/config", {"coins": 30})["config"]["autopilot"] is True


def test_a_gift_while_the_lit_sky_is_shown_works_in_the_next_night(api, clock, monkeypatch):
    on(api, "lamp", sky="small", gift_newmoon="Lion", gift_spark="Rose")
    with app.app_context():
        lamp._dawn(lamp.config(), lamp._load())
    told = []
    monkeypatch.setattr(lamp, "emit", lambda event, payload=None, **_more: told.append(payload))
    give(api, "eva", gift="Lion", diamonds=1000)
    give(api, "mia")
    assert [one["nickname"] for one in told if one.get("event") == "kept"] == ["Eva", "Mia"]
    run(clock, lamp.tick, lamp.PAUSE_SECONDS + 2, 0.1)
    assert [one["effect"] for one in told if one.get("event") == "effect"] == ["spark"]      # in a dark sky there is nothing to put out yet
    with app.app_context():
        for cell in range(len(lamp._sky) // 2):
            lamp._set(lamp._load(), cell, 1)
    run(clock, lamp.tick, 3, 0.1)
    assert [one["effect"] for one in told if one.get("event") == "effect"] == ["spark", "newmoon"]


# ── The Arcade tab ───────────────────────────────────────────────────────────

FAKE_PAGE = r"""
const fs = require("fs"), boxes = new Map(), handlers = {}, sockets = {}, sent = [], asked = [], beats = [];
let tab = null, answer = {}, confirmed = true, confirms = 0, slow = null;
function box(name) {                                   // an element of the page: only what the tab touches
  if (!boxes.has(name)) boxes.set(name, { name: name, value: "", checked: false, textContent: "", style: {}, dataset: {}, childElementCount: 1, classes: {},
    classList: { toggle(cls, on) { boxes.get(name).classes[cls] = on; } }, closest() { return this; }, appendChild() {}, remove() {} });
  return boxes.get(name);
}
global.window = global;
global.performance = { now() { return 0; } };
global.document = { hidden: false, createElement() { return { style: {}, remove() {} }; } };
global.localStorage = { getItem() { return process.argv[2]; }, setItem() {} };
global.setInterval = function (run) { beats.push(run); return beats.length; };
global.clearInterval = function () {};
global.BOSSES = []; global.ART = { svg() { return ""; } };
const seen = { socket: { on(event, run) { sockets[event] = run; } },
  $(selector, root) {
    if (selector === '[name="autopilot"]' && !root.name.includes("lamp")) return null;
    return selector === "iframe" ? null : box(root ? root.name + " " + selector : selector); },
  $$() { return []; }, html(parts) { return parts.join(""); }, raw(text) { return text; }, setHTML() {}, avatar() { return ""; },
  overlayUrl(url) { return url; }, linkUrl(url) { return url; }, fmt: { num: String, duration: String }, t(text, values) { return text.replace(/\{(\d)\}/g, function (_all, i) { return values[i]; }); },
  count(n, one, many) { return (n === 1 ? one : many).replace("{0}", n); }, toast() {}, confirm() { confirms++; return Promise.resolve(confirmed); },
  form: { read() { return { volume: 30, autopilot: false, level: 1, sound: true }; }, fill() {} }, typing() {}, levels() {},
  tab(_name, page) { tab = page; }, on(name, run) { handlers[name] = run; },
  api(url, options) { asked.push([url, options && options.quiet]); return slow && options && options.quiet ? new Promise(function (done) { slow.push(function () { done(answer[url]); }); }) : Promise.resolve(JSON.parse(JSON.stringify(answer[url]))); },
  post(url, data) { sent.push([url, data]); return Promise.resolve(answer[url] || answer[url.replace(/\/\w+$/, "")]); } };
global.TN = seen;
const panel = function (id) { return box('[data-arcade="' + id + '"]'); };
const input = function (id, name) { return { name: name, value: "30", closest() { return { dataset: { arcade: id } }; }, dataset: {} }; };
const button = function (id, action) { return { dataset: { do: action }, closest() { return { dataset: { arcade: id } }; } }; };
const pause = function () { return new Promise(function (done) { setTimeout(done, 5); }); };
new Function(fs.readFileSync(process.argv[1], "utf8"))();
const start = async function () { tab.init(); await tab.show(); };
(async function () { console.log(JSON.stringify(await (async function () { /*STEPS*/ })())); })().catch(function (error) { console.error(error); process.exit(1); });
"""


def in_the_tab(game, steps):
    """Run the script of the Arcade tab in Node, with a stand-in for the page, and return what the steps found."""
    node = shutil.which("node")
    if not node:
        pytest.skip("Node is not installed")
    done = subprocess.run([node, "-e", FAKE_PAGE.replace("/*STEPS*/", steps), os.path.join(ROOT, "static", "js", "dashboard", "arcade.js"), game],
                          capture_output=True, encoding="utf-8", timeout=30)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


GUARD = {"enabled": True, "phase": "wave", "wave": 2, "gate": 100, "gate_most": 100, "defenders": 1, "record": 0, "creatures": [], "coming": 0}
LAMP = {"enabled": True, "phase": "play", "ship": {"mode": "hand"}, "night": 1, "dark": 1, "total": 2, "elapsed": 1, "record": 0, "by_ship": 0, "helpers": 0, "meter": 0, "top": [], "darkest": [], "autopilot": False}
ROUND = {"enabled": True, "phase": "idle", "players": [], "champions": [], "round": 1, "number": 0, "questions": 10, "player_count": 0, "start_word": "quiz", "left": 0, "left_out": 0, "size": 1, "open": False}


def test_a_change_sends_only_itself_and_auto_mode_follows_the_games_own_key():
    sent, switch, off = in_the_tab("lamp", f"""
        const state = {json.dumps(LAMP)};
        answer["/api/lamp"] = {{ state: state, config: {{ autopilot: false, volume: 70 }} }};
        await start();
        sockets.lamp_updated({{ state: Object.assign({{}}, state, {{ autopilot: true }}) }});         // Q in the game's window
        const on = box('[data-arcade="lamp"] [name="autopilot"]').checked;
        await handlers["arcade.config"](input("lamp", "volume"));
        sockets.lamp_updated({{ state: state }});
        return [sent, on, box('[data-arcade="lamp"] [name="autopilot"]').checked];""")
    assert sent == [["/api/lamp/config", {"volume": 30}]] and switch is True and off is False


def test_the_numbers_beside_the_game_follow_it_every_other_second():
    asked, first, second, while_open, late = in_the_tab("guard", f"""
        const state = {json.dumps(GUARD)}, gate = function () {{ return box("#guard-gate").textContent; }};
        answer["/api/guard"] = {{ state: state, config: {{}} }};
        await start();
        asked.length = 0;
        state.gate = 60;
        beats[0]();
        const first = gate();
        beats[0]();
        await pause();
        const second = gate(), count = asked.slice();
        slow = [];
        beats[0](); beats[0](); beats[0](); beats[0]();                                            // the answer takes long: it is not asked twice
        const open = asked.length;
        sockets.guard_updated({{ state: Object.assign({{}}, state, {{ gate: 25 }}) }});             // meanwhile something newer comes
        slow[0]();
        await pause();
        return [count, first, second, open, gate()];""")
    assert asked == [["/api/guard", True]] and first == "100 / 100" and second == "60 / 100" and while_open == 2 and late == "25 / 100"


def test_questions_that_are_not_saved_yet_survive_a_look_at_another_tab():
    kept, note, undone, fresh, stored = in_the_tab("quiz", f"""
        const own = {{ text: "old", count: 1, problems: [] }}, area = box("#quiz-own");
        answer["/api/quiz"] = {{ state: {json.dumps(ROUND)}, config: {{}} }};
        answer["/api/quiz/own"] = own;
        await start(); await pause();
        area.value = "an hour of work";
        handlers["arcade.typing"](area);
        tab.hide(); await tab.show(); await pause();
        const kept = area.value, note = box("#quiz-own-count").textContent;
        area.value = "old";
        handlers["arcade.typing"](area);
        const undone = box("#quiz-own-count").textContent;
        area.value = "an hour of work";
        handlers["arcade.typing"](area);
        own.text = area.value; own.count = 7;
        await handlers["arcade.questions"]();
        const fresh = box("#quiz-own-count").textContent;
        own.text = "written elsewhere";                                                            // nothing unsaved in the box: it shows what is stored
        await tab.show(); await pause();
        return [kept, note, undone, fresh, area.value];""")
    assert kept == "an hour of work" and note == "Not saved yet." and undone == "" and fresh == "7 questions are complete." and stored == "written elsewhere"


def test_dropping_a_question_that_waits_for_its_answer_is_asked_first():
    sent, confirms = in_the_tab("guess", f"""
        const state = {json.dumps({**ROUND, "phase": "hold", "open": True})};
        answer["/api/guess"] = {{ state: state, config: {{}} }};
        await start();
        confirmed = false;
        await handlers["arcade.do"](button("guess", "skip"));
        const none = sent.length;
        confirmed = true;
        await handlers["arcade.do"](button("guess", "skip"));
        state.phase = "ask";
        sockets.guess_updated({{ state: state }});
        await handlers["arcade.do"](button("guess", "skip"));                                       // an ordinary question: its answer is shown at once
        return [[none, sent.length], confirms];""")
    assert sent == [0, 2] and confirms == 2


def test_lamplighter_is_described_as_it_is():
    assert "With auto mode on it flies by itself" in next(overlay for overlay in pages.OVERLAYS if overlay["id"] == "lamp")["description"]


def test_every_setting_of_the_arcade_tab_has_a_name_to_send():
    page = read("templates", "dashboard", "arcade.html")
    for field in re.findall(r"<(?:input|select|textarea)[^>]*data-change=\"arcade\.config\"[^>]*>", page):
        assert ' name="' in field, field
    for action in ("drop", "restore"):
        assert f'data-do="{action}"' in page and all(action in game.actions for game in (quiz.game, sprint.game, guess.game))


# ── Last Island ──────────────────────────────────────────────────────────────

def castaways(api, clock, *users, **settings):
    on(api, "island", **{"drifters": 0, "lobby_seconds": 20, "pick_seconds": 10, "reward": 100, **settings})
    for user in users:
        say(api, user, "join")
    run(clock, island.tick, 20)


def test_more_than_three_who_go_under_together_all_get_the_same(api, clock):
    users = [f"viewer{number}" for number in range(5)]
    castaways(api, clock, *users)
    for user in users:
        say(api, user, "a")
    run(clock, island.tick, 10 + island.SHOW_SECONDS)
    now = state(api, "island")
    assert now["phase"] == "podium" and [one["coins"] for one in now["last"]["winners"]] == [35, 35, 35] and now["last"]["more"] == 2
    with app.app_context():
        assert {economy.balance(user) for user in users} == {(100 + 50 + 25) // 5}
    assert len(now["champions"]) == 5


def test_drifters_who_go_under_too_take_nothing_from_the_viewers(api, clock):
    castaways(api, clock, "mia", "max", "eva", drifters=6)
    with app.app_context():
        game = island._load()
        island._finish(island.config(), game, sorted(game["players"].values(), key=lambda one: one["nickname"] != "Coral")[:5])      # a drifter came first
        last = game["last"]
        assert [(one["nickname"], one["coins"]) for one in last["winners"]] == [("Mia", 100), ("Max", 100), ("Eva", 100)] and last["more"] == 0
        assert economy.balance("eva") == 100
    assert '"and {0} more, with the same prize" : "and {0} more"' in read("templates", "overlays", "island.html")      # where nobody gets coins there is no prize to name


def test_only_viewers_are_waited_for_and_a_lonely_line_up_says_so(api, clock, monkeypatch):
    castaways(api, clock, "mia", "max", drifters=6)
    say(api, "mia", "b)")
    now = state(api, "island")
    assert (now["alive"], now["viewers"], now["picked"]) == (6, 2, 1)
    say(api, "max", "a!")
    assert state(api, "island")["picked"] == 2
    api.post("/api/island/stop")
    told = []
    monkeypatch.setattr(island, "emit", lambda event, payload=None, **_more: told.append(payload.get("event")))
    castaways(api, clock, "eva")
    assert told[-1] == "alone" and state(api, "island")["phase"] == "idle"
    assert 'event === "alone"' in read("templates", "overlays", "island.html")


def test_a_number_with_a_sign_is_a_number(api, clock):
    on(api, "guard")
    say(api, "mia", "3!")
    say(api, "max", "3\ufe0f\u20e3")
    assert state(api, "guard")["wall"][2]["count"] == 2
    on(api, "stardrop")
    say(api, "mia", "5.")
    say(api, "max", "5 stars")
    assert state(api, "stardrop")["drops"] == 1


# ── What the pages show ──────────────────────────────────────────────────────

@pytest.mark.parametrize("page", ["versus", "stardrop", "guard", "vault", "pond"])
def test_a_message_stands_between_the_title_and_the_chip_and_over_neither(page):
    text = read("templates", "overlays", page + ".html")
    header = re.search(r'<header id="top">(.*?)</header>', text).group(1)
    assert re.search(r'id="title".*id="line".*id="chip"', header) and text.count('id="line"') == 1
    assert 'TN.fitLine($("line"))' in text and re.search(r"#line \{ position: static; flex: 1;", text)


def test_the_glow_of_the_side_whose_turn_it_is_has_room():
    assert re.search(r"#score \.side span:not\(\.disc\) \{ padding: \.8rem; margin: -\.8rem; \}", read("templates", "overlays", "versus.html"))


# ── The library of facts ─────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def library():
    """The facts as the game reads them, with their English names, and the list of corrections."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("quiz_corrections", os.path.join(ROOT, "scripts", "quiz_corrections.py"))
    corrections = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(corrections)
    return json.loads(read("static", "quiz", "facts.json")), json.loads(read("static", "quiz", "names", "en.json")), corrections


def test_the_stored_facts_hold_every_correction(library):
    """Applying the list once more changes nothing: neither a build nor an edit by hand has brought a mistake back."""
    tables, _names, corrections = library
    again = json.loads(json.dumps(tables))
    assert corrections.correct(again) == [] and again == tables
    for path in os.listdir(os.path.join(ROOT, "static", "quiz", "names")):
        names = json.loads(read("static", "quiz", "names", path))
        fixed = dict(names)
        corrections.rename(path[:-5], fixed)
        assert fixed == names, path
    build = read("scripts", "quiz_build.py")
    assert "quiz_corrections.correct(tables)" in build and "quiz_corrections.rename(code, names)" in build


def test_every_correction_is_about_the_thing_it_names(library):
    tables, names, corrections = library
    for rows in corrections.FIELDS.values():
        for qid, name in rows:
            assert names[qid] == name
    for table, rows in corrections.LEFT_OUT.items():
        assert not {row["id"] for row in tables[table]} & set(rows)
        assert all(names[qid] == name for qid, name in rows.items())
    assert all(names[qid] == name for studios in corrections.FAMILIES.values() for qid, name in studios.items())


def test_what_was_wrong_on_stream_is_right_now(library):
    tables, names, _corrections = library

    def about(table, name, field):
        value = next(row for row in tables[table] if names.get(row["id"]) == name)[field]
        return [names[one] for one in value] if isinstance(value, list) else names.get(value, value)
    assert about("countries", "United States", "languages") == ["English"] and sorted(about("countries", "Cyprus", "languages")) == ["Greek", "Turkish"]
    assert "Russian" in about("countries", "Kyrgyzstan", "languages") and "Arabic" not in about("countries", "Afghanistan", "languages")
    assert about("countries", "Denmark", "area") < 44_000 and about("countries", "Argentina", "currency") == "Argentine peso" and about("countries", "Peru", "currency") == "Peruvian sol"
    assert all(about("cities", city, "capital") for city in ("Pretoria", "Cape Town", "La Paz", "Sanaa", "Colombo", "Delhi"))
    assert about("films", "Saw", "year") == 2004 and about("series", "The Walking Dead", "year") == 2010 and about("games", "Grand Theft Auto", "year") == 1997
    assert about("rivers", "Chenab River", "length") == 974 and about("mountains", "K2", "country") is None
    assert about("films", "300", "year") is None and about("games", "Grand Theft Auto VI", "year") is None and about("countries", "Fiji", "languages") == []


def test_no_question_has_a_second_right_answer(library):
    """What the audit met: "not a capital" for a seat of government, and two studios of one house side by side."""
    tables, _names, corrections = library
    lib, dice = quiz.Library("en"), random.Random(3)
    seats = {lib.name(row["id"]) for row in tables["cities"] if row["capital"]} | {lib.name(row["capital"]) for row in tables["countries"] if row["capital"]}
    studio = {lib.name(qid): family for family, studios in corrections.FAMILIES.items() for qid in studios}
    maker = {lib.name(row["id"]): row.get("kin") or row["maker"] for row in tables["games"]}
    for _ in range(600):
        made = quiz.a_capital(lib, dice)
        assert sum(1 for pick in made["picks"] if pick in seats) == 1, made
        made = quiz.SOURCES["screen"]["studio"](lib, dice)
        families = [studio.get(pick, pick) for pick in made["picks"]] if made else [1, 2, 3, 4]
        assert families.count(families[made["right"] if made else 0]) == 1, made
        made = quiz.SOURCES["screen"]["game_of"](lib, dice)
        assert made is None or [maker[pick] for pick in made["picks"]].count(maker[made["picks"][made["right"]]]) == 1, made
