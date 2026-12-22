"""Chat versus you: four in a row, the whole chat against the streamer."""
import random

import pytest

from tiknova import economy, versus
from tiknova.core import app

CHAT, YOU = versus.CHAT, versus.YOU


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on and plays themself, without a limit on their time."""
    clock = Clock()
    monkeypatch.setattr(versus, "clock", clock)
    monkeypatch.setattr(versus, "_rng", random.Random(4))
    api.post("/api/versus/config", {"enabled": True, "opponent": "streamer", "move_seconds": 0, "vote_seconds": 10, "reward": 20})
    return clock


def state(api):
    return api.get("/api/versus")["state"]


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 4)):
            clock.now += 0.25
            versus.tick()


def vote(api, user, column):
    return api.sim(type="chat", username=user, nickname=user.title(), message=str(column))


def chat_plays(api, clock, column, voters=("mia",)):
    """Chat votes a column and the time for the vote runs out."""
    for user in voters:
        vote(api, user, column)
    run(clock, 10)


def board_of(rows):
    """A board from six lines of text, the top row first: c is chat's disc, y the streamer's."""
    board = [0] * 42
    for line, text in enumerate(rows):
        for col, sign in enumerate(text):
            board[col * 6 + 5 - line] = {"c": CHAT, "y": YOU}.get(sign, 0)
    return board


def test_four_in_a_row_is_found_in_every_direction():
    empty = ["......."] * 6
    assert versus.four(board_of(empty)) == (0, [])
    assert versus.four(board_of(empty[:5] + ["cccc..."]))[0] == CHAT
    assert versus.four(board_of([".......", ".......", "y......", "y......", "y......", "y......"]))[0] == YOU
    assert versus.four(board_of([".......", ".......", "...c...", "..cy...", ".cyy...", "cyyy..."]))[0] == CHAT
    assert versus.four(board_of([".......", ".......", "y......", "cy.....", "ccy....", "cccy..."]))[0] == YOU
    assert versus.four(board_of(empty[:5] + ["ccc.c.."]))[0] == 0
    side, line = versus.four(board_of(empty[:5] + [".yyyy.."]))
    assert side == YOU and line == [6, 12, 18, 24]         # the fields of the four, for the page to light up


def test_the_computer_takes_a_win_and_stops_a_loss():
    for strength in (1, 2, 3):
        assert versus.think(board_of(["......."] * 5 + ["yyy...."]), YOU, strength) == 3          # its own fourth
        assert versus.think(board_of(["......."] * 5 + [".ccc..."]), YOU, strength) in (0, 4)     # chat's fourth, on either side
        assert versus.think(board_of([".......", ".......", ".......", "c......", "c......", "c.yy..."]), YOU, strength) == 0
    full = board_of(["ycycyc.", "ycycycy", "cycycyc", "cycycyc", "ycycycy", "ycycycy"])
    assert versus.think(full, YOU, 3) == 6                  # the only column left


def test_the_stronger_computer_beats_the_one_that_plays_by_chance():
    wins = 0
    for seed in range(8):
        versus._rng = random.Random(seed)
        board, side = [0] * 42, CHAT if seed % 2 else YOU
        while versus.free(board) and not versus.four(board)[0]:
            versus.drop(board, versus.think(board, side, 3 if side == YOU else 1), side)
            side = 3 - side
        wins += versus.four(board)[0] == YOU
    assert wins >= 7


def test_switched_off_it_takes_no_vote(api, game):
    api.post("/api/versus/config", {"enabled": False})
    vote(api, "mia", 4)
    assert state(api)["voted"] == 0


def test_chat_votes_a_column_and_the_clock_starts_with_the_first_vote(api, game):
    now = state(api)
    assert (now["phase"], now["turn"], now["running"], now["moves"], now["game"]) == ("chat", CHAT, False, 0, 1)
    run(game, 60)
    assert state(api)["phase"] == "chat" and state(api)["moves"] == 0       # nobody votes: the game waits
    vote(api, "mia", 4)
    vote(api, "max", 4)
    vote(api, "tom", 2)
    vote(api, "mia", 2)                                     # one vote a viewer and turn
    vote(api, "eva", "hello")                               # no vote
    vote(api, "eva", 9)                                     # no column
    now = state(api)
    assert now["running"] is True and now["left"] == 10 and now["votes"] == [0, 1, 0, 2, 0, 0, 0] and now["voted"] == 3
    run(game, 10)
    now = state(api)
    assert (now["phase"], now["turn"], now["moves"], now["board"][3 * 6], now["last"]["col"], now["last"]["row"], now["last"]["side"]) == ("you", YOU, 1, CHAT, 3, 0, CHAT)
    assert now["votes"] == [0] * 7 and now["players"] == 3
    vote(api, "mia", 5)                                     # not chat's turn
    assert state(api)["voted"] == 0


def test_the_streamer_moves_and_only_when_it_is_their_turn(api, game):
    assert api.post("/api/versus/move", {"column": 4})["success"] is False          # chat begins
    chat_plays(api, game, 4)
    assert api.post("/api/versus/move", {"column": 9})["success"] is False
    now = api.post("/api/versus/move", {"column": 4})["state"]
    assert (now["phase"], now["moves"], now["board"][3 * 6 + 1], now["last"]["by"]) == ("chat", 2, YOU, "streamer")
    for _ in range(2):                                      # the column fills up: two discs lie in it, four more fit
        chat_plays(api, game, 4)
        api.post("/api/versus/move", {"column": 4})
    assert 3 not in state(api)["free"]
    vote(api, "mia", 4)                                     # a full column takes no vote
    assert state(api)["voted"] == 0 and state(api)["running"] is False


def test_chat_wins_and_everybody_who_voted_is_paid(api, game):
    for turn in range(3):
        chat_plays(api, game, 1, voters=("mia", "max") if turn == 0 else ("mia",))
        api.post("/api/versus/move", {"column": 7})
    chat_plays(api, game, 1)                                # the fourth disc on top of the other three
    now = state(api)
    assert (now["phase"], now["winner"], now["line"], now["score"]) == ("over", CHAT, [0, 1, 2, 3], {"chat": 1, "you": 0, "draw": 0})
    assert now["result"] == {"game": 1, "winner": CHAT, "moves": 7, "players": 2, "paid": 2, "coins": 20}
    with app.app_context():
        assert (economy.balance("mia"), economy.balance("max")) == (20, 20)
    run(game, versus.PAUSE_SECONDS)
    now = state(api)
    assert (now["phase"], now["game"], now["first"], now["turn"], now["moves"], now["winner"], now["score"]["chat"]) == ("you", 2, YOU, YOU, 0, 0, 1)      # the streamer begins the next one


def test_the_streamer_wins_and_nobody_is_paid(api, game):
    for _ in range(3):
        chat_plays(api, game, 1)
        api.post("/api/versus/move", {"column": 7})
    chat_plays(api, game, 2)
    now = api.post("/api/versus/move", {"column": 7})["state"]
    assert (now["phase"], now["winner"], now["score"]["you"], now["result"]["paid"]) == ("over", YOU, 1, 0)
    with app.app_context():
        assert economy.balance("mia") == 0


def test_a_full_board_without_four_is_a_draw(api, game):
    with app.app_context():
        versus._load()["board"] = board_of(["ycycyc.", "ycycycy", "cycycyc", "cycycyc", "ycycycy", "ycycycy"])
        versus._load().update(phase="you", turn=YOU)
    now = api.post("/api/versus/move", {"column": 7})["state"]
    assert (now["phase"], now["winner"], now["score"]) == ("over", 0, {"chat": 0, "you": 0, "draw": 1})


def test_a_gift_counts_three_times_and_likes_buy_time(api, game):
    vote(api, "mia", 2)
    vote(api, "max", 2)
    vote(api, "tom", 6)
    api.sim(type="gift", username="tom", nickname="Tom", gift="Rose", diamonds=1, count=1)       # after the vote: it counts all the same
    assert state(api)["votes"] == [0, 2, 0, 0, 0, 3, 0]
    api.sim(type="like", username="eva", nickname="Eva", count=versus.FIRST_COST)
    assert state(api)["left"] == 10 + versus.MORE_SECONDS and state(api)["meter"] == 0
    api.sim(type="like", username="eva", nickname="Eva", count=versus.FIRST_COST)
    assert state(api)["left"] == 10 + versus.MORE_SECONDS and state(api)["meter"] == 1          # once a turn
    run(game, 10 + versus.MORE_SECONDS)
    assert state(api)["last"]["col"] == 5                   # one gift outweighs two votes, but a third viewer would have tied it
    api.post("/api/versus/move", {"column": 1})
    vote(api, "tom", 3)                                     # the gift is used up: one vote again
    assert state(api)["votes"][2] == 1 and state(api)["left"] == 10 + versus.MORE_SECONDS       # and the meter that was full helps at once


def test_the_computer_plays_for_a_streamer_who_takes_too_long_or_would_rather_watch(api, game):
    api.post("/api/versus/config", {"move_seconds": 30})
    chat_plays(api, game, 4)
    assert state(api)["phase"] == "you" and state(api)["left"] == 30
    run(game, 30)
    now = state(api)
    assert now["phase"] == "chat" and now["moves"] == 2 and now["last"]["by"] == "computer"
    api.post("/api/versus/config", {"opponent": "computer", "strength": 3})
    chat_plays(api, game, 4)
    assert state(api)["phase"] == "you" and api.post("/api/versus/move", {"column": 1})["success"] is True       # the streamer may still move themself
    chat_plays(api, game, 4)
    run(game, versus.THINK_SECONDS)
    assert state(api)["phase"] == "chat" and state(api)["moves"] == 6 and state(api)["last"]["by"] == "computer"
    assert api.post("/api/versus/config", {"opponent": "cat"})["success"] is False


def test_a_new_game_a_new_score_and_a_restart(api, game):
    chat_plays(api, game, 4)
    with app.app_context():
        versus._save()
    versus.forget()                                         # the app starts again
    assert state(api)["moves"] == 1 and state(api)["board"][18] == CHAT
    now = api.post("/api/versus/new")["state"]
    assert (now["game"], now["moves"], now["first"], now["phase"]) == (2, 0, YOU, "you")
    with app.app_context():
        versus._load()["score"].update(chat=3, you=5)
    now = api.post("/api/versus/reset")["state"]
    assert (now["game"], now["score"], now["phase"]) == (1, {"chat": 0, "you": 0, "draw": 0}, "chat")
    stored = api.post("/api/versus/config", {"strength": 9, "vote_seconds": 1, "move_seconds": 9999, "reward": -4})["config"]
    assert (stored["strength"], stored["vote_seconds"], stored["move_seconds"], stored["reward"]) == (3, 5, 600, 0)
    assert api.post("/api/versus/dance")["success"] is False


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/versus")
    assert page.status_code == 200 and "versus_updated" in page.get_data(as_text=True)
    assert any(overlay["id"] == "versus" for overlay in client.get("/api/overlays").get_json()["overlays"])


def test_a_gift_during_the_streamers_turn_counts_for_the_next_vote(api, game):
    chat_plays(api, game, 1)
    assert state(api)["phase"] == "you"
    api.sim(type="gift", username="tom", nickname="Tom", gift="Rose", diamonds=1, count=1)
    api.post("/api/versus/move", {"column": 2})
    for user, column in (("mia", 3), ("max", 3), ("tom", 5)):
        vote(api, user, column)
    run(game, 10)
    assert state(api)["last"]["col"] == 4                    # tom's three votes against two
