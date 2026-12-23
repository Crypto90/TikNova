"""Chat versus you: four in a row, the whole chat against the streamer.

A board of seven columns and six rows. Chat and the streamer take turns dropping a disc into a column; whoever
gets four of their own in a row (across, up or diagonally) wins. Chat moves by vote: while it is chat's turn,
every viewer types the number of a column, and when the time is up the column with the most votes is played. The
clock only starts with the first vote, so the game never plays against an empty chat. A gift makes its sender's
vote count three times, two gifts two of their votes; one that comes when a game is over is for the next game.
Likes fill a meter that gives chat more time to agree. The streamer moves from the dashboard or the dock; if they
take too long, or if they would rather watch, the computer plays for them.

The score (chat : streamer) is kept from stream to stream. When chat wins, everybody who voted in that game gets
coins. Who begins changes with every game.

The server decides everything; the page (templates/overlays/versus.html) only shows it. The game lives in memory
and is written to the settings every few seconds, so a restart of the app or of OBS loses nothing.
"""
import random
import threading
import time
from collections import deque

from . import arcade, economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .rounds import plain
from .state import avatar_for

COLS, ROWS = 7, 6
CHAT, YOU = 1, 2
DEFAULTS = {
    **arcade.SWITCHES,
    "opponent": "streamer",         # who plays against chat: the "streamer", or the "computer"
    "strength": 2,                  # how well the computer plays, 1 to 3
    "vote_seconds": 15,             # how long chat votes once the first vote is in
    "move_seconds": 40,             # how long the streamer has before the computer moves for them; 0 = as long as they like
    "reward": 20,                   # coins for every viewer who voted in a game that chat wins
}
MORE_SECONDS = 6                    # what a full meter adds to chat's clock, once a turn
GIFT_WEIGHT = 3                     # a gift makes its sender's vote count so many times
BOOSTS_MOST = 10                    # votes of one viewer that gifts can have made stronger in advance
THINK_SECONDS = 2.2                 # the computer waits a moment before it moves: a move that comes at once looks like a glitch
PAUSE_SECONDS = 13                  # a finished game is shown before the next one starts
FIRST_COST = 30                     # likes that fill the meter before the chat's pace is known
METER_MINUTES = 0.6                 # the meter takes about this long of the chat's liking
SUPPORT = {"follow": 0.25, "share": 0.15, "subscribe": 1.0}      # share of the meter
VOTERS_PAID = 300
DEPTHS = {1: 1, 2: 3, 3: 5}         # how many moves ahead the computer looks at each strength
# Every place four in a row can lie, as the four fields of the board (a field is column * 6 + row, the bottom row is 0).
LINES = [tuple((col + step * across) * ROWS + row + step * down for step in range(4)) for col in range(COLS) for row in range(ROWS) for across, down in ((1, 0), (0, 1), (1, 1), (1, -1))
         if 0 <= col + 3 * across < COLS and 0 <= row + 3 * down < ROWS]

TIMES = ("ends_at", "pause_until")      # what the game has planned: it waits while the game is paused
clock = time.time                   # tests put their own clock here
_lock = threading.RLock()
_rng = random.SystemRandom()
_game: dict | None = None
_recent: deque = deque()            # (time, likes) of the last minute: the pace of this chat
_marks = {"dirty": False, "saved": 0.0, "priced": 0.0, "told": 0.0}


# ── The board. A board is a list of 42 fields, column by column from the bottom: field = column * 6 + row. ──

def height(board: list[int], col: int) -> int:
    """How many discs lie in a column."""
    return sum(1 for row in range(ROWS) if board[col * ROWS + row])


def free(board: list[int]) -> list[int]:
    return [col for col in range(COLS) if not board[col * ROWS + ROWS - 1]]


def drop(board: list[int], col: int, side: int) -> int:
    """Put a disc into a column; returns the row it came to rest in."""
    row = height(board, col)
    board[col * ROWS + row] = side
    return row


def four(board: list[int]) -> tuple[int, list[int]]:
    """Whose four in a row is on the board, and its fields; (0, []) if nobody's."""
    for first, second, third, fourth in LINES:
        side = board[first]
        if side and side == board[second] == board[third] == board[fourth]:
            return side, [first, second, third, fourth]
    return 0, []


def _worth(board: list[int], side: int) -> int:
    """How good a board looks for a side: lines that are still open count, the more of one's own discs in them the more."""
    total = 0
    for line in LINES:
        mine = theirs = 0
        for field in line:
            cell = board[field]
            if cell == side:
                mine += 1
            elif cell:
                theirs += 1
        if mine and not theirs:
            total += (1, 6, 40)[mine - 1] if mine < 4 else 0
        elif theirs and not mine:
            total -= (1, 6, 50)[theirs - 1] if theirs < 4 else 0
    return total + sum(3 for row in range(ROWS) if board[3 * ROWS + row] == side)      # the middle column is worth having


def _search(board: list[int], side: int, me: int, depth: int, low: int, high: int) -> int:
    winner, _line = four(board)
    if winner:
        return (100000 + depth) if winner == me else -(100000 + depth)
    moves = free(board)
    if not moves or depth == 0:
        return _worth(board, me)
    moves.sort(key=lambda col: abs(col - 3))
    best = -10 ** 9 if side == me else 10 ** 9
    for col in moves:
        row = drop(board, col, side)
        value = _search(board, 3 - side, me, depth - 1, low, high)
        board[col * ROWS + row] = 0
        if side == me:
            best, low = max(best, value), max(low, value)
        else:
            best, high = min(best, value), min(high, value)
        if low >= high:
            break
    return best


def think(board: list[int], side: int, strength: int) -> int:
    """The computer's move. At every strength it takes a win and stops a loss that is one move away; beyond that it looks as
    far ahead as its strength says, and among equally good moves it picks one by chance, so no two games are alike."""
    moves, board = free(board), list(board)
    for who in (side, 3 - side):                          # win at once, or stop the other side from doing so
        for col in moves:
            row = drop(board, col, who)
            winner, _line = four(board)
            board[col * ROWS + row] = 0
            if winner:
                return col
    if strength <= 1:
        return _rng.choice([col for col in moves if 1 <= col <= 5] or moves)
    scores = {}
    for col in moves:
        row = drop(board, col, side)
        scores[col] = _search(board, 3 - side, side, DEPTHS.get(strength, 3) - 1, -10 ** 9, 10 ** 9)
        board[col * ROWS + row] = 0
    best = max(scores.values())
    return _rng.choice([col for col, score in scores.items() if score >= best - (2 if strength == 2 else 0)])


# ── The state ────────────────────────────────────────────────────────────────

def _table(first: int) -> dict:
    return {"board": [0] * (COLS * ROWS), "turn": first, "first": first, "phase": "chat" if first == CHAT else "you", "votes": {}, "voters": {}, "ends_at": 0.0, "since": 0.0,
            "boost": {}, "extended": False, "last": None, "line": [], "winner": 0, "moves": 0, "pause_until": 0.0}


def _fresh() -> dict:
    return {"game": 1, **_table(CHAT), "score": {"chat": 0, "you": 0, "draw": 0}, "meter": 0.0, "cost": FIRST_COST, "result": None}


def config() -> dict:
    return arcade.config("versus", DEFAULTS)


def _load() -> dict:
    global _game
    if _game is None:
        _game = cfg_get("versus_game", _fresh())
    return _game


def _save() -> None:
    cfg_set("versus_game", _load())
    _marks.update(dirty=False, saved=clock())


def forget() -> None:
    """Drop everything kept in memory (tests)."""
    global _game
    with _lock:
        _game = None
        _recent.clear()
        _marks.update(dirty=False, saved=0.0, priced=0.0, told=0.0)


def _person(voter: dict) -> dict:
    return {"username": voter["username"], "nickname": voter["nickname"], "avatar_url": avatar_for(voter["username"], voter.get("avatar") or None)}


def _counts(game: dict) -> list[int]:
    counts = [0] * COLS
    for vote in game["votes"].values():
        counts[vote["col"]] += vote["weight"]
    return counts


def public() -> dict:
    """The game as its page and the dashboard see it. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = arcade.moment(settings, game, clock())
        voting = game["phase"] == "chat"
        return {
            "enabled": bool(settings["enabled"]), "game": game["game"], "phase": game["phase"], "board": list(game["board"]), "cols": COLS, "rows": ROWS, "turn": game["turn"],
            "first": game["first"], "votes": _counts(game) if voting else [0] * COLS, "voted": len(game["votes"]) if voting else 0, "free": free(game["board"]),
            "left": round(max(0.0, game["ends_at"] - now), 1) if game["ends_at"] and game["phase"] in ("chat", "you") else 0, "running": bool(game["ends_at"]),
            "seconds": as_int(settings["vote_seconds"], 15, 5) if voting else as_int(settings["move_seconds"], 40, 0),
            "last": game["last"], "line": list(game["line"]), "winner": game["winner"], "moves": game["moves"], "score": dict(game["score"]), "result": game["result"],
            "pause_left": round(max(0.0, game["pause_until"] - now), 1) if game["phase"] == "over" else 0, "meter": round(min(1.0, game["meter"]), 3), "players": len(game["voters"]),
            "opponent": settings["opponent"], "strength": as_int(settings["strength"], 2, 1, 3), "reward": as_int(settings["reward"], 0, 0),
            "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
        }


def _announce(event: str, **extra) -> None:
    _marks["told"] = clock()
    emit("versus_updated", {"state": public(), "event": event, **extra})


# ── A game ───────────────────────────────────────────────────────────────────

def _finish(settings: dict, game: dict, winner: int, line: list[int]) -> None:
    """Four in a row, or a full board: the score is counted, and chat's voters are paid if chat won."""
    now, reward, paid = clock(), as_int(settings["reward"], 0, 0), 0
    if winner == CHAT and reward:
        for voter in list(game["voters"].values())[:VOTERS_PAID]:
            economy.earn(voter["username"], reward, "Chat versus you", voter["nickname"], voter["avatar"] or None)
            paid += 1
        db.session.commit()
    game["score"]["chat" if winner == CHAT else "you" if winner == YOU else "draw"] += 1
    game["result"] = {"game": game["game"], "winner": winner, "moves": game["moves"], "players": len(game["voters"]), "paid": paid, "coins": reward if paid else 0}
    game.update(phase="over", winner=winner, line=line, ends_at=0.0, pause_until=now + PAUSE_SECONDS, votes={})
    _save()
    _announce("won" if winner else "draw")
    logger.info("Chat versus you, game %s: %s", game["game"], {CHAT: "chat wins", YOU: "the streamer wins"}.get(winner, "a draw"))


def _play(settings: dict, game: dict, col: int, side: int, by: str) -> None:
    """A disc goes into a column, and the turn passes on."""
    row = drop(game["board"], col, side)
    boost = {name: int(left) - (side == CHAT and name in game["votes"]) for name, left in game["boost"].items()}      # a gift counts for one vote of its sender
    boost = {name: left for name, left in boost.items() if left > 0}
    game.update(last={"col": col, "row": row, "side": side, "by": by}, moves=game["moves"] + 1, votes={}, boost=boost, extended=False, ends_at=0.0)
    winner, line = four(game["board"])
    if winner or not free(game["board"]):
        _finish(settings, game, winner, line)
        return
    game.update(turn=3 - side, phase="chat" if side == YOU else "you", since=clock())
    if side == CHAT and (settings["opponent"] == "computer" or as_int(settings["move_seconds"], 40, 0)):
        game["ends_at"] = clock() + (THINK_SECONDS if settings["opponent"] == "computer" else as_int(settings["move_seconds"], 40, 0))
    _marks.update(dirty=True)
    _announce("move")


def _next_game(game: dict) -> None:
    first = 3 - game["first"]                             # who begins changes with every game
    game["game"] += 1
    game.update({**_table(first), "boost": game["boost"]})      # a gift nobody has voted with yet counts in this game
    if first == YOU:
        settings = config()
        if settings["opponent"] == "computer" or as_int(settings["move_seconds"], 40, 0):
            game["ends_at"] = clock() + (THINK_SECONDS if settings["opponent"] == "computer" else as_int(settings["move_seconds"], 40, 0))
    _save()
    _announce("game")


def _voter(game: dict, event: dict) -> dict:
    username = event["username"]
    voter = game["voters"].get(username)
    if voter is None:
        voter = game["voters"][username] = {"username": username, "nickname": username, "avatar": ""}
    voter.update(nickname=event.get("nickname") or voter["nickname"], avatar=event.get("avatar_remote") or voter["avatar"])
    return voter


def on_chat(event: dict) -> bool:
    """A vote for a column. Returns True if the message was one, so it is not read aloud or answered. Needs an app context."""
    with _lock:
        settings = config()
        if not settings["enabled"]:
            return False
        word = plain(event.get("message"))
        if len(word) != 1 or word not in "1234567":
            return False
        game, now, col = _load(), clock(), int(word) - 1
        if game["phase"] != "chat" or event["username"] in game["votes"] or col not in free(game["board"]):
            return True                                   # a column all the same, but no vote now: not their turn, voted already, or the column is full
        voter = _voter(game, event)
        game["votes"][voter["username"]] = {"col": col, "weight": GIFT_WEIGHT if voter["username"] in game["boost"] else 1}
        if not game["ends_at"]:
            game["ends_at"] = now + as_int(settings["vote_seconds"], 15, 5)      # the clock starts with the first vote
            if game["meter"] >= 1:                        # likes that came while the streamer was thinking count now
                game.update(meter=0.0, extended=True, ends_at=game["ends_at"] + MORE_SECONDS)
        _marks.update(dirty=True)
        emit("versus_votes", {"votes": _counts(game), "voted": len(game["votes"]), "left": round(max(0.0, game["ends_at"] - now), 1), **_person(voter), "col": col})
        return True


def _fill(game: dict, share: float) -> None:
    """The meter that likes fill: when it is full while chat votes, chat gets more time, once a turn."""
    game["meter"] = min(1.0, game["meter"] + share)
    _marks.update(dirty=True)
    if game["meter"] >= 1 and game["phase"] == "chat" and game["ends_at"] and not game["extended"]:
        game.update(meter=0.0, extended=True, ends_at=game["ends_at"] + MORE_SECONDS)
        _announce("more", seconds=MORE_SECONDS)


def on_like(event: dict) -> None:
    with _lock:
        game = _load()
        if not config()["enabled"] or game["phase"] == "over":
            return
        _recent.append((clock(), event["count"]))
        _fill(game, event["count"] / max(1, game["cost"]))


def on_support(event: dict) -> None:
    with _lock:
        if config()["enabled"] and _load()["phase"] != "over":
            _fill(_load(), SUPPORT[event["type"]])


def on_gift(event: dict) -> None:
    """A gift makes its sender's vote count three times: the vote that is in already, or the next one. Needs an app context."""
    with _lock:
        game = _load()
        if not config()["enabled"]:
            return
        if game["phase"] == "over":
            arcade.keep("versus", game, event, clock())
            _save()
            return
        voter = _voter(game, event)
        game["boost"][voter["username"]] = min(BOOSTS_MOST, int(game["boost"].get(voter["username"], 0)) + 1)
        if voter["username"] in game["votes"]:
            game["votes"][voter["username"]]["weight"] = GIFT_WEIGHT
        _marks.update(dirty=True)
        _announce("gift", **_person(voter), gift=event["gift"], count=event["count"])


def tick(now: float | None = None) -> None:
    """A quarter of a second passes. Needs an app context."""
    with _lock:
        settings, game = config(), _load()
        now = now or clock()
        if not settings["enabled"]:
            return
        game["at"] = now
        if game["phase"] == "over":
            if now >= game["pause_until"]:
                _next_game(game)
            return
        gift = arcade.kept(game, now)                     # one that came when the last game was over
        if gift:
            on_gift(gift)
        if game["phase"] == "chat" and game["ends_at"] and now >= game["ends_at"]:
            counts = _counts(game)
            most = max(counts)
            _play(settings, game, _rng.choice([col for col, count in enumerate(counts) if count == most]), CHAT, "chat")      # a tie is settled by chance
        elif game["phase"] == "you" and game["ends_at"] and now >= game["ends_at"]:
            _play(settings, game, think(game["board"], YOU, as_int(settings["strength"], 2, 1, 3)), YOU, "computer")       # the computer plays, or stands in for a streamer who took too long
        if now - _marks["priced"] >= 4:                   # how many likes fill the meter follows the pace of this chat
            _marks["priced"] = now
            while _recent and now - _recent[0][0] > 60:
                _recent.popleft()
            game["cost"] = max(FIRST_COST, round(sum(count for _at, count in _recent) * METER_MINUTES))
        if _marks["dirty"] and now - _marks["saved"] >= 8:
            _save()


def _go_on() -> None:
    """The game goes on where it was paused (see arcade.go_on). Needs an app context."""
    with _lock:
        if config()["enabled"] and arcade.go_on(_load(), clock(), TIMES):
            _announce("config")


def _watch() -> None:
    while True:
        time.sleep(0.25)
        if arcade.waits():
            continue
        try:
            with app.app_context():
                _go_on()
                tick()
        except Exception:  # noqa: BLE001
            logger.exception("Chat versus you watcher failed")
            time.sleep(2)


def start_background() -> None:
    threading.Thread(target=_watch, name="tiknova-versus", daemon=True).start()


# ── What the streamer can do ─────────────────────────────────────────────────

def move(data: dict) -> str | None:
    """The streamer drops a disc: column 1 to 7."""
    settings, game = config(), _load()
    col = as_int(data.get("column"), 0) - 1
    if not settings["enabled"]:
        return "Switch the game on first."
    if game["phase"] != "you":
        return "It is not your turn." if game["phase"] == "chat" else "This game is over. The next one starts in a moment."
    if col not in free(game["board"]):
        return "That column is full." if 0 <= col < COLS else "Choose a column from 1 to 7."
    _play(settings, game, col, YOU, "streamer")
    return None


def new(_data: dict) -> str | None:
    """Clear the board and start a new game; the one that was running does not count."""
    game = _load()
    game["game"] += 1
    game.update({**_table(3 - game["first"]), "boost": game["boost"], "at": clock()})      # the first move is planned from now, also while the game is switched off
    settings = config()
    if game["turn"] == YOU and (settings["opponent"] == "computer" or as_int(settings["move_seconds"], 40, 0)):
        game["ends_at"] = clock() + (THINK_SECONDS if settings["opponent"] == "computer" else as_int(settings["move_seconds"], 40, 0))
    _save()
    _announce("game")
    return None


def reset(_data: dict) -> str | None:
    """The score back to 0 : 0 and an empty board."""
    global _game
    _game = {**_fresh(), "boost": _load()["boost"], **arcade.owed(_load())}
    _recent.clear()
    _save()
    _announce("reset")
    return None


_ACTIONS = {"move": move, "new": new, "reset": reset}
_LIMITS = {"strength": (1, 3), "vote_seconds": (5, 120), "move_seconds": (0, 600), "reward": (0, 1000000)}


@app.route("/api/versus")
def api_versus():
    return ok(state=public(), config=config())


@app.route("/api/versus/config", methods=["POST"])
def api_versus_config():
    data, current = body(), config()
    changes = {**arcade.switches(data), **arcade.numbers(data, current, _LIMITS)}
    if "opponent" in data:
        if data["opponent"] not in ("streamer", "computer"):
            return fail("Choose who plays against chat.")
        changes["opponent"] = data["opponent"]
    with _lock:
        cfg_update("versus", changes, DEFAULTS)
        stopped = arcade.only("versus", changes)
        _go_on()
        settings, game = config(), _load()
        if game["phase"] == "you" and changes.get("opponent", current["opponent"]) != current["opponent"]:      # the computer takes over at once, or hands the move back
            wait = THINK_SECONDS if settings["opponent"] == "computer" else as_int(settings["move_seconds"], 40, 0)
            game.update(ends_at=clock() + wait if wait else 0.0, at=clock())      # from now, also while the game is switched off
        _announce("config")
        return ok(state=public(), config=config(), stopped=stopped)


@app.route("/api/versus/<action>", methods=["POST"])
def api_versus_action(action):
    if action not in _ACTIONS:
        return fail("Unknown action.", 404)
    with _lock:
        problem = arcade.off(config(), action) or _ACTIONS[action](body())
        if problem:
            return fail(problem)
        return ok(state=public(), config=config())


arcade.register("versus", "Chat versus you", DEFAULTS, lambda: _announce("config"), _go_on)
