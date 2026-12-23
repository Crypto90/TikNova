"""The levels of VacuumAdventure that are sold: what this computer may play, and getting it from the project's shop.

Living room and garden are part of the app. Every other level is a pack the shop's server hands out to whoever has it:

* **bought**: a Ko-fi purchase comes with a code. A code holds levels, levels still to choose, or all levels. For every level it
  holds the server signs a proof that names this installation. A level that was bought stays: a proof is good for ever here,
  and only disappears when the server, asked anew, no longer knows of the purchase.
* **membership**: the code of a Ko-fi membership comes with a supporter key that runs until the paid time is over. While it
  runs every level is open; after that the levels that were not bought are closed again.

Everything is checked on this computer, with the public halves of the project's keys, so what is there can be played without
a connection. A pack is only unpacked if the signed list names exactly its contents. The shop is asked when somebody looks at the
levels in the dashboard (for the list with the prices, which says nothing about who asks) and when a code is redeemed, and from
then on once a day; before that this module talks to nobody.

**Everything that is sold can change without a new version of the app.** The signed list names a checksum for every pack: a level
that was made better is fetched again, by everybody who has it. A pack that needs a newer game than this one waits, and the old one
stays. New levels come with the app that knows them, and whoever has them all gets them by themselves. The list also brings the
prices, the Ko-fi items and where the app of its own can be downloaded.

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
from functools import lru_cache
from pathlib import Path

import requests
from flask import abort, send_from_directory

from . import ed25519, paths
from . import levels_info as info
from .core import VERSION, app, body, cfg_get, cfg_set, emit, fail, logger, ok

STORE = "home_levels"
FRESH = {"owner": "", "seed": "", "proofs": [], "credits": 0, "member": False, "key": "", "checked": 0.0, "shop": {}, "looked": 0.0}      # the codes themselves are not kept: the token stands for them
WORKSHOP = Path(paths.RESOURCE_DIR) / "paid" / "home"           # the owner's own copy of the levels: in no release and not in the repository
PACKS = Path(paths.DATA_DIR) / "levels" / "home"
FREE_FILES = Path(paths.resource("static", "models", "home"))
TIMEOUT, PACK_TIMEOUT = 20, 120
MOST_JSON, MOST_PACK, MOST_FILES = 2 * 1024 * 1024, 80 * 1024 * 1024, 1000
CHECK_EVERY, RENEW_WITHIN, TRIES = 24 * 3600, 10 * 86400, 4    # seconds between looking after what was bought; how long before its end a membership is renewed; how often a pack is tried again after half an hour
_CODE = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
_PROOF = re.compile(rb'\{"v":1,"inst":"([A-Za-z0-9_-]{43})","item":"level:([a-z0-9-]{1,40})","iat":(\d{1,12}),"exp":(\d{1,12})\}\Z')
_KEY = re.compile(rb'\{"v":1,"id":"([0-9a-f]{16})","exp":([1-9]\d{0,11})\}\Z')
_FILE = re.compile(r"(?!.*\.\.)(?:js/home_[a-z0-9_]+(?:\.kit)?\.js|(?:look|things|light)/[\w.-]+(?:/[\w.-]+)?)\Z")

_lock = threading.RLock()
_fetching = threading.Lock()                                    # one download at a time
_busy = {"level": "", "done": 0, "of": 0, "error": ""}
_seen = {"late": 0, "tried": frozenset(), "failed": {}, "replaced": 0}        # levels that need a newer app; what is missing and does not have to be asked for before the next daily look; how often in a row a pack did not arrive; packs that were replaced since the start
order: tuple = info.FREE                                        # all levels, set by tiknova/home.py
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


# ── What may be played ──────────────────────────────────────────────────────
def bought() -> set:
    """The levels that were bought for good. Needs an app context, like everything that reads what is kept."""
    kept = _kept()
    names = {proven(proof, _installation(kept["seed"])) for proof in kept["proofs"]} if kept["proofs"] else set()
    return set(order) if "all" in names else names & set(order)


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
    return tuple(level for level in order if level in info.FREE or _workshop(level) or ((all_open or level in mine) and _pack(level) is not None))


def public() -> dict:
    """What the dashboard shows. Nothing in it is a secret."""
    mine, until, kept = bought(), member(), _kept()
    shown = []
    for level in order:
        state = "free" if level in info.FREE else "yours" if level in mine or _workshop(level) else "member" if until else "locked"
        shown.append({"id": level, "state": state, "ready": ready(level)})
    return {"levels": shown, "credits": kept["credits"], "redeemed": bool(kept["owner"]), "member": until, "ended": 0 if until else paid_until(kept["key"]),
            **info.shop(kept["shop"]), "membership": info.KOFI_MEMBER, "busy": dict(_busy), "late": _seen["late"], "own": bool(_workshop_list())}


def tell() -> None:
    emit("home_levels_updated", public())


# ── Talking to the shop ─────────────────────────────────────────────────────
def _headers() -> dict:
    return {"User-Agent": "TikNova/" + VERSION}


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
    if level not in order or level in info.FREE:
        raise ShopError("There is no such level.")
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
    text, signature, public = str(said.get("list") or ""), ed25519.unb64(said.get("sig")), ed25519.unb64(info.PACK_KEY)
    if not (signature and public and ed25519.verify(public, text.encode(), signature)):
        raise ShopError("The shop's list of levels is not signed by the project. Nothing was downloaded.")
    listed = json.loads(text)
    if listed.get("engine") != info.ENGINE:
        raise ShopError("The shop's list of levels is for another version of TikNova.")
    _change(shop=listed.get("shop") if isinstance(listed.get("shop"), dict) else {}, looked=clock())
    return {entry["id"]: entry for entry in listed["levels"]}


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
        if (PACKS / level).exists():
            _seen["replaced"] += 1                              # a window that has the old one loads itself anew (HOME.unlock)
            shutil.rmtree(PACKS / level, ignore_errors=True)
        os.replace(folder, PACKS / level)
    except requests.RequestException as error:
        raise Offline("The shop cannot be reached. Check the connection and try again.") from error
    finally:
        file.unlink(missing_ok=True)
        shutil.rmtree(folder, ignore_errors=True)


def _wanted() -> list:
    """The levels that come from the shop and may be played here."""
    return [level for level in order if level not in info.FREE and not _workshop(level) and may(level)]


def _missing() -> frozenset:
    return frozenset(level for level in _wanted() if _pack(level) is None)


def fetch_missing() -> int:
    """Get every level this installation may play and does not have, or has in an older version. How many there were. One that
    does not arrive does not keep the others back: they are fetched, and then the first thing that went wrong is raised."""
    _fetching.acquire()                                         # one after the other: what was chosen during a download comes with the next one
    try:
        wanted = _wanted()
        if not wanted:
            return 0
        listed = _catalogue()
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


def _due(last: float) -> bool:
    """Whether a day has passed since then. A time that has not come yet is from a clock that was wrong, and does not count."""
    return not 0 <= clock() - last < CHECK_EVERY


def look_soon() -> bool:
    """Somebody looks at the levels: once a day the shop is asked what there is and what it costs. Whether it is asked now."""
    if not info.PACK_KEY or not _due(_kept()["looked"]) or all(level in info.FREE or _workshop(level) for level in order):
        return False

    def work():
        with app.app_context():
            try:
                _catalogue()
                tell()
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
def _scripts(level: str) -> list:
    """The scripts a level needs besides the app's own, in the order they are loaded."""
    files = _workshop_list().get(level) or (_pack(level) or {}).get("files") or []
    return [name for name in files if name.startswith("js/")]


@app.get("/levels/home/<level>/scripts")
def levels_scripts(level):
    if level not in playable():
        return fail("This level is not open.", 404)
    return ok(scripts=_scripts(level), replaced=_seen["replaced"])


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
