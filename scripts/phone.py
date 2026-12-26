"""What VacuumAdventure needs on a phone, a tablet or a TV, where no Python runs: the pages, the texts and the files, made ready here.

    python scripts/phone.py <folder>        write everything into this folder; the shells in mobile/ carry it

The pages are the same as on a computer (templates/overlays/, with ``alone`` and ``phone`` set), once for every language, because nobody could
translate them there: /de/home.html, /de/shine.html and /de/words.js. What the program answers on a computer the page answers itself
(static/js/alone/phone.js), with the constants of tiknova/levels_info.py (``constants``, /info.js). /shell.js is made by the shell.

Nothing that is sold can get in: only files that Git knows are taken, and paid/ is not one of them."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
WORLDS = ("home", "shine")
FOLDERS = ("static/models", "static/sounds/play", "static/vendor/three", "static/vendor/cannon-es", "static/img/levels", "static/img/decks", "static/img/apps", "static/fonts", "licences")
FILES = ("static/icon-96.png", "static/icon.png", "NOTICE.md", "LICENSE")
# What the first page says when a device cannot play. In English here; the other languages are in static/i18n/_alone/.
FIRST = {
    "old": "This device needs an update first", "update": "The game is drawn by the web view of your device, and this one is too old. Update “Android System WebView” and “Chrome” in the Play Store, then open the game again.",
    "none": "3D is not available here", "draw": "This device cannot draw 3D graphics of this kind. The game runs on Windows, macOS and Linux as well.",
    "small": "This device has little memory", "memory": "The places of this game are large. It may get slow here, or close by itself. Your progress is kept.",
    "fell": "The game has stopped", "simpler": "It needed more memory than this device could give. Your progress is kept. The picture is set to “Smooth” now.", "on": "Play",
}


def constants() -> dict:
    """PHONE_INFO of static/js/alone/phone.js and levels.js."""
    from tiknova import i18n, levels_info as info, program
    from tiknova.levels_info import DECKS, FREE
    releases = f"github.com/{program.VACUUMADVENTURE.repository}/releases"
    return {"package": "VacuumAdventure-Android.apk", "releases": {"feed": f"https://api.github.com/repos/{program.VACUUMADVENTURE.repository}/releases/latest", "packages": f"https://{releases}/download/", "page": f"https://{releases}"},
            "version": program.VACUUMADVENTURE.version, "decks": list(DECKS), "free": list(FREE), "engine": info.ENGINE, "game": info.GAME, "shop": info.SHOP, "proofKey": info.PROOF_KEY, "supporterKey": info.SUPPORTER_KEY, "packKey": info.PACK_KEY,
            "media": info.MEDIA, "member": info.KOFI_MEMBER, "memberPrice": info.MEMBER_PRICE, "standalone": info.STANDALONE, "kofi": info.KOFI, "offers": [dict(offer) for offer in info.OFFERS], "family": program.FAMILY, "languages": i18n.available()}


def tracked() -> set[str]:
    """What belongs to the project: known to Git, or new and not ignored."""
    said = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return {name for name in said.splitlines() if not name.startswith("paid/")}


def words(code: str, needless: set[str]) -> str:
    """/<code>/words.js: what /i18n.js and /alone-words.js are on a computer."""
    from tiknova import i18n, program
    catalogue = {text: said for text, said in i18n.catalogue(code).items() if text.removesuffix(i18n.FEW) not in needless} | program.own_words(code)
    return f"window.TN_LANG = {json.dumps(code)};\nwindow.TN_FOR = \"viewers\";\nwindow.TN_I18N = {json.dumps(catalogue, ensure_ascii=False)};\n{i18n._PLURAL}"


def _said(text: str) -> str:
    return text.replace('\\"', '"').replace("\\'", "'").replace("&amp;", "&").replace("&quot;", '"').replace("&nbsp;", " ")


class Haystack:
    """A long text that is asked thousands of times whether a sentence is in it: it knows where its words are, and looks only there."""

    def __init__(self, text: str):
        self.text, self.raw, self.places = text, text.encode(), {}
        for word in re.finditer(r"[A-Za-z]+", text):
            self.places.setdefault(word[0], []).append(word.start())

    def __contains__(self, sentence: str) -> bool:
        inner = list(re.finditer(r"[A-Za-z]+", sentence))[1:-1]      # the first and the last one may be part of a longer word
        if not inner:
            return sentence.encode() in self.raw
        rare = min(inner, key=lambda word: len(self.places.get(word[0], ())))
        return any(at >= rare.start() and self.text.startswith(sentence, at - rare.start()) for at in self.places.get(rare[0], ()))


def only_tiknova(taken: list[str], pages: list[str]) -> set[str]:
    """The texts of the catalogue that nobody can read here: they stand somewhere in TikNova, and nowhere in what the phone gets. A text that is found
    nowhere at all stays, because it may be one that a level brings to life."""
    with open(ROOT / "static/i18n/_texts.json", encoding="utf-8") as handle:
        texts = json.load(handle)
    here = _said("\n".join([(ROOT / name).read_text(encoding="utf-8") for name in taken if name.endswith((".js", ".html")) and not name.startswith("static/vendor/")] + pages))
    there = _said("\n".join(path.read_text(encoding="utf-8") for folder, kinds in (("templates", "*.html"), ("static/js", "*.js"), ("tiknova", "*.py")) for path in sorted((ROOT / folder).rglob(kinds))))
    here, there, plain = Haystack(here), Haystack(there), Haystack(re.sub(r"\s+", " ", there))
    return {text for text in texts if text not in here and (text in there or text in plain)}


def pages(**how) -> dict[str, str]:
    """Both games, in English. ``how`` says otherwise than for a phone what the templates are told."""
    from flask import render_template
    from tiknova import alone, core, program
    with core.app.test_request_context("/"):
        return {world: render_template(f"overlays/{world}.html", overlay=alone.WORLDS[world], version=program.VACUUMADVENTURE.version, program=program.VACUUMADVENTURE.name, **(how or {"alone": True, "phone": True})) for world in WORLDS}


def files(pages: list[str], also: tuple = ()) -> list[str]:
    """What these pages are made of and what the game loads while it runs. Only what belongs to the project, and nothing that is lacking."""
    here = tracked()
    asked = {address.lstrip("/") for page in pages for address in re.findall(r'(?:src|href)="(/static/[^"]+)"', page)}
    taken = sorted({name for name in here if name.startswith(tuple(part + "/" for part in FOLDERS)) or name in FILES} | asked | set(also))
    lacking = [name for name in taken if name not in here or not (ROOT / name).is_file()]
    if lacking:
        raise SystemExit("this is not part of the project: " + ", ".join(lacking))
    return taken


def info_js(info: dict) -> str:
    """/info.js: the constants, and what the first page says."""
    from tiknova import i18n, program
    first = {one["code"]: {key: program.own_words(one["code"]).get(text) or i18n.catalogue(one["code"]).get(text) or text for key, text in FIRST.items()} for one in info["languages"]}
    return "window.PHONE_INFO = " + json.dumps(info | {"first": first}, ensure_ascii=False) + ";\n"


def write(folder: Path) -> None:
    from tiknova import i18n
    info, both = constants(), pages()
    if folder.exists():
        shutil.rmtree(folder)
    taken = files(list(both.values()), ("static/js/alone/first.js",))
    for name in taken:
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, folder / name)
    needless = only_tiknova(taken, list(both.values()))
    for code in (one["code"] for one in info["languages"]):
        (folder / code).mkdir()
        for world, page in both.items():
            (folder / code / f"{world}.html").write_text(i18n.localize_html(page, code), encoding="utf-8")
        (folder / code / "words.js").write_text(words(code, needless), encoding="utf-8")
    (folder / "info.js").write_text(info_js(info), encoding="utf-8")
    shutil.copyfile(ROOT / "templates/alone/first.html", folder / "index.html")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as aside:      # Windows keeps the log until the end; tiknova wants a folder of its own as soon as it is loaded: never the player's
        os.environ["VACUUMADVENTURE_DATA_DIR"] = os.environ["TIKNOVA_DATA_DIR"] = aside
        write(Path(sys.argv[1]).resolve())
