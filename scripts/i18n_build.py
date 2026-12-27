"""Builds the language files of the app (static/i18n/<code>.json).

    python scripts/i18n_build.py            # every language, only what is missing
    python scripts/i18n_build.py de es      # only these
    python scripts/i18n_build.py --list     # only collect the English texts and say how many there are

The app is written in English. This script collects every text a person can
read in the dashboard (from the rendered page, from the scripts and from the
texts the server sends) and in the overlays, and has the ones a language file does not know yet
translated by a public translation service. A translation is only accepted if
it still holds every placeholder ({0}, <1>…</1>) of its English text.

Machine translation gets short labels wrong ("Clear", "Share"). Corrections
go into scripts/i18n_glossary.json and always win; run the script again after
changing it. Its "terms" part replaces a word of the service by the app's own
word in every text of a language ("Betrachter" becomes "Zuschauer"). A text
that vanished from the app is dropped from the files. When the service gives
no usable answer, the translation that is there already stays.

Languages with a form of their own for a few (2 to 4 in Russian, FEW below)
have it under the English text for many with " #few" behind it. Those come
from the glossary only.
"""
import ast
import glob
import html as html_lib
import json
import os
import re
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ.setdefault("TIKNOVA_DATA_DIR", tempfile.mkdtemp(prefix="tiknova-i18n-"))

import requests  # noqa: E402
from flask import render_template  # noqa: E402

from tiknova import actions, chatbot, i18n, pages, play, pond, server, skyline, translate, widgets  # noqa: E402,F401
from tiknova.core import VERSION, app  # noqa: E402

OUT = os.path.join(ROOT, "static", "i18n")
GLOSSARY = os.path.join(ROOT, "scripts", "i18n_glossary.json")
FEW = ("cs", "pl", "ro", "ru", "uk")
V0, V1, HOLE = "⁣", "⁤", "\u0001"
BRAND = {"TikNova", "TikTok", "OBS", "Discord", "Minecraft", "Streamer.bot", "YouTube", "Spotify", "Streamlabs", "GitHub", "Ko-fi", "gamernova.net"}
# Words that are the same in every language: names of services and gifts, and streaming words nobody translates.
KEEP = {"Twitch", "TikTok LIVE Studio", "Telegram", "Instagram", "Facebook", "Snapchat", "Kick", "Microsoft", "Likeathon", "Cyberpunk", "Synthwave", "Anime", "Neon",
        "Chatbot", "Hotkeys", "Overlays", "Overlay", "Likes", "Live", "Chat", "Stream", "Token", "Server", "Port", "Timer", "Banner", "Text-to-Speech",
        "Rose", "Lion", "Corgi", "Galaxy", "Whale", "Rocket", "Dragon", "Crown", "Swan", "Doughnut", "Perfume", "Confetti", "Money Gun", "Sports Car",
        "Heart Me", "Finger Heart", "Hand Heart", "Ice Cream Cone", "Paper Crane", "Train", "TikTok Universe", "Bling", "Escape", "Enter", "Space", "WhatsApp", "X",
        "ABCD-EFGH-JKLM-NPQR", "ABCD-2345",       # what a code looks like
        "Subathon", "Gift Battle", "Coin Match", "Stream Buddies", "Webhook", "Segoe UI", "Showcase", "Points Drop",
        "Arcade", "Titan Raid", "Star Clash", "Comet Run", "Treasure Grid", "Skyline", "Brain Sprint", "Nova Quiz", "Best Guess", "Vault", "Chat versus you", "Last Island", "Nebula Drift", "Gate Guard", "Star Drop", "Moon Pond", "Lamplighter", "Station Shine", "VacuumAdventure", "ControlTogether", "CryptoPad",  # the games and the sister apps keep their names in every language
        "ctrl+shift+a, f9", "ctrl+alt+1", "f9 or ctrl+shift+a or w, w, space", "give {player} diamond {count} say {user} sent {gift}", "!hype",      # to be typed exactly like this
        "Luna", "Max", "Mia", "Yuki", "Sunny", "Jonas", "Amira", "Pixel Pete"}       # the made-up viewers of the test buttons
# Not texts of the app: notes for developers in the browser console and pieces of code.
NOISE = re.compile(r"console\.\w+\((?:[^()]|\([^()]*\))*\)|\"use strict\"|'use strict'")


def stays(text: str) -> bool:
    """A text no language changes: a name, an address, a key combination, an abbreviation."""
    bare = text.strip(" .:…!?")
    return (bare in KEEP or (text[0] in "@!#" and " " not in text) or text.startswith("http")
            or (not text.endswith("!") and bool(re.fullmatch(r"[A-Z0-9+/&. -]{1,5}", bare)))      # "GOAL!" is shouted, not abbreviated
            or bool(re.fullmatch(r"(?:ctrl|alt|shift|cmd|f\d+)(?:\+\w+)*", bare)))
PLACEHOLDER = re.compile(r"\{[A-Za-z0-9_]*\}|<\s*/?\s*\d+\s*/?\s*>")


# ── Collecting the English texts ─────────────────────────────────────────────

def has_words(text: str) -> bool:
    return any(ch.isalpha() for ch in PLACEHOLDER.sub("", text))


def from_page() -> list[str]:
    with app.test_request_context("/"):
        found = i18n.collect_html(render_template("dashboard.html", version=VERSION))
        for dock in pages.DOCKS:
            found += i18n.collect_html(render_template("dock.html", dock=dock))
        for page in ("companion.html", "companion_door.html"):
            found += i18n.collect_html(render_template(page, version=VERSION, playable=play.PLAYABLE))
        found += i18n.collect_html(render_template("streambar.html", version=VERSION))
        for overlay in pages.OVERLAYS:
            found += i18n.collect_html(render_template("widget.html", theme="modern", version=VERSION) if overlay.get("path") else render_template(f"overlays/{overlay['id']}.html", overlay=overlay))
    return found


def _skip_string(source: str, i: int) -> int:
    quote = source[i]
    i += 1
    while i < len(source) and source[i] != quote:
        i += 2 if source[i] == "\\" else 1
    return i + 1


def _template(source: str, i: int) -> tuple[list[str], int]:
    """Read a template literal that starts after its opening backtick. Returns its fixed pieces and where it ends."""
    pieces, piece = [], []
    while i < len(source):
        ch = source[i]
        if ch == "\\":
            piece.append(source[i:i + 2])
            i += 2
        elif ch == "`":
            pieces.append("".join(piece))
            return pieces, i + 1
        elif source.startswith("${", i):
            pieces.append("".join(piece))
            piece, depth, i = [], 1, i + 2
            while i < len(source) and depth:
                ch = source[i]
                if ch in "\"'":
                    i = _skip_string(source, i)
                elif ch == "`":
                    i = _template(source, i + 1)[1]
                else:
                    depth += 1 if ch == "{" else -1 if ch == "}" else 0
                    i += 1
        else:
            piece.append(ch)
            i += 1
    pieces.append("".join(piece))
    return pieces, i


def from_templates(source: str) -> list[str]:
    """The texts inside html`…` templates, as the browser will see them: values become {0}, {1}, …"""
    found, i = [], 0
    while True:
        i = source.find("html`", i)
        if i < 0:
            return found
        pieces, _end = _template(source, i + 5)
        i += 5                                        # templates nested in a value are found on the way
        markup, in_tag = pieces[0], False
        for piece in pieces[1:]:
            before = markup
            open_at, close_at = before.rfind("<"), before.rfind(">")
            in_tag = in_tag if open_at == -1 and close_at == -1 else open_at > close_at
            markup += (HOLE if in_tag else V0 + "x" + V1) + piece
        for attribute in re.finditer(r'\b(?:title|placeholder|aria-label)="([^"]*)"', markup):
            if HOLE not in attribute.group(1) and has_words(attribute.group(1)):
                found.append(" ".join(html_lib.unescape(attribute.group(1)).split()))
        for text in re.split(r"<[^>]*>", markup):
            numbers = iter(range(100))
            key = " ".join(html_lib.unescape(re.sub(V0 + ".*?" + V1, lambda _m: "{%d}" % next(numbers), text)).split())
            if has_words(key):
                found.append(key)


SEMICOLON = re.compile(r"^[^;:]*[\w)}.]; \w[^;:]*[.!?…\w]$")      # in a sentence, not between two pieces of a style or a script


def looks_like_text(text: str) -> bool:
    if not has_words(text) or len(text) < 3 or len(text) > 400 or any(ch in text for ch in "<>=\\|") or (";" in text and (len(text.split()) < 5 or not SEMICOLON.search(text))) or text[0] in "#./[$^(" or text.strip()[0] in ":?":
        return False
    if text.startswith(("http", "fa-", "tn-", "data-", "tiknova", "opacity ", "transform ")) or "${" in text or "TN." in text:
        return False
    if re.search(r"[a-z]\(|px\b|\dr?em\b", text):
        return False                                  # a piece of a style: translate(…), 12px, 2rem
    words = text.split()
    if len(words) > 1 and all(re.fullmatch(r"[!a-z0-9\[\]\-:/.%#_]+", w) for w in words) and any(re.search(r"[-:/\[\]_]", w) for w in words):
        return False                                  # a list of class names
    if text.count('"') % 2 or text.count("(") != text.count(")") or text.count("{") != text.count("}") or text.count("[") != text.count("]"):
        return False                                  # a piece of code, or half of a sentence glued together
    if len(words) == 1:
        return bool(re.fullmatch(r"[A-Z][a-zà-ÿ]{2,}[!?.…:]?", text))
    return True


STRING = re.compile(r'"((?:[^"\\\n]|\\.)*)"|\'((?:[^\'\\\n]|\\.)*)\'')


def _value(match) -> str:
    raw = match.group(1) if match.group(1) is not None else match.group(2)
    return raw.replace('\\"', '"').replace("\\'", "'").replace("\\n", " ")


def _operand(source: str, i: int) -> tuple[int, str]:
    """Skip one thing that is added to a text (a name, a call, something in brackets). Returns where it ends and what follows."""
    depth = 0
    while i < len(source):
        ch = source[i]
        if ch in "\"'":
            i = _skip_string(source, i)
            continue
        if ch == "`":
            i = _template(source, i + 1)[1]
            continue
        if ch in "([{":
            depth += 1
        elif ch in ")]}":
            if depth == 0:
                return i, "end"
            depth -= 1
        elif depth == 0 and (ch in ",;?:" or source.startswith("=>", i)):
            return i, "end"
        elif depth == 0 and ch == "+" and source[i + 1:i + 2] not in "+=":
            return i, "plus"
        i += 1
    return i, "end"


def from_glued(source: str) -> list[str]:
    """Texts glued together from pieces: "Said in " + language + ": " becomes the pattern "Said in {0}:"."""
    found, done = [], -1
    for match in STRING.finditer(source):
        if match.start() < done:
            continue
        before = source[:match.start()].rstrip()
        if re.search(r"(?:className|cssText|\.href|\.src|\.id)\s*\+?=$", before[-40:]):
            continue                                  # class names and addresses are no sentences
        parts, holes = ["{0}" if before.endswith("+") and not before.endswith("++") else ""], 1 if before.endswith("+") and not before.endswith("++") else 0
        parts.append(_value(match))
        i = match.end()
        while True:
            rest = source[i:]
            if not rest.lstrip().startswith("+") or rest.lstrip().startswith(("++", "+=")):
                break
            i += len(rest) - len(rest.lstrip()) + 1
            following = STRING.match(source, i + len(source[i:]) - len(source[i:].lstrip()))
            if following:
                parts.append(_value(following))
                i = following.end()
                continue
            i, what = _operand(source, i)
            parts.append("{%d}" % holes)
            holes += 1
            if what == "end":
                break
        done = i
        text = " ".join("".join(parts).split())
        fixed = PLACEHOLDER.sub("", text)
        if holes and sum(ch.isalpha() for ch in fixed) >= 4 and looks_like_text(PLACEHOLDER.sub("x9", text)):
            found.append(text)
    return found


def from_strings(source: str) -> list[str]:
    """Quoted texts in a script that read like something shown to a person."""
    found = [" ".join(_value(match).split()) for match in STRING.finditer(source)
             if looks_like_text(_value(match)) and not re.search(r"""\bel\(["']\w+["'],\s*$""", source[max(0, match.start() - 20):match.start()])]      # el("div", "class names")
    # One-word labels in small letters ("running", "followed") only where a script clearly chooses a label.
    for match in re.finditer(r'(?:\breturn|\bt\(|\bsay\()\s*"([a-z][a-z ]{2,30})"', source):
        found.append(match.group(1))
    for call in re.finditer(r"\bbadge\(([^;\n]*)", source):
        found += re.findall(r'"([a-z][a-z ]{2,30})"', call.group(1))
    return found


def from_calls(source: str) -> list[str]:
    """What a script hands to t(…), say(…) or count(…) is a text of the app, wherever the call stands (also inside a template)."""
    found = []
    for match in re.finditer(r"\b(t|say|sayWith|count|plural)\(", source):
        i, depth, cut = match.end(), 0, None
        while i < len(source):
            ch = source[i]
            if ch in "\"'":
                i = _skip_string(source, i)
                continue
            if ch in "([{":
                depth += 1
            elif ch in ")]}":
                if depth == 0:
                    break
                depth -= 1
            elif ch == "," and depth == 0 and cut is None and match.group(1) not in ("count", "plural"):
                cut = i                                # t and say: only the first thing handed over is the text
            i += 1
        handed = source[match.end():cut or i]
        found += [" ".join(_value(text).split()) for text in STRING.finditer(handed)
                  if has_words(_value(text)) and not handed[:text.start()].rstrip().endswith("=")]   # not what a value is compared with
    return found


def pairs(source: str) -> list[tuple[str, str]]:
    """The texts for one and for many that belong together: count(n, "one", "many") and plural(n, "one", "many")."""
    text = r'"((?:[^"\\]|\\.)*)"'
    return [(" ".join(one.split()), " ".join(many.split())) for one, many in re.findall(r"\b(?:count|plural)\([^\n\"]*?,\s*" + text + r",\s*" + text, source)]


def counted() -> dict[str, str]:
    """Every text for many of something -> the text for one."""
    found = {}
    for path in scripts():
        with open(path, encoding="utf-8") as handle:
            found.update({many: one for one, many in pairs(handle.read())})
    return found


def from_server() -> list[str]:
    found = [*widgets._ABOUT.values(), *(template for _name, template in chatbot._SEED)]      # what every installation starts with
    found += [rule["name"] for rule in actions.STARTER] + [rule["action"]["text"] for rule in actions.STARTER]
    for overlay in pages.OVERLAYS:
        found += [overlay["name"], overlay["group"], overlay["description"]] + [test["label"] for test in overlay["tests"]]
        for option in overlay["options"]:
            found.append(option["label"])
            found += [choice[1] for choice in option.get("choices", [])]
    for dock in pages.DOCKS:
        found += [dock["name"], dock["description"]]
    found += list(translate.LANGUAGES.values())
    with open(os.path.join(ROOT, "static", "js", "bosses.js"), encoding="utf-8") as handle:
        found += re.findall(r'\bname: "([^"]+)"', handle.read())                    # the Titans of the Titan Raid
    found += list(skyline.THEMES) + [name for _least, name in skyline.GIFT_FLOORS]      # the floors of Skyline
    found += [creature[1] for creature in pond.CREATURES]                               # the creatures of Moon Pond
    for path in [*glob.glob(os.path.join(ROOT, "tiknova", "*.py")), os.path.join(ROOT, "app.py")]:
        if os.path.basename(path) == "audience.py":        # only the game of its own has it, and that has its own words (static/i18n/_alone)
            continue
        with open(path, encoding="utf-8") as handle:
            found += said_by_server(handle.read())
    return found


def said_by_server(source: str) -> list[str]:
    """The sentences a server module can send to the dashboard: answers, reasons, error messages. Notes for the
    log and explanations for developers are left out. f"… {value} …" becomes the pattern "… {0} …"."""
    tree, skip, found, always = ast.parse(source), set(), [], set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body and isinstance(node.body[0], ast.Expr):
            skip.add(id(node.body[0].value))           # what a module, class or function says about itself
        if isinstance(node, ast.Assign) and any(getattr(target, "id", "").endswith("_BEFORE") for target in node.targets):
            skip.update(id(part) for part in ast.walk(node.value))      # words of earlier versions, only to recognise them
        if isinstance(node, ast.Call):
            name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
            if name in ("debug", "info", "warning", "error", "exception", "critical", "print", "getLogger", "compile", "execute", "text"):
                skip.update(id(part) for arg in node.args for part in ast.walk(arg))
            if name in ("fail", "notify", "t", "said", "_in_words") or name.endswith("Error"):
                always.update(id(arg) for arg in node.args[:1])   # said to a person, whatever it looks like
        if isinstance(node, ast.JoinedStr):
            skip.update(id(part) for part in ast.walk(node) if part is not node)
    for node in ast.walk(tree):
        if id(node) in skip:
            continue
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            text = node.value
        elif isinstance(node, ast.JoinedStr):
            numbers = iter(range(100))
            text = "".join(part.value if isinstance(part, ast.Constant) else "{%d}" % next(numbers) for part in node.values)
        else:
            continue
        text = " ".join(text.split())
        fixed = PLACEHOLDER.sub("", text)
        if id(node) in always and has_words(text):
            found.append(text)
        elif text[:1].isupper() and " " in fixed.strip() and fixed.rstrip()[-1:] in ".!?…" and looks_like_text(PLACEHOLDER.sub("x9", text)):
            found.append(text)
    return found


def scripts() -> list[str]:
    """The files whose scripts put words on the screen: the dashboard's tabs, the docks for OBS, the stream bar over a game, the Companion and the overlays."""
    return (sorted(glob.glob(os.path.join(ROOT, "static", "js", "dashboard", "*.js"))) + [os.path.join(ROOT, "static", "js", "worldclock.js"), os.path.join(ROOT, "static", "js", "art.js"), os.path.join(ROOT, "static", "js", "gift_sets.js"), os.path.join(ROOT, "templates", "dock.html"), os.path.join(ROOT, "templates", "streambar.html")]
            + sorted(glob.glob(os.path.join(ROOT, "static", "js", "companion", "*.js")))
            + sorted(glob.glob(os.path.join(ROOT, "templates", "overlays", "*.html"))) + [os.path.join(ROOT, "templates", "widget.html")])


def collect() -> list[str]:
    found = from_page() + from_server()
    for path in scripts():
        with open(path, encoding="utf-8") as handle:
            source = NOISE.sub("", handle.read())
        if os.path.basename(path) == "widget.html":
            found += re.findall(r'TN_I18N \|\| \{\}\)\["([^"]+)"\]', source)      # the song player has no overlay.js
            continue
        if os.path.basename(os.path.dirname(path)) in ("overlays", "companion") or path.endswith(("art.js", "gift_sets.js", "streambar.html")):      # they say everything through say(…); the rest of it is drawing, or the names of gifts
            found += from_calls(source)
        else:
            found += from_templates(source) + from_strings(source) + from_glued(source) + from_calls(source)
    texts = {" ".join(text.split()) for text in found}
    return sorted(text for text in texts if has_words(text) and PLACEHOLDER.sub("", text).strip(" .:…!?") not in BRAND)


# ── Translating ──────────────────────────────────────────────────────────────

def marks_of(text: str) -> list[str]:
    return sorted(re.sub(r"\s+", "", mark) for mark in PLACEHOLDER.findall(text))


def hide_names(text: str) -> tuple[str, dict]:
    """{name} would be translated; {0} is not. Returns the text with numbered marks and how to undo that."""
    names, taken = {}, {int(n) for n in re.findall(r"\{(\d+)\}", text)}
    free = (n for n in range(50, 99) if n not in taken)

    def swap(match):
        if match.group(0) not in names:
            names[match.group(0)] = "{%d}" % next(free)
        return names[match.group(0)]
    return re.sub(r"\{[A-Za-z_][A-Za-z0-9_]*\}", swap, text), {number: name for name, number in names.items()}


def ask(texts: list[str], target: str) -> list[str | None]:
    """One request for several texts. None for a text whose translation lost a placeholder."""
    hidden = [hide_names(text) for text in texts]
    for attempt in range(4):
        try:
            response = requests.get("https://clients5.google.com/translate_a/t", timeout=30, headers={"User-Agent": "Mozilla/5.0"},
                                    params=[("client", "dict-chrome-ex"), ("sl", "en"), ("tl", target)] + [("q", text) for text, _undo in hidden])
            response.raise_for_status()
            answers = response.json()
            break
        except (requests.RequestException, ValueError) as error:
            print(f"    waiting after {error.__class__.__name__} …")
            time.sleep(8 * (attempt + 1))
    else:
        return [None] * len(texts)
    if len(answers) != len(texts):
        return [None] * len(texts)
    results = []
    for (masked, undo), source, answer in zip(hidden, texts, answers):
        translated = answer if isinstance(answer, str) else answer[0]
        translated = re.sub(r"<\s*(/?)\s*(\d+)\s*(/?)\s*>", r"<\1\2\3>", html_lib.unescape(translated))
        for number, name in undo.items():
            translated = translated.replace(number, name)
        translated = " ".join(translated.split())
        results.append(translated if translated and marks_of(translated) == marks_of(source) else None)
    return results


def letters(text: str) -> list[str]:
    return re.findall(r"[a-z']+", PLACEHOLDER.sub(" ", text).lower())


def partly(source: str, translated: str) -> bool:
    """Whether the service gave up halfway: four English words in a row are still there, or nothing changed at all."""
    words, there = letters(source), " " + " ".join(letters(translated)) + " "
    if translated == source:
        return len(words) >= 3
    return any(" " + " ".join(words[i:i + 4]) + " " in there for i in range(len(words) - 3))


def by_sentence(text: str, code: str) -> str | None:
    """A second try for a text the service left half English: every sentence on its own."""
    sentences = [s for s in re.split(r"(?<=[.!?…])\s+", text) if s]
    if len(sentences) < 2 or any(marks_of(s) and not has_words(s) for s in sentences):
        return None
    answers = ask(sentences, code)
    time.sleep(0.5)
    if any(answer is None for answer in answers):
        return None
    joined = " ".join(answers)
    return joined if marks_of(joined) == marks_of(text) else None


def build(code: str, texts: list[str], glossary: dict, terms: dict | None = None) -> tuple[int, int]:
    path = os.path.join(OUT, code + ".json")
    known = {}
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as handle:
            known = json.load(handle)
    words = {text: known[text] for text in texts if text in known and not stays(text) and not partly(text, known[text])}
    before = {text: known[text] for text in texts if text in known and marks_of(known[text]) == marks_of(text)}
    words.update({text: text for text in texts if stays(text)})
    missing = [text for text in texts if text not in words and text not in glossary]
    batch, size, failed, again = [], 0, 0, []

    def send():
        nonlocal batch, size
        if batch:
            for text, translated in zip(batch, ask(batch, code)):
                if translated is None or partly(text, translated):
                    again.append((text, translated))
                else:
                    words[text] = translated
            batch, size = [], 0
            time.sleep(0.5)

    for text in missing:
        if batch and (len(batch) >= 20 or size + len(text) > 1300):
            send()
        batch.append(text)
        size += len(text)
    send()
    for text, first in again:
        second = by_sentence(text, code)
        best = second if second and not partly(text, second) else first or second
        if best is None and text in before:
            words[text] = before[text]              # better than none
        elif best is None:
            failed += 1
        else:
            words[text] = best
    for wrong, right in (terms or {}).items():        # the service's word for a thing of the app, and the app's own word
        words = {text: translated.replace(wrong, right) for text, translated in words.items()}
    few = {many + i18n.FEW for many in counted()} if code in FEW else set()
    for text, translated in glossary.items():
        if text in texts or text in few:
            words[text] = translated
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(dict(sorted(words.items())), handle, ensure_ascii=False, indent=0)
        handle.write("\n")
    return len(missing), failed


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    texts = collect()
    with open(os.path.join(OUT, "_texts.json"), "w", encoding="utf-8") as handle:
        json.dump(texts, handle, ensure_ascii=False, indent=0)
        handle.write("\n")
    print(f"{len(texts)} English texts, {sum(len(t) for t in texts)} characters")
    if "--list" in sys.argv:
        return
    glossary = {}
    if os.path.isfile(GLOSSARY):
        with open(GLOSSARY, encoding="utf-8") as handle:
            glossary = json.load(handle)
    wanted = [arg for arg in sys.argv[1:] if not arg.startswith("-")] or [code for code in i18n.NAMES if code != i18n.SOURCE]
    for code in wanted:
        asked, failed = build(code, texts, glossary.get(code, {}), glossary.get("terms", {}).get(code))
        print(f"  {code:6} {asked:5} asked, {failed} not usable (they stay English)")


if __name__ == "__main__":
    main()
