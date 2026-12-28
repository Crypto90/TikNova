"""The card of a level of VacuumAdventure: everything the app has to know about a level that is newer than itself.

The app knows the levels it was released with by heart: their names, what the gifts are called there and their pictures are part of it.
A level that came later says all of that itself, in its entry of the shop's signed list, so that it stands in the dashboard, can be
bought, is downloaded and is played without a new version of the app. Its tune, what a controller makes of it and the sounds only it
has are in its pack.

How it is written (paid/home/cards/<level>.json, with the picture beside it as <level>.webp, 16 to 9):

    {"name": "Pinball machine", "line": "Between bumpers and flippers",
     "told": "Two or three sentences for the window in which a level is looked at before it is bought: what lies there, what is special, what gifts bring.",
     "gifts": {"sock": ["Rubber ring in the brushes", "rubberring", "", "There is a rubber ring in the brushes"], ...},
     "drawings": {"rubberring": "<circle .../>"},
     "words": {"de": {"Pinball machine": "Flipperautomat", ...}, ...}}

"gifts" is what stands in HERE of templates/overlays/home.html: name, drawing, what the stream is told ("" for the usual words), what is
stuck in the brushes. What a card does not name is called as in the living room. "drawings" are those static/js/art.js does not have.

How it stands in the list (``draw_up`` makes it, ``read`` takes it apart again): "texts" are the English texts, the name, the line
and what is told first; "words" the same in every language, in the same order; a gift names its texts by their number; "picture" is base64.

The list has no room for a thousand cards. A level in the new form stands there with its English name only, and its card is in its pack
(look/card.json, with the picture beside it as look/card.webp). What everybody has to read before that, the name, the line and what is told, is
on the game's website: one signed file for each language with the texts of all these levels (``read_words``).

Nothing in here needs the app: scripts/home_levels.py uses it too.
"""
import base64
import binascii
import hashlib
import json
import re
from pathlib import Path

MOST_PICTURE, MOST_DRAWING, MOST_TEXT = 40_000, 8_000, 600      # bytes of a picture, signs of a drawing and of a text
ID = re.compile(r"[a-z][a-z0-9]{1,39}\Z")
_NAME = re.compile(r"[a-z][a-z0-9]{1,29}\Z")
_LANGUAGE = re.compile(r"[a-z]{2,3}(?:-[A-Za-z]{2,4})?\Z")


def _texts(said: dict) -> list:
    """Every text of a card as it was written, once: the name, the line, what is told, then those of the gifts."""
    return list(dict.fromkeys([said["name"], said["line"], said["told"], *(text for row in said["gifts"].values() for text in (row[0], *row[2:]) if text)]))


def draw_up(folder: Path, level: str) -> dict:
    """The card of a level as it goes into the list. What is not translated yet stays English (``lacking`` names it)."""
    said = json.loads((folder / f"{level}.json").read_text(encoding="utf-8"))
    texts = _texts(said)
    number = {text: at for at, text in enumerate(texts)}
    return {"texts": texts, "words": {code: [own.get(text) or text for text in texts] for code, own in sorted(said["words"].items())},
            "gifts": {effect: [number[row[0]], row[1], *(number.get(text) for text in (*row[2:], "", "")[:2])] for effect, row in said["gifts"].items()},
            "drawings": said.get("drawings") or {}, "picture": base64.b64encode((folder / f"{level}.webp").read_bytes()).decode()}


def lacking(folder: Path, level: str, languages) -> list:
    """What is still to be done before a card can go out: texts without a translation, or whose holes ({0}) are not the same."""
    said, holes = json.loads((folder / f"{level}.json").read_text(encoding="utf-8")), re.compile(r"\{\d+\}")
    return [f"{code}: {text}" for code in languages for text in _texts(said)
            if sorted(holes.findall(said["words"].get(code, {}).get(text, "-{99}"))) != sorted(holes.findall(text))]


def _is_text(value, most: int = MOST_TEXT) -> bool:
    return isinstance(value, str) and 0 < len(value.strip()) and len(value) <= most


def _is_gift(row, texts: list) -> bool:
    """[number of its name, drawing, number of what the stream is told or None, number of what is stuck or None]"""
    numbers = [row[0], *row[2:]] if isinstance(row, list) and len(row) == 4 else []
    return (bool(numbers) and all(number is None or type(number) is int and 0 <= number < len(texts) for number in numbers) and row[0] is not None
            and bool(_NAME.match(str(row[1]))) and (row[2] is None or "{0}" in texts[row[2]]))


def read(said) -> dict | None:
    """A card out of the list, ready for ``about``. None if something in it is not what it has to be: a level whose card cannot be
    read is not shown, and no other one suffers from it."""
    if not isinstance(said, dict):
        return None
    texts, words, gifts, drawings = (said.get(name) for name in ("texts", "words", "gifts", "drawings"))
    if not (isinstance(texts, list) and len(texts) >= 3 and all(map(_is_text, texts)) and all(isinstance(part, dict) for part in (words, gifts, drawings))):
        return None
    if not all(_LANGUAGE.match(str(code)) and isinstance(own, list) and len(own) == len(texts) and all(map(_is_text, own)) for code, own in words.items()):
        return None
    if not all(_NAME.match(str(effect)) and _is_gift(row, texts) for effect, row in gifts.items()) or not all(_NAME.match(str(name)) and _is_text(drawing, MOST_DRAWING) for name, drawing in drawings.items()):
        return None
    try:
        picture = base64.b64decode(str(said.get("picture") or ""), validate=True)
    except (binascii.Error, ValueError):
        return None
    if not (picture[:4] == b"RIFF" and picture[8:12] == b"WEBP" and len(picture) <= MOST_PICTURE):
        return None
    return {"texts": texts, "words": words, "gifts": gifts, "drawings": drawings, "picture": picture, "mark": hashlib.sha256(picture).hexdigest()[:10]}


def read_words(said, language: str) -> dict:
    """{level: [name, line, told]} out of the words file of a language, whose signature was checked before. A row that is not what it has to be
    is left out, and no other one suffers from it; what is no words file of this language holds none."""
    rows = said.get("levels") if isinstance(said, dict) and said.get("words") == language else None
    return {level: row for level, row in rows.items() if ID.match(level) and isinstance(row, list) and len(row) == 3 and all(map(_is_text, row))} if isinstance(rows, dict) else {}


def says(card: dict, language: str) -> list:
    """[name, line, told] of a card in a language, in English if it does not have that one."""
    return (card["words"].get(language) or card["texts"])[:3]


def about(card: dict, language: str) -> dict:
    """What a card says in a language: {"name", "line", "told", "gifts", "drawings"}, the gifts as in HERE of templates/overlays/home.html."""
    texts = card["words"].get(language) or card["texts"]
    say = lambda number: None if number is None else texts[number]                 # noqa: E731
    return {"name": texts[0], "line": texts[1], "told": texts[2], "drawings": card["drawings"],
            "gifts": {effect: [say(row[0]), row[1], say(row[2]), say(row[3])] for effect, row in card["gifts"].items()}}
