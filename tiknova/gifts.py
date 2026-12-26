"""The gift catalogue: every TikTok gift the app has seen, with its picture and price.

It fills up by itself from every gift that arrives on a stream, and with
TikTok's own list whenever that can be read. It feeds the gift browser and
the gift name pickers. The streamer's own presets (which gift does what in the
games they play themselves) are kept here as well.
"""
import re
import secrets
import threading
import time

from flask import request

from .core import app, as_int, body, cfg_get, cfg_set, emit, fail, logger, ok

LIST_SECONDS = 3 * 86400          # how often TikTok's list is asked for
RETRY_SECONDS, CLICK_SECONDS = 3600, 60      # after a list that did not come: when it is asked for again by itself, and when the streamer looks at gifts
LIST_LEAST = 100                  # TikTok lists about a thousand gifts. An answer with fewer prices than this is a broken one: what is in it is taken, and the list is asked for again

# What the gifts of the presets (static/js/gift_sets.js) and those named most often cost: read from TikTok's list on 26 Dec 2026.
# It counts only until that list has been read here, and when it does not come.
KNOWN = {"Rose": 1, "TikTok": 1, "GG": 1, "Ice Cream Cone": 1, "Heart Me": 1, "Finger Heart": 5, "Perfume": 20, "Doughnut": 30, "Paper Crane": 99, "Hand Heart": 100, "Confetti": 100,
         "Boxing Gloves": 299, "Corgi": 299, "Money Gun": 500, "Swan": 699, "Train": 899, "Galaxy": 1000, "Whale Diving": 2150, "Motorcycle": 2988, "Flying Jets": 5000, "Sports Car": 7000,
         "Lion": 29999, "TikTok Universe": 44999}

RENAMED = {"hand hearts": "hand heart"}      # TikTok gives a gift another name now and then; what a streamer has set with the old one goes on working

_lock = threading.Lock()


def _said(name) -> str:
    """A name as it is stored. TikTok writes a few with two spaces or with one at the end."""
    return " ".join(str(name or "").split())[:60].strip()


def key(name) -> str:
    """What a gift is compared by: capital letters and spaces too many do not count, and an old name is as good as the new one."""
    name = _said(name).lower()
    return RENAMED.get(name, name)


_TABLE = {key(name): {"name": name, "coins": coins, "image_url": ""} for name, coins in KNOWN.items()}


def about(name, catalog: dict | None = None) -> dict:
    """What is known of a gift: TikTok's present name for it, its price (0: nobody knows it) and its picture. Whoever asks
    for several gifts reads the catalogue once and hands it over. Needs an app context."""
    seen, table = (cfg_get("gift_catalog") if catalog is None else catalog).get(key(name)) or {}, _TABLE.get(key(name)) or {}
    return {"name": seen.get("name") or table.get("name") or _said(name), "coins": seen.get("coins") or table.get("coins") or 0, "image_url": seen.get("image_url") or ""}


def price(name) -> int | None:
    """What a gift costs, None if nobody knows: that is not the same as nothing."""
    return about(name)["coins"] or None


def shown(name) -> str:
    """A gift as TikTok writes it now, also when it was set with its old name."""
    return about(name)["name"]


def _picture(link: str) -> str:
    """Which picture a link leads to, whichever server it names."""
    return link.split("://", 1)[-1].partition("/")[2]


def remember(name: str, image_url: str = "", coins: int = 0) -> None:
    """Add or refresh one gift. Needs an app context."""
    at = key(name)
    if not at:
        return
    with _lock:
        catalog = cfg_get("gift_catalog")
        known = catalog.get(at) or {}
        if _picture(image_url) == _picture(known.get("image_url", "")):
            image_url = known.get("image_url", "")       # from another of TikTok's servers this time: not worth writing the whole list down again
        # TikTok has a few gifts of the same name that cost much less. One of them must not make the dear one cheap, or a gift for one coin
        # would set off what that one is set for (hosted.by_worth). When TikTok lowers a price, its list says so.
        entry = {"name": _present(name), "image_url": image_url or known.get("image_url", ""), "coins": max(coins, known.get("coins", 0))}
        if known != entry:
            catalog[at] = entry
            cfg_set("gift_catalog", catalog)


def _present(name) -> str:
    """The name TikTok uses now: some countries may still send the old one."""
    return _TABLE[key(name)]["name"] if _said(name).lower() in RENAMED else _said(name)


def tidy() -> None:
    """A catalogue from before TikNova 2.4.3 can have a gift a second time, under its old name or with two spaces in it, and the
    only picture there is may stand there. Runs at every start. Needs an app context."""
    with _lock:
        stored = cfg_get("gift_catalog")
        catalog = {at: gift for at, gift in stored.items() if at == key(at)}
        for at, gift in stored.items():
            if at != key(at):
                known = catalog.get(key(at)) or {}
                catalog[key(at)] = {"name": known.get("name") or _present(at if at in RENAMED else gift.get("name")), "image_url": known.get("image_url") or gift.get("image_url", ""), "coins": known.get("coins") or gift.get("coins", 0)}
        if catalog != stored:
            cfg_set("gift_catalog", catalog)


_asked_at = _tried_at = 0.0       # when the list was asked for, and when for the last time without a click of the streamer


def list_is_due(clicked: bool = False) -> bool:
    """Whether it is time to ask TikTok for its gift list. After one that did not come it says so once an hour, and once a
    minute when the streamer looks at gifts (``clicked``). The two do not count for each other: most streamers look at their
    gifts shortly before the LIVE, and with the LIVE the list may come after all."""
    global _asked_at, _tried_at
    with app.app_context():
        read_at = cfg_get("gift_list", {"at": 0})["at"]
    now = time.time()
    if now - read_at < LIST_SECONDS or now - _asked_at < CLICK_SECONDS or not clicked and now - _tried_at < RETRY_SECONDS:
        return False
    _asked_at = now
    if not clicked:
        _tried_at = now
    return True


def _found(data) -> list[dict]:
    """The gifts in TikTok's answer, wherever they stand in it: whatever has a name and a price in coins, called as in its messages."""
    if isinstance(data, list):
        return [gift for part in data for gift in _found(part)]
    if not isinstance(data, dict):
        return []
    if isinstance(data.get("name"), str) and "diamond_count" in data:
        image = data.get("image") if isinstance(data.get("image"), dict) else {}
        links = image.get("url_list")
        return [{"name": _said(data["name"]), "coins": as_int(data["diamond_count"], 0, 0), "everywhere": bool(data.get("is_global_gift")),
                 "image_url": str(links[0]) if isinstance(links, list) and links else ""}]
    return [gift for part in data.values() for gift in _found(part)]


def learn(data) -> int:
    """Take TikTok's gift list into the catalogue. What was seen on a stream keeps its picture. Some names stand in the list
    twice with different prices; the gift that is sold in every country is the one viewers mean, and of two such the dearer one
    (``remember`` says why). Needs an app context."""
    found: dict[str, dict] = {}
    for gift in _found(data)[:5000]:
        at = key(gift["name"])
        if at and (at not in found or (gift["everywhere"], gift["coins"]) > (found[at]["everywhere"], found[at]["coins"])):
            found[at] = gift
    if not found:
        logger.info("TikTok's gift list had no gifts in it")
        return 0
    with _lock:
        catalog = cfg_get("gift_catalog")
        for at, gift in found.items():
            known = catalog.get(at) or {}
            catalog[at] = {"name": _present(gift["name"]), "image_url": known.get("image_url") or gift["image_url"], "coins": gift["coins"] or known.get("coins", 0)}
        cfg_set("gift_catalog", catalog)
        if sum(1 for gift in found.values() if gift["coins"]) >= LIST_LEAST:
            cfg_set("gift_list", {"at": time.time()})
    emit("gift_catalog", {"gifts": len(catalog)}, to="dashboard")
    logger.info("TikTok's gift list was read: %d gifts", len(found))
    return len(found)


def all_gifts() -> list[dict]:
    return sorted(cfg_get("gift_catalog").values(), key=lambda g: (g["coins"], g["name"].lower()))


@app.route("/api/gifts")
def api_gifts():
    """``gifts``: what was seen and what TikTok lists. ``known``: the small table, for prices while there is no list."""
    return ok(gifts=all_gifts(), known=list(_TABLE.values()))


# ── The streamer's own presets ───────────────────────────────────────────────
# A preset says for every step, from the weakest help to the worst trouble, which gift it takes, and how many likes send a
# viewer's own helper. TikNova's own ones are in static/js/gift_sets.js. The page puts a preset into a game with that game's own
# settings, so nothing here changes a game.

STEPS = ("help1", "help2", "help3", "help4", "trouble1", "trouble2", "trouble3", "trouble4", "trouble5", "trouble6")
GAMES = ("home", "shine", "lamp")              # the games in which gifts help or make trouble (hosted.py)
PRESETS_MOST = 30
_keeping = threading.Lock()


def presets() -> dict:
    """``own``: the streamer's presets. ``before``: what each game had before a preset was pressed for it. Needs an app context."""
    return cfg_get("gift_presets", {"own": [], "before": {}})


def clean_preset(raw) -> dict:
    """A preset as it is stored. A gift stands in it once: a game refuses the whole list if one gift is to do two things."""
    raw, steps, taken = raw if isinstance(raw, dict) else {}, {}, set()
    for step in STEPS:
        name = _said(raw.get(step))
        steps[step] = "" if key(name) in taken else name
        taken.add(key(name))
    return {"name": _said(raw.get("name")), "taps": as_int(raw.get("taps"), 100, 0, 100000), **steps}


def clean_presets(stored: dict) -> dict:
    """The presets of a setup file, which may have been written by hand: every one has a name, and a number like those given
    here. The page calls its own presets by words ("busy", "before"), so no other id may come in."""
    own: dict[str, dict] = {}
    for raw in stored.get("own", []):
        number = str(raw.get("id") or "")
        if _said(raw.get("name")):
            own[number if re.fullmatch(r"[0-9a-f]{8}", number) and number not in own else secrets.token_hex(4)] = clean_preset(raw)
    return {"own": [{"id": number, **preset} for number, preset in own.items()], "before": {game: clean_preset(raw) for game, raw in stored.get("before", {}).items() if game in GAMES}}


def joined(here: list[dict], theirs: list[dict]) -> tuple[list[dict], int]:
    """The streamer's presets with those of a file behind them, and how many of these there was no room for. Nothing of the
    streamer's is replaced: a preset that was changed here since the file was written comes back beside the changed one."""
    def what(preset):
        return {name: value for name, value in preset.items() if name != "id"}
    own, no_room = list(here), 0
    for one in theirs:
        if any(what(mine) == what(one) for mine in own):
            continue                                         # the file was loaded before
        if len(own) >= PRESETS_MOST:
            no_room += 1
        else:
            own.append({**one, "id": secrets.token_hex(4)} if any(mine["id"] == one["id"] for mine in own) else one)
    return own, no_room


def _change(kept: dict, data: dict) -> str | None:
    """One thing the streamer does with the presets. Returns what is wrong with it."""
    what, own, name = data.get("do"), kept["own"], _said(data.get("name"))
    place = next((n for n, one in enumerate(own) if one["id"] == data.get("id")), None)
    if what == "before" and data.get("game") in GAMES and isinstance(data.get("preset"), dict):
        kept["before"][data["game"]] = clean_preset(data["preset"])
    elif what == "save":
        preset = clean_preset(data.get("preset"))
        if not preset["name"]:
            return "Give the preset a name."
        if place is not None:
            own[place] = {"id": own[place]["id"], **preset}
        elif len(own) >= PRESETS_MOST:
            return "There can be up to 30 presets. Delete one first."
        else:                                                # also one that was deleted in another window meanwhile: the mixture is not lost
            own.append({"id": secrets.token_hex(4), **preset})
    elif what in ("rename", "remove"):
        if place is None:
            return "There is no preset with that name."
        if what == "remove":
            del own[place]
        elif not name:
            return "Give the preset a name."
        else:
            own[place]["name"] = name
    else:
        return "Unknown action."
    return None


@app.route("/api/gifts/presets", methods=["GET", "POST"])
def api_gifts_presets():
    if request.method == "GET":
        return ok(**presets())
    with _keeping:                                           # two windows of the dashboard may save at the same moment
        kept = presets()
        problem = _change(kept, body())
        if problem:
            return fail(problem)
        cfg_set("gift_presets", kept)
    emit("gift_presets", kept, to="dashboard")
    return ok(**kept)
