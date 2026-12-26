"""A gift preset chosen from the Companion: which preset a game follows, and putting another one into it.

In the dashboard the page does this (static/js/dashboard/giftsets.js): it sends a game the gifts of a preset one by one. A phone may not, because
whoever can send a gift can send any gift. So the phone names a game and a preset, and the rest happens here, by the same rules as in
static/js/gift_sets.js; tests/test_giftsets.py asks both and compares. Making, renaming and deleting presets stays in gifts.py.

Two things the page of the dashboard knows are kept here as well, so that the phone goes by them: whether a preset counts "for all games", and
which preset was pressed last for a game. That one is lit if two of them have the same gifts.
"""
from math import log

from flask import request

from . import arcade, gifts, home, lamp, shine
from .core import app, body, cfg_get, cfg_set, emit, fail, ok

# TikNova's own presets, the same as in static/js/gift_sets.js: likes for a viewer's own helper, and the gifts in the order of gifts.STEPS.
SETS = {
    "busy": (100, ("Rose", "Finger Heart", "Doughnut", "Galaxy", "TikTok", "Ice Cream Cone", "GG", "Perfume", "Hand Heart", "Lion")),
    "even": (200, ("Rose", "Doughnut", "Paper Crane", "Money Gun", "TikTok", "Perfume", "Hand Heart", "Boxing Gloves", "Swan", "Whale Diving")),
    "earn": (300, ("Finger Heart", "Paper Crane", "Corgi", "Galaxy", "Perfume", "Hand Heart", "Boxing Gloves", "Swan", "Whale Diving", "Flying Jets")),
    "big": (500, ("Doughnut", "Corgi", "Galaxy", "Motorcycle", "Hand Heart", "Boxing Gloves", "Swan", "Whale Diving", "Flying Jets", "Lion")),
}
READY = tuple({"id": number, "name": "", "taps": taps, **dict(zip(gifts.STEPS, names))} for number, (taps, names) in SETS.items())      # what they are called says the page
BEFORE = "before"                    # the id of what a game had before a preset was pressed for it
TROUBLES = tuple(step for step in gifts.STEPS if step.startswith("trouble"))
CONFIG = {"home": home.game.config, "shine": shine.game.config, "lamp": lamp.config}
EFFECTS = {                          # step -> effect. Lamplighter has five troubles: it leaves out the third step
    "home": dict(zip(gifts.STEPS, home.HELP + home.TROUBLE)),
    "shine": dict(zip(gifts.STEPS, shine.HELP + shine.TROUBLE)),
    "lamp": dict(zip([step for step in gifts.STEPS if step != "trouble3"], lamp.HELP + lamp.TROUBLE)),
}


def noted() -> dict:
    """``all``: whether a preset counts for all games. ``pressed``: the preset that was pressed last, for each game. Needs an app context."""
    return cfg_get("gift_choice", {"all": True, "pressed": {}})


def _gifts(game: str, settings: dict) -> dict:
    """The gifts of a game, seen as a preset: only the steps the game has."""
    return {step: str(settings["gift_" + effect] or "").strip() for step, effect in EFFECTS[game].items()}


def _same(one: dict, now: dict) -> bool:
    return all(gifts.key(one[step]) == gifts.key(name) for step, name in now.items())


def _whole(now: dict, settings: dict, like: dict, catalog: dict) -> dict:
    """The same with all ten steps, as a preset is kept. What the game does not have comes from ``like``, the preset it follows. If that gift does
    something else here already, the step gets a free trouble that costs about as much as the steps beside it. Needs an app context."""
    def cost(name) -> int:
        return gifts.about(name, catalog)["coins"] if name else 0

    whole = {"taps": settings.get("taps", like.get("taps", 100)), **now}
    for at, step in enumerate(gifts.STEPS):
        if step in now:
            continue
        taken = {gifts.key(whole[other]) for other in gifts.STEPS if whole.get(other)}
        whole[step] = like[step]
        if gifts.key(like[step]) in taken:
            near = [coins for other in gifts.STEPS[max(at - 1, 0):at + 2] if other != step and (coins := cost(whole.get(other)))]
            middle = sum(log(coins) / len(near) for coins in near)
            free = [one[trouble] for one in READY for trouble in TROUBLES if gifts.key(one[trouble]) not in taken]
            whole[step] = min(free, key=lambda name: abs(log(cost(name) or 1) - middle), default="")
    return gifts.clean_preset(whole)


def _follows(now: dict, sets: list[dict], pressed: str) -> tuple[dict | None, int]:
    """The preset these gifts follow, and in how many steps they differ from it. Whoever shares less than half of its gifts with every preset has
    a mixture of their own: None. If two fit alike, the one that was pressed counts."""
    best, least = None, len(now) + 1
    for one in sets:
        differs = sum(gifts.key(one[step]) != gifts.key(name) for step, name in now.items())
        if differs < least or differs == least and one["id"] == pressed:
            best, least = one, differs
    return (best, least) if least <= len(now) / 2 else (None, 0)


def _before(game: str, kept: dict, now: dict) -> dict | None:
    """What the game had before a preset was pressed, unless it has just that now."""
    before = kept["before"].get(game)
    return before if before and not _same(before, now) else None


def public(game: str) -> dict:
    """What the Companion shows for one game: the presets with the price of their cheapest and their dearest gift (0: nobody knows it), and which
    one is followed. Needs an app context."""
    kept, note, now, catalog = gifts.presets(), noted(), _gifts(game, CONFIG[game]()), cfg_get("gift_catalog")
    follows, differs = _follows(now, [*READY, *kept["own"]], note["pressed"].get(game, ""))
    before, likes = _before(game, kept, now), CONFIG[game]().get("taps")      # likes that are off stay off with every preset, so that is no change

    def shown(number: str, name: str, one: dict) -> dict:
        prices = [price for step in now if one[step] and (price := gifts.about(one[step], catalog)["coins"])]
        return {"id": number, "name": name, "least": min(prices, default=0), "most": max(prices, default=0)}
    return {"game": game, "all": note["all"], "preset": follows["id"] if follows else "", "changed": differs > 0 or bool(follows and likes and likes != follows["taps"]), "mixture": follows is None and any(now.values()),
            "sets": [shown(one["id"], one["name"], one) for one in (*READY, *kept["own"])] + ([shown(BEFORE, "", before)] if before else [])}


def choose(game: str, number: str) -> bool:
    """Put a preset into this game, or into all of them. A game that had a mixture of the streamer's own keeps it as "What you had before", and that
    is what every game gets back by itself. False if there is no such preset. Needs an app context."""
    with gifts._keeping:                                     # the presets and their games change in one piece: two devices may press at the same moment
        kept, note, plan, stored = gifts.presets(), noted(), [], False
        sets = [*READY, *kept["own"]]
        for one in (game, *(other for other in gifts.GAMES if note["all"] and other != game)):
            settings = CONFIG[one]()
            now = _gifts(one, settings)
            wanted = _before(one, kept, now) if number == BEFORE else next((preset for preset in sets if preset["id"] == number), None)
            if wanted:
                plan.append((one, wanted, settings, now))
        if not plan:
            return False
        for one, wanted, settings, now in plan:
            if any(now.values()) and not any(_same(preset, now) for preset in sets):
                follows, _differs = _follows(now, sets, note["pressed"].get(one, ""))
                kept["before"][one] = _whole(now, settings, follows or {**_gifts("home", CONFIG["home"]()), "taps": CONFIG["home"]()["taps"]}, cfg_get("gift_catalog"))
                stored = True
            note["pressed"][one] = number
        if stored:
            cfg_set("gift_presets", kept)
        cfg_set("gift_choice", note)
        for one, wanted, settings, _now in plan:
            likes = {"taps": wanted["taps"]} if settings.get("taps") else {}      # likes that were switched off stay off
            arcade.put(one, {**{"gift_" + effect: wanted[step] for step, effect in EFFECTS[one].items()}, **likes})
    if stored:
        emit("gift_presets", kept, to="dashboard")
    emit("gift_choice", {**note, "games": [one for one, *_rest in plan]}, to="dashboard")
    return True


@app.route("/api/gifts/choice", methods=["GET", "POST"])
def api_gifts_choice():
    """GET, for the Companion: the presets for ``?game=``. POST, from the dashboard: how its switch stands {all}, or which preset was pressed there {id, games}."""
    if request.method == "GET":
        game = request.args.get("game", "home")
        return ok(**public(game), pressed=noted()["pressed"]) if game in gifts.GAMES else fail("Unknown game.", 404)
    data = body()
    with gifts._keeping:
        note = noted()
        if "all" in data:
            note["all"] = bool(data["all"])
        if isinstance(data.get("id"), str) and isinstance(data.get("games"), list):
            note["pressed"].update({game: data["id"][:20] for game in gifts.GAMES if game in data["games"]})
        cfg_set("gift_choice", note)
    emit("gift_choice", {**note, "games": []}, to="dashboard")
    return ok(**note)


@app.route("/api/gifts/choose", methods=["POST"])
def api_gifts_choose():
    """{game, id}: a preset for this game, or for all of them if the dashboard says so."""
    data = body()
    game = data.get("game")
    if game not in gifts.GAMES:
        return fail("Unknown game.", 404)
    if not choose(game, str(data.get("id") or "")):
        return fail("There is no preset with that name.", 404)
    return ok(**public(game))
