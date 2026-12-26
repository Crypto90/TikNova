"""The rules of the 3D games are there twice: in tiknova/hosted.py, which TikNova plays by, and in static/js/played.js, which needs no server and
so also runs on a phone. This plays long rounds with the first, by chance and with everything that can happen, writes down what goes in and
what comes out, and lets tests/played_check.mjs do the same with the second: they have to agree in everything."""
import copy
import json
import random
import re
import shutil
import subprocess
import unicodedata
from pathlib import Path

import pytest

from tiknova import arcade, gifts, giftsets, hosted, home, rounds, shine, standstill
from tiknova.core import app, cfg_get, cfg_set

GAMES = {"home": home, "shine": shine}
DECKS = {"home": home.DECKS[:7], "shine": shine.DECKS}
CARDS = {"attic": {"card": {"name": "Attic", "round": "Attic {0}"}}}      # a place that is newer than the app: it says itself what it is
SEEN = {"rose": {"name": "Rose", "coins": 1, "image_url": "/rose.webp"}, "lion": {"name": "Lion", "coins": 29999, "image_url": "/lion.webp"}, "corgi": {"name": "Corgi", "coins": 299, "image_url": ""}}      # gifts.KNOWN has the others
CATALOGS = (SEEN, SEEN, {}, {**SEEN, "galaxy": {"name": "Galaxy", "coins": 90, "image_url": "/galaxy.webp"}, "hand heart": {"name": "Hand Heart", "coins": 0, "image_url": "/heart.webp"}}, {"rose": {"name": "Rose!", "coins": 40, "image_url": ""}, "doughnut": {"name": "Donut", "coins": 7, "image_url": ""}})
PEOPLE = ("mia", "max", "luna", "jonas", "yuki", "123", "7", "constructor", "pete", "sunny", "amira", "ben")      # a name that is a number, and one that every object in JavaScript has
NUMBERS = ("1", "2", "3", "#2", "3!", " 1 ", "(2)", "\uff13", "3\ufe0f\u20e3", "\u0662", "4", "0", "22", "1 2", "", None, "hello", ":D", "# 1", "\u00b2")


class Dice(random.Random):
    """Chance that is written down, and used the way the page uses its own: one number from 0 to 1 for every decision."""

    def __init__(self, seed):
        super().__init__(seed)
        self.thrown = []

    def throw(self, most):
        self.thrown.append(super().random())
        return int(self.thrown[-1] * most)

    def choice(self, seq):
        return seq[self.throw(len(seq))]

    def randrange(self, start, stop=None, step=1):
        return start + self.throw(stop - start)

    def shuffle(self, x):
        for n in range(len(x) - 1, 0, -1):
            other = self.throw(n + 1)
            x[n], x[other] = x[other], x[n]

    def sample(self, population, k, *, counts=None):
        mixed = list(population)
        self.shuffle(mixed)
        return mixed[:k]


class Recorder:
    """Plays one game by the server's rules and writes everything down."""

    def __init__(self, client, monkeypatch, key, seed, saved=None):
        self.key, self.game, self.client, self.fate = key, GAMES[key].game, client, random.Random(seed)
        self.dice, self.now, self.steps, self.said, self.earned, self.writes = Dice(seed), 1_800_000_000.0, [], [], [], 0
        self.knobs = {"playable": [*DECKS[key], "attic"], "polling": False, "connected": False, "gifts": SEEN}
        game, store = self.game, hosted.cfg_set
        monkeypatch.setattr(game, "rng", self.dice)
        monkeypatch.setattr(game, "clock", lambda: self.now)
        monkeypatch.setattr(game, "decks", DECKS[key])
        monkeypatch.setattr(game, "known", lambda: (*DECKS[key], "attic"))
        monkeypatch.setattr(game, "playable", lambda: tuple(self.knobs["playable"]))
        monkeypatch.setattr(game, "about", lambda deck: CARDS.get(deck, {}))
        monkeypatch.setattr(game, "face", lambda deck: {"picture": f"/{deck}.webp"})
        monkeypatch.setattr(hosted.games, "polling", lambda: self.knobs["polling"])
        monkeypatch.setattr(hosted.economy, "earn", lambda username, amount, _reason, nickname=None, avatar_url=None, **_more: self.earned.append([username, amount, nickname, avatar_url]))
        for module in (hosted, arcade):
            monkeypatch.setattr(module, "emit", self.heard)
        monkeypatch.setattr(hosted, "cfg_set", lambda name, value: (store(name, value), setattr(self, "writes", self.writes + 1))[0])
        with app.app_context():
            game.config()                                  # what an older version stored is taken apart first: that is TikNova's own affair
            cfg_set("gift_catalog", SEEN)
            if saved:
                cfg_set(key + "_game", saved)
        game.forget()
        standstill.forget()
        self.first = self.kept()

    def heard(self, event, payload=None, to=None):
        if event != "arcade_changed":                      # the other games of TikNova are switched off
            self.said.append([event, json.loads(json.dumps(payload))])

    def kept(self):
        with app.app_context():
            settings = cfg_get(self.key)
            settings.pop("music_scale", None)
            found = {self.key: settings, self.key + "_game": cfg_get(self.key + "_game"), "last_look": cfg_get("last_look")}
        return {name: value for name, value in found.items() if value}

    def post(self, action, data):
        """As a browser sends it: names in the order they were counted in, and not sorted as Flask's test client would."""
        return self.client.post(f"/api/{self.key}/{action}", data=json.dumps(data), content_type="application/json").get_json()

    def step(self, what, *given):
        self.said, self.earned = [], []
        given = copy.deepcopy(list(given))
        before = self.steps[-1]["kept_"] if self.steps else self.first
        if what == "post":
            answer = self.post(given[0], given[1])
        elif what == "configure":
            answer = self.post("config", given[0])
            answer.pop("stopped", None)
        elif what in ("now", "places"):
            answer = self.client.get(f"/api/{self.key}" + ("/places" if what == "places" else "")).get_json()
        elif what == "restart":
            self.game.forget()
            standstill.forget()
            standstill.set_live(self.knobs["connected"])
            answer = None
        else:
            with app.app_context():
                answer = {"tick": self.game.tick, "gift": self.game.on_gift, "like": self.game.on_like, "chat": self.game.on_chat, "support": self.game.on_support}[what](*copy.deepcopy(given))
            answer = answer if what == "chat" else None
        kept = self.kept()
        with app.app_context():                            # reading the state changes nothing but what is loaded for the first time, on both sides
            state = json.loads(json.dumps(self.game.public()))
        self.steps.append({"do": what, "with": given, "now": self.now, "knobs": copy.deepcopy(self.knobs), "answer": answer, "said": self.said, "earned": self.earned,
                           "dice": len(self.dice.thrown), "state": state, "kept_": kept, **({"kept": kept} if kept != before else {})})
        return answer

    # ── What happens in a stream ────────────────────────────────────────────
    def viewer(self):
        name = self.fate.choice(PEOPLE)
        return {"username": name, "nickname": self.fate.choice((name.title(), name.title(), None, "")), "avatar_remote": self.fate.choice((None, f"https://pictures.example/{name}.jpg")), "avatar_url": self.fate.choice(("", f"/avatar/{name}"))}

    def credits(self):
        names = self.fate.sample((*PEOPLE, "nobody"), self.fate.randint(0, 6))
        names.sort(key=lambda name: (not name.isdigit(), int(name) if name.isdigit() else 0))      # as an object in the page has them: numbers first
        return {name: self.fate.choice(([self.fate.randint(0, 900), self.fate.randint(0, 300)], [0, 0], [self.fate.randint(0, 9) * 100, 0], [5], "much", [7.9, "12"])) for name in names}

    def page(self):
        return self.fate.choice(("one", "one", "one", "one", "one", "one", "two", ""))

    def seed(self):
        real = self.steps[-1]["state"]["seed"] if self.steps else 1
        return self.fate.choice(({}, {"seed": real}, {"seed": real}, {"seed": real}, {"seed": 5}))

    def deck(self):
        return self.fate.choice((*DECKS[self.key], "attic", "tour", "", "nowhere"))

    def change(self):
        pick, effects = self.fate.choice, self.game.effects
        return pick((
            {"deck": self.deck()}, {"deck": "tour"}, {"deck": "tour"}, {"size": pick((*hosted.SIZES, "huge"))}, {"size": pick(hosted.SIZES)}, {"quality": pick(("high", "low", "ultra"))}, {"vote": pick((True, True, False))}, {"vote": True},
            {"others": pick((True, False))}, {"others": True}, {"escalate": pick((True, False))}, {"escalate": True}, {"autopilot": pick((True, False)), "hud": pick((1, 0, None))},
            {"taps": pick((0, 7, 30, 100, "50", -4, None, 1e9))}, {"coins": pick((0, 1, 3, 50, 999, "x", 12.9, True))}, {"volume": pick((0, 55, 300, -1, "loud")), "music_volume": pick((0, 100, 33.3))}, {"sound": False, "ambience": pick((True, False))},
            {"skin": pick(("bee", "none", None)), "paint": pick(("#AABBCC", "", "red", 5)), "light": pick(("#00ff7f", "#12", None))},
            {"gift_" + pick(effects): pick(("Rose", "Lion", " Corgi ", "", None, "rose", "Hand Hearts", "Paper Crane", "Corgi  ", "Paper  crane", "x" * 70))}, {"gift_" + effects[0]: "Rose", "gift_" + effects[1]: pick(("ROSE", "Heart Me"))},
            {"gift_" + effect: name for effect, name in zip(effects, giftsets.SETS[pick(tuple(giftsets.SETS))][1])}, {"gift_" + effects[0]: self.steps[-1]["state"]["legend"][-1:][0]["gift"] if self.steps and self.steps[-1]["state"]["legend"] else "", "gift_" + effects[-1]: "Rose"},
            {"enabled": pick((True, True, True, False))}, {"enabled": True, "nonsense": 4}, {}))

    def anything(self):
        """One thing that can happen, as often as it would in a lively stream."""
        fate, state = self.fate, self.steps[-1]["state"] if self.steps else {"phase": "play", "enabled": False, "open": False}
        self.now += fate.choice((0.25, 0.25, 0.25, 0.1, 0.5, 1.0, 1.75, 2.0) if fate.random() < 0.97 else (4.0, 7.0, 21.0, 65.0, 130.0, 2000.0))
        won = state["phase"] == "won"
        if not state["enabled"] and fate.random() < 0.3:
            return self.step("configure", {"enabled": True})
        if not state["open"] and fate.random() < 0.4:
            return self.step("post", "seat", {"page": self.page()})
        what = fate.choices(("tick", "report", "gift", "like", "chat", "support", "seat", "leave", "won", "begin", "pulse", "try", "new", "play", "then", "reset", "config", "knobs", "read", "restart", "unknown"),
                            (34, 24, 12, 10, 30 if won else 8, 4, 2.5, 0.5, 3, 3.5 if won else 0.5, 2, 2, 0.5, 1, 1.2, 0.25, 3, 2, 0.5, 0.4, 0.05))[0]
        if what == "tick":
            return self.step("tick")
        if what == "report":
            said = {} if fate.random() < 0.3 else {"total": fate.choice((1000, 1000, None, "900")), "dirt": fate.randint(0, 1000), "elapsed": fate.choice((0, 4.25, 12.05, 90.0, 301.15, None)), "credits": self.credits()}
            if said and fate.random() < 0.6:
                said["snapshot"] = fate.choice(("AAEC", "", "BBBB", 5, "x" * 600_001 if fate.random() < 0.02 else "CC"))
            return self.step("post", "report", {"page": self.page(), **self.seed(), **said})
        if what == "gift":
            count, coins = fate.choice((1, 1, 1, 2, 5, 60)), fate.choice((1, 1, 1, 5, 30, 99, 299, 500, 1000, 0))
            name = fate.choice((*[row["gift"] for row in state.get("legend", [])], "Paper Crane", "Corgi", " rose ", "Hand Hearts", "", None))
            return self.step("gift", {"type": "gift", **self.viewer(), "gift": name, "gift_image": fate.choice((None, "/g.webp")), "count": count, "diamonds_total": count * coins})
        if what == "like":
            return self.step("like", {"type": "like", **self.viewer(), **({"username": None} if fate.random() < 0.1 else {}), "count": fate.choice((1, 3, 8, 15, 15, 40))})
        if what == "chat":
            return self.step("chat", {"type": "chat", **self.viewer(), "message": fate.choice(NUMBERS)})
        if what == "support":
            return self.step("support", {"type": fate.choice(("follow", "share", "subscribe", "join")), **self.viewer()})
        if what == "won":
            return self.step("post", "won", {"page": self.page(), **self.seed(), "seconds": fate.choice((0, 5, 88.5, 89.5, 90, 301.4, None)), "credits": fate.choice((self.credits(), None, []))})
        if what == "try":
            return self.step("post", "try", {"effect": fate.choice((*self.game.effects, self.game.peak, "nothing", "")), **fate.choice(({}, {"username": " tester ", "nickname": "T" * 90}, {"username": "mia"}))})
        if what in ("play", "then"):
            return self.step("post", what, {"deck": self.deck()})
        if what in ("seat", "leave", "begin", "pulse", "new", "reset"):
            return self.step("post", what, {"page": self.page()} if what in ("seat", "leave", "begin") else {})
        if what == "config":
            return self.step("configure", self.change())
        if what == "knobs":
            knob = fate.choice(("playable", "polling", "connected", "connected", "gifts"))
            if knob == "gifts":                            # TikTok's list has come, with other prices
                self.knobs[knob] = fate.choice(CATALOGS)
                with app.app_context():
                    cfg_set("gift_catalog", self.knobs[knob])
                return self.step("tick")
            self.knobs[knob] = fate.choice(([*DECKS[self.key], "attic"], [*DECKS[self.key], "attic"], list(DECKS[self.key][:3]), list(DECKS[self.key][:2]), list(DECKS[self.key][:1]))) if knob == "playable" else fate.random() < (0.3 if knob == "polling" else 0.6)
            standstill.set_live(self.knobs["connected"])
            return self.step("tick")
        if what == "read":
            return self.step(fate.choice(("now", "places")))
        return self.step("restart") if what == "restart" else self.step("post", "dance", {})

    def script(self):
        many = len(self.dice.thrown)
        for step in self.steps:
            step.pop("kept_")
            step["dice"] = many - step["dice"]             # how many are left in the page's hand
        return {"game": self.key, "decks": self.game.decks, "skins": self.game.skins, "known": self.game.known(), "about": CARDS, "table": gifts._TABLE, "currency": "Coins", "kept": self.first, "dice": self.dice.thrown, "steps": self.steps}


def test_the_numbers_in_the_rules_are_the_same():
    """How long, how many, how much: also those that no round in a test reaches."""
    page = (Path(__file__).resolve().parent.parent / "static" / "js" / "played.js").read_text(encoding="utf-8")
    here = {name: float(value) for name, value in re.findall(r"\b([A-Z]+(?:_[A-Z]+)*) = ([\d.]+)[,;]", page)}
    there = {name: value for name, value in vars(hosted.Played).items() if name.isupper() and name != "NAMED_MOST"}      # that one is asked by nobody
    there.update(GIFTS_KEPT=arcade.GIFTS_KEPT, GIFT_SECONDS=arcade.GIFT_SECONDS, GIFT_AGE=arcade.GIFT_AGE, SILENT=standstill.SILENT, BEAT=standstill.BEAT)
    assert {name: here.get(name) for name in there} == there
    switches = re.search(r"const SWITCHES = \{(.*?)\};", page).group(1)
    assert json.loads("{" + re.sub(r"(\w+):", r'"\1":', switches) + "}") == arcade.SWITCHES
    assert dict(json.loads(re.search(r"const RENAMED = new Map\((.*?)\);", page).group(1))) == gifts.RENAMED, "a gift has another name at TikTok now"
    assert re.search(r'const SIGNS = "(.*?)";', page).group(1).replace('\\"', '"').encode().decode("raw_unicode_escape") == rounds.SIGNS


def compare(tmp_path, scripts):
    """Hand everything to the page's rules."""
    def number(text):
        n = hosted.Played._number({"message": text})
        return [text, n if 0 <= n < 3 else -1]
    digits = [chr(code) for code in range(0x110000) if unicodedata.category(chr(code)) == "Nd"]
    games = {key: {"game": {"key": key, "name": one.game.name, "helps": one.game.helps, "troubles": one.game.troubles, "names": one.game.names, "gifts": one.GIFTS, "most": one.game.most, "support": one.game.support, "peak": one.game.peak}} for key, one in GAMES.items()}
    told = tmp_path / "rounds.json"
    told.write_text(json.dumps({"scripts": scripts, "games": games, "numbers": [number(text) for text in [text for text in NUMBERS if text is not None] + digits + ["#" + sign + "!" for sign in digits]]}), encoding="utf-8")
    done = subprocess.run(["node", str(Path(__file__).with_name("played_check.mjs")), str(told)], capture_output=True, text=True, encoding="utf-8", timeout=300)
    assert done.returncode == 0, "\n".join(line for line in done.stdout.splitlines() if not line.startswith("ok")) + done.stderr[-2000:]


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize("key", GAMES)
@pytest.mark.parametrize("seed", range(3))
def test_the_rules_without_a_server_are_the_same(client, monkeypatch, tmp_path, key, seed):
    play = Recorder(client, monkeypatch, key, seed)
    play.step("configure", {"enabled": True})
    play.step("post", "seat", {"page": "one"})
    for _ in range(350):
        play.anything()
    compare(tmp_path, {f"{key} {seed}": play.script()})


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_a_game_from_an_older_version_and_a_great_crowd(client, monkeypatch, tmp_path):
    """What chance hardly ever brings: a round that was saved before there were records and votes, more viewers than a round remembers,
    more gifts in one celebration than are kept, a vote with the same number of votes for two places, and a chat that never comes back."""
    old = {"round": 4, "seed": 77, "phase": "play", "ends_at": 0.0, "total": 900, "dirt": 300, "elapsed": 33.0, "named": ["mia"], "snapshot": "AAEC", "meter": 0.5, "cost": 40, "ready": False, "record": 77, "won": 3, "last": None,
           "deck": "gone", "people": {"mia": {"username": "mia", "nickname": "Mia", "avatar": "", "cleaned": 12, "dirtied": 0}}}
    play = Recorder(client, monkeypatch, "home", 99, saved=old)
    play.step("configure", {"enabled": True})
    play.step("now")
    play.step("post", "seat", {"page": "one"})
    play.step("restart")
    play.step("post", "seat", {"page": "one"})

    def ticks(many, seconds=0.25):
        for _ in range(many):
            play.now += seconds
            play.step("post", "report", {"page": "one"})
            play.step("tick")

    def online(there):
        play.knobs["connected"] = there
        standstill.set_live(there)
    play.step("post", "report", {"page": "one", "dirt": 3, "total": 900, "elapsed": 40, "credits": {"mia": [5, 1]}})
    for n in range(604):
        play.step("chat", {"username": f"v{n}", "nickname": f"V {n}", "message": "hello"})
    play.step("post", "report", {"page": "one", "dirt": 2, "total": 900, "elapsed": 41, "credits": {f"v{n}": [n % 7, n % 3] for n in range(604)}})
    play.step("chat", {"username": "late", "nickname": "Late", "message": "hello"})
    assert len(play.game.game["people"]) == play.game.PEOPLE_MOST and "late" in play.game.game["people"]
    for n in range(30):                                    # they tap: the pulse costs more in a chat that taps much
        play.step("like", {"username": f"v{n % 4}", "nickname": None, "count": 9 + n})
        ticks(1, 1.1)
        if n % 9 == 8:
            play.step("post", "pulse", {})
    assert play.game.game["cost"] > 2 * play.game.FIRST_COST
    online(True)
    play.step("post", "won", {"page": "one", "seconds": 42})
    for n in range(44):
        play.step("gift", {"username": f"g{n}", "nickname": f"G {n}", "gift": "Rose", "count": 1, "diamonds_total": 41 + n * 4 % 9})
    for who, what in (("a", "3"), ("b", "2"), ("c", "2"), ("d", "3")):
        play.step("chat", {"username": who, "nickname": who, "message": what})
    assert len(play.game.game["gifts"]) == arcade.GIFTS_KEPT and [one["votes"] for one in play.steps[-1]["state"]["vote"]] == [0, 2, 2]
    ticks(4)
    online(False)
    ticks(10, 1.0)
    assert play.steps[-1]["state"]["held"] and not play.step("post", "begin", {"page": "one"})["success"]
    online(True)                                           # back again: as much time as was left
    ticks(3, 1.0)
    assert not play.steps[-1]["state"]["held"] and 25 < play.steps[-1]["state"]["left"] < 32
    online(False)
    ticks(64, 2.0)                                         # and now it does not come back: after two minutes the clock runs on
    assert not play.steps[-1]["state"]["held"] and 0 < play.steps[-1]["state"]["left"] < 28
    ticks(15, 2.0)
    second = play.steps[-1]["state"]["vote"][1]["deck"]
    assert play.step("post", "begin", {"page": "one"})["state"]["deck"] == second      # of two with as many votes the first
    play.now += play.game.LATE_SECONDS - 0.25
    assert play.step("chat", {"username": "a", "nickname": "a", "message": "3"}) is True      # meant for the vote: not read aloud
    play.now += 0.25
    assert play.step("chat", {"username": "a", "nickname": "a", "message": "3"}) is False
    ticks(30, 0.5)

    def won():
        play.step("post", "report", {"page": "one", "dirt": 5, "total": 900, "elapsed": 20})
        play.step("post", "won", {"page": "one", "seconds": 21})
    won()                                                  # nobody votes: the tour goes on, and not simply to the first choice
    assert play.steps[-1]["state"]["vote"]
    ticks(20, 2.0)
    assert play.step("post", "begin", {"page": "one"})["success"] and not play.steps[-1]["state"]["voted"]
    won()                                                  # the vote begins without a chat, the chat comes, and is gone again
    ticks(3)
    online(True)
    ticks(3)
    online(False)
    ticks(3)
    assert play.steps[-1]["state"]["held"]
    online(True)
    ticks(9, 1.0)
    play.step("chat", {"username": "c", "nickname": "c", "message": "1"})
    left = play.steps[-1]["state"]["left"]
    play.step("post", "report", {"page": "one"})
    ticks(12, 1.0)                                         # long enough to be saved
    play.step("restart")                                   # and closed in the middle of the vote, for an hour
    play.now += 3600
    play.step("tick")
    play.step("tick")
    assert left - 20 < play.steps[-1]["state"]["left"] < left - 5 and [one["votes"] for one in play.steps[-1]["state"]["vote"]] == [1, 0, 0]
    compare(tmp_path, {"by hand": play.script()})


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize("key", GAMES)
def test_everything_the_streamer_can_do(client, monkeypatch, tmp_path, key):
    """Each of the rare things once, on purpose: places that are set, swapped, stayed in or closed, and starting over."""
    play = Recorder(client, monkeypatch, key, 7)
    first, second, third, fourth = DECKS[key][:4]

    def post(action, data=None):
        play.now += 0.5
        return play.step("post", action, {**({"page": "one"} if action in ("seat", "report", "won", "begin", "leave") else {}), **(data or {})})

    def played(seconds=30.0):
        post("report", {"dirt": 100, "total": 900, "elapsed": seconds, "credits": {}, "snapshot": "AAEC"})
    assert post("try", {"effect": "turbo"})["error"] == "The game is switched off."
    play.step("configure", {"enabled": True})
    post("pulse")                                          # not open
    post("seat", {"page": ""})
    post("seat")
    post("try", {"effect": "nothing"})
    post("try", {"effect": play.game.peak})
    post("pulse")                                          # not charged
    play.step("like", {"username": "mia", "nickname": "Mia", "count": 130})      # charged, and one helper of her own
    play.step("tick")
    assert post("pulse")["success"]
    play.step("configure", {"gift_" + play.game.effects[0]: "Lion"})      # that one does something else already
    play.step("configure", {"gift_" + play.game.effects[0]: "", "gift_" + play.game.effects[-1]: "Swan", "quality": "low", "skin": "bee", "paint": "#ABCDEF"})
    post("play", {"deck": "nowhere"})
    post("play", {"deck": second})                         # the first place has been touched
    post("play", {"deck": third})                          # the second one has not
    play.step("configure", {"deck": fourth})               # stays in the fourth from the next round on
    post("play", {"deck": third})                          # stands ready; from now on the streamer stays here
    assert play.steps[-1]["state"]["stay"] == third
    played()
    post("then", {"deck": second})
    post("won", {"seconds": 31})
    post("begin")                                          # goes to the second and stays there
    assert (play.steps[-1]["state"]["deck"], play.steps[-1]["state"]["stay"]) == (second, second)
    played()
    play.step("configure", {"size": "large"})
    post("leave")
    post("seat")                                           # half small, half large: no record
    post("won", {"seconds": 12})
    assert not play.steps[-1]["state"]["last"]["record"]
    post("then", {"deck": "nowhere"})
    post("then", {"deck": "tour"})
    post("then", {"deck": first})
    post("new")
    post("then", {"deck": second})
    play.knobs["playable"] = [second, third]               # the first one is closed: the membership has ended
    post("leave")
    post("seat")                                           # so the next one comes at once
    assert (play.steps[-1]["state"]["deck"], play.steps[-1]["state"]["next"]) == (second, "")
    played()
    play.knobs["playable"] = [*DECKS[key], "attic"]
    post("won", {"seconds": 3})
    play.step("gift", {"username": "luna", "nickname": "Luna", "avatar_remote": "https://pictures.example/luna.jpg", "gift": "Swan", "count": 2, "diamonds_total": 60})
    post("reset")                                          # what somebody was thanked for stays
    post("report")
    play.step("tick")
    assert [said[1]["effect"] for said in play.steps[-1]["said"] if said[1].get("id")] == [play.game.effects[-1]]
    for step in ("now", "places"):
        play.step(step)
    post("dance")
    for _ in range(2 * len(play.knobs["playable"])):       # twice around the tour
        post("new")
    ready = play.steps[-1]["state"]["deck"]
    post("play", {"deck": ready})                          # it stands ready, and it stays a tour
    assert play.steps[-1]["state"]["stay"] == ""
    play.step("configure", {"deck": second if ready != second else third})
    post("seat")                                           # nobody has played yet: what the streamer wants to stay in counts at once
    assert play.steps[-1]["state"]["deck"] == (second if ready != second else third)
    play.step("configure", {"deck": "tour", "others": True, "vote": True})

    def vote(who, message="2"):
        return play.step("chat", {"username": who, "nickname": who, "message": message})
    for many, choices in ((3, 2), (2, 2), (1, 0), (4, 3)):
        play.knobs["playable"] = list(DECKS[key][:many])
        post("new")
        played()
        post("won", {"seconds": 50 + many})
        assert len(play.steps[-1]["state"]["vote"]) == choices and vote("mia") is (choices > 1)
    for change, back in (({"deck": second}, {"deck": "tour"}), ({"vote": False}, {"vote": True}), ({"enabled": False}, {"enabled": True})):
        play.step("configure", change)                     # the card does not ask any longer, and asks again
        assert play.steps[-1]["state"]["vote"] == [] and vote("max") is False
        play.step("configure", back)
        assert play.steps[-1]["state"]["vote"] and vote("max", "1") is True
    play.knobs["polling"] = True                           # a poll in the chat: the numbers are its answers
    assert vote("ben") is False
    play.knobs["polling"] = False
    for change, back in (({"vote": False}, {"vote": True}), ({"enabled": False}, {"enabled": True}), ({"deck": first}, {"deck": "tour"})):
        post("new")
        play.step("configure", change)
        post("won", {"seconds": 40})
        assert play.steps[-1]["answer"]["success"] and play.steps[-1]["state"]["vote"] == []
        play.step("configure", back)
        play.step("tick")
    post("new")
    play.step("configure", {"size": "small"})              # nobody has played yet: it is simply a small one
    post("seat")
    post("leave", {"page": "two"})                         # only who sits can leave
    assert play.steps[-1]["state"]["open"]
    played()
    post("won", {"seconds": 77})
    assert play.steps[-1]["state"]["last"]["record"] and "small" in play.steps[-1]["state"]["stars"]
    post("new")
    for n in range(7):                                     # seven who tap in the same moment: five are shown
        play.step("like", {"username": f"tapper {n}", "nickname": f"T {n}", "count": 3 + n % 3})
    play.step("tick")
    for what, event in (("support", {"type": "follow"}), ("chat", {"message": "hello"}), ("gift", {"gift": "Swan", "count": 1, "diamonds_total": 1})):
        play.now += 11
        post("seat")
        play.step("tick")                                  # what was there is saved
        play.step(what, {"username": what, "nickname": what, **event})
        play.now += 11
        post("seat")
        play.step("tick")                                  # and so is this
        assert what in play.kept()[key + "_game"]["people"]
    post("try", {"effect": "turbo", "username": "n" * 70, "nickname": "N" * 90})
    play.step("configure", {"gift_" + play.game.effects[2]: "g" * 70})
    hearts = next(effect for effect, name in GAMES[key].GIFTS.items() if name == "Hand Heart")
    assert "already does something else" in play.step("configure", {"gift_" + play.game.effects[3]: "hand hearts"})["error"]      # the old name is the same gift
    play.step("configure", {"gift_" + hearts: "Hand Hearts"})
    play.step("gift", {"username": "luna", "nickname": "Luna", "avatar_remote": None, "gift": "Hand Heart", "count": 1, "diamonds_total": 100})
    post("leave")
    post("seat", {"page": "p" * 50})
    post("report", {"page": "p" * 40})
    post("leave", {"page": "p" * 40})
    post("seat")
    play.step("configure", {"others": False})
    play.step("gift", {"username": "luna", "nickname": "Luna", "gift": "Paper Crane", "count": 1, "diamonds_total": 30})
    play.step("configure", {"others": True, "enabled": False})
    play.step("gift", {"username": "luna", "nickname": "Luna", "gift": "Swan", "count": 1, "diamonds_total": 30})
    play.step("tick")
    compare(tmp_path, {key + " by hand": play.script()})


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize("part", ("home", "shine", "rest"))
def test_what_happens_by_itself_when_somebody_plays_alone(part):
    done = subprocess.run(["node", str(Path(__file__).with_name("alone_check.mjs")), part], capture_output=True, text=True, encoding="utf-8", timeout=300)
    assert done.returncode == 0, "\n".join(line for line in done.stdout.splitlines() if not line.startswith("ok")) + done.stderr[-2000:]
