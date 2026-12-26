"""What the games the streamer plays themselves share (Lamplighter, Snowed In).

In these games the viewers do not play: they help the streamer or get in the way, with gifts. Every game has a
list of effects, some that help and some that make trouble, and the streamer chooses which gift sets off which.
The choice is stored as ``gift_<effect>`` in the game's settings; an effect without a gift is switched off, and
a gift can do one thing only. A gift that is not in the list helps by what it is worth, at the prices of the gifts
that are (``by_worth``), unless the streamer switched that off (``others``).
"""
from . import gifts
from .core import cfg_get


def defaults(chosen: dict) -> dict:
    """The settings that hold which gift does what, from a game's starting choice {effect: gift name}."""
    return {"gift_" + key: name for key, name in chosen.items()}


def effect_of(settings: dict, effects: tuple, gift: str) -> str | None:
    """The effect the streamer set for this gift, or None."""
    name = gifts.key(gift)
    return next((key for key in effects if name and gifts.key(settings["gift_" + key]) == name), None)


def chosen(data: dict, current: dict, effects: tuple, names: dict) -> tuple[dict, str | None, dict]:
    """The gifts a request sets. Returns (changes, problem, what the problem is about): a gift that already does
    something else in the game is refused, because nobody could tell which of the two a viewer meant."""
    asked = {key: str(data["gift_" + key] or "").strip()[:60] for key in effects if "gift_" + key in data}
    after = {key: asked.get(key, str(current["gift_" + key] or "").strip()) for key in effects}
    for key, name in asked.items():
        twin = next((other for other in effects if other != key and name and gifts.key(after[other]) == gifts.key(name)), None)
        if twin:
            return {}, f"A gift can do one thing. {name} already does something else in this game: {names[twin]}.", {"effect": key, "twin": twin}
    return {"gift_" + key: name for key, name in asked.items()}, None, {}


def by_worth(settings: dict, helps: tuple, most: dict, coins: int) -> tuple[str | None, int]:
    """What a gift does that is not in the list: the strongest help whose gift costs no more than this one was worth (the whole
    combo), as often as its price goes into it. None if it is worth less than every help. A help whose gift nobody knows the
    price of is passed over: taken for nothing, a single Rose would set it off. Needs an app context."""
    catalog = cfg_get("gift_catalog")
    for key in reversed(helps):
        price = gifts.about(settings["gift_" + key], catalog)["coins"]
        if 0 < price <= coins:
            return key, min(coins // price, most[key])
    return None, 0


def legend(settings: dict, effects: tuple, helps: tuple) -> list[dict]:
    """Which gift does what, as the game shows it on stream: only the effects that have a gift, with the name viewers find in
    TikTok now and the gift's picture if TikNova has seen that gift. Needs an app context."""
    catalog, rows = cfg_get("gift_catalog"), []
    for key in effects:
        gift = gifts.about(settings["gift_" + key], catalog)
        if gift["name"]:
            rows.append({"effect": key, "side": "help" if key in helps else "trouble", "gift": gift["name"], "image": gift["image_url"]})
    return rows


# ── The 3D games ─────────────────────────────────────────────────────────────
#
# A full 3D game cannot be moved by the server ten times a second and drawn by any number of pages, as the other
# games are: the streamer drives in it, and what they see must answer at once. So a 3D game runs in ONE page, the
# window the streamer plays in (and captures for the stream). That page has "the seat". The server does what
# only it can do: it knows the settings and which gift does what, hears the gifts, likes, follows and chat and
# passes them to the seat as effects, keeps the score the seat reports (and the floor itself, so a closed window
# can be opened again where it was), pays the coins when a round is won and tells the dashboard how it stands.
# A second page that is opened while the seat is taken does not play; it says where the game is running.
#
# The same rules are in static/js/played.js, for a game that runs without this server. What changes here changes there too:
# tests/test_played.py plays the same rounds with both.

import re              # noqa: E402 - the colours of a robot
import random          # noqa: E402 - what only the 3D games need is imported with them
import threading       # noqa: E402
import time            # noqa: E402
from collections import deque  # noqa: E402

from . import arcade, economy, games, standstill  # noqa: E402
from .core import app, as_int, body, cfg_set, cfg_update, db, emit, fail, logger, ok  # noqa: E402
from .rounds import plain  # noqa: E402
from .state import avatar_for  # noqa: E402

QUALITIES = ("high", "low")
SIZES = ("small", "medium", "large")


class Played:
    """One 3D game the streamer plays. A game module says what its effects are and makes one of these."""

    PAUSE_SECONDS = 24              # a won round is celebrated before the next one starts
    VOTE_SECONDS = 34               # and so long if the chat votes meanwhile: it sees the stream some seconds late and has to type
    CHOICES, VOTERS_MOST = 3, 20000
    FACES = 5                       # so many of those who voted for a place are shown beside it
    LATE_SECONDS = 20.0             # a number that comes so long after the vote was meant for it: it does not count any more, but it is not read aloud either
    HOLD_SECONDS = 120.0            # how long a vote waits for a lost connection to the chat: the streamer wants to play on
    SEAT_SECONDS = 6.0              # a window that has not reported for this long has been closed
    FIRST_COST, PULSE_MINUTES = 40, 0.75      # likes that charge the pulse, and how long this chat needs for one
    TAP_SECONDS, TAP_LEAST, TAP_SHARE = 5.0, 1.5, 0.8      # tap power: the likes of the last seconds, against what this chat taps in a minute
    TAPPERS_MOST = 3000
    HEAT_MINUTES, HEAT_LEAST, HEAT_SHARE = 5, 120, 0.6      # gift power: a gift counts against what this chat gives in a few minutes, or against this many coins if that is more
    HEAT_COOLS, HEAT_AFTER = 0.009, 0.3             # how much of it is lost in a second (half of that while the viewers tap), and what is left after the peak
    NAMED_MOST, PEOPLE_MOST = 12, 600

    def __init__(self, key: str, name: str, helps: tuple, troubles: tuple, names: dict, gift_names: dict, most: dict, support: dict, decks: tuple = (), peak: str = "", skins: tuple = ()):
        self.key, self.name, self.helps, self.troubles, self.effects = key, name, helps, troubles, helps + troubles
        self.names, self.most, self.support = names, most, support
        self.decks = decks          # the places a round can be played in; "tour" goes through all of them, a new one every round, by chance
        self.skins = skins          # how what the streamer drives can look; with it go two colours of their choice ("": the skin's own)
        self.peak = peak            # the effect that happens when gift power is full; a game without one stays as calm as it is
        self.defaults = {**arcade.SWITCHES, **({"escalate": True} if peak else {}), "size": "medium", "quality": "high", "autopilot": False, "hud": True, "others": True, "coins": 50, "taps": 100, **({"deck": "tour", "vote": True} if decks else {}), **({"skin": skins[0], "paint": "", "light": ""} if skins else {}), **defaults(gift_names)}
        self.known = lambda: self.decks         # all there are: a game that gets new ones without a new version of the app puts its own answer here
        self.playable = lambda: self.decks      # those that are open on this computer: a game that sells some of them puts its own answer here
        self.about = lambda deck: {}            # what the game's page cannot know about a place that is newer than itself
        self.face = lambda deck: {}             # how a place looks when the chat votes: its picture, and its name if the page does not know it
        self.clock = time.time      # tests put their own clock here
        self.rng = random.Random()
        self.lock = threading.RLock()
        self.game: dict | None = None
        self.seat = {"page": "", "at": 0.0}
        self.recent: deque = deque()
        self.paid: deque = deque()  # when gifts came lately, and how many coins they were worth
        self.tapped: dict = {}      # who has tapped since the window was last told: username -> [what is shown of them, likes]
        self.voters: dict = {}      # who has voted for the next place, as the window shows them: username -> name and picture
        self.marks = {"dirty": False, "saved": 0.0, "priced": 0.0, "charged": 0.0, "told": 0.0, "open": False, "event": 0, "power": 0.0, "heat": 0.0, "cooled": 0.0, "shown": 0.0, "voted": False, "late": 0, "late_until": 0.0, "held": 0.0}
        self.watched = standstill.Watch()
        arcade.register(key, name, self.defaults, lambda: self.announce("config"))
        app.add_url_rule(f"/api/{key}", f"api_{key}", self._api_state)
        app.add_url_rule(f"/api/{key}/places", f"api_{key}_places", self._api_places)
        app.add_url_rule(f"/api/{key}/config", f"api_{key}_config", self._api_config, methods=["POST"])
        app.add_url_rule(f"/api/{key}/<action>", f"api_{key}_action", self._api_action, methods=["POST"])

    # ── What is kept ────────────────────────────────────────────────────────
    def config(self) -> dict:
        return arcade.config(self.key, self.defaults)

    def _asked(self) -> str:
        """The place the streamer wants to stay in, or nothing: then it is a tour."""
        chosen_deck = self.config()["deck"] if self.decks else ""
        return chosen_deck if chosen_deck in self.playable() else ""

    def _next(self, game: dict) -> str:
        """The place the streamer has set for the next round, or nothing: then the chat, the tour or the place they stay in decides."""
        return game.get("next", "") if self.decks and game.get("next") in self.playable() else ""

    def _tour(self, game: dict) -> str:
        """Where the tour goes: by chance to a place nobody has played in since it began. When all of them have had their turn, it begins again."""
        if not self.decks:
            return ""
        here, playable = game.get("deck"), self.playable()
        rest = [deck for deck in playable if deck != here and deck not in game.get("toured", [])]
        if not rest:
            game["toured"] = []
            rest = [deck for deck in playable if deck != here] or list(playable)
        return self.rng.choice(rest)

    @staticmethod
    def _begun(game: dict) -> bool:
        """Whether anybody has done anything in this round. One that nobody has touched is simply the place that stands ready."""
        return game["phase"] != "play" or bool(game["elapsed"] or game["snapshot"] or game["people"])

    def _size(self) -> str:
        size = self.config()["size"]
        return size if size in SIZES else "medium"

    def _round(self, number: int, deck: str, voted: bool = False) -> dict:
        """What a new round starts with. "size" is how the streamer had set the game when it began."""
        return {"round": number, "deck": deck, "size": self._size(), "voted": voted, "vote": [], "votes": {}, "live": False, "still": 0.0,
                "seed": self.rng.randrange(1, 2 ** 31), "phase": "play", "ends_at": 0.0, "total": 0, "dirt": 0, "elapsed": 0.0, "people": {}, "named": [], "taps": {}, "snapshot": ""}

    def _fresh(self) -> dict:
        return {**self._round(1, self._asked() or (self.playable()[0] if self.decks else "")), "next": "", "toured": [], "guests": {}, "meter": 0.0, "cost": self.FIRST_COST, "ready": False, "records": {}, "been": [], "won": 0, "last": None}

    @staticmethod
    def _times(game: dict) -> dict:
        """The fastest round in the place that is played, for every size it was cleaned in: {size: seconds}. Each of them is a star."""
        return game.get("records", {}).get(game.get("deck") or "", {})

    def _load(self) -> dict:
        if self.game is None:
            self.game = {**self._fresh(), **cfg_get(self.key + "_game", {})}
        return self.game

    def _save(self) -> None:
        cfg_set(self.key + "_game", self._load())
        self.marks.update(dirty=False, saved=self.clock())

    def forget(self) -> None:
        """Drop everything kept in memory (tests)."""
        with self.lock:
            self.game = None
            self.seat.update(page="", at=0.0)
            self.recent.clear()
            self.tapped.clear()
            self.paid.clear()
            self.marks.update(dirty=False, saved=0.0, priced=0.0, charged=0.0, told=0.0, open=False, event=0, power=0.0, heat=0.0, cooled=0.0, shown=0.0, voted=False, late=0, late_until=0.0, held=0.0)
            self.watched.forget()

    def open(self) -> bool:
        """Is the game running in a window right now?"""
        return bool(self.seat["page"]) and self.clock() - self.seat["at"] <= self.SEAT_SECONDS

    # ── People ──────────────────────────────────────────────────────────────
    def _person(self, game: dict, event: dict) -> dict:
        username = event["username"]
        person = game["people"].get(username)
        if person is None:
            if len(game["people"]) >= self.PEOPLE_MOST:     # a very long round: the one who did least makes room
                least = min(game["people"].values(), key=lambda p: p["cleaned"] + p["dirtied"])
                del game["people"][least["username"]]
            person = game["people"][username] = {"username": username, "nickname": username, "avatar": "", "cleaned": 0, "dirtied": 0}
        person.update(nickname=event.get("nickname") or person["nickname"], avatar=event.get("avatar_remote") or person["avatar"])
        return person

    @staticmethod
    def _card(person: dict) -> dict:
        return {"username": person["username"], "nickname": person["nickname"], "avatar_url": avatar_for(person["username"], person.get("avatar") or None),
                "cleaned": person["cleaned"], "dirtied": person["dirtied"]}

    def forget_viewers(self, usernames: set[str]) -> None:
        """The streamer has ignored or removed these viewers: their vote, their picture and their place among the best helpers go
        from the stream at once, however the names are spelled."""
        gone = {name.lower() for name in usernames}
        with self.lock:
            game = self._load()
            for kept in (game["people"], game.get("votes", {}), self.voters, self.tapped):
                for name in [name for name in kept if name.lower() in gone]:
                    del kept[name]
            last = game.get("last") or {}
            for what in ("winners", "worst"):
                if last.get(what):
                    last[what] = [person for person in last[what] if person["username"].lower() not in gone]
            self.marks["voted"] = True                          # the next step tells the window how the vote stands now
            self._save()
            self.announce("changed")

    def _best(self, game: dict, what: str, most: int = 3) -> list[dict]:
        return [self._card(person) for person in sorted(game["people"].values(), key=lambda p: -p[what])[:most] if person[what] > 0]

    def public(self, full: bool = False) -> dict:
        """The game as the dashboard and its page see it. The floor itself is only sent to the page that plays. Needs an app context."""
        with self.lock:
            settings, game, now = self.config(), self._load(), self.clock()
            deck = game.get("deck") if game.get("deck") in self.known() else next(iter(self.decks), "")      # a round that was saved before there were decks is played in the first one
            state = {
                "enabled": bool(settings["enabled"]), "open": self.open(), "round": game["round"], "seed": game["seed"], "phase": game["phase"],
                "deck": deck, **self.about(deck), "begun": self._begun(game), "next": self._next(game), "stay": self._asked(), "after": "same" if self._asked() else "vote" if self.decks and settings.get("vote") else "tour",
                "left": round(max(0.0, game["ends_at"] - standstill.now_of(game, now)), 1) if game["phase"] == "won" else 0, "held": game["phase"] == "won" and bool(game.get("still")), "total": game["total"], "dirt": game["dirt"], "elapsed": round(game["elapsed"], 1),
                "record": self._times(game).get(game.get("size", self._size()), 0), "stars": [size for size in SIZES if size in self._times(game)], "won": game["won"],
                "voted": bool(game.get("voted")), "vote": [{"deck": choice, "votes": votes, "faces": faces, **self.face(choice)} for choice, votes, faces in zip(self._choices(game) if settings["enabled"] else [], self._counted(game), self._faces(game))], "meter": round(min(1.0, game["meter"]), 3), "ready": bool(game["ready"]),
                "legend": legend(settings, self.effects, self.helps), "top": self._best(game, "cleaned"), "worst": self._best(game, "dirtied", 1),
                "helpers": sum(1 for person in game["people"].values() if person["cleaned"]), "last": game["last"], "named": len(game["named"]),
                "size": self._size(), "quality": settings["quality"] if settings["quality"] in QUALITIES else "high",
                "autopilot": bool(settings["autopilot"]), "hud": bool(settings["hud"]), "escalate": bool(settings.get("escalate")), "heat": round(self.marks["heat"], 2), "coins": as_int(settings["coins"], 50, 0), "taps": as_int(settings["taps"], 100, 0), "currency": economy.config_dict()["currency_name"], "sound": arcade.sound(settings), "server_time": now,
                **({"skin": settings["skin"] if settings["skin"] in self.skins else self.skins[0], "paint": str(settings["paint"] or ""), "light": str(settings["light"] or "")} if self.skins else {}),
            }
            if full:
                state["snapshot"] = game["snapshot"]
            return state

    def records(self) -> dict:
        """The fastest rounds of every place: {place: {size: seconds}}."""
        return self._load().get("records", {})

    def announce(self, event: str, **extra) -> None:
        if event in ("won", "round"):
            extra["records"] = self.records()
        if event == "config":                               # another window of the dashboard shows the same settings and the same gifts
            extra["config"] = self.config()
        emit(self.key + "_updated", {"state": self.public(), "event": event, **extra})

    def send(self, effect: str, who: dict | None = None, times: int = 1, **extra) -> bool:
        """Pass one effect to the window the game runs in. Returns False if no window has the game open."""
        if not self.open():
            return False
        self.marks["event"] += 1
        emit(self.key + "_event", {"id": self.marks["event"], "effect": effect, "times": max(1, min(as_int(times, 1), self.most.get(effect, 1))), "who": self._card(who) if who else None, **extra})
        return True

    # ── What the stream does ────────────────────────────────────────────────
    def _playing(self, settings: dict, game: dict) -> bool:
        return bool(settings["enabled"]) and game["phase"] == "play" and self.open()

    def on_gift(self, event: dict) -> None:
        """The gift does what the streamer set for it; while a round that was won is celebrated it waits for the next one. Needs an app context."""
        with self.lock:
            settings, game = self.config(), self._load()
            if not settings["enabled"] or not self.open():
                return
            effect, times = effect_of(settings, self.effects, event.get("gift")), event["count"]
            if "effect" in event:                           # it waited: it does what it did when it was sent, whatever the streamer has set since
                effect, times = event["effect"], event["times"]
            elif effect is None:
                if not settings["others"]:
                    return
                effect, times = by_worth(settings, self.helps, self.most, event["diamonds_total"])
            if game["phase"] != "play":
                arcade.keep(self.key, game, event, self.clock(), effect=effect, times=times)
                self._save()                                # somebody paid for it
                return
            if effect:
                self.send(effect, self._person(game, event), times)
            else:                                           # worth less than the cheapest help: nobody who pays gets less than somebody who follows
                self.send(self.support["follow"], self._person(game, event), 1, support="gift")
            self.marks.update(dirty=True)
            if self.peak and settings["escalate"]:
                self._warm(game, event)

    def _warm(self, game: dict, event: dict) -> None:
        """Every gift, helping or not, drives gift power up: by what it is worth against what this chat usually gives, so it
        takes about the same excitement in a small stream and in a big one. When it is full, the big moment comes."""
        now, coins = self.clock(), max(1, event["diamonds_total"])
        while self.paid and now - self.paid[0][0] > self.HEAT_MINUTES * 60:
            self.paid.popleft()
        goal = max(self.HEAT_LEAST, self.HEAT_SHARE * sum(worth for _at, worth in self.paid))
        self.paid.append((now, coins))
        self.marks["heat"] = min(1.0, self.marks["heat"] + min(0.6, max(0.02 * self.HEAT_LEAST / goal, coins / goal)))      # one gift alone never fills it: it takes at least two
        if self.marks["heat"] >= 1.0:
            self.send(self.peak, self._person(game, event))
            self.marks["heat"] = self.HEAT_AFTER

    def on_support(self, event: dict) -> None:
        """A follow, a share or a subscription sets off what the game says it does, a little shorter than a gift would."""
        with self.lock:
            settings, game = self.config(), self._load()
            if self._playing(settings, game) and event["type"] in self.support:
                self.send(self.support[event["type"]], self._person(game, event), 1, support=event["type"])
                self.marks.update(dirty=True)

    def on_like(self, event: dict) -> None:
        """Likes charge the pulse the streamer fires. Tapping also powers the game while it goes on (tap power), the window
        shows who taps, and every so many likes of one viewer (the "taps" setting) send that viewer's own helper."""
        with self.lock:
            settings, game = self.config(), self._load()
            if not self._playing(settings, game):
                return
            self.recent.append((self.clock(), event["count"]))
            name, taps = event.get("username"), game.setdefault("taps", {})
            if name:
                shown = self.tapped.setdefault(name, [{"username": name, "nickname": event.get("nickname") or name, "avatar_url": avatar_for(name, event.get("avatar_remote") or None)}, 0])
                shown[1] += event["count"]
                before = taps.get(name, 0)
                if name in taps or len(taps) < self.TAPPERS_MOST:
                    taps[name] = before + event["count"]
                every = as_int(settings["taps"], 100, 0)
                if every and "tap" in self.support and (before + event["count"]) // every > before // every:
                    self.send(self.support["tap"], self._person(game, event), 1, support="tap")
            if not game["ready"]:
                game["meter"] = min(1.0, game["meter"] + event["count"] / max(1, game["cost"]))
                if game["meter"] >= 1:
                    game["ready"] = True
                self.marks.update(dirty=True, charged=0.0)      # the next step tells the window

    def on_chat(self, event: dict) -> bool:
        """The first message of a viewer in a round puts their name into the game. While a round that was won is celebrated, a
        number is a vote for the next place; only that is a word of the game, so it is neither read aloud nor answered."""
        with self.lock:
            settings, game = self.config(), self._load()
            if game["phase"] == "won":
                return bool(settings["enabled"]) and self.open() and self._vote(game, event)
            if self._playing(settings, game) and event["username"] not in game["named"]:
                if self.send("name", self._person(game, event)):
                    game["named"] = (game["named"] + [event["username"]])[-3000:]
                    self.marks.update(dirty=True)
            return self.clock() < self.marks["late_until"] and 0 <= self._number(event) < self.marks["late"]      # viewers see the stream some seconds late, and the card with it

    # ── The chat votes for the next place ───────────────────────────────────
    def _ballot(self, game: dict) -> list[str]:
        """The places the chat can choose from when a round is won: up to three, drawn from the six nobody has played in for longest.
        None if the streamer has set the next place or stays in one, has switched the vote or the whole game off for viewers or has
        only one place, and none while a Chat Poll runs: the same numbers are its answers."""
        playable, settings = self.playable() if self.decks else (), self.config()
        if len(playable) < 2 or self._next(game) or self._asked() or not (settings["enabled"] and settings.get("vote")) or games.polling():
            return []
        been = {deck: at for at, deck in enumerate([*game.get("been", []), game["deck"]])}
        others = [deck for deck in playable if deck != game["deck"]] if len(playable) > 2 else list(playable)
        self.rng.shuffle(others)
        rested = sorted(others, key=lambda deck: been.get(deck, -1))[:2 * self.CHOICES]
        return self.rng.sample(rested, min(self.CHOICES, len(rested)))

    @staticmethod
    def _counted(game: dict) -> list[int]:
        votes = list(game.get("votes", {}).values())
        return [votes.count(n) for n in range(len(game.get("vote", [])))]

    def _faces(self, game: dict) -> list[list[dict]]:
        """Who voted last for each of the choices, the newest one first: so many as the window has room for."""
        faces: list[list[dict]] = [[] for _ in game.get("vote", [])]
        for name, n in reversed(game.get("votes", {}).items()):
            if n < len(faces) and len(faces[n]) < self.FACES:
                faces[n].append(self.voters.get(name) or {"username": name, "nickname": name, "avatar_url": avatar_for(name, None)})      # TikNova was started again since
            elif all(len(those) >= self.FACES for those in faces):
                break
        return faces

    def _choices(self, game: dict) -> list[str]:
        """What the chat can still choose from: nothing any more as soon as the streamer chooses a place or switches the vote off."""
        return [] if self._next(game) or self._asked() or not self.config().get("vote") else game.get("vote", [])

    @staticmethod
    def _number(event: dict) -> int:
        """Which of the choices a message means, counted from 0: "2", "#2", "2!" or a 2 typed as a picture. -1: it is no number."""
        said = plain(event.get("message")).lstrip("# ")
        return int(said) - 1 if len(said) == 1 and said.isdecimal() else -1

    def _vote(self, game: dict, event: dict) -> bool:
        """One vote for each viewer; the last one counts. If a Chat Poll was started meanwhile, the number is an answer to that."""
        n, votes = self._number(event), game.get("votes", {})
        if not 0 <= n < len(self._choices(game)) or games.polling():
            return False
        name = event["username"]
        if (name in votes or len(votes) < self.VOTERS_MOST) and votes.get(name) != n:
            votes.pop(name, None)                           # whoever has changed their mind is the last one now
            votes[name] = n
            self.voters[name] = {"username": name, "nickname": event.get("nickname") or name, "avatar_url": avatar_for(name, event.get("avatar_remote") or None)}
            self.marks.update(dirty=True, voted=True)       # the next step tells the window
        return True

    def _elected(self, game: dict) -> str:
        """The place most viewers want; of two with as many votes the one that stands first. Nothing if nobody has voted, or
        if the streamer has chosen a place meanwhile."""
        counts, choices = self._counted(game), self._choices(game)
        deck = choices[counts.index(max(counts))] if choices and any(counts) else ""
        return deck if deck in self.playable() else ""

    def _wait(self, game: dict, now: float) -> None:
        """The time to vote stands still while no viewer can answer: TikTok is not connected, TikNova was closed, the computer slept."""
        voting = game["phase"] == "won" and bool(game.get("vote"))
        self.watched.look(now, voting and (bool(game.get("still")) or now < game["ends_at"]))
        if not voting or not (game.get("still") or now - self.watched.gap < game["ends_at"]):
            return
        moved = self.watched.move(game)
        self.marks["held"] = (self.marks["held"] or now) if game.get("still") else 0.0
        if self.marks["held"] and (now - self.marks["held"] >= self.HOLD_SECONDS or not self._choices(game)):      # the stream is over, it seems, or there is nothing left to vote for: on with the game
            moved = now - game["still"]
            game.update(live=False, still=0.0)
            self.marks["held"] = 0.0
        if moved is not None:
            game["ends_at"] += moved
            self._save()
            self.announce("clock")

    def tick(self, now: float | None = None) -> None:
        """A quarter of a second passes. Needs an app context."""
        with self.lock:
            settings, game = self.config(), self._load()
            now = now or self.clock()
            self._wait(game, now)
            if not settings["enabled"]:
                return
            is_open = self.open()
            if is_open != self.marks["open"]:               # the window was opened or closed: the dashboard shows it
                self.marks["open"] = is_open
                self.announce("open" if is_open else "closed")
            if is_open and self.marks["charged"] == 0.0:
                self.marks["charged"] = now
                emit(self.key + "_event", {"id": 0, "effect": "charge", "meter": round(min(1.0, game["meter"]), 3), "ready": bool(game["ready"])})
            if self.marks["voted"]:
                self.marks["voted"] = False
                if game.get("vote"):                        # not if the next round has begun since: the card still shows how it ended
                    emit(self.key + "_event", {"id": 0, "effect": "vote", "votes": self._counted(game), "faces": self._faces(game)})
            if is_open and game["phase"] == "play":
                waiting = arcade.kept(game, now)            # it came while the last round was celebrated
                if waiting:
                    self.on_gift(waiting)
            if is_open and game["phase"] == "play":         # tap power: how hard the viewers are tapping right now, and who
                lately = sum(count for at, count in self.recent if now - at <= self.TAP_SECONDS) / self.TAP_SECONDS
                minute = sum(count for at, count in self.recent if now - at <= 60) / 60
                power = round(min(1.0, lately / max(self.TAP_LEAST, self.TAP_SHARE * minute)), 2) if lately else 0.0
                if self.tapped or abs(power - self.marks["power"]) >= 0.02:
                    most = sorted(self.tapped.values(), key=lambda shown: -shown[1])[:5]
                    emit(self.key + "_event", {"id": 0, "effect": "tap", "power": power,
                                               "taps": [{"who": shown[0], "count": shown[1], "total": game.get("taps", {}).get(shown[0]["username"], shown[1])} for shown in most]})
                    self.marks["power"] = power
                    self.tapped.clear()
            if self.peak:                                   # gift power cools down by itself, and the window hears how high it is
                cool = self.HEAT_COOLS * (0.5 if self.marks["power"] > 0.3 else 1.0) * min(5.0, max(0.0, now - (self.marks["cooled"] or now)))
                self.marks.update(cooled=now, heat=max(0.0, self.marks["heat"] - cool) if settings["escalate"] else 0.0)
                if is_open and (abs(self.marks["heat"] - self.marks["shown"]) >= 0.02 or (not self.marks["heat"] and self.marks["shown"])):
                    self.marks["shown"] = self.marks["heat"]
                    emit(self.key + "_event", {"id": 0, "effect": "heat", "heat": round(self.marks["heat"], 3)})
            if now - self.marks["priced"] >= 4:             # how many likes charge the pulse follows the pace of this chat
                self.marks["priced"] = now
                while self.recent and now - self.recent[0][0] > 60:
                    self.recent.popleft()
                game["cost"] = max(self.FIRST_COST, round(sum(count for _at, count in self.recent) * self.PULSE_MINUTES))
            if self.marks["dirty"] and now - self.marks["saved"] >= 10:
                self._save()

    def _watch(self) -> None:
        while True:
            time.sleep(0.25)
            try:
                with app.app_context():
                    self.tick()
            except Exception:  # noqa: BLE001
                logger.exception("%s watcher failed", self.name)
                time.sleep(2)

    def start_background(self) -> None:
        threading.Thread(target=self._watch, name="tiknova-" + self.key, daemon=True).start()

    # ── What the window that plays says ─────────────────────────────────────
    def _seated(self, data: dict) -> str | None:
        return None if data.get("page") and data["page"] == self.seat["page"] else "This window does not play the game."

    def _credit(self, game: dict, credits) -> None:
        """What every viewer's helpers have cleaned and what their trouble has cost, as the window counted it. A window
        counts from nothing when it is loaded again, so the count of every window is kept apart and all of them are added up."""
        if not isinstance(credits, dict):
            return
        for username, numbers in list(credits.items())[:self.PEOPLE_MOST]:
            if not isinstance(numbers, (list, tuple)) or len(numbers) != 2:
                continue
            guest = game.get("guests", {}).get(str(username))      # a gift of the round before can still be at work in this one
            person = game["people"].get(str(username)) or (self._person(game, guest) if guest and any(as_int(number, 0, 0) for number in numbers) else None)
            if person:
                counts = person.setdefault("windows", {"": [person["cleaned"], person["dirtied"]]})
                counts[self.seat["page"]] = [as_int(numbers[0], 0, 0), as_int(numbers[1], 0, 0)]
                person.update(cleaned=sum(count[0] for count in counts.values()), dirtied=sum(count[1] for count in counts.values()))

    def take_seat(self, data: dict) -> str | dict | None:
        """A page asks to play. The first one gets the seat; it keeps it while it reports."""
        page = str(data.get("page") or "")[:40]
        if not page:
            return "A page has to say who it is."
        if self.open() and self.seat["page"] != page:
            return {"granted": False}
        self.seat.update(page=page, at=self.clock())
        self.marks["charged"] = 0.0
        game = self._load()
        closed = bool(game.get("deck")) and game["deck"] not in self.playable()      # it was open when the round began
        stay = self._asked()
        if closed or stay and stay != game["deck"] and not self._begun(game):      # nobody has played here yet: the place the streamer wants to stay in counts at once
            game.update(self._round(game["round"], stay or self._next(game) or self._tour(game)))
            if game["deck"] == game["next"]:
                game["next"] = ""
            self._save()
            self.announce("round")                          # a window that still shows the place from before builds this one
        elif game["phase"] == "play" and not game["snapshot"]:
            game["size"] = self._size()                     # without a picture of the dirt the window begins from the start, whoever has written or given something meanwhile
        elif game["phase"] == "play" and game.get("size", self._size()) != self._size():
            game["size"] = ""                               # one half of it is small, the other one large: such a round is no record
        return {"granted": True}

    def leave(self, data: dict) -> str | None:
        """The window is closed (or loaded again): its seat is free at once."""
        if data.get("page") and data["page"] == self.seat["page"]:
            self.seat.update(page="", at=0.0)
        return None

    def report(self, data: dict) -> str | None:
        """Every two seconds the window says how much is left, how long it has taken and who did what."""
        problem = self._seated(data)
        if problem:
            return problem
        game = self._load()
        self.seat["at"] = self.clock()
        if game["phase"] == "play" and "dirt" in data and data.get("seed", game["seed"]) == game["seed"]:      # a window that only says "I am here" (the game is paused) changes nothing, and neither does one that has not heard of the new round yet
            game.update(total=as_int(data.get("total"), game["total"], 0), dirt=as_int(data.get("dirt"), game["dirt"], 0), elapsed=max(0.0, float(data.get("elapsed") or 0)))
            self._credit(game, data.get("credits"))
            snapshot = data.get("snapshot")
            if isinstance(snapshot, str) and len(snapshot) <= 600_000:
                game["snapshot"] = snapshot
            self.marks.update(dirty=True)
        if self.clock() - self.marks["told"] >= 2:
            self.marks["told"] = self.clock()
            self.announce("beat")
        return None

    def won(self, data: dict) -> str | None:
        """The window says that everything is clean: the best helpers earn coins. Every place has a record
        for each size, and a chat that votes says where it goes next."""
        problem = self._seated(data)
        if problem:
            return problem
        settings, game = self.config(), self._load()
        if game["phase"] != "play" or data.get("seed", game["seed"]) != game["seed"]:
            return "This round is over already."
        self._credit(game, data.get("credits"))
        best, first = self._best(game, "cleaned"), as_int(settings["coins"], 50, 0)
        for person, coins in zip(best, [first, first // 2, first // 4]):
            person["coins"] = coins
            if coins:
                economy.earn(person["username"], coins, self.name, person["nickname"], game["people"][person["username"]]["avatar"] or None)
        db.session.commit()
        seconds = max(1, round(float(data.get("seconds") or game["elapsed"] or 1)))
        size, before = game.get("size", self._size()), self._times(game).get(game.get("size", self._size()), 0)
        record = bool(size) and (not before or seconds < before)
        if record:
            game.setdefault("records", {}).setdefault(game["deck"], {})[size] = seconds
        game["won"] += 1
        game["last"] = {"round": game["round"], "seconds": seconds, "record": record, "before": before, "winners": best, "worst": self._best(game, "dirtied", 1), "helpers": sum(1 for person in game["people"].values() if person["cleaned"]), "total": game["total"]}
        vote = self._ballot(game)
        self.voters.clear()
        game.update(phase="won", dirt=0, ends_at=self.clock() + (self.VOTE_SECONDS if vote else self.PAUSE_SECONDS), snapshot="", vote=vote, votes={}, **(standstill.fresh() if vote else {}))
        self._save()
        self.announce("won")
        logger.info("%s round %s won in %s seconds%s", self.name, game["round"], seconds, ", a record" if record else "")
        return None

    def _begin(self, game: dict, place: str = "") -> None:
        """The next round: in this place, or else where the streamer has set it, where the chat wants to go, where the streamer
        stays, or on with the tour."""
        last, wanted, elected = game.get("deck") or "", self._next(game), "" if place else self._elected(game)
        self.marks.update(late=len(game.get("vote", [])), late_until=self.clock() + self.LATE_SECONDS, held=0.0)
        number = game["round"]
        if self._begun(game) or not place:                  # a place that stood ready and was swapped for another one has not been played in
            number += 1
            game.update(been=[*game.get("been", []), last][-200:], toured=[deck for deck in game.get("toured", []) if deck != last] + [last])
        deck = place or wanted or elected or self._asked() or self._tour(game)
        game["guests"] = {name: {"username": name, "nickname": person["nickname"], "avatar_remote": person["avatar"]} for name, person in game["people"].items()} or game.get("guests", {})
        if self._asked() not in ("", deck):                 # who stays in one place stays in the new one from now on
            cfg_update(self.key, {"deck": deck}, self.defaults)
        game.update(self._round(number, deck, bool(elected)), next="" if deck == wanted else wanted)
        self._save()
        self.announce("round")

    def begin(self, data: dict) -> str | None:
        """The window starts the next round when the celebration is over."""
        problem = self._seated(data)
        if problem:
            return problem
        game = self._load()
        if game["phase"] != "won" or game.get("still"):
            return "The round is still running."
        self._begin(game)
        return None

    # ── What the streamer can do ────────────────────────────────────────────
    def _ready(self) -> str | None:
        if not self.config()["enabled"]:
            return "The game is switched off."
        if not self.open():
            return "The game is not open. Open it with one of the Play buttons."
        return None if self._load()["phase"] == "play" else "The round is won. The next one starts in a moment."

    def pulse(self, _data: dict) -> str | None:
        """Fire the pulse the likes have charged."""
        problem = self._ready()
        if problem:
            return problem
        game = self._load()
        if not game["ready"]:
            return "The pulse is not charged yet. Likes charge it."
        game.update(ready=False, meter=0.0)
        self.marks.update(dirty=True, charged=0.0)
        self.send("pulse")
        return None

    def try_(self, data: dict) -> str | None:
        """The streamer tries one of the effects without a gift: as themselves, or in the name of a made-up viewer."""
        problem = self._ready()
        if problem:
            return problem
        effect, game = str(data.get("effect") or ""), self._load()
        if effect not in (*self.effects, self.peak) or not effect:
            return "There is no such effect."
        username = str(data.get("username") or "").strip()[:60]
        self.send(effect, self._person(game, {"username": username, "nickname": str(data.get("nickname") or username)[:80]}) if username else None)
        return None

    def new(self, _data: dict) -> str | None:
        """On to the next round at once; the one that was running does not count."""
        self._begin(self._load())
        return None

    def play(self, data: dict) -> str | None:
        """The streamer wants to play in this place now. A round that is running, here or elsewhere, does not count."""
        game, deck = self._load(), str(data.get("deck") or "")
        if deck not in self.playable():
            return "This level is not open on this computer."
        if deck != game["deck"] or self._begun(game):
            self._begin(game, deck)
        elif self._asked() not in ("", deck):               # it stands ready, but the streamer had wanted to stay in another place
            cfg_update(self.key, {"deck": deck}, self.defaults)
            self.announce("config")
        return None

    def then(self, data: dict) -> str | None:
        """What comes after the round that runs: this place, or a random one every round ("tour"), or nothing in particular any more."""
        deck = str(data.get("deck") or "")
        if deck not in ("", "tour", *self.playable()):
            return "This level is not open on this computer."
        if deck == "tour":
            cfg_update(self.key, {"deck": "tour"}, self.defaults)
        self._load()["next"] = "" if deck == "tour" else deck
        self._save()
        self.announce("config")
        return None

    def reset(self, _data: dict) -> str | None:
        """A new season: round one, no records and no stars."""
        self.game = {**self._fresh(), **arcade.owed(self._load())}
        self.recent.clear()
        self.paid.clear()
        self.marks["heat"] = 0.0
        self._save()
        self.announce("round")
        return None

    # ── Routes ──────────────────────────────────────────────────────────────
    def _api_state(self):
        return ok(state=self.public(), config=self.config(), records=self.records())

    def _api_places(self):
        """What can be played on this computer, for the list in the game's own window."""
        return ok(places=[{"deck": deck, **self.face(deck)} for deck in self.playable()], records=self.records())

    def _api_config(self):
        data = body()
        with self.lock:                                     # from the look at the settings on: two windows may give the same gift to two effects at the same moment
            return self._configure(data, self.config())

    def _configure(self, data: dict, current: dict):
        changes = {**arcade.switches(data), **arcade.numbers(data, current, {"coins": (0, 100000), "taps": (0, 100000)})}
        changes.update({key: bool(data[key]) for key in ("autopilot", "hud", "others", *(("escalate",) if self.peak else ())) if key in data})
        if data.get("size") in SIZES:
            changes["size"] = data["size"]
        if data.get("quality") in QUALITIES:
            changes["quality"] = data["quality"]
        if self.decks and data.get("deck") in ("tour", *self.playable()):      # where the rounds after this one are played: always there, or a new place every round
            changes["deck"] = data["deck"]
        if self.decks and "vote" in data:
            changes["vote"] = bool(data["vote"])
        if self.skins:                                                    # at once
            if data.get("skin") in self.skins:
                changes["skin"] = data["skin"]
            changes.update({key: data[key].lower() for key in ("paint", "light") if isinstance(data.get(key), str) and re.fullmatch(r"(#[0-9a-fA-F]{6})?", data[key])})
        gifts_chosen, problem, about = chosen(data, current, self.effects, self.names)
        if problem:
            return fail(problem, **about)
        changes.update(gifts_chosen)
        cfg_update(self.key, changes, self.defaults)
        stopped = arcade.only(self.key, changes)
        self.announce("config")
        return ok(state=self.public(), config=self.config(), stopped=stopped)

    def _api_action(self, action):
        actions = {"seat": self.take_seat, "leave": self.leave, "report": self.report, "won": self.won, "begin": self.begin, "pulse": self.pulse, "try": self.try_, "new": self.new, "play": self.play, "then": self.then, "reset": self.reset}
        if action not in actions:
            return fail("Unknown action.", 404)
        with self.lock:
            answer = actions[action](body())
            if isinstance(answer, str):
                return fail(answer)
            if action == "report":
                return ok(phase=self._load()["phase"])
            if action == "leave":
                return ok()
            if action == "seat":
                return ok(granted=answer["granted"], state=self.public(full=answer["granted"]), config=self.config())
            return ok(state=self.public(full=action in ("begin", "new", "reset")), config=self.config())
