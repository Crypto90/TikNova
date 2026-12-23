#!/usr/bin/env python3
"""The levels of VacuumAdventure that are sold: what belongs to them, and the packs the shop's server hands out.

Living room and garden are free and part of the app, like everything the game itself needs. All other levels lie in paid/home/
(js/, look/, things/). Git ignores that folder and no build contains it: this repository is public, the levels are not.

    python3 scripts/home_levels.py sort                    finds what the free part needs, keeps it in the app and moves everything else to paid/home/
    python3 scripts/home_levels.py list                    writes paid/home/levels.json: the files of every level, in the order they are loaded
    python3 scripts/home_levels.py key ~/TikNova-levels.key       once: the key pair that signs the packs; the public half goes into tiknova/levels_info.py
    python3 scripts/home_levels.py pack <folder> --key ~/TikNova-levels.key       one pack for each level and the signed list, to upload
    python3 scripts/home_levels.py shop <folder> --key ~/TikNova-levels.key       only the prices and Ko-fi items anew, from paid/home/shop.json; the packs stay as they are

**To make a sold level better:** change it, "list" if it got or lost a file, "pack" into the same folder as before, upload what changed.
Whoever has the level gets it within a day. If the level needs something new in the app's own files, raise GAME in
tiknova/levels_info.py and release the app first: apps that are older keep the level they have. "pack" notices when that was forgotten.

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
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC, PAID = ROOT / "static" / "js" / "games", ROOT / "paid" / "home"
MODELS = ROOT / "static" / "models" / "home"
INFO = ROOT / "tiknova" / "levels_info.py"
PAGE = ROOT / "templates" / "overlays" / "home.html"
TABLES = ("gifts", "bits", "rides", "murk")
LIST = re.compile(r"(\{% for part in \()(.*?)(\) %\})", re.S)

sys.path.insert(0, str(ROOT))
from tiknova import ed25519                          # noqa: E402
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
            for match in re.finditer(r"HOME\.(?:BITS|PIECES|TOSS|DRINKS|MURK|POUR|CREW|COSTUMES|RIDES)\.(\w+) = ", text):     # a kind of dirt or a thing to throw that a file adds to a table (HOME.BITS.leaf = …)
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
        levels[place] = files
    return levels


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


def pack(folder: Path, key: Path) -> None:
    """One zip for each level, and levels.json: what lies in them, signed, so that the app takes nothing that others made."""
    seed = ed25519.unb64(key.read_text(encoding="utf-8").strip())
    if ed25519.b64(ed25519.public(seed)) not in INFO.read_text(encoding="utf-8"):
        print(f"Careful: this is not the key the app knows ({INFO.name}). It will refuse these packs.")
    game = Game()
    levels = write_list(game)
    folder.mkdir(parents=True, exist_ok=True)
    names = dict(re.findall(r'(\w+): say\("([^"]+)"\)', re.search(r"places: \{ (.*?) \}", PAGE.read_text(encoding="utf-8")).group(1)))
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
        data = held.getvalue()
        (folder / f"{place}.zip").write_bytes(data)
        entries.append({"id": place, "name": names[place], "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)})
        total += len(data)
    before = last_list(folder)
    same = {entry["id"]: entry for entry in before.get("levels", [])}
    changed = [entry["id"] for entry in entries if same.get(entry["id"], {}).get("sha256") != entry["sha256"]]
    mark = {"number": GAME, "sha256": game_mark()}
    if changed and before.get("game", mark)["number"] == GAME and before.get("game", mark) != mark:
        sys.exit("The app's own files have changed since these packs were made. Raise GAME in tiknova/levels_info.py, release the app with it, then pack again.\nNothing was signed; the zips in the folder are new already.")
    for entry in entries:
        entry["needs"] = GAME if entry["id"] in changed else same[entry["id"]].get("needs", 1)
    sign(folder, seed, {"v": 1, "engine": ENGINE, "game": mark if changed or not before else before["game"], "levels": entries})
    print(f"{len(entries)} packs, {total / 1e6:.1f} MB, in {folder}. To upload: {', '.join(changed) or 'no pack'}, then levels.json and offers.json last.")


def game_mark() -> str:
    """One checksum over the app's own files of the game: a pack that was made with these runs with these."""
    held = hashlib.sha256()
    for file in sorted(PUBLIC.glob("home*.js")) + [ROOT / "static" / "js" / "play3d.js"]:
        held.update(file.name.encode() + file.read_bytes())
    return held.hexdigest()


def last_list(folder: Path) -> dict:
    """What the signed list in this folder says, or nothing if there is none for this version of the game."""
    try:
        listed = json.loads(json.loads((folder / "levels.json").read_text(encoding="utf-8"))["list"])
    except FileNotFoundError:
        return {}
    return listed if listed["engine"] == ENGINE else {}


def sign(folder: Path, seed: bytes, listed: dict) -> None:
    """levels.json for the app, with what is sold as paid/home/shop.json has it, and offers.json, which tells the webhook what an item holds."""
    shop = json.loads((PAID / "shop.json").read_text(encoding="utf-8"))
    for_app = {**shop, "offers": [{name: offer[name] for name in ("id", "levels", "price", "kofi")} for offer in shop["offers"] if offer.get("sold", True) and offer["kofi"]]}
    shown = levels_info.shop(for_app)
    if for_app["offers"] and len(shown["offers"]) != len(for_app["offers"]) or shown["price"] != shop["member"] or shown["standalone"] != shop["standalone"]:
        sys.exit("The app would not take everything in paid/home/shop.json: an address, a price or an id is not what it should be. Nothing was signed.")
    text = json.dumps({**listed, "shop": for_app}, separators=(",", ":"), ensure_ascii=False)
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
    ask.add_argument("what", choices=("sort", "list", "key", "pack", "shop"))
    ask.add_argument("path", nargs="?", type=Path)
    ask.add_argument("--key", type=Path)
    given = ask.parse_args()
    if given.what == "sort":
        sort_out()
    elif given.what == "list":
        for name, held in write_list(Game()).items():
            print(f"{name:12s} {len(held):4d} files")
    elif given.what == "key" and given.path:
        new_key(given.path.expanduser())
    elif given.what == "pack" and given.path and given.key:
        pack(given.path.expanduser(), given.key.expanduser())
    elif given.what == "shop" and given.path and given.key:
        shop_anew(given.path.expanduser(), given.key.expanduser())
    else:
        ask.error("this needs a path (and --key for pack and shop)")
