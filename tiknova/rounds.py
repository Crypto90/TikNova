"""Rounds of questions: what the quiz games share (Brain Sprint, Nova Quiz, Best Guess).

A game of this kind asks a question, takes answers from chat for a while, then
shows what was right and who scored. After a number of questions the best
three stand on a podium and earn coins, and the next round starts by itself
as long as somebody plays. When nobody answers two questions in a row, the
game waits until a viewer types the start word or the streamer starts a round.

What every such game has: a viewer's first answer counts (chat can read each
other's answers, so changing one's mind is not allowed), points go to being
right in time and never to being first (chat arrives with a delay), likes fill
a meter that helps everybody once it is full, and a gift helps its sender with
one question, two gifts with two. A gift while the game waits starts a round,
like the start word; one that comes on the podium is for the next round. What
a question is, how an answer is read and scored and what the meter does is the
game's own: it fills in the methods marked below.

The server decides everything; a page only shows it. A game lives in memory
and is written to the settings every few seconds, so a restart of the app or
of OBS loses nothing.
"""
import random
import threading
import time
import unicodedata
from collections import deque

from . import arcade, economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, fail, logger, ok
from .state import avatar_for

SETTINGS = {
    **arcade.SWITCHES,
    "questions": 10,                # questions in a round
    "answer_seconds": 20,           # how long chat has for an answer
    "reward": 100,                  # coins for the winner of a round; the second gets half of it, the third a quarter
    "start_word": "quiz",           # what a viewer types to start a round while the game waits
}
LIMITS = {"questions": (1, 50), "answer_seconds": (5, 120), "reward": (0, 10000000)}
READY_SECONDS = 4                   # a round is announced before its first question
SHOW_SECONDS = 7                    # how long the answer stays on the screen
PAUSE_SECONDS = 14                  # the podium
SILENT_MOST = 2                     # after this many questions without any answer the game waits
POINTS = 100                        # a right answer
STREAK_STEP, STREAK_MOST = 10, 50   # every right answer in a row is worth this much more, up to this
FIRST_COST = 30                     # likes that fill the meter before the chat's pace is known
METER_MINUTES = 0.75                # the meter takes about this long of the chat's liking
SUPPORT = {"follow": 0.25, "share": 0.15, "subscribe": 1.0}      # share of the meter
BOOSTS_MOST = 10                    # questions of one viewer that gifts can help with in advance
CHAMPIONS_KEPT = 30
TIMES = ("ends_at", "next_at")      # what a game has planned: it waits while the game is paused
LEFT_OUT_MOST = 1000                # questions the streamer took out of a game
GAMES: dict = {}                    # every game of this kind, by its key


class Rounds:
    """One game of questions in rounds. A game fills in: make, read, right, shown, and if it wants joker and gift."""

    seconds_to_show = SHOW_SECONDS
    boost = "double"                                      # what a gift does for its sender: "double" points for one question, or answering "again"

    def __init__(self, key: str, name: str, defaults: dict, limits: dict | None = None):
        self.key, self.name = key, name
        self.defaults = {**SETTINGS, **defaults}
        self.limits = {**LIMITS, **(limits or {})}
        self.clock = time.time                            # tests put their own clock here
        self.lock = threading.RLock()
        self.rng = random.SystemRandom()
        self.game: dict | None = None
        self.recent: deque = deque()                      # (time, likes) of the last minute: the pace of this chat
        self.fresh: list[dict] = []                       # who answered since the pages were last told
        self.marks = {"dirty": False, "saved": 0.0, "priced": 0.0}
        self.actions = {"start": self.act_start, "skip": self.act_skip, "stop": self.act_stop, "reset": self.act_reset, "drop": self.act_drop, "restore": self.act_restore}
        arcade.register(key, name, self.defaults, lambda: self.announce("config"), self.go_on)
        GAMES[key] = self
        self._routes()

    # ── What a game fills in ────────────────────────────────────────────────
    def make(self, settings: dict, game: dict) -> dict:
        """The next question: {"kind": …, "show": what the page gets at once, "answer": what stays here until the time is up}. With a "mark"
        that says which question it is, the streamer can take it out for good: make() leaves out what is in ``left_out``."""
        raise NotImplementedError

    def read(self, question: dict, word: str):
        """What a chat message means as an answer to this question, or None if it is no answer."""
        raise NotImplementedError

    def right(self, question: dict, value) -> bool:
        return value == question["answer"]

    def score(self, settings: dict, game: dict, question: dict) -> list[dict]:
        """Who gets what for this question: one entry per answer with "username", "value", "right" and "points"."""
        results = []
        for username, answer in game["answers"].items():
            hit = self.right(question, answer["value"])
            points = (POINTS + min(STREAK_MOST, STREAK_STEP * game["players"][username]["streak"])) * (2 if answer.get("double") else 1) if hit else 0
            results.append({"username": username, "value": answer["value"], "right": hit, "points": points, "at": answer["at"]})
        return results

    def shown(self, question: dict, results: list[dict]) -> dict:
        """What the page learns when the time is up, next to who scored: the answer, and how chat answered."""
        return {"answer": question["answer"]}

    def joker(self, settings: dict, game: dict, question: dict) -> dict | None:
        """The meter is full while a question is open: help everybody. Returns what happened, or None if nothing can be done now."""
        return None

    def gift(self, settings: dict, game: dict, player: dict, event: dict) -> str:
        """A gift helps its sender with one question: the one that is open, or the next. Returns what the help is."""
        game["boost"][player["username"]] = min(BOOSTS_MOST, int(game["boost"].get(player["username"], 0)) + 1)
        given = game["answers"].get(player["username"])
        if given and self.boost == "double" and game["phase"] == "ask":
            given["double"] = True                        # the answer is in already: it counts double all the same
        return self.boost

    def tries(self, game: dict, username: str) -> int:
        """How many answers this viewer has for the question that is open."""
        return 2 if self.boost == "again" and username in game["boost"] else 1

    def extra(self, settings: dict, game: dict) -> dict:
        """What a game adds to its public state."""
        return {}

    def settings(self, data: dict, current: dict, changes: dict) -> str | None:
        """A game's own settings: add to ``changes``, or return why they cannot be stored."""
        return None

    # ── The state ───────────────────────────────────────────────────────────
    def blank(self) -> dict:
        return {"round": 1, "phase": "idle", "number": 0, "count": 0, "question": None, "queue": [], "ends_at": 0.0, "next_at": 0.0, "answers": {}, "players": {},
                "boost": {}, "meter": 0.0, "cost": FIRST_COST, "silent": 0, "stopped": False, "last": None, "champions": {}}

    def config(self) -> dict:
        return arcade.config(self.key, self.defaults)

    def load(self) -> dict:
        if self.game is None:
            self.game = cfg_get(self.key + "_game", self.blank())
        return self.game

    def save(self) -> None:
        cfg_set(self.key + "_game", self.load())
        self.marks.update(dirty=False, saved=self.clock())

    def forget(self) -> None:
        """Drop everything kept in memory (tests)."""
        with self.lock:
            self.game = None
            self.recent.clear()
            self.fresh.clear()
            self.marks.update(dirty=False, saved=0.0, priced=0.0)

    @staticmethod
    def person(player: dict) -> dict:
        return {"username": player["username"], "nickname": player["nickname"], "avatar_url": avatar_for(player["username"], player.get("avatar") or None)}

    def ranking(self, game: dict) -> list[dict]:
        return sorted(game["players"].values(), key=lambda player: (-player["points"], -player["right"], player["since"]))

    def public(self) -> dict:
        """The game as its page and the dashboard see it: the answer only once the time is up. Needs an app context."""
        with self.lock:
            settings, game = self.config(), self.load()
            now = arcade.moment(settings, game, self.clock())
            phase, question = game["phase"], game["question"]
            asked = None
            if question and phase in ("ask", "show"):
                asked = {"n": question["n"], "take": question.get("take", 0), "kind": question["kind"], "show": question["show"], "cut": question.get("cut", []), "seconds": question["seconds"],
                         "result": question.get("result") if phase == "show" else None}
            best = sorted(game["champions"].values(), key=lambda entry: entry["wins"], reverse=True)[:5]
            return {
                "enabled": bool(settings["enabled"]), "round": game["round"], "phase": phase, "number": game["number"], "questions": game["count"] or as_int(settings["questions"], 10, 1),
                "question": asked, "left": round(max(0.0, game["ends_at"] - now), 1) if phase == "ask" else 0, "answered": len(game["answers"]),
                "next_in": round(max(0.0, game["next_at"] - now), 1) if phase in ("ready", "show", "podium") else 0,
                "players": [dict(self.person(player), points=player["points"], streak=player["streak"], right=player["right"]) for player in self.ranking(game)[:8]],
                "player_count": len(game["players"]), "meter": round(min(1.0, game["meter"]), 3), "boosted": [username for username in game["boost"]][:50],
                "last": game["last"], "champions": [dict(self.person(entry), wins=entry["wins"]) for entry in best],
                "left_out": len(self.left_out()), "start_word": str(settings["start_word"]), "reward": as_int(settings["reward"], 0, 0),
                "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now, **self.extra(settings, game),
            }

    def flush(self) -> None:
        """Tell the pages who answered since the last time, without what they answered."""
        if not self.fresh:
            return
        game = self.load()
        emit(self.key + "_answers", {"answered": len(game["answers"]), "new": self.fresh[:10], "meter": round(min(1.0, game["meter"]), 3)})
        self.fresh.clear()

    def announce(self, event: str, **extra) -> None:
        self.flush()
        emit(self.key + "_updated", {"state": self.public(), "event": event, **extra})

    # ── A round ─────────────────────────────────────────────────────────────
    def begin(self, now: float, queue: list[dict] | None = None, by: str = "") -> None:
        """A new round: everybody starts at zero."""
        settings, game = self.config(), self.load()
        game.update(phase="ready", number=0, count=len(queue) if queue else as_int(settings["questions"], 10, 1), queue=list(queue or []), question=None,
                    answers={}, players={}, silent=0, stopped=False, dropped=0, next_at=now + READY_SECONDS)
        self.marks.update(dirty=True)
        self.announce("round", by=by)

    def ask(self, now: float) -> None:
        settings, game = self.config(), self.load()
        question = game["queue"].pop(0) if game["queue"] else self.make(settings, game)
        seconds = question.get("seconds") or as_int(settings["answer_seconds"], 20, 5)
        question.update(n=game["number"] + 1, take=game.get("dropped", 0), seconds=seconds, cut=[], joker=False, result=None)
        game.update(phase="ask", number=game["number"] + 1, question=question, answers={}, ends_at=now + seconds)
        self.marks.update(dirty=True)
        self.announce("ask")
        if game["meter"] >= 1:
            self.help(settings, game)                     # a meter that was full already helps at once

    def reveal(self, now: float) -> None:
        """The time is up: who was right, and what they get for it."""
        settings, game = self.config(), self.load()
        question = game["question"]
        results = self.score(settings, game, question)
        question["before"] = {"players": {username: [player["points"], player["streak"], player["right"]] for username, player in game["players"].items()},
                              "used": [username for username in game["boost"] if username in game["answers"]], "silent": game["silent"]}      # what drop() goes back to
        for result in results:
            player = game["players"][result["username"]]
            player["points"] += result["points"]
            player["streak"] = player["streak"] + 1 if result["right"] else 0
            player["right"] += 1 if result["right"] else 0
        for username, player in game["players"].items():
            if username not in game["answers"]:
                player["streak"] = 0                      # whoever sat a question out starts their row again
        best = sorted((result for result in results if result["points"]), key=lambda result: (-result["points"], result["at"]))[:5]
        question["result"] = {**self.shown(question, results), "answered": len(results), "right": sum(1 for result in results if result["right"]),
                              "best": [dict(self.person(game["players"][result["username"]]), points=result["points"], value=result["value"]) for result in best]}
        for username in list(game["boost"]):
            if username in game["answers"]:               # one gift's help is used up with this question
                game["boost"][username] = int(game["boost"][username]) - 1
                if game["boost"][username] <= 0:
                    del game["boost"][username]
        game["silent"] = 0 if results else game["silent"] + 1
        game.update(phase="show", next_at=now + self.seconds_to_show)
        self.marks.update(dirty=True)
        self.announce("show")

    def drop(self, now: float) -> None:
        """The question that is open, or the one that was just answered, does not count: nobody gets points for it, no row of right
        answers ends, and the round goes on with another one."""
        game = self.load()
        question = game["question"]
        self.announce("dropped")
        for username, (points, streak, right) in question.get("before", {}).get("players", {}).items():
            if username in game["players"]:
                game["players"][username].update(points=points, streak=streak, right=right)
        if question.get("before"):
            game["silent"] = question["before"]["silent"]
            for username in question["before"]["used"]:   # the gifts that helped with it help with the next one; those that came since are there already
                game["boost"][username] = int(game["boost"].get(username, 0)) + 1
        if question.get("joker"):
            game["meter"] = 1.0                           # likes that helped with it help with the next one
        game.update(number=game["number"] - 1, dropped=game.get("dropped", 0) + 1)
        if question.get("live"):
            game["count"] -= 1                            # a question the streamer asked on the spot was one more than the round has
        if game["number"] < game["count"]:
            self.ask(now)
        elif any(player["points"] for player in game["players"].values()):
            self.podium(now)
        else:
            self.rest("stopped")

    def podium(self, now: float) -> None:
        """The round is over: the best three earn coins, the winner goes on the list of champions."""
        settings, game = self.config(), self.load()
        ranking, reward, winners = [player for player in self.ranking(game) if player["points"]], as_int(settings["reward"], 0, 0), []
        for place, player in enumerate(ranking[:5]):
            coins = max(1, reward >> place) if place < 3 and reward else 0
            if coins:
                economy.earn(player["username"], coins, self.name, player["nickname"], player["avatar"] or None)
            winners.append(dict(self.person(player), points=player["points"], right=player["right"], coins=coins))
        db.session.commit()
        if ranking:
            first = ranking[0]
            entry = game["champions"].setdefault(first["username"], {"username": first["username"], "wins": 0})
            entry.update(nickname=first["nickname"], avatar=first["avatar"], wins=entry["wins"] + 1)
            if len(game["champions"]) > CHAMPIONS_KEPT:
                keep = sorted(game["champions"].values(), key=lambda one: one["wins"], reverse=True)[:CHAMPIONS_KEPT]
                game["champions"] = {one["username"]: one for one in keep}
        game["last"] = {"round": game["round"], "players": len(game["players"]), "questions": game["number"], "winners": winners}
        game.update(phase="podium", question=None, next_at=now + PAUSE_SECONDS)
        self.save()
        self.announce("podium")
        if ranking:
            logger.info("%s: round %s won by %s", self.name, game["round"], ranking[0]["nickname"])

    def rest(self, event: str = "idle") -> None:
        game = self.load()
        game.update(phase="idle", question=None, queue=[], answers={}, number=0, count=0, stopped=event == "stopped")
        self.save()
        self.announce(event)

    def tick(self, now: float | None = None) -> None:
        """A quarter of a second passes. Needs an app context."""
        with self.lock:
            settings, game = self.config(), self.load()
            now = now or self.clock()
            if not settings["enabled"]:
                return
            game["at"] = now
            gift = arcade.kept(game, now) if game["phase"] != "podium" and not game["stopped"] else None      # one that came on the podium; it does not start a round the streamer has just ended
            if gift:
                self.on_gift(gift)
            phase = game["phase"]
            if phase == "ready" and now >= game["next_at"]:
                self.ask(now)
            elif phase == "ask" and now >= game["ends_at"]:
                self.reveal(now)
            elif phase == "show" and now >= game["next_at"]:
                over = game["number"] >= game["count"] or game["silent"] >= SILENT_MOST
                if over and (game["number"] >= game["count"] and game["silent"] < SILENT_MOST or any(player["points"] for player in game["players"].values())):
                    self.podium(now)                      # who has points gets the podium, also when the chat fell silent
                elif over:
                    self.rest()                           # nobody is playing: the game waits
                else:
                    self.ask(now)
            elif phase == "podium" and now >= game["next_at"]:
                if game["players"] and game["silent"] < SILENT_MOST:
                    game["round"] += 1
                    self.begin(now)                       # the next round, as long as somebody plays
                else:
                    self.rest()
            if now - self.marks["priced"] >= 4:           # how many likes fill the meter follows the pace of this chat
                self.marks["priced"] = now
                while self.recent and now - self.recent[0][0] > 60:
                    self.recent.popleft()
                game["cost"] = max(FIRST_COST, round(sum(count for _at, count in self.recent) * METER_MINUTES))
            self.flush()
            if self.marks["dirty"] and now - self.marks["saved"] >= 8:
                self.save()

    # ── What viewers do ─────────────────────────────────────────────────────
    def player(self, game: dict, event: dict) -> dict:
        username = event["username"]
        player = game["players"].get(username)
        if player is None:
            player = game["players"][username] = {"username": username, "nickname": username, "avatar": "", "points": 0, "streak": 0, "right": 0, "since": self.clock()}
        player.update(nickname=event.get("nickname") or player["nickname"], avatar=event.get("avatar_remote") or player["avatar"])
        return player

    def on_chat(self, event: dict) -> bool:
        """An answer, or the word that starts a round. Returns True if the message was one of them, so it is not read aloud
        or answered. Needs an app context."""
        with self.lock:
            settings = self.config()
            if not settings["enabled"]:
                return False
            game, now = self.load(), self.clock()
            word = (event.get("message") or "").strip().lower().lstrip("!")
            if str(settings["start_word"]) in (word, plain(word)):
                if game["phase"] == "idle":
                    self.begin(now, by=event.get("nickname") or event["username"])
                return True
            question = game["question"]
            if not question or game["phase"] not in ("ask", "show", "hold"):      # "hold": a game waits for the streamer's answer
                return False
            value = self.read(question, word)
            if value is None:
                return False
            if game["phase"] == "ask":
                self.answer(game, event, value, now)
            return True                                   # an answer after the time is up is still no chat message

    def answer(self, game: dict, event: dict, value, now: float) -> None:
        player = self.player(game, event)
        given = game["answers"].get(player["username"])
        if given and given["tries"] >= self.tries(game, player["username"]):
            return                                        # the first answer counts
        game["answers"][player["username"]] = {"value": value, "at": now, "tries": (given["tries"] if given else 0) + 1,
                                               "double": self.boost == "double" and player["username"] in game["boost"], "before": given["value"] if given else None}
        if not given:
            self.fresh.append(self.person(player))
        self.marks.update(dirty=True)

    def help(self, settings: dict, game: dict) -> None:
        question = game["question"]
        if game["phase"] != "ask" or question.get("joker"):
            return                                        # once per question
        done = self.joker(settings, game, question)
        if done is None:
            return
        question["joker"] = True
        game["meter"] = 0.0
        self.marks.update(dirty=True)
        self.announce("joker", **done)

    def fill(self, share: float) -> None:
        settings, game = self.config(), self.load()
        game["meter"] = min(1.0, game["meter"] + share)
        self.marks.update(dirty=True)
        if game["meter"] >= 1:
            self.help(settings, game)

    def on_like(self, event: dict) -> None:
        """Likes fill the meter that helps everybody. Needs an app context."""
        with self.lock:
            game = self.load()
            if not self.config()["enabled"] or game["phase"] == "idle":
                return
            self.recent.append((self.clock(), event["count"]))
            self.fill(event["count"] / max(1, game["cost"]))

    def on_support(self, event: dict) -> None:
        with self.lock:
            if self.config()["enabled"] and self.load()["phase"] != "idle":
                self.fill(SUPPORT[event["type"]])

    def on_gift(self, event: dict) -> None:
        """A gift helps its sender with the question that is open, or with the next one. Needs an app context."""
        with self.lock:
            settings, game = self.config(), self.load()
            if not settings["enabled"]:
                return
            if game["phase"] == "podium":
                arcade.keep(self.key, game, event, self.clock())
                self.save()
                return
            if game["phase"] == "idle":
                self.begin(self.clock(), by=event.get("nickname") or event["username"])
            player = self.player(game, event)
            what = self.gift(settings, game, player, event)
            self.marks.update(dirty=True)
            emit(self.key + "_updated", {"state": self.public(), "event": "gift", "what": what, **self.person(player),
                                         "gift": event["gift"], "count": event["count"], "coins": event["diamonds_total"]})

    # ── What the streamer can do ────────────────────────────────────────────
    def left_out(self) -> list[str]:
        """The marks of the questions the streamer never wants to see again."""
        return cfg_get(self.key + "_left_out", {"marks": []})["marks"]

    def act_drop(self, _data: dict) -> str | None:
        """Not this one: the question is dropped, and if it can come again it is left out from now on."""
        game = self.load()
        if game["phase"] not in ("ask", "show", "hold"):
            return "No question is open."
        mark = game["question"].get("mark")
        if mark:
            cfg_set(self.key + "_left_out", {"marks": [*(one for one in self.left_out() if one != mark), mark][-LEFT_OUT_MOST:]})
        self.drop(self.clock())
        return None

    def act_restore(self, _data: dict) -> str | None:
        """Every question that was taken out may come again."""
        cfg_set(self.key + "_left_out", {"marks": []})
        self.announce("config")
        return None

    def act_start(self, _data: dict) -> str | None:
        game = self.load()
        if game["phase"] != "idle":
            return "A round is running already."
        if not self.config()["enabled"]:
            return "Switch the game on first."
        self.begin(self.clock())
        return None

    def act_skip(self, _data: dict) -> str | None:
        game = self.load()
        if game["phase"] != "ask":
            return "No question is open."
        self.reveal(self.clock())
        return None

    def act_stop(self, _data: dict) -> str | None:
        if self.load()["phase"] == "idle":
            return "No round is running."
        self.rest("stopped")
        return None

    def act_reset(self, _data: dict) -> str | None:
        """A new season: round one and no champions."""
        self.game = {**self.blank(), "stopped": True, "boost": self.load()["boost"], **arcade.owed(self.load())}
        self.recent.clear()
        self.fresh.clear()
        self.save()
        self.announce("reset")
        return None

    # ── The plumbing ────────────────────────────────────────────────────────
    def go_on(self) -> None:
        """The game goes on where it was paused (see arcade.go_on). Needs an app context."""
        with self.lock:
            if self.config()["enabled"] and arcade.go_on(self.load(), self.clock(), TIMES):
                self.announce("config")

    def _watch(self) -> None:
        while True:
            time.sleep(0.25)
            if arcade.waits():
                continue
            try:
                with app.app_context():
                    self.go_on()
                    self.tick()
            except Exception:  # noqa: BLE001
                logger.exception("%s watcher failed", self.name)
                time.sleep(2)

    def start_background(self) -> None:
        threading.Thread(target=self._watch, name="tiknova-" + self.key, daemon=True).start()

    def _routes(self) -> None:
        key = self.key

        def state():
            return ok(state=self.public(), config=self.config())

        def store():
            data, current = body(), self.config()
            changes = {**arcade.switches(data), **arcade.numbers(data, current, self.limits)}
            if "start_word" in data:
                changes["start_word"] = arcade.word(data["start_word"], self.defaults["start_word"])
            problem = self.settings(data, current, changes)
            if problem:
                return fail(problem)
            with self.lock:
                cfg_update(key, changes, self.defaults)
                stopped = arcade.only(key, changes)
                self.go_on()
                self.announce("config")
                return ok(state=self.public(), config=self.config(), stopped=stopped)

        def act(action):
            run = self.actions.get(action)
            if not run:
                return fail("Unknown action.", 404)
            with self.lock:
                problem = arcade.off(self.config(), action) or run(body())
                if problem:
                    return fail(problem)
                return ok(state=self.public(), config=self.config())

        app.add_url_rule(f"/api/{key}", f"api_{key}", state)
        app.add_url_rule(f"/api/{key}/config", f"api_{key}_config", store, methods=["POST"])
        app.add_url_rule(f"/api/{key}/<action>", f"api_{key}_action", act, methods=["POST"])


# ── How people write an answer ───────────────────────────────────────────────
SIGNS = " .,!?()[]*'\"“”„‘’«»…。、\ufe0f\u20e3"     # what stands around an answer: "B)", "42!", "(a)", the frame of a 3 typed as a picture. No colon or semicolon: ":D" is a laugh and not the letter D


def plain(word) -> str:
    """A chat message without the signs around it, and with letters and digits as every keyboard writes them (Japanese ones have wide ones)."""
    return unicodedata.normalize("NFKC", str(word or "")).strip(SIGNS)


def bare(word) -> str:
    """The same without capital letters and accents: many keyboards have no "ã" for São Tomé."""
    return "".join(sign for sign in unicodedata.normalize("NFKD", plain(word).casefold()) if not unicodedata.combining(sign))


def chosen(word, picks: list) -> int | None:
    """Which of the things to choose from a message means: the letter A, B, C or D, or exactly the words of one of them, with or without
    its letter in front ("B) Paris"). A sentence that only mentions one is chat and no answer."""
    word = bare(word)
    if len(word) == 1 and word in "abcd"[:len(picks)]:
        return "abcd".index(word)
    for place, pick in enumerate(picks):
        words = bare(pick)
        if words and word in (words, *("abcd"[place] + between + words for between in (" ", ") ", ". ", "."))):
            return place
    return None


@app.route("/api/rounds/start", methods=["POST"])
def api_rounds_start():
    """Start a round of the quiz game that is switched on: for the dock, which does not know which one that is."""
    for game in GAMES.values():
        if game.config()["enabled"]:
            with game.lock:
                problem = game.act_start({})
            return fail(problem) if problem else ok(game=game.name)
    return fail("No quiz game is switched on.")
