"""The levels of VacuumAdventure that are sold: what this computer may play, and getting it from the project's shop.

Living room and garden are part of the app. Every other level is a pack the shop's server hands out to whoever has it:

* **bought**: a Ko-fi purchase comes with a code. A code holds levels, levels still to choose, or all levels. For every level it
  holds the server signs a proof that names this installation. A level that was bought stays: a proof is good for ever here,
  and only disappears when the server, asked anew, no longer knows of the purchase.
* **membership**: the code of a Ko-fi membership comes with a supporter key that runs until the paid time is over. While it
  runs every level is open; after that the levels that were not bought are closed again.

Everything is checked on this computer, with the public halves of the project's keys, so what is there can be played without
a connection. A pack is only unpacked if the signed list names exactly its contents. The shop is asked when somebody looks at the
levels in the dashboard (for the list with the prices, which says nothing about who asks: the first time after every start, then
once an hour at most) and when a code is redeemed, and from then on once a day; before that this module talks to nobody.

**Everything that is sold can change without a new version of the app.** The signed list names a checksum for every pack: a level
that was made better is fetched again, by everybody who has it. A pack that needs a newer game than this one waits, and the old one
stays. A level that is newer than the app brings its name, its picture and its texts in the list too (``levels_cards``), so it can be
bought and played at once, and whoever has them all gets it by themselves. The list also brings the prices, the Ko-fi items and where
the app of its own can be downloaded. It is kept as it came, with its signature (LIST), so that nothing is missing without a connection.

A copy that runs from the source with the levels beside it (paid/home, see scripts/home_levels.py) has them all open.
"""
import hashlib
import json
import os
import re
import shutil
import threading
import time
import zipfile
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import requests
from flask import Response, abort, send_from_directory

from . import ed25519, i18n, levels_cards, paths
from . import levels_info as info
from .core import VERSION, app, body, cfg_get, cfg_set, emit, fail, logger, ok
from .program import THIS

STORE = "home_levels"
FRESH = {"owner": "", "seed": "", "proofs": [], "credits": 0, "member": False, "key": "", "checked": 0.0, "shop": {}, "looked": 0.0}      # the codes themselves are not kept: the token stands for them
WORKSHOP = Path(paths.RESOURCE_DIR) / "paid" / "home"           # the owner's own copy of the levels: in no release and not in the repository
PACKS = Path(paths.DATA_DIR) / "levels" / "home"
LIST = Path(paths.DATA_DIR) / "levels" / "list.json"            # the shop's signed list as it came last
FREE_FILES = Path(paths.resource("static", "models", "home"))
TIMEOUT, PACK_TIMEOUT = 20, 120
MOST_JSON, MOST_PACK, MOST_FILES = 8 * 1024 * 1024, 80 * 1024 * 1024, 1000        # up to 2.4.3 the apps read 2 MB of an answer
NEW_FOR = 7 * 86400                                             # seconds a level is marked as new after the day it came out
LOOK_EVERY = 3600                                               # seconds between asking the shop what there is while somebody looks at the levels
CHECK_EVERY, RENEW_WITHIN, TRIES = 24 * 3600, 10 * 86400, 4    # seconds between looking after what was bought; how long before its end a membership is renewed; how often a pack is tried again after half an hour
_CODE = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
_PROOF = re.compile(rb'\{"v":1,"inst":"([A-Za-z0-9_-]{43})","item":"level:([a-z0-9-]{1,40})","iat":(\d{1,12}),"exp":(\d{1,12})\}\Z')
_KEY = re.compile(rb'\{"v":1,"id":"([0-9a-f]{16})","exp":([1-9]\d{0,11})\}\Z')
_FILE = re.compile(r"(?!.*\.\.)(?:js/home_[a-z0-9_]+(?:\.kit)?\.js|sounds/home-[a-z0-9-]+\.mp3|(?:look|things|light)/[\w.-]+(?:/[\w.-]+)?)\Z")

_lock = threading.RLock()
_fetching = threading.Lock()                                    # one download at a time
_busy = {"level": "", "done": 0, "of": 0, "error": ""}
_seen = {"late": 0, "tried": frozenset(), "failed": {}, "replaced": 0, "looked": False}        # levels that need a newer app; what is missing and does not have to be asked for before the next daily look; how often in a row a pack did not arrive; packs that were replaced since the start; whether the shop's list came since then
order: tuple = info.FREE                                        # the levels this app was made with, set by tiknova/home.py; ``every`` knows the later ones too
clock = time.time                                               # tests put their own clock here


LATER = "The shop does not have this yet. Try again later."


class ShopError(RuntimeError):
    """Something the streamer can be told in plain words."""


class Offline(ShopError):
    """The shop cannot be reached at all: asking for the next thing would only take as long again."""


# ── What the project has signed ─────────────────────────────────────────────
@lru_cache(maxsize=512)
def _signed(prefix: str, text: str, key: str) -> bytes | None:
    """What a signed text says, if it was signed with this key."""
    parts = text[len(prefix):].split(".") if text.startswith(prefix) and len(text) < 600 else ()
    if len(parts) != 2:
        return None
    payload, signature, public = ed25519.unb64(parts[0]), ed25519.unb64(parts[1]), ed25519.unb64(key)
    return payload if payload and signature and public and ed25519.verify(public, payload, signature) else None


def proven(proof, installation: str) -> str:
    """The level a proof of a purchase is for ("all": every level), or "". Its end does not matter: what was bought stays."""
    said = _signed("psrpt-o1.", proof, info.PROOF_KEY) if isinstance(proof, str) else None
    match = _PROOF.match(said) if said else None
    return match.group(2).decode() if match and match.group(1).decode() == installation else ""


def paid_until(key) -> int:
    """Until when a supporter key runs, or 0 if it is none of the project's."""
    said = _signed("psrpt-s1.", key.strip(), info.SUPPORTER_KEY) if isinstance(key, str) else None
    match = _KEY.match(said) if said else None
    return int(match.group(2)) if match else 0


# ── What is kept ─────────────────────────────────────────────────────────────
def _kept() -> dict:
    return cfg_get(STORE, FRESH)


@lru_cache(maxsize=4)
def _installation(seed: str) -> str:
    raw = ed25519.unb64(seed)
    return ed25519.b64(ed25519.public(raw)) if raw and len(raw) == 32 else ""


def _change(**changes) -> dict:
    with _lock:
        kept = {**_kept(), **changes}
        cfg_set(STORE, kept)
        return kept


def _named() -> dict:
    """What is kept, with a token and a key pair of this installation: made when the first code is redeemed."""
    with _lock:
        kept = _kept()
        if not kept["owner"] or not _installation(kept["seed"]):
            kept = _change(owner=ed25519.b64(os.urandom(32)), seed=ed25519.b64(ed25519.new_seed()))
        return kept


# ── What there is ───────────────────────────────────────────────────────────
def _checked(said: dict) -> dict | None:
    """What the shop's list says, or None if the project has not signed it."""
    text, signature, public = str(said.get("list") or ""), ed25519.unb64(said.get("sig")), ed25519.unb64(info.PACK_KEY)
    return json.loads(text) if signature and public and ed25519.verify(public, text.encode(), signature) else None


@lru_cache(maxsize=2)
def _read_signed(file: str, *_changed) -> tuple:
    """({level: what the list says about it}, {level: its card}) of the list that was kept, if it is signed and for this version of the game."""
    listed = _checked(json.loads(Path(file).read_text(encoding="utf-8")))
    if not listed or listed.get("engine") != info.ENGINE:
        return {}, {}
    entries = {entry["id"]: entry for entry in listed["levels"]}
    cards = {level: levels_cards.read(entry.get("card")) for level, entry in entries.items() if levels_cards.ID.match(level)}
    return entries, {level: card for level, card in cards.items() if card}


def _listed() -> tuple:
    try:
        there = LIST.stat()
        return _read_signed(str(LIST), there.st_mtime_ns, there.st_size, info.PACK_KEY)
    except (OSError, ValueError):
        return {}, {}


def _keep(said: dict) -> None:
    """The list stays as it came. Without space for it the levels that are newer than the app are missing, nothing else."""
    text = json.dumps({"list": said["list"], "sig": said["sig"]})
    try:
        if LIST.is_file() and LIST.read_text(encoding="utf-8") == text:
            return
        LIST.parent.mkdir(parents=True, exist_ok=True)
        fresh = LIST.with_suffix(".new")
        fresh.write_text(text, encoding="utf-8")
        os.replace(fresh, LIST)
    except OSError as error:
        logger.warning("VacuumAdventure: the shop's list could not be kept: %s", error)


@lru_cache(maxsize=64)
def _drawn_up(level: str, *_changed) -> dict | None:
    try:
        return levels_cards.read(levels_cards.draw_up(WORKSHOP / "cards", level))
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError) as error:      # it is being written
        logger.warning("VacuumAdventure: the card of %s cannot be read yet: %r", level, error)
        return None


def _workshop_cards() -> dict:
    """The cards of the owner's copy, as they are written there now."""
    folder = WORKSHOP / "cards"
    levels = [level for level in _workshop_list() if (folder / f"{level}.json").is_file() and (folder / f"{level}.webp").is_file()]
    drawn = {level: _drawn_up(level, *((folder / (level + kind)).stat().st_mtime_ns for kind in (".json", ".webp"))) for level in levels}
    return {level: card for level, card in drawn.items() if card}


def newer() -> dict:
    """The levels that came after this app, with what they say about themselves: {level: card}."""
    return {level: card for level, card in {**_listed()[1], **_workshop_cards()}.items() if level not in order}


def every() -> tuple:
    """All levels there are, in the order of the tour: those this app was made with, then those that came later."""
    return (*order, *newer())


def about(level: str) -> dict:
    """For the game's page, which has the words of the levels it was made with: {"card": …} for one that came later, in the language of the audience."""
    card = newer().get(level)
    return {"card": levels_cards.about(card, i18n.audience())} if card else {}


def face(level: str) -> dict:
    """How a level looks when the chat votes for the next one: its picture, and for one that came later its name as well."""
    card = newer().get(level)
    return {"picture": f"/levels/home/{level}/picture?{card['mark']}", "name": levels_cards.about(card, i18n.audience())["name"]} if card else {"picture": f"/static/img/levels/{level}.webp"}


def waits(level: str) -> bool:
    """Whether a level cannot be here before the app is updated: it needs something this version of the game does not have."""
    return not ready(level) and _listed()[0].get(level, {}).get("needs", 1) > info.GAME


def fresh(level: str) -> bool:
    """Whether it came out within the last seven days: the shop's list says when ("since", the day in UTC; a level that was there from the start has none)."""
    try:
        since = datetime.strptime(_listed()[0].get(level, {}).get("since") or "", "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp()
    except (TypeError, ValueError):
        return False
    return -86400 <= clock() - since < NEW_FOR                  # a clock that is a little behind does not hide it


def shots(level: str) -> int:
    """How many large pictures of it the game's website has (levels_info.MEDIA): the shop's list says so."""
    many = _listed()[0].get(level, {}).get("shots")
    return many if type(many) is int and 0 < many <= 12 else 0


# ── What may be played ──────────────────────────────────────────────────────
def bought() -> set:
    """The levels that were bought for good. Needs an app context, like everything that reads what is kept."""
    kept = _kept()
    names = {proven(proof, _installation(kept["seed"])) for proof in kept["proofs"]} if kept["proofs"] else set()
    return set(every()) if "all" in names else names & set(every())


def member() -> int:
    """Until when the membership runs; 0 if there is none or it is over."""
    until = paid_until(_kept()["key"])
    return until if until > clock() else 0


def may(level: str) -> bool:
    return level in info.FREE or _workshop(level) or level in bought() or bool(member())


def _workshop(level: str) -> bool:
    return level in _workshop_list()


def _workshop_list() -> dict:
    file = WORKSHOP / "levels.json"
    try:
        return _read_list(str(file), file.stat().st_mtime) if not paths.IS_FROZEN else {}
    except OSError:
        return {}


@lru_cache(maxsize=2)
def _read_list(file: str, _changed: float) -> dict:
    return json.loads(Path(file).read_text(encoding="utf-8"))["levels"]


def _pack(level: str) -> dict | None:
    """What was unpacked for a level: {"sha256", "files"}, or None if it is not here or was made for another version of the game."""
    try:
        file = PACKS / level / "pack.json"
        held = _read_pack(str(file), file.stat().st_mtime)
    except (OSError, ValueError):
        return None
    return held if held.get("engine") == info.ENGINE else None


@lru_cache(maxsize=256)
def _read_pack(file: str, _changed: float) -> dict:
    return json.loads(Path(file).read_text(encoding="utf-8"))


def ready(level: str) -> bool:
    """Whether the files of a level are on this computer."""
    return level in info.FREE or _workshop(level) or _pack(level) is not None


def playable() -> tuple:
    """The levels a round can be played in, in the order of the tour."""
    mine, all_open = bought(), bool(member())
    return tuple(level for level in every() if level in info.FREE or _workshop(level) or ((all_open or level in mine) and _pack(level) is not None))


def public() -> dict:
    """What the dashboard shows. Nothing in it is a secret."""
    mine, until, kept, later, language = bought(), member(), _kept(), newer(), i18n.language()
    shown = []
    for level in every():
        state = "free" if level in info.FREE else "yours" if level in mine or _workshop(level) else "member" if until else "locked"
        said = levels_cards.about(later[level], language) if level in later else {}      # the dashboard has no tile for it yet
        shown.append({"id": level, "state": state, "ready": ready(level), "waits": waits(level), "new": fresh(level), "shots": shots(level),
                      **({"name": said["name"], "line": said["line"], "told": said["told"], "picture": f"/levels/home/{level}/picture?{later[level]['mark']}"} if said else {})})
    return {"levels": shown, "credits": kept["credits"], "redeemed": bool(kept["owner"]), "member": until, "ended": 0 if until else paid_until(kept["key"]),
            **info.shop(kept["shop"]), "membership": info.KOFI_MEMBER, "media": info.MEDIA, "busy": dict(_busy), "late": _seen["late"], "own": bool(_workshop_list())}


def tell() -> None:
    emit("home_levels_updated", public())


# ── Talking to the shop ─────────────────────────────────────────────────────
def _headers() -> dict:
    return {"User-Agent": THIS.name + "/" + VERSION}


def _answer(response, of_code: bool = False) -> dict:
    try:
        said = json.loads(response.content[:MOST_JSON].decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        said = None
    if not isinstance(said, dict):
        raise ShopError("The shop gave no answer. Try again later.")
    if response.status_code != 200 or not said.get("ok"):
        raise ShopError(_words(said, response.status_code, of_code))
    return said


def _words(said: dict, status: int, of_code: bool = False) -> str:
    """The server's refusals in the app's own words, so that they are translated; what is new there is passed on as it is."""
    known = {"full": "This code is in use in six places already: every app on every computer counts. Remove one of them first.", "replaced": "This code was replaced by a new one that was sent by e-mail. Enter the newest one.",
             "none": "This code has no levels left to choose.", "covered": "You have this level already.", "rate_limited": "That was enough for today. Try again tomorrow.",
             "again": "This code was just used somewhere else. Try again."}
    if said.get("code") in known:
        return known[said["code"]]
    if status == 404:
        return "This code is not known. Check it against the e-mail." if of_code else LATER
    if said.get("error") == "unknown action":                   # the shop runs an older version than this app
        return LATER
    return str(said.get("error") or "The shop gave no answer. Try again later.")[:300]


def _ask(action: str, **fields) -> dict:
    try:
        return _answer(requests.post(info.SHOP, data={"v": "1", "action": action, **fields}, headers=_headers(), timeout=TIMEOUT), of_code=action in ("peek", "redeem"))
    except requests.RequestException as error:
        raise Offline("The shop cannot be reached. Check the connection and try again.") from error


def code_of(text) -> str:
    """A code as it is written ("ABCD-EFGH-JKLM-NPQR"), or "" if this is none."""
    letters = re.sub(r"[\s-]", "", str(text or "")).upper()
    return "-".join(letters[i:i + 4] for i in range(0, 16, 4)) if len(letters) == 16 and all(letter in _CODE for letter in letters) else ""


def _take(said: dict) -> None:
    """Keep what the shop says this installation has: the proofs, the levels still to choose, the membership and its key."""
    with _lock:
        kept = _kept()
        changes = {"checked": clock(), "credits": max(0, int(said.get("level_credits") or 0)), "member": bool(said.get("member"))}
        if isinstance(said.get("proofs"), list):
            changes["proofs"] = [proof for proof in said["proofs"] if proven(proof, _installation(kept["seed"]))]
        if paid_until(said.get("key")) > paid_until(kept["key"]):
            changes["key"] = said["key"]
        _change(**changes)


def redeem(text) -> dict:
    """A code from a purchase, or a supporter key itself."""
    text = str(text or "").strip()
    if text.startswith("psrpt-s1."):
        if paid_until(text) <= clock():
            raise ShopError("This key has run out or is none of the project's. Check that it was copied whole.")
        _change(key=text)
        return {"levels": [], "credits": 0, "member": True}
    code = code_of(text)
    if not code:
        raise ShopError("This is not a code. A code has 16 letters and digits, such as ABCD-EFGH-JKLM-NPQR.")
    held = _ask("peek", code=code)                              # looks without taking one of the code's places: it could be for something else
    if not (held.get("levels") or held.get("level_credits") or held.get("member")):
        raise ShopError("This code holds no level of VacuumAdventure. It is for ControlTogether or CryptoPad: redeem it there.")
    _catalogue()                                                # no levels in the shop, no redeeming: a membership's days begin with it
    kept = _named()
    who = {"owner": kept["owner"], "inst": _installation(kept["seed"])}
    got = _ask("redeem", code=code, **who)
    _take({**_ask("levels", **who), "key": got.get("key")})     # this code together with those from before
    answer = {"levels": got.get("levels") or [], "credits": got.get("level_credits") or 0, "member": got.get("member") == "active"}
    if not any(answer.values()):                                # a membership that opens nothing now: the code stays, and the daily look opens the levels when that changes
        answer["but"] = {"ended": "This membership has ended. Its levels open again as soon as it is paid.",
                         "full": "This code is in use in six places already: every app on every computer counts. Remove one of them first."}.get(got.get("member"), "This membership is not quite ready yet. Its levels come by themselves as soon as it is.")
    return answer


def choose(level) -> None:
    """Spend one of the levels to choose. It is this one from then on, for good."""
    if level not in every() or level in info.FREE:
        raise ShopError("There is no such level.")
    if waits(level):
        raise ShopError("This level needs a newer version of this app. Update it first.")
    if level in bought():
        raise ShopError("You have this level already.")
    kept = _kept()
    if not kept["credits"]:
        raise ShopError("You have no levels left to choose.")
    _take(_ask("choose_level", level=level, owner=kept["owner"], inst=_installation(kept["seed"])))


def lost(address) -> None:
    """The shop sends new codes to the address of the purchase. It never says whether it knows the address."""
    if not re.fullmatch(r"[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}", str(address or "").strip()):
        raise ShopError("This is not an e-mail address.")
    _ask("lost", email=str(address).strip())


def release() -> None:
    """This computer gives its place on every code back, so that another one can take it. Its levels go with it."""
    kept = _kept()
    if kept["owner"]:
        _ask("release", owner=kept["owner"])
    with _lock:
        cfg_set(STORE, {**FRESH, "shop": kept["shop"], "looked": kept["looked"]})
        _seen.update(late=0, tried=frozenset(), failed={})
        shutil.rmtree(PACKS, ignore_errors=True)


def look_after() -> None:
    """Once a day: what this installation has, and a membership's next key."""
    kept = _kept()
    if not kept["owner"]:                                       # only a supporter key was entered: it says itself how long it runs
        _change(checked=clock())
        return
    said = _ask("levels", owner=kept["owner"], inst=_installation(kept["seed"]))
    if said.get("member") and paid_until(kept["key"]) - clock() < RENEW_WITHIN:
        try:
            said["key"] = _ask("renew", owner=kept["owner"]).get("key")
        except ShopError as error:                              # the old key simply runs out
            logger.info("VacuumAdventure: the membership was not renewed: %s", error)
    _take(said)


# ── The packs ───────────────────────────────────────────────────────────────
def _catalogue() -> dict:
    """The signed list of packs for this version of the game: {level: {"sha256", "size", "needs"}}. What it says about the shop is kept."""
    try:
        said = _answer(requests.get(info.SHOP, params={"v": "1", "levels": str(info.ENGINE)}, headers=_headers(), timeout=TIMEOUT)).get("levels") or {}
    except requests.RequestException as error:
        raise Offline("The shop cannot be reached. Check the connection and try again.") from error
    if not said:
        raise ShopError(LATER)
    listed = _checked(said)
    if listed is None:
        raise ShopError("The shop's list of levels is not signed by the project. Nothing was downloaded.")
    if listed.get("engine") != info.ENGINE:
        raise ShopError("The shop's list of levels is for another version of TikNova.")
    _keep(said)
    _seen["looked"] = True
    _change(shop=listed.get("shop") if isinstance(listed.get("shop"), dict) else {}, looked=clock())
    return {entry["id"]: entry for entry in listed["levels"]}


def _move(folder: Path, place: Path) -> None:
    """Windows moves no folder in which a page or a virus scanner reads a file. That takes a moment, so it is tried for five seconds."""
    for attempt in range(20):
        try:
            return os.replace(folder, place)
        except PermissionError:
            if attempt == 19:
                raise
            time.sleep(.25)


def _put(folder: Path, level: str) -> None:
    """The new files of a level take the place of the old ones, which stay whole until then: a level somebody bought never disappears."""
    place, old = PACKS / level, PACKS / f".{level}.old"
    shutil.rmtree(old, ignore_errors=True)
    if not place.exists():
        return _move(folder, place)
    _move(place, old)
    try:
        _move(folder, place)
    except OSError:
        _move(old, place)
        raise
    _seen["replaced"] += 1                                      # a window that has the old one loads itself anew (HOME.unlock)
    shutil.rmtree(old, ignore_errors=True)


def _download(level: str, entry: dict) -> None:
    kept, held = _kept(), hashlib.sha256()
    who = {"owner": kept["owner"]} if level in bought() else {"key": kept["key"]}
    PACKS.mkdir(parents=True, exist_ok=True)
    file, folder = PACKS / f".{level}.zip", PACKS / f".{level}.new"
    try:
        with requests.post(info.SHOP, data={"v": "1", "action": "level", "id": level, "engine": str(info.ENGINE), **who}, headers=_headers(), timeout=PACK_TIMEOUT, stream=True) as response:
            if response.status_code != 200 or "json" in response.headers.get("Content-Type", ""):
                _answer(response)
                raise ShopError("The shop gave no answer. Try again later.")
            size = 0
            with open(file, "wb") as out:
                for piece in response.iter_content(256 * 1024):
                    size += len(piece)
                    if size > min(MOST_PACK, entry["size"]):
                        break
                    held.update(piece)
                    out.write(piece)
        if size != entry["size"] or held.hexdigest() != entry["sha256"]:
            raise ShopError("A level did not arrive whole. Try again.")
        shutil.rmtree(folder, ignore_errors=True)
        with zipfile.ZipFile(file) as pack:
            names = pack.namelist()
            if len(names) > MOST_FILES or not all(_FILE.match(name) for name in names) or sum(one.file_size for one in pack.infolist()) > 3 * MOST_PACK:
                raise ShopError("A level holds something that does not belong there. It was not unpacked.")
            pack.extractall(folder)
        (folder / "pack.json").write_text(json.dumps({"engine": info.ENGINE, "sha256": entry["sha256"], "files": names}), encoding="utf-8")
        _put(folder, level)
    except requests.RequestException as error:
        raise Offline("The shop cannot be reached. Check the connection and try again.") from error
    finally:
        file.unlink(missing_ok=True)
        shutil.rmtree(folder, ignore_errors=True)


def _wanted() -> list:
    """The levels that come from the shop and may be played here."""
    return [level for level in every() if level not in info.FREE and not _workshop(level) and may(level)]


def _unheard() -> set:
    """What was bought and nobody here has heard of: a level that is newer than the list that was kept."""
    kept = _kept()
    return {proven(proof, _installation(kept["seed"])) for proof in kept["proofs"]} - {"", "all", *every()} if kept["proofs"] else set()


def _missing() -> frozenset:
    return frozenset(level for level in _wanted() if _pack(level) is None)


def fetch_missing() -> int:
    """Get every level this installation may play and does not have, or has in an older version. How many there were. One that
    does not arrive does not keep the others back: they are fetched, and then the first thing that went wrong is raised."""
    _fetching.acquire()                                         # one after the other: what was chosen during a download comes with the next one
    try:
        if not _wanted() and not _unheard():
            return 0
        listed, wanted = _catalogue(), _wanted()                # the list may just have brought a level nobody here knew
        fits = {level for level in wanted if level in listed and listed[level].get("needs", 1) <= info.GAME}
        _seen.update(late=sum(level in listed and level not in fits and _pack(level) is None for level in wanted), tried=_missing() - fits)
        todo, failed, wrong = [level for level in wanted if level in fits and (_pack(level) or {}).get("sha256") != listed[level]["sha256"]], _seen["failed"], None
        todo.sort(key=lambda level: failed.get(level, 0))       # what failed before comes last
        for number, level in enumerate(todo):
            _busy.update(level=level, done=number, of=len(todo), error="")
            tell()
            try:
                _download(level, listed[level])
                failed.pop(level, None)
            except Exception as error:  # noqa: BLE001 - whatever it is, it is this level's
                failed[level] = failed.get(level, 0) + 1
                if not isinstance(error, ShopError):
                    logger.exception("VacuumAdventure: %s could not be unpacked", level)
                    error = ShopError("The levels could not be unpacked. Is there enough space on this computer?")
                wrong = wrong or error
                if isinstance(error, Offline):
                    break
        _seen["tried"] |= {level for level, times in failed.items() if times >= TRIES}        # after some half hours the daily look is enough
        if wrong:
            raise wrong
        return len(todo)
    except ShopError as error:
        _busy.update(error=str(error))
        raise
    finally:
        _busy.update(level="", done=0, of=0)
        _fetching.release()
        tell()


def fetch_soon() -> None:
    _busy.update(error="")

    def work():
        with app.app_context():
            try:
                fetch_missing()
            except ShopError as error:
                logger.warning("VacuumAdventure: %s", error)
            except Exception:  # noqa: BLE001
                logger.exception("VacuumAdventure: the levels could not be fetched")
                _busy.update(error="The levels could not be unpacked. Is there enough space on this computer?")
                tell()
    threading.Thread(target=work, name="tiknova-levels", daemon=True).start()


def _due(last: float, every: int = CHECK_EVERY) -> bool:
    """Whether so much time has passed since then. A time that has not come yet is from a clock that was wrong, and does not count."""
    return not 0 <= clock() - last < every


def look_soon() -> bool:
    """Somebody looks at the levels: the shop is asked what there is and what it costs, the first time after every start of the app and
    then once an hour at most. What is new and belongs to this installation is fetched right away. Whether the shop is asked now."""
    due = not _seen["looked"] or _due(_kept()["looked"], LOOK_EVERY) or not LIST.is_file()
    if not info.PACK_KEY or not due or all(level in info.FREE or _workshop(level) for level in every()):
        return False

    def work():
        with app.app_context():
            try:
                _catalogue()
                tell()
                if _missing() - _seen["tried"]:
                    fetch_soon()
            except Exception as error:  # noqa: BLE001 - what the app knows itself is shown then
                logger.info("VacuumAdventure: the shop's list could not be read: %s", error)
    threading.Thread(target=work, name="tiknova-levels-look", daemon=True).start()
    return True


def keep_up() -> bool:
    """What the background does every half hour: once a day it looks for everything, and at once for levels that are missing, as
    after an update of the app that brought new ones. Whether the shop was asked."""
    due = _due(_kept()["checked"])
    if not (_kept()["owner"] or member()) or not (due or _missing() - _seen["tried"]):
        return False
    if due:
        look_after()
    fetch_missing()
    tell()
    return True


def start_background() -> None:
    def watch():
        time.sleep(20)
        while True:
            try:
                with app.app_context():
                    keep_up()
            except ShopError as error:
                logger.info("VacuumAdventure: %s", error)
            except Exception:  # noqa: BLE001
                logger.exception("VacuumAdventure: looking after the levels failed")
            time.sleep(1800)
    threading.Thread(target=watch, name="tiknova-levels-watch", daemon=True).start()


# ── Routes ──────────────────────────────────────────────────────────────────
def _brings(level: str, kind: str) -> list:
    """What a level needs besides the app's own files: its scripts ("js"), in the order they are loaded, or its recordings ("sounds")."""
    files = _workshop_list().get(level) or (_pack(level) or {}).get("files") or []
    return [name for name in files if name.startswith(kind + "/")]


@app.get("/levels/home/<level>/scripts")
def levels_scripts(level):
    if level not in playable():
        return fail("This level is not open.", 404)
    return ok(scripts=_brings(level, "js"), sounds=_brings(level, "sounds"), replaced=_seen["replaced"])


@app.get("/levels/home/<level>/picture")
def levels_picture(level):
    """What a level that is newer than the app looks like. Everybody may see it: it hangs in the shop's window."""
    card = newer().get(level)
    if card is None:
        abort(404)
    return Response(card["picture"], mimetype="image/webp")


@app.get("/levels/home/<level>/<path:name>")
def levels_file(level, name):
    """A file of a level that is open; surfaces and models the app itself has come from there."""
    if level not in playable() or not _FILE.match(name):
        abort(404)
    if _workshop(level):
        whole = name.replace(".kit.js", ".js")                  # the owner's copy is not cut
        folder, name = (WORKSHOP, whole) if (WORKSHOP / whole).is_file() else (FREE_FILES, name)
    else:
        folder = PACKS / level if (PACKS / level / name).is_file() else FREE_FILES
    return send_from_directory(folder, name)


@app.get("/api/home/levels")
def api_levels():
    return ok(**public())


@app.post("/api/home/levels/<action>")
def api_levels_action(action):
    data, answer = body(), {}
    try:
        if action == "redeem":
            answer = redeem(data.get("code"))
            fetch_soon()
        elif action == "choose":
            choose(data.get("level"))
            fetch_soon()
        elif action == "lost":
            lost(data.get("email"))
        elif action == "refresh":
            look_after()
            fetch_soon()
        elif action == "release":
            release()
        elif action == "look":
            look_soon()
        else:
            return fail("Unknown action.", 404)
    except ShopError as error:
        return fail(str(error))
    tell()
    return ok(**{**public(), "got": answer})
