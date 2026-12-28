#!/usr/bin/env python3
"""The levels of VacuumAdventure that are sold: what belongs to them, and the packs the shop's server hands out.

Living room and garden are free and part of the app, like everything the game itself needs. All other levels lie in paid/home/
(js/, look/, things/). Git ignores that folder and no build contains it: this repository is public, the levels are not.

    python3 scripts/home_levels.py sort                    finds what the free part needs, keeps it in the app and moves everything else to paid/home/
    python3 scripts/home_levels.py list                    writes paid/home/levels.json: the files of every level, in the order they are loaded
    python3 scripts/home_levels.py cards                   what the levels that are newer than the app still lack before they can go out
    python3 scripts/home_levels.py key ~/TikNova-levels.key       once: the key pair that signs the packs; the public half goes into tiknova/levels_info.py
    python3 scripts/home_levels.py pack <folder> --key ~/TikNova-levels.key       one pack for each level and the signed list, to upload
    python3 scripts/home_levels.py shop <folder> --key ~/TikNova-levels.key       only the prices and Ko-fi items anew, from paid/home/shop.json; the packs stay as they are

**To make a sold level better:** change it, "list" if it got or lost a file, "pack" into the same folder as before, upload what changed.
Whoever has the level gets it within a day. If the level needs something new in the app's own files, raise GAME in
tiknova/levels_info.py and release the app first: apps that are older keep the level they have. "pack" notices when that was forgotten.

**A new level** needs no new version of the app. It brings what the app cannot know: paid/home/cards/apart/<level>.json with its name, its line, what waits there and what the
gifts are called there, in every language, and its picture beside it (<level>.webp, 16 to 9; tiknova/levels_cards.py says how both are written). Its script
(paid/home/js/home_<level>.js) puts its tune into HOME.TUNES and what is felt there into HOME.FEEL.places; a band for the brushes, a drink or a kind of dirt
nobody had before goes into HOME.BANDS, HOME.DRINKS, HOME.BITS and so on in the same way. Sounds only it has lie in paid/home/sounds (home-….mp3; how many
takes there are: HOME.TAKES). Then "list", "cards", "pack", and upload: the apps show it within a day. Pack it from the state of the app that was released last:
with changes in the app's own files that are not out yet it would wait for them. Do not add it to DECKS or to the pages of the app as well.

**The two forms of a level.** The first levels that came after the app have their card in the signed list, and there it stays for good: the apps of that time know
a level by its card alone and would lose it, also where it was bought. Their cards lie in paid/home/cards. The list has no room for a thousand cards, so the
levels after them go out in the new form: the list has the English name alone, the pack brings the card and its picture (look/card.json, look/card.webp), and
name, line and description are on the website, one signed file for each language (media/words). Their cards lie in paid/home/cards/apart, where older copies of
this script do not look: those stop there instead of putting the card into the list. paid/home/apart.json names the levels that went out like this. "pack" adds
to it only if it is told to, once for each level, and never takes one away:

    python3 scripts/home_levels.py pack <folder> --key ~/TikNova-levels.key --apart <level>       (for two of them --apart twice)

The first time is the switch: the apps that can read the new form have to be out by then, and from then on "pack" takes no new level in the old one. It stops if a
card would disappear from the list or come back into it. It writes the words files into <folder>/words and into the website; with a key that is not the app's,
which is a trial, only into the folder, and then it leaves apart.json alone as well. The website goes online first, then the packs, the list last. After that
"python3 paid/website/tools/upload.py --words" says whether the list and the words fit together.

**When a level came out** stands in paid/home/since.json. "pack" writes the day of today there for a level it has not packed before, and the apps mark it as
new for seven days. If it is uploaded on a later day, put that day in and pack again. "" is a level that was there from the start: it never was new.

**What somebody sees before buying** is on the game's website: a film (media/clips/<level>.mp4) and large pictures (media/shots/<level>-1.webp, -2 …) in
paid/website/site. "pack" counts the pictures and tells the apps, so upload the website before the list.

**To change a price or an item:** paid/home/shop.json, then "shop", and upload levels.json and offers.json. An item that is no longer
sold stays in the file with "sold": false, so that an order that comes late still gets its levels.

What a level needs is followed from its own file through the building blocks (HOME.something) to the files that define them. The
tables of gifts, litter, rides and murk belong to the app and name a few blocks of paid files; a level needs those only if it
uses that entry. Where a level needs building blocks from the file of another level, it gets them without that level
("home_horror.kit.js"). "pack" makes every script hard to read on its way into the pack (paid/website/tools/shield.mjs); the readable
ones stay in paid/home. tests/home_places_check.mjs run with a single place loads exactly that level's files, so it finds what is missing.
"""
import argparse
import hashlib
import io
import json
import re
import shutil
import subprocess
import sys
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC, PAID = ROOT / "static" / "js" / "games", ROOT / "paid" / "home"
MODELS = ROOT / "static" / "models" / "home"
INFO = ROOT / "tiknova" / "levels_info.py"
PAGE = ROOT / "templates" / "overlays" / "home.html"
MOST_LIST = 2_090_000                                # the apps up to 2.4.3 read 2 MB of an answer, 2,097,152 bytes (MOST_JSON in tiknova/levels.py; 8 MB since then). The cards in the list
                                                     # stay there for good, 1.85 MB for 35 of them, and a level in the new form adds 0.2 kB: a thousand levels need 2.06 MB, with a 36th card they would not fit
MOST_CARD = 22_000                                   # bytes of the picture of a card in the list, which all levels share: cwebp -size 21500 -pass 6 -m 6 -sharp_yuv -af
TABLES = ("gifts", "bits", "rides", "murk")
LIST = re.compile(r"(\{% for part in \()(.*?)(\) %\})", re.S)

sys.path.insert(0, str(ROOT))
from tiknova import ed25519                          # noqa: E402
from tiknova import levels_cards                     # noqa: E402
from tiknova import levels_info                      # noqa: E402
from tiknova.levels_info import ENGINE, FREE, GAME   # noqa: E402


class Game:
    """All parts of the game as they lie on the disk now, the free ones and the paid ones."""

    def __init__(self):
        self.public = re.findall(r'"(\w+)"', LIST.search(PAGE.read_text(encoding="utf-8")).group(2))
        lost = {path.stem[5:] for path in PUBLIC.glob("home_*.js")} - set(self.public) - {"tunes"}
        if lost:
            sys.exit(f"These files are not on the game's page: {', '.join(sorted(lost))}. Put them into its list first.")
        known = json.loads((PAID / "levels.json").read_text(encoding="utf-8"))["parts"] if (PAID / "levels.json").is_file() else []
        lying = [path.stem[5:] for path in sorted((PAID / "js").glob("home_*.js"))] if PAID.is_dir() else []
        self.order = self.public + [part for part in known if part in lying and part not in self.public]
        self.order += [part for part in lying if part not in self.order]
        self.source = {part: self.path(part).read_text(encoding="utf-8") for part in self.order}
        self.source[""] = (PUBLIC / "home.js").read_text(encoding="utf-8")
        self.places, self.blocks, self.body, self.kit = {}, {}, {}, {}
        with_place = {str(self.path(part)): part for part in self.order if re.search(r"HOME\.PLACES\.\w+ = ", self.source[part])}
        for file, two in json.loads(self._node("--parted", *with_place)).items():       # a level's file also holds building blocks that others use
            self.kit[with_place[file]] = two["kit"]
            for place, body in two["places"].items():
                self.places[place], self.body[place] = with_place[file], body
        self.source.update(self.kit)                                # from here on a part is its building blocks; a level's own text is in body
        for part, text in self.source.items():
            for match in re.finditer(r"(?:^|[;{}\s])HOME\.(\w+) = (?!HOME\.\1 \|\|)", text):
                self.blocks.setdefault(match.group(1), set()).add(part)
            for match in re.finditer(r"HOME\.(?:BANDS|BITS|PIECES|TOSS|DRINKS|MURK|POUR|CREW|COSTUMES|RIDES)\.(\w+) = ", text):     # a kind of dirt or a thing to throw that a file adds to a table (HOME.BITS.leaf = …)
                if part not in TABLES:
                    self.blocks.setdefault(f'"{match.group(1)}"', set()).add(part)
        self.uses = {part: {name for name in set(re.findall(r"HOME\.(\w+)", text)) if name in self.blocks} for part, text in self.source.items()}
        self.entries = self._entries()

    def path(self, part: str) -> Path:
        name = f"home_{part}.js"
        return PUBLIC / name if (PUBLIC / name).is_file() else PAID / "js" / name

    @staticmethod
    def _node(*args: str) -> str:
        return subprocess.run(["node", "--expose-internals", str(ROOT / "tests" / "scopes_check.mjs"), *args], capture_output=True, text=True, check=True).stdout

    def _entries(self) -> dict:
        """The entries of the tables that use a building block: {"idol": {"idol"}, "roger": {"jolly"}, …}."""
        files = [str(PUBLIC / f"home_{table}.js") for table in TABLES]
        return {entry: set(names) for entry, names in json.loads(self._node("--entries", *files)).items()}

    def needed(self, place: str) -> set:
        """The parts a level's own text asks for, by name or through a gift or a costume it uses."""
        text = self.body[place]
        wanted = {name for name in re.findall(r"HOME\.(\w+)", text) + re.findall(r'"\w+"', text) if name in self.blocks}
        for entry, names in self.entries.items():
            if entry and f'"{entry}"' in text:
                wanted |= names & set(self.blocks)
        return self.closure({part for name in wanted for part in self.blocks[name]} | {self.places[place]})

    def closure(self, start) -> set:
        seen, todo = set(), list(start)
        while todo:
            part = todo.pop()
            if part in seen:
                continue
            seen.add(part)
            for name in self.entries.get("", ()) if part in TABLES else self.uses[part]:                 # of a table only what is needed whichever entry is played
                todo += [other for other in self.blocks.get(name, ()) if other not in seen]
        return seen

    def base(self) -> set:
        """What the app itself needs: the game, everything on its page that is no level, and the free levels."""
        return self.closure(["", *TABLES, "skins", "sound", *({"feel", "touch"} & set(self.uses)), "site", "stage", "litter", "robot"]).union(*(self.needed(place) for place in FREE))


def names_in(text: str) -> set:
    return set(re.findall(r'"([\w-]+)(?:/[\w-]+)?"', text)) | set(re.findall(r"(?:look|things|light)/([\w-]+)", text))


def models_of(game: Game, parts, places=()) -> dict:
    """The surfaces and models these parts and levels name: {"look": {…}, "things": {…}, "light": {…}}."""
    names = set().union(*(names_in(game.source[part]) for part in parts), *(names_in(game.body[place]) for place in places))
    found = {"look": set(), "things": set(), "light": set()}
    for home in (MODELS, PAID):
        for kind in found:
            for path in (home / kind).iterdir() if (home / kind).is_dir() else ():
                name = path.stem if path.is_file() else path.name
                if not name.startswith(".") and (name in names or re.sub(r"[_-](far|coarse|low)$", "", name) in names):
                    found[kind].add(path.name)
    return found


def sort_out() -> None:
    game = Game()
    base = game.base()
    wanted = models_of(game, base, FREE)
    moved = back = 0
    for part in [part for part in game.order if part]:
        source, home = game.path(part), PUBLIC if part in base else PAID / "js"
        if source.parent != home:
            home.mkdir(parents=True, exist_ok=True)
            shutil.move(source, home / source.name)
            moved, back = moved + (part not in base), back + (part in base)
    for kind in ("look", "things", "light"):
        for path in [path for folder in (MODELS, PAID) if (folder / kind).is_dir() for path in sorted((folder / kind).iterdir()) if not path.name.startswith(".")]:
            home = (MODELS if path.name in wanted[kind] else PAID) / kind
            if path.parent != home:
                home.mkdir(parents=True, exist_ok=True)
                shutil.move(path, home / path.name)
                moved, back = moved + (path.name not in wanted[kind]), back + (path.name in wanted[kind])
    text = PAGE.read_text(encoding="utf-8")
    free = ", ".join(f'"{part}"' for part in game.order if part in base)
    PAGE.write_text(LIST.sub(lambda match: match.group(1) + free + match.group(3), text, count=1), encoding="utf-8")
    write_list(game)
    print(f"{moved} files and folders moved to paid/home, {back} back into the app, which has {len(base) - 1} parts")


def levels_of(game: Game) -> dict:
    base, levels = game.base(), {}
    for place, part in game.places.items():
        if place in FREE:
            continue
        parts = game.needed(place) - base
        models = models_of(game, parts, [place])
        files = [f"js/home_{name}.kit.js" if name in game.kit and name != part else f"js/home_{name}.js" for name in game.order if name in parts]
        for kind in ("look", "things"):
            for name in sorted(models[kind]):
                path = PAID / kind / name
                if path.is_dir():
                    files += [f"{kind}/{name}/{file.name}" for file in sorted(path.iterdir()) if not file.name.startswith(".")]
                elif path.is_file():
                    files.append(f"{kind}/{name}")
        said = set().union(*(names_in(game.source[part]) for part in parts), names_in(game.body[place]))
        files += [f"sounds/{file.name}" for file in sorted((PAID / "sounds").glob("home-*.mp3")) if {file.stem, re.sub(r"-\d+$", "", file.stem)} & said]
        levels[place] = files
    return levels


def names_known() -> dict:
    """The levels the app knows by itself, with their names."""
    return dict(re.findall(r'(\w+): say\("([^"]+)"\)', re.search(r"places: \{ (.*?) \}", PAGE.read_text(encoding="utf-8")).group(1)))


def languages() -> list:
    """The languages of the app besides English."""
    return sorted(path.stem for path in (ROOT / "static" / "i18n").glob("[a-z]*.json"))


def apart_ids() -> list:
    """The levels that went out in the new form."""
    file = PAID / "apart.json"
    try:
        ids = json.loads(file.read_text(encoding="utf-8")) if file.is_file() else []
    except ValueError:
        ids = None
    if not isinstance(ids, list) or not all(isinstance(level, str) and levels_cards.ID.match(level) for level in ids):
        sys.exit("paid/home/apart.json is not a list of levels. Nothing was packed.")
    return ids


def website(kind: str) -> Path:
    """The folder of the website with one kind of files for the apps: "levels", "shots" or "words"."""
    return PAID.parent / "website" / "site" / "media" / kind


def lies(level: str, folder: Path) -> bool:
    return any((folder / f"{level}.{kind}").is_file() for kind in ("json", "webp"))


def card_folder(level: str) -> Path:
    """Where the card of a level lies, which says in which form it goes out: cards/apart for the new one, cards for the list."""
    return PAID / "cards" / "apart" if lies(level, PAID / "cards" / "apart") else PAID / "cards"


def lacks(game: Game, level: str, files: list, apart) -> list:
    """What a level that is newer than the app does not bring yet, in words."""
    cards, script = card_folder(level), game.path(game.places[level]).read_text(encoding="utf-8")
    new_form = cards.name == "apart"
    where = "paid/home/cards/apart" if new_form or level in apart else "paid/home/cards"
    if not levels_cards.ID.match(level):
        return ["its id: small letters and digits only, a letter first"]
    if level in apart and not new_form or new_form and lies(level, PAID / "cards"):
        return [f"its card in {where} alone, both files: from paid/home/cards an older copy of this script would put it into the list"]
    if not (cards / f"{level}.json").is_file() or not (cards / f"{level}.webp").is_file():
        return [f"{where}/{level}.json and {level}.webp"]
    try:
        said = json.loads((cards / f"{level}.json").read_text(encoding="utf-8"))
        levels_cards.draw_up(cards, level)
    except (ValueError, KeyError, IndexError, TypeError, AttributeError) as error:
        return [f"a card that can be read: something is missing or misspelt in {where}/{level}.json ({error!r})"]
    wrong = [f"a translation: {one}" for one in levels_cards.lacking(cards, level, languages())]
    if levels_cards.read(levels_cards.draw_up(cards, level)) is None:
        wrong.append(f"a card the app can read: texts up to {levels_cards.MOST_TEXT} signs, a WebP of up to {levels_cards.MOST_PICTURE // 1000} kB, \"{{0}}\" for who sent it in what the stream is told")
    if new_form and not (website("levels") / f"{level}.webp").is_file():
        wrong.append(f"its picture on the website, paid/website/site/media/levels/{level}.webp: whoever does not have the level yet sees that one")
    if not new_form and (size := (cards / f"{level}.webp").stat().st_size) > MOST_CARD:
        wrong.append(f"a smaller picture: {level}.webp has {size} bytes, up to {MOST_CARD} are fine (cwebp -size 21500 -pass 6 -m 6 -sharp_yuv -af); the website keeps the large one")
    drawn = set(re.findall(r"^  A\.(\w+) = ", (ROOT / "static" / "js" / "art.js").read_text(encoding="utf-8"), re.M))
    wrong += [f"the drawing {row[1]} (static/js/art.js does not have it)" for row in said["gifts"].values() if row[1] not in drawn | set(said.get("drawings") or {})]
    wrong += [f"another name for its drawing {name}: static/js/art.js has one that is called so" for name in sorted(drawn & set(said.get("drawings") or {}))]
    wrong += [f"another name for its sound {Path(name).stem}: the app has one that is called so" for name in files if name.startswith("sounds/") and (ROOT / "static" / "sounds" / "play" / Path(name).name).is_file()]
    wrong += [f"HOME.{table}.{level} in its script" for table in ("TUNES", "FEEL.places") if f"HOME.{table}.{level} = " not in script]
    return wrong


def newer(game: Game, levels: dict, apart) -> dict:
    """The levels the app does not know by itself, with what each of them still lacks."""
    known = names_known()
    return {level: lacks(game, level, files, apart) for level, files in levels.items() if level not in known}


def in_the_new_form(before: dict, levels: dict, names: dict, add: list, trial: bool) -> list:
    """The levels whose pack brings their card: those of paid/home/apart.json, and those that are added now. How a level went out stays for good, so nothing is
    packed if a card would disappear from the list or come back into it."""
    named, today = apart_ids(), time.strftime("%Y-%m-%d", time.gmtime())
    apart, out = list(dict.fromkeys([*named, *add])), days()
    went = {entry["id"]: "card" in entry for entry in before.get("levels", []) if "card" in entry or entry["id"] not in names}
    wrong = [f"{level}: its card is in the list and has to stay there. The apps from before the new form would lose the level, also where it was bought"
             for level, card in went.items() if card and (level in apart or level in names or level not in levels)]
    wrong += [f"{level}: it went out in the new form, but paid/home/apart.json does not name it. Is this the newest state of the private repository?"
              for level, card in went.items() if not card and level not in apart]
    wrong += [f"{level}: it is to go out in the new form, but there is no such level in paid/home/js that is newer than the app" for level in apart if level not in levels or level in names]
    for level in [level for level in levels if level not in names and level not in named and level not in went]:
        if level in add and not trial and out.get(level, today) < today:
            wrong.append(f"{level}: paid/home/since.json has an earlier day for it than today. A level that is out keeps its form; if it never was, put the day there on which it comes out")
        elif level not in add and card_folder(level).name == "apart":
            wrong.append(f"{level}: its card lies in paid/home/cards/apart, so it goes out in the new form, and for good. Say so once: --apart {level}")
        elif level not in add and named and before:
            wrong.append(f"{level}: the list in this folder does not have it, and its card lies in paid/home/cards. Is this the folder of last time? New levels have their card in paid/home/cards/apart")
    if wrong:
        sys.exit("\n".join(["Nothing was packed. The form in which a level went out stays for good:", *(f"  {one}" for one in wrong)]))
    return apart


def days() -> dict:
    """The day each level came out."""
    return json.loads((PAID / "since.json").read_text(encoding="utf-8")) if (PAID / "since.json").is_file() else {}


def held_words(file: Path, language: str, key: bytes):
    """(the file as it is, what it says) of a words file that was signed with this key before, or None."""
    try:
        data = file.read_bytes()
        said = json.loads(data)
        listed = json.loads(said["list"]) if ed25519.verify(key, said["list"].encode(), ed25519.unb64(said["sig"])) else {}
        return (data, listed) if listed.get("words") == language and type(listed.get("n")) is int else None
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return None


def words_files(cards: dict, seed: bytes, places: list) -> dict:
    """{language: its words file}: name, line and description of the levels in the new form, signed. "n" is one more than the highest number in these places,
    but only if the file says something else than before: an app fetches it again whenever it changes, and never takes one with a lower number."""
    files, key = {}, ed25519.public(seed)
    for language in ("en", *languages()):
        said = {level: levels_cards.says(card, language) for level, card in cards.items()}
        held = [one for place in places if (one := held_words(place / f"{language}.json", language, key))]
        highest = max((listed["n"] for _, listed in held), default=0)
        newest = [(data, listed["levels"]) for data, listed in held if listed["n"] == highest]
        if newest and all(levels == said for _, levels in newest):
            files[language] = newest[0][0]
            continue
        text = json.dumps({"v": 1, "n": highest + 1, "words": language, "levels": said}, separators=(",", ":"), ensure_ascii=False)
        files[language] = json.dumps({"list": text, "sig": ed25519.b64(ed25519.sign(seed, text.encode()))}, ensure_ascii=False).encode()
    return files


def write_list(game: Game) -> dict:
    levels = levels_of(game)
    PAID.mkdir(parents=True, exist_ok=True)
    listed = {"engine": ENGINE, "parts": [part for part in game.order if part not in game.base()], "levels": levels}
    (PAID / "levels.json").write_text(json.dumps(listed, indent=1) + "\n", encoding="utf-8")
    return levels


def shielded(plain: dict) -> dict:
    """The scripts of the levels, by their name in the pack, made hard to read: nobody who bought one gets the source. The same script always comes
    out the same, so a level that did not change gives the same pack. Without the tool nothing is packed at all."""
    names = sorted(plain, key=lambda name: -len(plain[name]))
    shares = [{name: plain[name] for name in names[start::4]} for start in range(4)]                  # four at a time: it is slow work

    def some(share: dict) -> dict:
        done = subprocess.run(["node", str(PAID.parent / "website" / "tools" / "shield.mjs"), "--all"], input=json.dumps(share), capture_output=True, text=True, encoding="utf-8")
        if done.returncode:
            sys.exit(f"The scripts could not be made hard to read, so nothing was packed. {done.stderr.strip()[-600:]}")
        return json.loads(done.stdout)

    with ThreadPoolExecutor(4) as pool:
        done = {name: text for share in pool.map(some, [share for share in shares if share]) for name, text in share.items()}
    if set(done) != set(plain) or any(not text.strip() or text == plain[name] for name, text in done.items()):
        sys.exit("Not every script came back hard to read, so nothing was packed.")
    return done


def pack(folder: Path, key: Path, add=()) -> None:
    """One zip for each level, and levels.json: what lies in them, signed, so that the app takes nothing that others made."""
    seed = ed25519.unb64(key.read_text(encoding="utf-8").strip())
    trial = ed25519.b64(ed25519.public(seed)) not in INFO.read_text(encoding="utf-8")
    if trial:
        print(f"Careful: this is not the key the app knows ({INFO.name}). It will refuse these packs.")
    game = Game()
    levels, names, before = write_list(game), names_known(), last_list(folder)
    apart = in_the_new_form(before, levels, names, list(add), trial)
    if any(newer(game, levels, apart).values()):
        sys.exit("\n".join(["Nothing was packed. These levels still lack something:", *(f"  {level}: {one}" for level, wrong in newer(game, levels, apart).items() for one in wrong)]))
    cards = {level: levels_cards.draw_up(card_folder(level), level) for level in levels if level not in names}
    folder.mkdir(parents=True, exist_ok=True)
    entries, total = [], 0
    scripts = sorted({name for files in levels.values() for name in files if name.endswith(".js")})
    hard = shielded({name[3:]: game.kit[name[8:-7]] if name.endswith(".kit.js") else (PAID / name).read_text(encoding="utf-8") for name in scripts})
    for place, files in levels.items():
        held = io.BytesIO()
        with zipfile.ZipFile(held, "w", zipfile.ZIP_DEFLATED) as pack_file:
            for name in files:
                entry = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))          # the same files give the same pack, whenever it is made
                entry.compress_type = zipfile.ZIP_DEFLATED if name.endswith(".js") else zipfile.ZIP_STORED
                pack_file.writestr(entry, hard[name[3:]].encode() if name.endswith(".js") else (PAID / name).read_bytes())
            if place in apart:
                card = zipfile.ZipInfo("look/card.json", (2026, 1, 1, 0, 0, 0))
                card.compress_type = zipfile.ZIP_DEFLATED
                pack_file.writestr(card, json.dumps(cards[place], separators=(",", ":"), ensure_ascii=False).encode())
                pack_file.writestr(zipfile.ZipInfo("look/card.webp", (2026, 1, 1, 0, 0, 0)), (card_folder(place) / f"{place}.webp").read_bytes())
        data = held.getvalue()
        (folder / f"{place}.zip").write_bytes(data)
        entries.append({"id": place, "name": names.get(place) or cards[place]["texts"][0], "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)})
        total += len(data)
    same = {entry["id"]: entry for entry in before.get("levels", [])}
    changed = [entry["id"] for entry in entries if same.get(entry["id"], {}).get("sha256") != entry["sha256"]]
    mark = {"number": GAME, "sha256": game_mark()}
    if changed and before.get("game", mark)["number"] == GAME and before.get("game", mark) != mark:
        sys.exit("The app's own files have changed since these packs were made. Raise GAME in tiknova/levels_info.py, release the app with it, then pack again.\nNothing was signed; the zips in the folder are new already.")
    out = days()
    for entry in entries:
        entry["since"] = out.setdefault(entry["id"], time.strftime("%Y-%m-%d", time.gmtime()))
        entry["needs"] = GAME if entry["id"] in changed else same[entry["id"]].get("needs", 1)
        entry["shots"] = shots_of(entry["id"])
        if entry["id"] in cards and entry["id"] not in apart:
            entry["card"] = cards[entry["id"]]
    homes = [folder / "words"] if trial else [folder / "words", website("words")]
    words = words_files({level: cards[level] for level in apart}, seed, homes) if apart else {}
    marks = {"words": {language: json.loads(data)["sig"][:16] for language, data in words.items()}} if words else {}        # they tell an app whether it has the newest ones
    sign(folder, seed, {"v": 1, "engine": ENGINE, "game": mark if changed or not before else before["game"], **marks, "levels": entries})
    fresh = [language for language, data in words.items() if before.get("words", {}).get(language) != marks["words"][language]]
    for home in homes if words else ():
        home.mkdir(parents=True, exist_ok=True)
        for language, data in words.items():
            (home / f"{language}.json").write_bytes(data)
    if not trial and apart != apart_ids():
        (PAID / "apart.json").write_text(json.dumps(apart, indent=1) + "\n", encoding="utf-8")
    (PAID / "since.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(f"{len(entries)} packs, {total / 1e6:.1f} MB, in {folder}. To upload: {', '.join(changed) or 'no pack'}, then levels.json and offers.json last.")
    if words:
        print(f"Levels in the new form: {len(apart)}. Their words are new in {len(fresh)} of {len(words)} languages. " + ("This was a trial: they are in the folder only, and apart.json is as it was."
              if trial else "They are in the website, which goes online before the list. After the list: python3 paid/website/tools/upload.py --words"))


def shots_of(level: str) -> int:
    """How many large pictures the website has of a level: they are numbered from 1 without a gap."""
    many = 0
    while (website("shots") / f"{level}-{many + 1}.webp").is_file():
        many += 1
    return many


def game_mark() -> str:
    """One checksum over the app's own files of the game: a pack that was made with these runs with these."""
    held = hashlib.sha256()
    for file in sorted(PUBLIC.glob("home*.js")) + [ROOT / "static" / "js" / "play3d.js"]:
        held.update(file.name.encode() + file.read_bytes())
    return held.hexdigest()


def last_list(folder: Path) -> dict:
    """What the signed list in this folder says, or nothing if there is none for this version of the game."""
    file = folder / "levels.json"
    try:
        listed = json.loads(json.loads(file.read_text(encoding="utf-8"))["list"])
        if not all(isinstance(entry["id"], str) for entry in listed["levels"]):
            raise ValueError
        return listed if listed["engine"] == ENGINE else {}
    except FileNotFoundError:
        return {}
    except (ValueError, KeyError, TypeError):
        sys.exit(f"{file} is damaged: it is no list of levels. Nothing was changed. Put the one of last time there: the shop has it as well.")


def sign(folder: Path, seed: bytes, listed: dict) -> None:
    """levels.json for the app, with what is sold as paid/home/shop.json has it, and offers.json, which tells the webhook what an item holds."""
    shop = json.loads((PAID / "shop.json").read_text(encoding="utf-8"))
    for_app = {**shop, "offers": [{name: offer[name] for name in ("id", "levels", "price", "kofi", "until", "then") if name in offer} for offer in shop["offers"] if offer.get("sold", True) and offer["kofi"]]}
    shown = levels_info.shop(for_app)
    if for_app["offers"] and len(shown["offers"]) != len(for_app["offers"]) or shown["price"] != shop["member"] or shop["standalone"] not in ("", shown["standalone"]):      # empty: the app shows the address it knows itself
        sys.exit("The app would not take everything in paid/home/shop.json: an address, a price or an id is not what it should be. Nothing was signed.")
    unsaid = [offer["id"] for offer, seen in zip(for_app["offers"], shown["offers"]) if ("until" in offer or "then" in offer) and seen.get("until") is None]
    if unsaid:                                 # a slip in the day, or a day that is over: older apps would go on naming the launch price
        sys.exit(f"The launch price of {', '.join(unsaid)} in paid/home/shop.json needs a last day that is still to come (YYYY-MM-DD) and the price after it (\"then\"). If that day is over, put the new price into \"price\" and take both out. Nothing was signed.")
    text = json.dumps({**listed, "shop": for_app}, separators=(",", ":"), ensure_ascii=False)
    answer = len(json.dumps({"list": text}, ensure_ascii=False).encode())      # as the shop writes it: signs of other languages as they are
    if answer > MOST_LIST:
        sys.exit(f"The list has become too long for the apps that are out there: {answer} of {MOST_LIST} bytes. Nothing was signed.")
    print(f"the shop's answer: {answer} of {MOST_LIST} bytes")
    (folder / "levels.json").write_text(json.dumps({"list": text, "sig": ed25519.b64(ed25519.sign(seed, text.encode()))}), encoding="utf-8")
    (folder / "offers.json").write_text(json.dumps({"offers": [{"kofi": offer["kofi"], **({"levels": offer["levels"]} if offer["levels"] else {"all": True})} for offer in shop["offers"] if offer["kofi"]]}, indent=1) + "\n", encoding="utf-8")


def shop_anew(folder: Path, key: Path) -> None:
    before = last_list(folder)
    if not before:
        sys.exit(f"There is no levels.json for this version of the game in {folder}. Make the packs first.")
    sign(folder, ed25519.unb64(key.read_text(encoding="utf-8").strip()), {name: before[name] for name in before if name != "shop"})
    print(f"Prices and items are signed anew. To upload: levels.json and offers.json, from {folder}.")


def new_key(path: Path) -> None:
    if path.exists():
        sys.exit(f"{path} exists already. A new key would make every pack signed with the old one worthless.")
    text, seed = INFO.read_text(encoding="utf-8"), ed25519.new_seed()
    if 'PACK_KEY = ""' not in text:
        sys.exit(f"{INFO.name} names a key already. A new one would make every pack signed with the old one worthless.")
    path.touch(mode=0o600)
    path.write_text(ed25519.b64(seed) + "\n", encoding="utf-8")
    INFO.write_text(text.replace('PACK_KEY = ""', f'PACK_KEY = "{ed25519.b64(ed25519.public(seed))}"'), encoding="utf-8")
    print(f"The key lies in {path}. Keep it safe, back it up, and never put it into a repository.\nIts public half stands in {INFO.relative_to(ROOT)} now.")


if __name__ == "__main__":
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("what", choices=("sort", "list", "cards", "key", "pack", "shop"))
    ask.add_argument("path", nargs="?", type=Path)
    ask.add_argument("--key", type=Path)
    ask.add_argument("--apart", action="append", default=[], metavar="LEVEL", help="pack: this level goes out in the new form from now on, and for good")
    given = ask.parse_args()
    if given.apart and given.what != "pack":
        ask.error("--apart belongs to pack")
    if given.what == "sort":
        sort_out()
    elif given.what == "list":
        for name, held in write_list(Game()).items():
            print(f"{name:12s} {len(held):4d} files")
    elif given.what == "cards":
        now, gone = Game(), apart_ids()
        for name, wrong in newer(now, levels_of(now), gone).items():
            first = f", the first time with --apart {name}" if card_folder(name).name == "apart" and name not in gone else ""
            print("\n".join([f"{name}: {'ready to go out' + first if not wrong else 'still lacks'}", *(f"  {one}" for one in wrong)]))
    elif given.what == "key" and given.path:
        new_key(given.path.expanduser())
    elif given.what == "pack" and given.path and given.key:
        pack(given.path.expanduser(), given.key.expanduser(), given.apart)
    elif given.what == "shop" and given.path and given.key:
        shop_anew(given.path.expanduser(), given.key.expanduser())
    else:
        ask.error("this needs a path (and --key for pack and shop)")
