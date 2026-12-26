"""Which gift does what in the games the streamer plays: the presets (static/js/gift_sets.js), what every other gift does by its
worth (hosted.by_worth), the prices behind both (gifts.py), and the presets the streamer makes."""
import json
import re
import shutil
import subprocess
import threading
from pathlib import Path

import pytest

from tiknova import arcade, engine, gifts, home, hosted, lamp, server, shine
from tiknova.core import app, cfg_set

ROOT = Path(__file__).resolve().parent.parent
GAMES = {"home": home, "shine": shine, "lamp": lamp}
# An excerpt of TikTok's list as it was read on 26 Dec 2026: name, price, sold in every country. TikTok sends some names twice.
LIST = [("Rose", 1, True), ("TikTok", 1, True), ("GG", 1, True), ("Ice Cream Cone", 1, True), ("Heart Me", 1, True), ("Finger Heart", 5, True), ("Perfume", 20, True), ("Doughnut", 30, True),
        ("Paper Crane", 99, True), ("Hand Heart", 100, True), ("Hand Heart", 100, False), ("Confetti", 100, True), ("Boxing Gloves", 299, True), ("Corgi", 299, True), ("Money Gun", 500, True),
        ("Swan", 699, True), ("Train", 899, True), ("Galaxy", 1000, True), ("Whale Diving", 2150, True), ("Motorcycle", 2988, True), ("Sports Car", 4999, False), ("Sports Car", 7000, True),
        ("Flying Jets", 5000, True), ("Lion", 29999, True), ("TikTok Universe", 44999, False), ("TikTok Universe", 44999, True)]


def ask(script):
    """What the shared script of the pages answers."""
    done = subprocess.run(["node", "-e", "global.window = global; require(process.argv[1]); const G = window.GIFT_SETS; console.log(JSON.stringify(" + script + "));", str(ROOT / "static/js/gift_sets.js")],
                          capture_output=True, encoding="utf-8", timeout=30, check=False)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


@pytest.fixture(scope="module")
def sets():
    if not shutil.which("node"):
        pytest.skip("needs Node")
    return {one["id"]: one for one in ask("G.SETS")}


@pytest.fixture()
def one(api, monkeypatch):
    """VacuumAdventure is on and open, and time only moves when a test moves it."""
    class Clock:
        now = 1_800_000_000.0

        def __call__(self):
            return self.now
    clock = Clock()
    monkeypatch.setattr(home.game, "clock", clock)
    api.post("/api/home/config", {"enabled": True, "escalate": False})
    assert api.post("/api/home/seat", {"page": "one"})["granted"]
    return clock


def gift(api, name, coins, count=1):
    return api.sim(type="gift", username="mia", nickname="Mia", gift=name, diamonds=coins, count=count)


def effects(page):
    """What the window was told to do; without a number are only the levels of likes and gift power."""
    return [(data["effect"], data["times"], data.get("support")) for name, data in page.events() if name == "home_event" and data["id"]]


def put(api, game, chosen):
    """A preset goes into a game the way the page sends it: everything in one request. Lamplighter has no third trouble."""
    steps = [step for step in gifts.STEPS if game != "lamp" or step != "trouble3"]
    return api.post(f"/api/{game}/config", {"gift_" + effect: chosen[step] for step, effect in zip(steps, GAMES[game].HELP + GAMES[game].TROUBLE)})


# ── The presets ──────────────────────────────────────────────────────────────


def test_the_small_table_says_what_tiktoks_list_says():
    with app.app_context():
        gifts.learn({"gifts": [{"name": name, "diamond_count": coins, "is_global_gift": everywhere} for name, coins, everywhere in LIST]})
        assert {gift_["name"]: gift_["coins"] for gift_ in gifts.all_gifts()} == gifts.KNOWN


def test_every_preset_is_a_ladder_viewers_can_learn(sets):
    price, helps, troubles = gifts.KNOWN, set(), set()
    assert list(sets) == ["busy", "even", "earn", "big"] and [one["taps"] for one in sets.values()] == [100, 200, 300, 500]
    for one in sets.values():
        steps = [one[step] for step in gifts.STEPS]
        assert len({gifts.key(name) for name in steps}) == 10 and all(name in price for name in steps), one["id"]      # one gift, one thing, and every price is known without a LIVE
        help_, trouble = [price[name] for name in steps[:4]], [price[name] for name in steps[4:]]
        assert help_ == sorted(set(help_)) and trouble == sorted(trouble), one["id"]
        assert trouble[-1] >= 4 * help_[-1], one["id"]                   # it undoes about four of the strongest helps
        helps |= set(steps[:4])
        troubles |= set(steps[4:])
    assert not helps & troubles                                         # who has learned that a gift helps is right with every preset


def test_the_presets_and_the_games_are_the_same_table(sets):
    """Whoever never changed a gift has "Lots going on", so its tile is the one that is lit."""
    spec = ask("({ games: G.GAMES, steps: G.STEPS, keys: " + json.dumps([*gifts.RENAMED, " Rose "]) + ".map(G.key) })")
    assert tuple(spec["steps"]) == gifts.STEPS and tuple(spec["games"]) == gifts.GAMES == tuple(GAMES)
    assert spec["keys"] == [*gifts.RENAMED.values(), "rose"]
    with app.app_context():
        assert {key for key, (_name, defaults, *_rest) in arcade._GAMES.items() if any(name.startswith("gift_") for name in defaults)} == set(GAMES)
    for name, game in GAMES.items():
        effects_ = spec["games"][name]
        assert tuple(effects_.values()) == game.HELP + game.TROUBLE and [step for step in gifts.STEPS if step not in effects_] == (["trouble3"] if name == "lamp" else [])
        assert {effect: sets["busy"][step] for step, effect in effects_.items()} == game.GIFTS


def test_a_whole_preset_goes_in_at_once_from_every_other_one(api, sets):
    """The gifts change places among the effects, and no request may be refused half-way."""
    for game in GAMES:
        for first in sets.values():
            for second in sets.values():
                assert put(api, game, first)["success"] and put(api, game, second)["success"], (game, first["id"], second["id"])
        swapped = {**sets["big"], "help1": sets["big"]["trouble6"], "trouble6": sets["big"]["help1"]}
        assert put(api, game, swapped)["success"]


# ── What every other gift does ───────────────────────────────────────────────


@pytest.mark.parametrize("preset, coins, does", [
    ("busy", 4, ("helper", 4)), ("busy", 29, ("turbo", 4)), ("busy", 60, ("crew", 2)), ("busy", 999, ("crew", 2)), ("busy", 1000, ("bubbles", 1)),
    ("even", 10, ("helper", 8)), ("even", 100, ("crew", 1)), ("even", 299, ("crew", 2)), ("even", 1000, ("bubbles", 2)), ("even", 90000, ("bubbles", 2)),
    ("earn", 4, (None, 0)), ("earn", 5, ("helper", 1)), ("big", 29, (None, 0)), ("big", 30, ("helper", 1)), ("big", 0, (None, 0))])
def test_another_gift_helps_at_the_prices_of_the_list(sets, preset, coins, does):
    settings = {"gift_" + effect: sets[preset][step] for step, effect in zip(gifts.STEPS, home.HELP + home.TROUBLE)}
    with app.app_context():
        assert hosted.by_worth(settings, home.HELP, home.MOST, coins) == does


def test_the_page_says_what_other_gifts_do_as_the_server_does_it(sets):
    prices = "((name) => (" + json.dumps(gifts.KNOWN) + ")[name] || null)"
    mixture = {"gift_helper": "Galaxy", "gift_turbo": "Rose", "gift_crew": "", "gift_bubbles": "Nobody knows it"}
    for config in ({"gift_" + effect: name for effect, name in home.GIFTS.items()}, mixture):
        told = ask(f"G.worth('home', {json.dumps(config)}, {prices})")
        with app.app_context():
            for coins in (0, 1, 4, 5, 29, 30, 999, 1000, 5000):
                effect, _times = hosted.by_worth({**dict.fromkeys(("gift_" + key for key in home.HELP), ""), **config}, home.HELP, home.MOST, coins)
                said = [dict(zip(gifts.STEPS, home.HELP))[one["step"]] for one in told if one["coins"] <= coins]
                assert (said[-1] if said else None) == effect, (config, coins)


def test_an_effect_without_a_gift_or_without_a_price_is_passed_over(api, one, sockets):
    page = sockets("overlay")
    api.post("/api/home/config", {"gift_bubbles": "Made-up Gift", "gift_crew": ""})
    gift(api, "Corgi", 5000)
    assert effects(page) == [("turbo", 4, None)]                         # an unknown price is not nothing: a Rose would set off the wave
    with app.app_context():
        gifts.remember("Made-up Gift", "", 2000)                         # seen on a stream: now its price is known
    gift(api, "Corgi", 5000)
    assert effects(page) == [("bubbles", 2, None)]
    with app.app_context():
        gifts.remember("Finger Heart", "", 10)                           # what TikTok says goes before the small table
        assert gifts.price("finger heart") == 10
    gift(api, "Corgi", 9)
    assert effects(page) == [("helper", 8, None)]


def test_a_gift_below_the_cheapest_help_sends_the_short_helper_of_a_follow(api, one, sockets, sets):
    page = sockets("overlay")
    put(api, "home", sets["big"])
    api.post("/api/home/config", {"escalate": True})
    gift(api, "Rose", 1, count=12)
    assert effects(page) == [("helper", 1, "gift")] and home.game.marks["heat"] > 0      # once for the whole combo, and it feeds gift power
    gift(api, "Rose", 1, count=30)
    assert effects(page) == [("helper", 1, None)]                        # thirty coins in one go are a full helper
    api.post("/api/home/config", {"others": False})
    gift(api, "Rose", 1)
    assert effects(page) == []
    for script, there in (("home", "helpers"), ("shine", "drones")):      # ten short ones at once are enough
        assert f'!["tap", "gift"].includes(data.support) || {there}.length < 10' in (ROOT / "static/js/games" / (script + ".js")).read_text(encoding="utf-8")


def test_such_a_gift_waits_for_the_next_round_while_one_is_celebrated(api, one, sockets, sets):
    page = sockets("overlay")
    put(api, "home", sets["big"])
    assert api.post("/api/home/won", {"page": "one", "seconds": 60})["success"]
    gift(api, "Rose", 1)
    gift(api, "Paper Crane", 99)
    assert effects(page) == []
    assert api.post("/api/home/begin", {"page": "one"})["success"]
    with app.app_context():
        for _ in range(12):
            one.now += 1
            home.game.seat["at"] = one.now
            home.game.tick()
    assert effects(page) == [("helper", 1, "gift"), ("helper", 3, None)]


@pytest.mark.parametrize("game", ["home", "shine"])
def test_a_gift_that_waits_does_what_it_was_sent_for(api, sockets, sets, monkeypatch, game):
    """A preset is one press, also while a round is celebrated: trouble somebody has paid for must not come out as help."""
    class Clock:
        now = 1_800_000_000.0

        def __call__(self):
            return self.now
    clock, played = Clock(), GAMES[game].game
    monkeypatch.setattr(played, "clock", clock)
    api.post(f"/api/{game}/config", {"enabled": True, "escalate": False})
    api.post(f"/api/{game}/seat", {"page": "one"})
    page = sockets("overlay")
    assert api.post(f"/api/{game}/won", {"page": "one", "seconds": 60})["success"]
    gift(api, "Lion", 29999)
    gift(api, "Paper Crane", 60)
    gift(api, "GG", 1)
    put(api, game, sets["big"])
    api.post(f"/api/{game}/config", {"others": False})
    with app.app_context():                                              # a gift that was kept by an earlier version says nothing of its effect
        arcade.keep(game, played._load(), {"username": "mia", "gift": "Lion", "count": 1, "diamonds_total": 29999}, clock())
    api.post(f"/api/{game}/begin", {"page": "one"})
    with app.app_context():
        for _ in range(20):
            clock.now += 1
            played.seat["at"] = clock.now
            played.tick()
    told = [(data["effect"], data["times"]) for name, data in page.events() if name == game + "_event" and data["id"]]
    worst, jam, crew = GAMES[game].TROUBLE[5], GAMES[game].TROUBLE[2], GAMES[game].HELP[2]
    assert told == [(worst, 1), (crew, 2), (jam, 1), (worst, 1)]


def test_a_gift_that_waits_for_the_next_night_does_too(api, sockets, sets):
    api.post("/api/lamp/config", {"enabled": True})
    api.post("/api/lamp/night")
    with app.app_context():
        lamp._game.update(phase="lit", ends_at=lamp.clock() + 60)
    gift(api, "Lion", 29999)
    gift(api, "Paper Crane", 99)
    put(api, "lamp", sets["even"])
    api.post("/api/lamp/config", {"others": False})
    with app.app_context():
        assert [lamp._wanted(lamp.config(), one) for one in lamp._game["owed"]] == [("newmoon", 1), ("shower", 3)]
        lamp._game["phase"] = "play"
        page = sockets("overlay")
        for one in lamp._game["owed"][::-1]:
            lamp.on_gift(one)
    assert [(data["effect"], data["times"]) for name, data in page.events() if name == "lamp_updated" and data["event"] == "effect"] == [("shower", 3), ("newmoon", 1)]


def test_two_windows_cannot_give_one_gift_to_two_effects(api, monkeypatch):
    """The second window sends its change while the first one's is being looked at."""
    look = hosted.chosen
    for game, first, second in (("home", "helper", "turbo"), ("shine", "drone", "turbo"), ("lamp", "spark", "boost")):
        answers, other = [], []

        def second_window(game=game, second=second, answers=answers):
            with app.test_client() as window:
                answers.append(window.post(f"/api/{game}/config", json={"gift_" + second: "Corgi"}).get_json())

        def in_between(*asked, other=other, run=second_window):
            if not other:
                other.append(threading.Thread(target=run))
                other[0].start()
                other[0].join(0.3)                                       # it is done by now, or it waits for its turn
            return look(*asked)
        monkeypatch.setattr(hosted, "chosen", in_between)
        assert api.post(f"/api/{game}/config", {"gift_" + first: "Corgi"})["success"]
        other[0].join(10)
        settings = api.get(f"/api/{game}")["config"]
        assert (settings["gift_" + first], settings["gift_" + second]) == ("Corgi", GAMES[game].GIFTS[second]) and answers[0]["success"] is False, game
        assert re.fullmatch(r"A gift can do one thing\. Corgi already does something else in this game: .+\.", answers[0]["error"])      # begins with words of its own, or no language would know it again (scripts/i18n_build.py)


def test_the_dashboard_hears_of_other_gifts_in_a_game(api, sockets):
    """The same card is open in a second window: it would go on showing the old gifts, and offer them."""
    page = sockets("dashboard")
    for game in ("home", "shine"):
        api.post(f"/api/{game}/config", {"gift_crew": "Swan", "taps": 300})
        told = [data for name, data in page.events() if name == game + "_updated"]
        assert told[-1]["config"] == api.get(f"/api/{game}")["config"] and told[-1]["config"]["gift_crew"] == "Swan"


def test_lamplighter_follows_the_same_rule(api, sockets, sets):
    api.post("/api/lamp/config", {"enabled": True})
    api.post("/api/lamp/night")
    put(api, "lamp", sets["even"])
    api.post("/api/lamp/config", {"gift_spark": "Doughnut", "gift_boost": ""})
    page = sockets("overlay")
    gift(api, "Rose", 1, count=5)
    told = [data for name, data in page.events() if name == "lamp_updated" and data["event"] == "effect"]
    assert [(data["effect"], data["support"], len(data["sparks"])) for data in told] == [("spark", "gift", 1)]
    assert lamp._sparks[0]["until"] <= lamp.clock() + lamp.SUPPORT_SECONDS
    gift(api, "Corgi", 60)
    assert len(lamp._sparks) == 3                                        # two sparks of 30 coins
    for _ in range(20):
        gift(api, "Rose", 1)
    assert len(lamp._sparks) == lamp.SHORT_MOST
    dark = api.get("/api/lamp")["state"]["dark"]
    gift(api, "Corgi", 100)                                              # a Paper Crane is the shower now
    assert api.get("/api/lamp")["state"]["dark"] == dark - round(72 * 63 * lamp.SHARES["shower"])


# ── Names and prices ─────────────────────────────────────────────────────────


def test_a_gift_goes_by_tiktoks_present_name_and_has_a_price_before_the_first_live(api):
    with app.app_context():
        assert (gifts.shown("hand hearts"), gifts.price("Hand Hearts")) == ("Hand Heart", 100)
        assert (gifts.shown(" My Gift "), gifts.price("My Gift"), gifts.price(""), gifts.shown(None)) == ("My Gift", None, None, "")
        cfg_set("gift_catalog", {"rose": {"name": "Rose", "image_url": "https://example.test/rose.png", "coins": 0}})
        assert gifts.price("rose") == 1 and gifts.about("ROSE")["image_url"] == "https://example.test/rose.png"
    answer = api.get("/api/gifts")
    assert [one["name"] for one in answer["gifts"]] == ["Rose"]          # the Gift Catalogue tab lists what was seen
    assert {one["name"]: one["coins"] for one in answer["known"]} == gifts.KNOWN and {"name", "coins", "image_url"} == set(answer["known"][0])


def test_a_cheap_gift_of_the_same_name_does_not_make_the_dear_one_cheap(api, one, sockets):
    """TikTok sells Red Lightning for 12,000 coins and for 1. Every other gift for one coin would set off the strongest help."""
    with app.app_context():
        gifts.learn({"gifts": [{"name": "Red Lightning", "diamond_count": coins, "is_global_gift": True} for coins in (12000, 1)]})
    api.post("/api/home/config", {"gift_bubbles": "Red Lightning"})
    engine.dispatch(engine.make_event("gift", "bob", "Bob", gift="Red Lightning", diamonds=1, count=1, gift_image=""))      # as it comes from TikTok, not as a test event
    page = sockets("overlay")
    gift(api, "Heart Me", 1)
    assert effects(page) == [("helper", 1, None)]


def test_spaces_too_many_in_a_name_do_not_matter(api, one, sockets):
    """TikTok writes "Music  Album" with two spaces. Chosen in the picker, the effect has to come all the same."""
    raw = {"name": "Music  Album", "diamond_count": 399, "is_global_gift": True, "image": {"url_list": ["https://example.test/album.png"]}}
    with app.app_context():
        gifts.learn({"gifts": [raw, {"name": "Lightning Bolt ", "diamond_count": 299}]})
        picked = next(gift_["name"] for gift_ in gifts.all_gifts() if gift_["coins"] == 399)
    api.post("/api/home/config", {"gift_party": picked})
    page = sockets("overlay")
    engine.dispatch(engine.make_event("gift", "mia", "Mia", gift=raw["name"], diamonds=399, count=1, gift_image=""))
    assert effects(page) == [("party", 1, None)]
    assert [gift_["name"] for gift_ in api.get("/api/gifts")["gifts"]] == ["Lightning Bolt", "Music Album"]      # and the catalogue has it once
    names = ["Music  Album", " music album\u00a0", "Hand  Hearts", "x" * 90, "y" * 59 + " z"]
    assert [gifts.key(name) for name in names] == ask("(" + json.dumps(names) + ").map(G.key)") == ["music album", "music album", "hand heart", "x" * 60, "y" * 59]


def test_a_catalogue_from_an_earlier_version_keeps_its_pictures(api):
    """It may know the Hand Heart only by its old name, and a gift with two spaces twice."""
    with app.app_context():
        cfg_set("gift_catalog", {"hand hearts": {"name": "Hand Hearts", "image_url": "https://example.test/heart.png", "coins": 100}, "rose": {"name": "Rose", "image_url": "", "coins": 1},
                                 "music album": {"name": "Music Album", "image_url": "", "coins": 399}, "music  album": {"name": "Music  Album", "image_url": "https://example.test/album.png", "coins": 1}})
    server.init()                                                        # TikNova starts
    row = next(row for row in api.get("/api/home")["state"]["legend"] if row["effect"] == "pillows")
    assert (row["gift"], row["image"]) == ("Hand Heart", "https://example.test/heart.png")
    assert api.get("/api/gifts")["gifts"] == [{"name": "Rose", "image_url": "", "coins": 1}, {"name": "Hand Heart", "image_url": "https://example.test/heart.png", "coins": 100},
                                              {"name": "Music Album", "image_url": "https://example.test/album.png", "coins": 399}]


def test_the_list_on_stream_names_the_gift_viewers_find(api):
    api.post("/api/home/config", {"gift_pillows": "hand hearts", "gift_party": ""})
    legend = {row["effect"]: row["gift"] for row in api.get("/api/home")["state"]["legend"]}
    assert legend["pillows"] == "Hand Heart" and "party" not in legend
    assert api.get("/api/home")["config"]["gift_pillows"] == "hand hearts"      # what the streamer has set is not rewritten


# ── The streamer's own presets ───────────────────────────────────────────────


def test_the_streamer_keeps_presets_of_their_own(api, sockets):
    dashboard, overlay = sockets("dashboard"), sockets("overlay")
    assert api.get("/api/gifts/presets") == {"success": True, "own": [], "before": {}}
    mixture = {"name": "  My   mixture 1 ", "taps": 200, "help1": "Rose", "help4": "Galaxy", "trouble1": "GG", "trouble6": "rose", "odd": "Lion"}
    made = api.post("/api/gifts/presets", {"do": "save", "preset": mixture})
    first = made["own"][0]
    assert first == {"id": first["id"], "name": "My mixture 1", "taps": 200, **dict.fromkeys(gifts.STEPS, ""), "help1": "Rose", "help4": "Galaxy", "trouble1": "GG"} and first["id"]      # a gift does one thing
    second = api.post("/api/gifts/presets", {"do": "save", "preset": {**mixture, "name": "x" * 90}})["own"][1]
    assert second["id"] != first["id"] and len(second["name"]) == 60
    told = [data for name, data in dashboard.events() if name == "gift_presets"]
    assert len(told) == 2 and told[1] == {"own": [first, second], "before": {}} and "gift_presets" not in [name for name, _data in overlay.events()]
    changed = api.post("/api/gifts/presets", {"do": "save", "id": first["id"], "preset": {**mixture, "help1": "Corgi"}})["own"]
    assert [one["id"] for one in changed] == [first["id"], second["id"]] and changed[0]["help1"] == "Corgi"
    assert api.post("/api/gifts/presets", {"do": "rename", "id": second["id"], "name": "Friday"})["own"][1]["name"] == "Friday"
    assert [one["name"] for one in api.post("/api/gifts/presets", {"do": "remove", "id": first["id"]})["own"]] == ["Friday"]
    again = api.post("/api/gifts/presets", {"do": "save", "id": first["id"], "preset": mixture})["own"]      # deleted in another window meanwhile: the mixture is not lost
    assert [one["name"] for one in again] == ["Friday", "My mixture 1"]
    assert api.get("/api/home")["config"]["gift_helper"] == "Rose" and api.get("/api/gifts/presets")["own"] == again      # nothing of this changes a game


def test_what_a_game_had_before_is_kept_for_each_game(api):
    api.post("/api/gifts/presets", {"do": "before", "game": "home", "preset": {"help1": "Corgi", "taps": 0}})
    kept = api.post("/api/gifts/presets", {"do": "before", "game": "lamp", "preset": {"help1": "Swan"}})
    assert {game: (one["help1"], one["taps"], one["name"]) for game, one in kept["before"].items()} == {"home": ("Corgi", 0, ""), "lamp": ("Swan", 100, "")} and kept["own"] == []


def test_what_makes_no_sense_changes_nothing(api):
    made = api.post("/api/gifts/presets", {"do": "save", "preset": {"name": "One"}})["own"][0]
    for odd in ({}, {"do": "x"}, {"do": "save"}, {"do": "save", "preset": "Rose"}, {"do": "save", "preset": {"name": " "}}, {"do": "rename", "id": made["id"], "name": ""}, {"do": "rename", "id": "?", "name": "Two"},
                {"do": "remove"}, {"do": "remove", "id": ["x"]}, {"do": "before", "game": "titan", "preset": {}}, {"do": "before", "game": ["home"], "preset": {}}, {"do": "before", "game": "home", "preset": None}):
        assert api.post("/api/gifts/presets", odd)["success"] is False, odd
    for number in range(2, gifts.PRESETS_MOST + 1):
        assert api.post("/api/gifts/presets", {"do": "save", "preset": {"name": str(number)}})["success"]
    assert re.fullmatch(r"There can be up to 30 presets\. .*", api.post("/api/gifts/presets", {"do": "save", "preset": {"name": "31"}})["error"])
    assert api.post("/api/gifts/presets", {"do": "save", "id": made["id"], "preset": {"name": "First"}})["own"][0]["name"] == "First"      # one that is there can still be changed
    assert len(api.get("/api/gifts/presets")["own"]) == gifts.PRESETS_MOST
