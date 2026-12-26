"""A gift preset chosen from the phone (tiknova/giftsets.py) does what a press on it in the dashboard does (static/js/dashboard/giftsets.js with
static/js/gift_sets.js), and each of the two shows what the other one chose."""
import json
import random
import shutil
import subprocess
from pathlib import Path

import pytest

from tiknova import gifts, giftsets, home, lamp, shine
from tiknova.core import app, cfg_get

ROOT = Path(__file__).resolve().parent.parent
GAMES = {"home": home, "shine": shine, "lamp": lamp}
FRIDAY = {"name": "Friday", "taps": 150, **dict(zip(gifts.STEPS, ("Rose", "Perfume", "Corgi", "Lion", "TikTok", "GG", "Doughnut", "Swan", "Train", "Galaxy")))}


def ask(script, *given):
    """What the shared script of the pages answers. ``given`` is there as A, B, …"""
    if not shutil.which("node"):
        pytest.skip("needs Node")
    names = "".join(f"const {name} = {json.dumps(value)};" for name, value in zip("ABC", given))
    page = f"global.window = global; require(process.argv[2]); const G = window.GIFT_SETS; {names} console.log(JSON.stringify({script}));"
    done = subprocess.run(["node", "-", str(ROOT / "static/js/gift_sets.js")], input=page, capture_output=True, encoding="utf-8", timeout=30, check=False)      # as input: Linux and Windows take no command as long as that
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def choose(api, game, number):
    return api.post("/api/gifts/choose", {"game": game, "id": number})


def configs(api):
    return {game: api.get(f"/api/{game}")["config"] for game in GAMES}


def gifts_of(api, game):
    return {key: value for key, value in api.get(f"/api/{game}")["config"].items() if key.startswith("gift_")}


def test_the_presets_and_the_steps_are_those_of_the_page():
    assert ask("G.SETS.map((one) => Object.fromEntries(Object.entries(one).filter(([key]) => !['name', 'text', 'tag'].includes(key))))") == [{key: value for key, value in one.items() if key != "name"} for one in giftsets.READY]
    assert ask("G.GAMES") == giftsets.EFFECTS and tuple(giftsets.EFFECTS) == gifts.GAMES


def test_the_computer_decides_as_the_page_does():
    """Which preset a game follows, what it is changed to, and what is kept of a mixture: over many gifts that were put together by chance."""
    dice, names = random.Random(8), [*sorted({one[step] for one in giftsets.READY for step in gifts.STEPS}), ""]
    own = {**FRIDAY, "id": "0a1b2c3d", "name": "Friday"}
    twin = {**giftsets.READY[1], "id": "1b2c3d4e", "name": "Twin"}
    sets, cases, mine = [*giftsets.READY, own, twin], [], []
    for number in range(240):
        game, base = dice.choice(gifts.GAMES), dice.choice(sets)
        settings = {"taps": dice.choice((0, 100, 300)), **{"gift_" + effect: base[step] for step, effect in giftsets.EFFECTS[game].items()}}
        for effect in dice.sample(sorted(giftsets.EFFECTS[game].values()), number % 8):
            name = dice.choice(names)
            if not name or name not in settings.values():
                settings["gift_" + effect] = name
        cases.append([game, settings, dice.choice(["", "even", "1b2c3d4e"]), dice.choice(sets)])
    told = ask("B.map(([game, config, last, like]) => { const now = G.current(game, config, A, last); return [now && now.set.id, now ? now.changed.length : 0, G.whole(game, config, like, (name) => C[G.key(name)] || null)]; })", sets, cases, {key: gift["coins"] for key, gift in gifts._TABLE.items()})
    for game, settings, last, like in cases:
        now = giftsets._gifts(game, settings)
        best, differs = giftsets._follows(now, sets, last)
        with app.app_context():
            whole = giftsets._whole(now, settings if game != "lamp" else {}, like, {})
        mine.append([best and best["id"], differs, whole])
    for case, page, here in zip(cases, told, mine):
        assert page[:2] == here[:2], case
        assert {step: page[2][step] for step in gifts.STEPS} == {step: here[2][step] for step in gifts.STEPS}, case
        assert case[0] == "lamp" or page[2]["taps"] == here[2]["taps"], case
    assert {here[0] for here in mine} >= {None, "busy", "even", "earn", "big", "0a1b2c3d", "1b2c3d4e"}


def test_what_the_phone_sees(api):
    seen = api.get("/api/gifts/choice")
    assert (seen["game"], seen["all"], seen["preset"], seen["changed"], seen["mixture"]) == ("home", True, "busy", False, False)
    assert seen["sets"][0] == {"id": "busy", "name": "", "least": 1, "most": 29999} and [one["id"] for one in seen["sets"]] == ["busy", "even", "earn", "big"]
    assert api.get("/api/gifts/choice?game=lamp")["sets"][1]["most"] == 2150
    api.post("/api/home/config", {"gift_helper": "Swan"})
    seen = api.get("/api/gifts/choice?game=home")
    assert (seen["preset"], seen["changed"], seen["mixture"]) == ("busy", True, False)
    api.post("/api/home/config", {"gift_" + effect: "" for effect in home.HELP + home.TROUBLE})
    assert (api.get("/api/gifts/choice")["preset"], api.get("/api/gifts/choice")["mixture"]) == ("", False)      # nothing is no mixture
    api.post("/api/home/config", {"gift_helper": "Swan", "gift_sock": "Nobody Knows"})
    assert api.get("/api/gifts/choice")["mixture"] is True
    api.post("/api/gifts/presets", {"do": "save", "preset": {**dict.fromkeys(gifts.STEPS, ""), "name": "Odd", "taps": 100, "help1": "Nobody Knows"}})
    assert api.get("/api/gifts/choice")["sets"][4]["most"] == 0          # no price is made up


def test_a_preset_goes_into_all_games_or_into_one(api, sockets):
    page = sockets("dashboard")
    answer = choose(api, "home", "even")
    assert answer["success"] and answer["preset"] == "even" and not answer["changed"]
    for game, settings in configs(api).items():
        assert {step: settings["gift_" + effect] for step, effect in giftsets.EFFECTS[game].items()} == {step: giftsets.READY[1][step] for step in giftsets.EFFECTS[game]}, game
        assert settings.get("taps", 200) == 200, game      # Lamplighter has no likes for a helper
    news = [data for name, data in page.events() if name == "gift_choice"]
    assert news == [{"all": True, "pressed": dict.fromkeys(gifts.GAMES, "even"), "games": ["home", "shine", "lamp"]}]
    assert api.post("/api/gifts/choice", {"all": False})["all"] is False
    assert [data["all"] for name, data in page.events() if name == "gift_choice"] == [False]
    assert choose(api, "shine", "big")["all"] is False
    assert [api.get("/api/gifts/choice?game=" + game)["preset"] for game in gifts.GAMES] == ["even", "big", "even"]


def test_it_is_sent_as_the_page_would_send_it(api):
    own = api.post("/api/gifts/presets", {"do": "save", "preset": FRIDAY})["own"][0]
    for number in ("big", own["id"], "earn"):
        before = configs(api)
        choose(api, "lamp", number)
        wanted = next(one for one in (*giftsets.READY, own) if one["id"] == number)
        for game, settings in configs(api).items():
            assert settings == {**before[game], **ask("G.changes(A, B, C)", game, wanted, before[game])}, (game, number)


def test_a_mixture_is_kept_and_every_game_gets_its_own_back(api, sockets):
    mixed = {"gift_helper": "Swan", "gift_turbo": "Train", "gift_crew": "Whale Diving", "gift_bubbles": "", "gift_popcorn": "Doughnut", "gift_spill": "Corgi", "taps": 70}
    api.post("/api/home/config", mixed)
    had, page = {game: gifts_of(api, game) for game in GAMES}, sockets("dashboard")
    seen = choose(api, "home", "even")
    assert seen["sets"][-1]["id"] == "before" and seen["sets"][-1]["name"] == "" and seen["preset"] == "even"
    assert [name for name, _data in page.events() if name in ("gift_presets", "gift_choice")] == ["gift_presets", "gift_choice"]
    kept = api.get("/api/gifts/presets")["before"]
    assert set(kept) == {"home"} and kept["home"]["taps"] == 70          # Station Shine and Lamplighter had a ready preset: nothing would be lost
    assert choose(api, "home", "big")["sets"][-1]["id"] == "before" and api.get("/api/gifts/presets")["before"] == kept
    back = choose(api, "home", "before")
    assert gifts_of(api, "home") == had["home"] and api.get("/api/home")["config"]["taps"] == 70
    assert [one["id"] for one in back["sets"]] == ["busy", "even", "earn", "big"] and back["mixture"]
    assert api.get("/api/gifts/choice?game=shine")["preset"] == "big"    # it had nothing of its own to get back
    assert choose(api, "shine", "before")["error"] == "There is no preset with that name."


def test_likes_that_are_switched_off_stay_off(api):
    api.post("/api/home/config", {"taps": 0})
    choose(api, "home", "big")
    assert [settings.get("taps") for settings in configs(api).values()] == [0, 500, None]


def test_another_number_of_likes_is_a_change(api):
    choose(api, "home", "even")
    api.post("/api/home/config", {"taps": 250})
    assert api.get("/api/gifts/choice")["changed"] is True and api.get("/api/gifts/choice?game=lamp")["changed"] is False
    api.post("/api/home/config", {"taps": 0})
    assert api.get("/api/gifts/choice")["changed"] is False, "likes that are off stay off with every preset"


def test_of_two_with_the_same_gifts_the_one_that_was_pressed_is_lit(api):
    own = api.post("/api/gifts/presets", {"do": "save", "preset": {**giftsets.READY[1], "name": "Mine"}})["own"][0]["id"]
    assert choose(api, "home", own)["preset"] == own and api.get("/api/gifts/choice?game=lamp")["preset"] == own
    assert choose(api, "home", "even")["preset"] == "even"
    assert api.post("/api/gifts/choice", {"id": own, "games": ["home", "nonsense"]})["pressed"] == {"home": own, "shine": "even", "lamp": "even"}      # pressed in the dashboard
    assert api.get("/api/gifts/choice")["preset"] == own
    api.post("/api/gifts/presets", {"do": "remove", "id": own})
    assert api.get("/api/gifts/choice")["preset"] == "even"


def test_what_does_not_exist_changes_nothing(api, sockets):
    before, page = configs(api), sockets("dashboard")
    for wrong in ({"game": "home", "id": "nope"}, {"game": "home"}, {"game": "home", "id": ""}, {"game": "clash", "id": "busy"}, {"id": "busy"}, {"game": ["home"], "id": "busy"}, {"game": "home", "id": ["busy"]}):
        assert api.post("/api/gifts/choose", wrong)["success"] is False, wrong
    assert api.get("/api/gifts/choice?game=clash") == {"success": False, "error": "Unknown game."}
    assert configs(api) == before and [name for name, _data in page.events() if name != "app_version"] == []
    with app.app_context():
        assert cfg_get("gift_choice") == {}


def test_the_window_of_a_game_hears_it(api, sockets):
    page = sockets("overlay")
    choose(api, "home", "big")
    told = [name for name, data in page.events() if name.endswith("_updated") and data.get("event") == "config"]
    assert told == ["home_updated", "shine_updated", "lamp_updated"]
