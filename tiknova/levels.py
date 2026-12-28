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
once an hour at most) and when a code is redeemed, and from then on once a day; before that this module talks to nobody. After the
list the game's website is asked for the names of new levels, if the list says that there are newer ones than those kept here.

**Everything that is sold can change without a new version of the app.** The signed list names a checksum for every pack: a level
that was made better is fetched again, by everybody who has it. A pack that needs a newer game than this one waits, and the old one
stays. A level that is newer than the app is in the list with its name, so it can be bought and played at once, and whoever has them
all gets it by themselves. The list also brings the prices, the Ko-fi items and where the app of its own can be downloaded. It is kept
as it came, with its signature (LIST), so that nothing is missing without a connection.

**A level is there because the list names it or because its pack is here, never because of its card** (``levels_cards``): whatever becomes
of the list, what was bought and unpacked can be played. What a newer level says about itself comes from the first place that has it:

* name, line and description: the card in the list (the first of these levels have it there, and keep it), else the file of the language
  from the website, else the card in its pack, else the English file, else the English name in the list alone;
* what the gifts are called and their drawings: the card in the list, else the one in its pack, else they are those of the living room;
* its picture: the card in the list, else its pack, else the website.

A copy that runs from the source with the levels beside it (paid/home, see scripts/home_levels.py) has them all open, and there the
cards as they are being written come before everything else.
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
LIST = Path(paths.DATA_DIR) / "levels" / "list.json"            # the shop's signed list as it came last; beside it the words of the new levels, words-<language>.json
FREE_FILES = Path(paths.resource("static", "models", "home"))
TIMEOUT, PACK_TIMEOUT = 20, 120
MOST_JSON, MOST_PACK, MOST_FILES = 8 * 1024 * 1024, 80 * 1024 * 1024, 1000        # up to 2.4.3 the apps read 2 MB of an answer
WORDS_WITHIN = 60                                               # seconds a file from the website may take in all
SPARE, KEEP_FREE, MANY = 200 * 1024 * 1024, 2 * 1024 ** 3, 100  # what stays free on the drive beside a pack; what stays free when more than so many new levels come at once (a hundred are about 300 MB)
REFUSED = 3                                                     # so many levels the shop may refuse in one download before it is left alone
TOLD = 50                                                       # how often the pages are told about one download, however many levels it has
NEW_FOR = 7 * 86400                                             # seconds a level is marked as new after the day it came out
LOOK_EVERY = 3600                                               # seconds between asking the shop what there is while somebody looks at the levels
CHECK_EVERY, RENEW_WITHIN, TRIES = 24 * 3600, 10 * 86400, 4    # seconds between looking after what was bought; how long before its end a membership is renewed; how often a pack is tried again after half an hour
_CODE = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
_PROOF = re.compile(rb'\{"v":1,"inst":"([A-Za-z0-9_-]{43})","item":"level:([a-z0-9-]{1,40})","iat":(\d{1,12}),"exp":(\d{1,12})\}\Z')
_KEY = re.compile(rb'\{"v":1,"id":"([0-9a-f]{16})","exp":([1-9]\d{0,11})\}\Z')
_FILE = re.compile(r"(?!.*\.\.)(?:js/home_[a-z0-9_]+(?:\.kit)?\.js|sounds/home-[a-z0-9-]+\.mp3|(?:look|things|light)/[\w.-]+(?:/[\w.-]+)?)\Z")

_lock = threading.RLock()
_fetching = threading.Lock()                                    # one download at a time
_reading = threading.Lock()                                     # and one look at the website; nobody waits for this one
_busy = {"level": "", "done": 0, "of": 0, "error": ""}
_seen = {"late": 0, "tried": frozenset(), "failed": {}, "replaced": 0, "looked": False, "asked": {}, "packs": object(), "listed": {}, "wished": [], "done": set()}        # levels that need a newer app; what is missing and does not have to be asked for before the next daily look; how often in a row a pack did not arrive; packs that were replaced since the start; whether the shop's list came since then; when the website was asked for the words of a language and did not have those the list names; another object whenever this module changed the folder of the packs; what the shop's list said last about each level; the levels somebody has asked for by hand, the last one first; those that had their turn in the download that runs
_table: tuple = ((), {})                                        # the packs that are here, and what the folder was like when they were looked through (``_packs``)
order: tuple = info.FREE                                        # the levels this app was made with, set by tiknova/home.py; ``every`` knows the later ones too
clock = time.time                                               # tests put their own clock here


LATER = "The shop does not have this yet. Try again later."
NO_ROOM = "The levels could not be unpacked. Is there enough space on this computer?"
NO_KEY = "This key has run out or is none of the project's. Check that it was copied whole."
NO_WORDS = ("", -1, {})


class ShopError(RuntimeError):
    """Something the streamer can be told in plain words."""


class Offline(ShopError):
    """The shop cannot be reached at all: asking for the next thing would only take as long again."""


class Enough(ShopError):
    """The shop gives nothing more today: asking for the next thing would only be refused again."""


class Denied(ShopError):
    """The shop says that this installation does not have what it asks for, or not any more."""


# ── What the project has signed ─────────────────────────────────────────────
@lru_cache(maxsize=4096)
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
def _checked(said) -> dict | None:
    """What the shop's list says, or None if the project has not signed it."""
    if not isinstance(said, dict):
        return None
    text, signature, public = str(said.get("list") or ""), ed25519.unb64(said.get("sig")), ed25519.unb64(info.PACK_KEY)
    return json.loads(text) if signature and public and ed25519.verify(public, text.encode(), signature) else None


def _stamp(*files: Path) -> tuple:
    """What is another one as soon as somebody writes one of these files again."""
    return tuple(part for there in [file.stat() for file in files] for part in (there.st_mtime_ns, there.st_size))


@lru_cache(maxsize=2)
def _read_signed(file: str, *_changed) -> tuple:
    """({level: what the list says about it}, {level: its card}, {language: the mark of its words}) of the list that was kept, if it is signed and
    for this version of the game."""
    listed = _checked(json.loads(Path(file).read_text(encoding="utf-8")))
    if not listed or listed.get("engine") != info.ENGINE:
        return {}, {}, {}
    entries = {entry["id"]: entry for entry in listed["levels"] if levels_cards.ID.match(entry["id"])}
    cards = {level: levels_cards.read(entry["card"]) for level, entry in entries.items() if "card" in entry}
    return entries, {level: card for level, card in cards.items() if card}, listed["words"] if isinstance(listed.get("words"), dict) else {}


def _listed() -> tuple:
    try:
        return _read_signed(str(LIST), info.PACK_KEY, *_stamp(LIST))
    except (OSError, ValueError, RecursionError):
        return {}, {}, {}


def _store(file: Path, data: bytes) -> None:
    """A file takes the place of the old one, which stays whole until then. Two that write at once do not write into each other's."""
    file.parent.mkdir(parents=True, exist_ok=True)
    fresh = file.with_suffix(f".{threading.get_ident()}.new")
    try:
        fresh.write_bytes(data)
        _move(fresh, file)
    finally:
        fresh.unlink(missing_ok=True)


def _keep(said: dict) -> None:
    """The list stays as it came. Without space for it the levels that are newer than the app are missing, nothing else."""
    data = json.dumps({"list": said["list"], "sig": said["sig"]}).encode()
    try:
        if not LIST.is_file() or LIST.read_bytes() != data:     # as bytes: what is damaged there may be no text at all
            _store(LIST, data)
    except OSError as error:
        logger.warning("VacuumAdventure: the shop's list could not be kept: %s", error)


# ── The words of the new levels: name, line and description, one file for each language on the game's website ──
def _words_in(data: bytes, language: str) -> tuple | None:
    """(mark, running number, {level: [name, line, told]}) of a words file as the website has it, or None if any part of it is not as it has to
    be. The mark is the first 16 signs of its signature: the list names it, so that the app knows whether it has the newest file. Whether
    a file is the project's says the signature alone, and which of two is the newer one its running number ("n")."""
    try:
        said = json.loads(data)
        listed = _checked(said)
        if not isinstance(listed, dict) or listed.get("words") != language or not isinstance(listed.get("levels"), dict):
            return None
    except (ValueError, TypeError, AttributeError, RecursionError):
        return None
    return said["sig"][:16], listed["n"] if type(listed.get("n")) is int else 0, levels_cards.read_words(listed, language)


@lru_cache(maxsize=4)
def _read_words(file: str, language: str, *_changed) -> tuple | None:
    return _words_in(Path(file).read_bytes(), language)


def _words_file(language: str) -> Path:
    return LIST.with_name(f"words-{language}.json")


def _kept_words(language: str) -> tuple:
    """The words that are kept here in a language, as in ``_words_in``. A file that is damaged anywhere counts as none, so it comes again."""
    file = _words_file(language)
    try:
        return _read_words(str(file), language, info.PACK_KEY, *_stamp(file)) or NO_WORDS
    except OSError:
        return NO_WORDS


def _stale_words() -> list:
    """The languages whose words the list names and that are not here so: that of the app and that of the audience, or English where the list
    has none for one of them. A language that was asked for in vain is not one of them for the next hour."""
    marks, asked = _listed()[2], _seen["asked"]
    languages = dict.fromkeys(language if language in marks else i18n.SOURCE for language in (i18n.language(), i18n.audience()))
    return [language for language in languages if language in marks and marks[language] != _kept_words(language)[0] and (language not in asked or _due(asked[language], LOOK_EVERY))]


def _from_website(name: str) -> bytes | None:
    """A file from the game's website, or None. What ``requests`` calls a timeout is only the wait for the next sign, and a website that sends one
    now and then would never be done. So it is read in a thread of its own, which is left to itself when the whole time is over."""
    got, until = [], time.monotonic() + WORDS_WITHIN

    def read():
        try:
            with requests.get(info.MEDIA + name, headers=_headers(), timeout=TIMEOUT, stream=True) as response:
                if response.status_code != 200:
                    return
                pieces, size = [], 0
                for piece in response.iter_content(4096):
                    size += len(piece)
                    if size > MOST_JSON or time.monotonic() > until:
                        return
                    pieces.append(piece)
                got.append(b"".join(pieces))
        except (requests.RequestException, OSError) as error:
            logger.info("VacuumAdventure: the website cannot be reached: %s", error)
    reader = threading.Thread(target=read, name="tiknova-levels-website", daemon=True)
    reader.start()
    reader.join(WORDS_WITHIN)
    return got[0] if got else None


def _fetch_words() -> bool:
    """Get the words the list names from the website. Whether something new was kept. The old file stays until a whole new one is here, and one
    that is older than what is kept is not taken. Two never do it at once: the second one leaves it to the first."""
    if not _reading.acquire(blocking=False):
        return False
    new, done = False, set()
    try:
        while stale := [language for language in _stale_words() if language not in done]:      # somebody may choose another language meanwhile
            language = stale[0]
            done.add(language)
            _seen["asked"][language] = clock()
            data = _from_website(f"words/{language}.json")
            came, held = _words_in(data, language) if data else None, _kept_words(language)
            if came and came[0] != held[0] and came[1] >= held[1]:
                _store(_words_file(language), data)
                _read_words.cache_clear()
                new = True
            if _kept_words(language)[0] == _listed()[2].get(language):
                _seen["asked"].pop(language, None)              # these are the ones: the next ones may come at any time
    except Exception as error:  # noqa: BLE001 - the levels are called then what they were called before
        logger.info("VacuumAdventure: the words of the levels could not be kept: %r", error)
    finally:
        _reading.release()
    return new


def words_soon() -> None:
    """Get the words of the new levels if there are newer ones, in a thread of its own: nothing that comes from the shop waits for the website."""
    if not _stale_words():
        return

    def work():
        with app.app_context():
            if _fetch_words():
                tell()
    threading.Thread(target=work, name="tiknova-levels-words", daemon=True).start()


# ── The cards ───────────────────────────────────────────────────────────────
def _card_folder(level: str) -> Path:
    """Where the card of a level lies in the owner's copy: in cards/apart if its pack brings it, in cards if the list has it (scripts/home_levels.py)."""
    apart = WORKSHOP / "cards" / "apart"
    return apart if (apart / f"{level}.json").is_file() else WORKSHOP / "cards"


@lru_cache(maxsize=64)
def _drawn_up(level: str, *_changed) -> dict | None:
    try:
        return levels_cards.read(levels_cards.draw_up(_card_folder(level), level))
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError) as error:      # it is being written
        logger.warning("VacuumAdventure: the card of %s cannot be read yet: %r", level, error)
        return None


@lru_cache(maxsize=4096)
def _drawn_short(level: str, language: str, *changed) -> tuple | None:
    """(name, line, told, mark of the picture). These are asked for of all levels at once, a whole card only of the one that is played."""
    card = _drawn_up(level, *changed)
    return card and (*levels_cards.says(card, language), card["mark"])


def _written(level: str) -> tuple:
    """Which card of a level is written in the owner's copy now, for the two above; () if there is none."""
    try:
        return _stamp(_card_folder(level) / f"{level}.json", _card_folder(level) / f"{level}.webp") if _workshop(level) else ()
    except OSError:
        return ()


def _card(level: str) -> dict | None:
    """The whole card of a level, as far as it is here without its pack: as it is written in the owner's copy, else as the list has it."""
    written = _written(level)
    return written and _drawn_up(level, *written) or _listed()[1].get(level)


def _short(level: str, language: str) -> tuple | None:
    """The same card, but only (name, line, told, mark of the picture)."""
    written, card = _written(level), _listed()[1].get(level)
    return written and _drawn_short(level, language, *written) or card and (*levels_cards.says(card, language), card["mark"])


@lru_cache(maxsize=8)
def _read_card(file: str, *_changed) -> dict | None:
    return levels_cards.read(json.loads(Path(file).read_text(encoding="utf-8")))


@lru_cache(maxsize=4096)
def _read_says(file: str, *changed, language: str) -> list | None:
    card = _read_card(file, *changed)
    return card and levels_cards.says(card, language)


def _packed(level: str, read, **how):
    """What ``read`` finds in the card that came with the pack of a level, or None."""
    file = PACKS / level / "look" / "card.json"
    try:
        return read(str(file), *_stamp(file), **how) if "look/card.json" in _files(level) else None
    except (OSError, ValueError, RecursionError):
        return None


def _plain(level: str) -> str:
    """What a level is called without any card: its English name in the list, or the one it had there when its pack came. "" if there is no such level."""
    held = _pack(level)
    return _listed()[0].get(level, {}).get("name") or (held.get("name") or level.capitalize() if held else "")


def _shown(level: str, language: str) -> dict:
    """{"name", "line", "told", "picture"} of a level that is newer than the app, each from the first place that has it (see the top of this file)."""
    short, held = _short(level, language), _pack(level) or {}
    if short:
        said, picture = short[:3], f"/levels/home/{level}/picture?{short[3]}"
    else:
        said = _kept_words(language)[2].get(level) or _packed(level, _read_says, language=language) or _kept_words(i18n.SOURCE)[2].get(level) or (_plain(level) or level.capitalize(), "", "")
        picture = f"/levels/home/{level}/picture?{held['sha256'][:10]}" if "look/card.webp" in held.get("files", ()) else f"{info.MEDIA}levels/{level}.webp"
    return {"name": said[0], "line": said[1], "told": said[2], "picture": picture}


def newer() -> tuple:
    """The levels that came after this app: those the list names, those that are being made in the owner's copy, and those that are unpacked here."""
    (entries, cards, _words), known = _listed(), set(order)
    named = [level for level, entry in entries.items() if level in cards or entry.get("name")]
    made = [level for level in _workshop_list() if level not in known and (written := _written(level)) and _drawn_short(level, i18n.SOURCE, *written)]
    return tuple(level for level in dict.fromkeys((*named, *made, *_packs())) if level not in known)


def every() -> tuple:
    """All levels there are, in the order of the tour: those this app was made with, then those that came later."""
    return (*order, *newer())


def about(level: str) -> dict:
    """For the game's page, which has the words of the levels it was made with: {"card": …} for one that came later, in the language of the audience."""
    card = None if level in order else _card(level) or _packed(level, _read_card)
    if level in order or not (card or _plain(level)):
        return {}
    language = i18n.audience()
    shown = _shown(level, language)
    return {"card": {**(levels_cards.about(card, language) if card else {"gifts": {}, "drawings": {}}), **{part: shown[part] for part in ("name", "line", "told")}}}


def face(level: str, language: str = "") -> dict:
    """How a level looks when the chat votes for the next one: its picture, and for one that came later its name as well. Whoever asks for
    many says the language, which takes longer to find out than all the rest."""
    if level in order:
        return {"picture": f"/static/img/levels/{level}.webp"}
    shown = _shown(level, language or i18n.audience())
    return {"picture": shown["picture"], "name": shown["name"]}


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
def _proven() -> set:
    """What was bought, as the proofs say it: levels by their names, and "all"."""
    kept = _kept()
    return {proven(proof, _installation(kept["seed"])) for proof in kept["proofs"]} - {""} if kept["proofs"] else set()


def bought() -> set:
    """The levels that were bought for good. Needs an app context, like everything that reads what is kept."""
    names, there = _proven(), set(every())
    return there if "all" in names else names & there


def member() -> int:
    """Until when the membership runs; 0 if there is none or it is over."""
    until = paid_until(_kept()["key"])
    return until if until > clock() else 0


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
    """What was unpacked for a level: {"sha256", "files", "name"}, or None if it is not here or was made for another version of the game."""
    return _packs().get(level)


def _files(level: str) -> list:
    """The names of the files in the pack of a level that is here."""
    return (_pack(level) or {}).get("files") or []


def _packs() -> dict:
    """Everything that is unpacked here for this version of the game: {level: its pack.json}. This is asked for all the time, so the folder is only
    looked through again when something in it was changed, by anybody (its time) or by this module (some drives only know the second)."""
    global _table
    try:
        like, (before, held) = (str(PACKS), PACKS.stat().st_mtime_ns, info.ENGINE, _seen["packs"]), _table
        if before == like:
            return held
        levels, held, whole = [place.name for place in PACKS.iterdir() if levels_cards.ID.match(place.name)], {}, True
    except OSError:
        return {}
    for level in levels:
        file = PACKS / level / "pack.json"
        try:
            pack = _read_pack(str(file), *_stamp(file))
        except (FileNotFoundError, NotADirectoryError, ValueError):
            continue
        except OSError:                                         # a virus scanner has it open: it is there, so the next one who asks looks again
            whole = False
            continue
        if isinstance(pack, dict) and pack.get("engine") == info.ENGINE:
            held[level] = pack
    if whole:
        _table = (like, held)
    return held


@lru_cache(maxsize=4096)
def _read_pack(file: str, *_changed) -> dict:
    return json.loads(Path(file).read_text(encoding="utf-8"))


def ready(level: str) -> bool:
    """Whether the files of a level are on this computer."""
    return level in info.FREE or _workshop(level) or _pack(level) is not None


def playable() -> tuple:
    """The levels a round can be played in, in the order of the tour."""
    mine, all_open, own, held = bought(), bool(member()), _workshop_list(), _packs()
    return tuple(level for level in every() if level in info.FREE or level in own or level in held and (all_open or level in mine))


def public() -> dict:
    """What the dashboard shows. Nothing in it is a secret."""
    mine, until, kept, language = bought(), member(), _kept(), i18n.language()
    shown = []
    for level in every():
        state = "free" if level in info.FREE else "yours" if level in mine or _workshop(level) else "member" if until else "locked"
        shown.append({"id": level, "state": state, "ready": ready(level), "waits": waits(level), "new": fresh(level), "shots": shots(level),
                      **({} if level in order else _shown(level, language))})      # the dashboard has no tile yet for one that came later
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
        raise (Enough if said.get("code") == "rate_limited" else Denied if response.status_code == 403 else ShopError)(_words(said, response.status_code, of_code))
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
            raise ShopError(NO_KEY)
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
        _seen.update(late=0, tried=frozenset(), failed={}, wished=[])
        shutil.rmtree(PACKS, ignore_errors=True)
        _seen["packs"] = object()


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
    _seen["listed"] = {entry["id"]: entry for entry in listed["levels"]}
    return _seen["listed"]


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
    try:
        if not place.exists():
            return _move(folder, place)
        _move(place, old)
        try:
            _move(folder, place)
        except OSError:
            _move(old, place)
            raise
    finally:
        _seen["packs"] = object()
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
        (folder / "pack.json").write_text(json.dumps({"engine": info.ENGINE, "sha256": entry["sha256"], "files": names, "name": entry.get("name") or ""}), encoding="utf-8")
        with _lock:                                             # the levels may have been given back while it was on its way: then it has no place here (release)
            if level in _wanted():
                _put(folder, level)
    except requests.RequestException as error:
        raise Offline("The shop cannot be reached. Check the connection and try again.") from error
    finally:
        file.unlink(missing_ok=True)
        shutil.rmtree(folder, ignore_errors=True)


def _wanted() -> list:
    """The levels that come from the shop and may be played here."""
    mine, all_open, own = bought(), bool(member()), _workshop_list()
    return [level for level in every() if level not in info.FREE and level not in own and (all_open or level in mine)]


def _unheard() -> set:
    """What was bought and nobody here has heard of: a level that is newer than the list that was kept."""
    return _proven() - {"all", *every()}


def _missing() -> frozenset:
    return frozenset(_wanted()) - frozenset(_packs())


def _room() -> int:
    """How many bytes are free where the packs are kept. If the drive does not say, the download itself finds out."""
    try:
        PACKS.mkdir(parents=True, exist_ok=True)
        return shutil.disk_usage(PACKS).free
    except OSError:
        return MOST_PACK + KEEP_FREE + SPARE


def _wish(*names) -> None:
    """Somebody has just asked for these levels: they come before everything else that is still to be loaded, also if a download is running,
    and also if they failed in it."""
    known = every()
    wished = [level for level in names if level in known]
    _seen["wished"] = [*wished, *(level for level in _seen["wished"] if level not in wished)]
    for level in wished:
        _seen["failed"].pop(level, None)
        _seen["done"].discard(level)


def _fits(level: str, listed: dict) -> bool:
    """Whether the shop has a pack of it for this version of the game."""
    return level in listed and listed[level].get("needs", 1) <= info.GAME


def _to_load(listed: dict) -> list:
    """The levels that are to be loaded now, besides those that had their turn. First what somebody has asked for by hand, then what was bought by its
    name, then the newest ones: the shop gives only so many a day. What failed before comes last, whatever it is."""
    here, failed, named, wished = _packs(), _seen["failed"], _proven(), _seen["wished"]
    todo = [level for level in _wanted() if level not in _seen["done"] and _fits(level, listed) and here.get(level, {}).get("sha256") != listed[level]["sha256"]]
    todo.sort(key=lambda level: str(listed[level].get("since") or ""), reverse=True)
    todo.sort(key=lambda level: (failed.get(level, 0), wished.index(level) if level in wished else len(wished), level not in named))
    return todo


def fetch_missing() -> int:
    """Get every level this installation may play and does not have, or has in an older version. How many there were. One that
    does not arrive does not keep the others back: they are fetched, and then the first thing that went wrong is raised. What there
    is no space for is left out; a level somebody asked for or bought by its name, and a better version of one that is here, only
    needs its own. What is next is worked out anew after every level, because this can take hours: what was bought meanwhile comes
    at once, and what was given back or has run out is not asked for any more."""
    _fetching.acquire()                                         # one after the other: whatever is not in this download comes with the next one
    try:
        if not _wanted() and not _unheard():
            return 0
        listed, wanted, here = _catalogue(), _wanted(), _packs()        # the list may just have brought a level nobody here knew
        words_soon()
        _seen.update(late=sum(level in listed and not _fits(level, listed) and level not in here for level in wanted), tried=_missing() - {level for level in wanted if _fits(level, listed)})
        done = _seen["done"] = set()
        left, wrong, many, refused = set(), None, False, 0
        while todo := _to_load(listed):
            level, here, number, of = todo[0], _packs(), len(done), len(done) + len(todo)
            many = many or sum(one not in here for one in todo) > MANY
            done.add(level)
            if _room() < max(4 * listed[level]["size"] + SPARE, KEEP_FREE if many and level not in here and level not in {*_proven(), *_seen["wished"]} else 0):
                left.add(level)
                wrong = wrong or ShopError(NO_ROOM)
                continue
            _busy.update(level=level, done=number, of=of, error="")
            if number % max(1, -(-of // TOLD)) == 0:
                tell()
            try:
                _download(level, listed[level])
                _seen["failed"].pop(level, None)
                _seen["wished"] = [one for one in _seen["wished"] if one != level]
            except Enough as error:                             # this is not the level's fault
                left |= _missing()
                wrong = wrong or error
                break
            except Exception as error:  # noqa: BLE001 - whatever it is, it is this level's
                if isinstance(error, Denied):
                    refused += 1
                    if refused == 1:
                        look_after()                            # what this installation has is not what it had: from here on it is as the shop says
                        done.discard(level)
                        continue
                    error = ShopError(LATER if _kept()["owner"] else NO_KEY)
                _seen["failed"][level] = _seen["failed"].get(level, 0) + 1
                if not isinstance(error, ShopError):
                    logger.exception("VacuumAdventure: %s could not be unpacked", level)
                    error = ShopError(NO_ROOM)
                wrong = wrong or error
                if isinstance(error, Offline):
                    break
                if refused > REFUSED:                           # one level could be the shop's mistake, but it gives none of them: the rest waits for the daily look
                    left |= _missing()
                    break
            listed = _seen["listed"]                            # whoever has bought something meanwhile has brought the newest list along
        _seen["tried"] |= left | {level for level, times in _seen["failed"].items() if times >= TRIES}        # after some half hours the daily look is enough
        if wrong:
            raise wrong
        return len(done)
    except ShopError as error:
        if isinstance(error, Enough):                           # also when it refused the list itself
            _seen["tried"] |= _missing()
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
                _busy.update(error=NO_ROOM)
                tell()
    threading.Thread(target=work, name="tiknova-levels", daemon=True).start()


def _due(last: float, every: int = CHECK_EVERY) -> bool:
    """Whether so much time has passed since then. A time that has not come yet is from a clock that was wrong, and does not count."""
    return not 0 <= clock() - last < every


def look_soon() -> bool:
    """Somebody looks at the levels: the shop is asked what there is and what it costs, the first time after every start of the app and
    then once an hour at most. What is new and belongs to this installation is fetched right away, and after that the words of the
    new levels, these also if only another language was chosen. Whether the shop is asked now."""
    due = not _seen["looked"] or _due(_kept()["looked"], LOOK_EVERY) or not LIST.is_file()
    if not info.PACK_KEY or all(level in info.FREE or _workshop(level) for level in every()):
        return False
    if not due:
        words_soon()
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
            words_soon()                                        # also without the shop: the list that was kept says which ones they are, and the website is another place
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
    files = _workshop_list().get(level) or _files(level)
    return [name for name in files if name.startswith(kind + "/")]


@app.get("/levels/home/<level>/scripts")
def levels_scripts(level):
    """What a level that is open brings along, and for one that is newer than the app its card."""
    if level not in playable():
        return fail("This level is not open.", 404)
    return ok(scripts=_brings(level, "js"), sounds=_brings(level, "sounds"), replaced=_seen["replaced"], **about(level))


@app.get("/levels/home/<level>/picture")
def levels_picture(level):
    """What a level that is newer than the app looks like. Everybody may see it: it hangs in the shop's window."""
    card = None if level in order else _card(level)
    if card:
        return Response(card["picture"], mimetype="image/webp")
    if level in order or "look/card.webp" not in _files(level):
        abort(404)
    return send_from_directory(PACKS / level, "look/card.webp", mimetype="image/webp")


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
            _wish(*answer["levels"])
            fetch_soon()
        elif action == "choose":
            choose(data.get("level"))
            _wish(data["level"])
            fetch_soon()
        elif action == "lost":
            lost(data.get("email"))
        elif action == "refresh":                               # with a level: this one is wanted now
            _wish(data.get("level"))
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
