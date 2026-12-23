"""The app in other languages.

The app is written in English. A catalogue per language (static/i18n/<code>.json)
maps each English text to its translation. Nothing in the templates has to be
marked for this:

* A page is translated after it has been rendered: ``localize_html`` walks its
  text and the attributes people read (placeholder, title, aria-label) and
  swaps what the catalogue knows. A sentence with words in bold or a code
  sample inside stays one sentence: the tags inside it become numbered marks
  (``in the <1>Live</1> tab``), so the translation can put them elsewhere.
* Texts that scripts produce are translated in the browser (dashboard/core.js),
  with the same catalogue.
* Texts the server sends as data (overlay names, error messages) go through ``t``.

The streamer and the audience may read different languages. What stands on the
stream or is said to viewers (overlays, games, the chatbot) is in the language
of ``audience()``: that of the app until the streamer chooses another one.
The server says such a text with ``said``, an overlay page with ``TN.say``.

Some languages have one more form for a few of something (2 to 4 in Russian).
It stands in the catalogue under the English text for many with FEW behind it.

``collect_html`` lists the texts of a page with exactly the same rules, which
is what scripts/i18n_build.py uses to build the catalogues.

What viewers write is never translated here; that is the Translator's job, and
there the original always stays.
"""
import html as html_lib
import json
import locale
import os
import re
import subprocess
import sys
import threading

from flask import Response, request

from . import paths
from .core import VERSION, app, body, cfg_get, cfg_update, emit, ok

SOURCE = "en"
# The languages the app can be shown in, by their own names. A language is offered once its catalogue exists.
NAMES = {
    "en": "English", "de": "Deutsch", "es": "Español", "fr": "Français", "pt": "Português", "it": "Italiano", "nl": "Nederlands",
    "pl": "Polski", "tr": "Türkçe", "ru": "Русский", "uk": "Українська", "id": "Bahasa Indonesia", "ms": "Bahasa Melayu",
    "vi": "Tiếng Việt", "th": "ไทย", "tl": "Filipino", "ja": "日本語", "ko": "한국어", "zh-CN": "简体中文", "zh-TW": "繁體中文",
    "hi": "हिन्दी", "ro": "Română", "cs": "Čeština", "sv": "Svenska", "el": "Ελληνικά", "hu": "Magyar",
}
DEFAULTS = {"language": "", "audience": ""}      # "" = follow the computer's language, and for the audience that of the app
FEW = " #few"
# For the scripts of a page: the English text that stands for this number of things in the catalogue. Where a language says "one" to
# more numbers than 1 (21 in Russian, 0 in French), the text for one can only be used if it holds the number.
_PLURAL = """window.TN_PLURAL = (function () {
  const words = window.TN_I18N, rules = new Intl.PluralRules(window.TN_LANG), gaps = function (text) { return (text.match(/\\{\\d+\\}/g) || []).length; };
  return function (count, one, many) {
    const number = Number(count), kind = number === 1 ? "one" : window.TN_LANG === "tl" ? "other" : rules.select(number);      // Filipino counts 2, 3 and 5 as "one" too
    if (number === 1 || (kind === "one" && gaps(one) === gaps(many))) return one;
    return kind === "few" && words[many + " #few"] ? many + " #few" : many;
  };
})();
"""
_INLINE = {"b", "strong", "i", "em", "code", "span", "a", "kbd", "small", "u", "sup", "sub"}
_OPAQUE = {"code", "kbd"}            # what is inside is not language: a command, a placeholder
_SKIP = {"script", "style", "pre", "textarea", "svg"}
_VOID = {"input", "br", "img", "hr", "meta", "link", "source", "col", "area", "base", "embed", "track", "wbr"}
_BLOCK = re.compile(r"^<(?:script|style)\b.*</(?:script|style)\s*>$", re.DOTALL | re.IGNORECASE)
_ATTRIBUTES = ("placeholder", "title", "aria-label", "alt")
_TOKEN = re.compile(r"(<!--.*?-->|<(?:script|style)\b.*?</(?:script|style)\s*>|<[^>]+>)", re.DOTALL | re.IGNORECASE)
_TAG = re.compile(r"^<\s*(/?)\s*([a-zA-Z][a-zA-Z0-9]*)")
_MARK = re.compile(r"<(/?)(\d+)(/?)>")
_lock = threading.Lock()
_catalogues: dict[str, dict] = {}
_pages: dict[tuple, str] = {}
_tag: str | None = None


def _folder() -> str:
    return paths.resource("static", "i18n")


def available() -> list[dict]:
    """The languages that can be chosen: English and every language with a catalogue."""
    found = [{"code": SOURCE, "name": NAMES[SOURCE]}]
    for code, name in NAMES.items():
        if code != SOURCE and os.path.isfile(os.path.join(_folder(), code + ".json")):
            found.append({"code": code, "name": name})
    return found


def _system_tag() -> str:
    """The language this computer's user reads, as a tag like de-DE. Asked once; "" when the system does not say."""
    global _tag
    if _tag is None:
        _tag = ""
        try:
            if sys.platform == "win32":
                import ctypes
                _tag = locale.windows_locale.get(ctypes.windll.kernel32.GetUserDefaultUILanguage(), "")
            elif sys.platform == "darwin":             # an app started from the Finder has no LANG
                listed = subprocess.run(["defaults", "read", "-g", "AppleLanguages"], capture_output=True, text=True, timeout=3).stdout
                first = re.search(r"[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)*", listed)
                _tag = first.group(0) if first else ""
        except Exception:                              # noqa: BLE001 - whatever the system answers, English still works
            _tag = ""
        if not _tag:
            for name in ("LC_ALL", "LC_MESSAGES", "LANG"):
                value = os.environ.get(name, "").split(".")[0]
                if value and value not in ("C", "POSIX"):
                    _tag = value
                    break
    return _tag


def _system_language() -> str:
    tag = (os.environ.get("TIKNOVA_LANGUAGE") or _system_tag()).replace("_", "-").lower()
    known = {entry["code"].lower(): entry["code"] for entry in available()}
    for candidate in (tag, tag.split("-")[0]):
        if candidate in known:
            return known[candidate]
    if tag.startswith("zh"):
        return known.get("zh-tw" if any(part in tag for part in ("tw", "hk", "mo", "hant")) else "zh-cn", SOURCE)
    if tag.split("-")[0] == "fil":
        return known.get("tl", SOURCE)
    return SOURCE


def language() -> str:
    """The language the app is shown in. Needs an app context."""
    chosen = cfg_get("ui", DEFAULTS)["language"]
    if chosen and any(entry["code"] == chosen for entry in available()):
        return chosen
    return _system_language()


def audience() -> str:
    """The language of what viewers read and hear. Needs an app context."""
    chosen = cfg_get("ui", DEFAULTS)["audience"]
    return chosen if chosen and any(entry["code"] == chosen for entry in available()) else language()


def said(text: str, **values) -> str:
    """One text in the language of the audience. Needs an app context."""
    return t(text, audience(), **values)


def catalogue(code: str) -> dict:
    if code == SOURCE:
        return {}
    with _lock:
        if code not in _catalogues:
            try:
                with open(os.path.join(_folder(), code + ".json"), encoding="utf-8") as handle:
                    _catalogues[code] = json.load(handle)
            except (OSError, ValueError):
                _catalogues[code] = {}
        return _catalogues[code]


def t(text: str, code: str | None = None, **values) -> str:
    """One text in the app's language. ``{name}`` parts are filled from ``values``. Needs an app context unless ``code`` is given."""
    translated = catalogue(code or language()).get(text) or text
    for name, value in values.items():
        translated = translated.replace("{" + name + "}", str(value))
    return translated


def localize(value, code: str | None = None):
    """Translate every text in a structure of lists and dicts (what the server sends as labels)."""
    code = code or language()
    if code == SOURCE:
        return value
    words = catalogue(code)
    if isinstance(value, str):
        return words.get(value, value)
    if isinstance(value, list):
        return [localize(item, code) for item in value]
    if isinstance(value, dict):
        return {key: localize(item, code) for key, item in value.items()}
    return value


# ── Pages ────────────────────────────────────────────────────────────────────

def _has_words(text: str) -> bool:
    return any(ch.isalpha() for ch in text)


def _plain(text: str) -> str:
    return " ".join(html_lib.unescape(text).split())


class _Run:
    """A stretch of text with only inline tags in it: one sentence, or one label."""

    def __init__(self):
        self.tokens = []          # ("text", raw) | ("open", raw, name) | ("close", raw, name)

    def add(self, *token):
        self.tokens.append(token)

    def _core(self):
        """The part of the run that is the sentence: from the first to the last word, with its tags balanced."""
        worded = [i for i, tok in enumerate(self.tokens) if tok[0] == "text" and _has_words(tok[1])]
        if not worded:
            return None
        start, end = worded[0], worded[-1]
        while True:                # take a tag's partner in, so the sentence never holds half a pair
            depth, lowest = 0, 0
            for tok in self.tokens[start:end + 1]:
                depth += 1 if tok[0] == "open" else -1 if tok[0] == "close" else 0
                lowest = min(lowest, depth)
            if lowest < 0:         # a closing tag whose opening lies before the sentence
                start -= 1
                while start >= 0 and self.tokens[start][0] != "open":
                    start -= 1
                if start < 0:
                    return None
            elif depth > 0:        # an opening tag whose closing lies after it
                end += 1
                while end < len(self.tokens) and self.tokens[end][0] != "close":
                    end += 1
                if end >= len(self.tokens):
                    return None
            else:
                return start, end

    def pieces(self):
        """(key, marks, before, after, lead, trail): the text to look up, and what is needed to put it back."""
        core = self._core()
        if core is None:
            return None
        start, end = core
        tokens = self.tokens[start:end + 1]
        key, marks, number, i = [], {}, 0, 0
        stack = []
        while i < len(tokens):
            tok = tokens[i]
            if tok[0] == "text":
                key.append(html_lib.unescape(tok[1]))
            elif tok[0] == "open":
                closing = self._closing(tokens, i)
                inner = tokens[i + 1:closing]
                empty = not any(t[0] == "text" and t[1].strip() for t in inner)
                number += 1
                if tok[2] in _OPAQUE or empty:           # kept as it is: <1/>
                    marks[number] = "".join(t[1] for t in tokens[i:closing + 1])
                    key.append(f"<{number}/>")
                    i = closing
                else:
                    marks[number] = (tok[1], tokens[closing][1])
                    stack.append(number)
                    key.append(f"<{number}>")
            else:
                key.append(f"</{stack.pop()}>" if stack else "")
            i += 1
        text = "".join(key)
        lead, trail = text[: len(text) - len(text.lstrip())], text[len(text.rstrip()):]
        before = "".join(t[1] for t in self.tokens[:start])
        after = "".join(t[1] for t in self.tokens[end + 1:])
        return " ".join(text.split()), marks, before, after, " " if lead else "", " " if trail else ""

    @staticmethod
    def _closing(tokens, index):
        depth = 0
        for j in range(index, len(tokens)):
            depth += 1 if tokens[j][0] == "open" else -1 if tokens[j][0] == "close" else 0
            if depth == 0:
                return j
        return len(tokens) - 1

    def raw(self) -> str:
        return "".join(tok[1] for tok in self.tokens)


def _restore(translated: str, marks: dict) -> str | None:
    """Put the real tags back where the translation has the numbered marks. None if the marks do not fit."""
    out, position, seen = [], 0, set()
    for match in _MARK.finditer(translated):
        out.append(html_lib.escape(translated[position:match.start()], quote=False))
        closing, number, single = match.group(1), int(match.group(2)), match.group(3)
        mark = marks.get(number)
        if mark is None:
            return None
        if single:
            if not isinstance(mark, str):
                return None
            out.append(mark)
            seen.add(number)
        else:
            if isinstance(mark, str):
                return None
            out.append(mark[1] if closing else mark[0])
            seen.add(number)
        position = match.end()
    out.append(html_lib.escape(translated[position:], quote=False))
    return "".join(out) if seen == set(marks) else None


def _walk(page: str, words: dict | None, found: list | None) -> str:
    """Go through a page. With ``words`` the page comes back translated; with ``found`` its texts are collected."""
    out, run, skipping, depth = [], _Run(), "", 0

    def flush():
        nonlocal run
        if run.tokens:
            parts = run.pieces()
            if parts is None:                          # no words, or tags that do not pair up: text by text
                for tok in run.tokens:
                    text = _plain(tok[1]) if tok[0] == "text" else ""
                    if not _has_words(text):
                        out.append(tok[1])
                        continue
                    if found is not None:
                        found.append(text)
                    translated = words.get(text) if words else None
                    raw = tok[1]
                    out.append(raw[: len(raw) - len(raw.lstrip())] + html_lib.escape(translated, quote=False) + raw[len(raw.rstrip()):] if translated else raw)
            else:
                key, marks, before, after, lead, trail = parts
                if found is not None and key:
                    found.append(key)
                translated = words.get(key) if words else None
                rebuilt = _restore(translated, marks) if translated else None
                out.append(before + lead + rebuilt + trail + after if rebuilt is not None else run.raw())
            run = _Run()

    def attributes(tag: str) -> str:
        def swap(match):
            value = _plain(match.group(2))
            if found is not None and _has_words(value):
                found.append(value)
            translated = words.get(value) if words else None
            return f'{match.group(1)}="{html_lib.escape(translated, quote=True)}"' if translated else match.group(0)
        return re.sub(r'\b(' + "|".join(_ATTRIBUTES) + r')="([^"]*)"', swap, tag)

    for token in _TOKEN.split(page):
        if not token:
            continue
        if not token.startswith("<"):
            if skipping:
                out.append(token)
            else:
                run.add("text", token)
            continue
        match = None if _BLOCK.match(token) else _TAG.match(token)
        if not match:                                  # a comment, a doctype, a whole script or style block
            flush()
            out.append(token)
            continue
        closing, name = bool(match.group(1)), match.group(2).lower()
        if skipping:
            if name == skipping:
                depth += -1 if closing else 0 if token.rstrip().endswith("/>") else 1
                if depth == 0:
                    skipping = ""
            out.append(token)
            continue
        untouched = name in _SKIP or (not closing and re.search(r'\b(?:data-notranslate|translate="no")', token))
        if untouched and not closing and name not in _VOID and not token.rstrip().endswith("/>"):
            flush()
            skipping, depth = name, 1
            out.append(attributes(token))
            continue
        if name in _INLINE:
            run.add("close" if closing else "open", token if closing else attributes(token), name)
        else:
            flush()
            out.append(token if closing else attributes(token))
    flush()
    return "".join(out)


def collect_html(page: str) -> list[str]:
    """Every text of a page that can be translated, as the catalogue would be asked for it."""
    found: list[str] = []
    _walk(page, None, found)
    return [text for text in dict.fromkeys(found) if text]


def localize_html(page: str, code: str | None = None) -> str:
    """The page in the app's language. Texts the catalogue does not know stay English."""
    code = code or language()
    if code == SOURCE:
        return page
    key = (code, hash(page))
    with _lock:
        if key in _pages:
            return _pages[key]
    translated = _walk(page, catalogue(code), None)
    translated = translated.replace('<html lang="en"', f'<html lang="{code}"', 1)
    with _lock:
        if len(_pages) > 90:
            _pages.clear()
        _pages[key] = translated
    return translated


# ── Routes ───────────────────────────────────────────────────────────────────

@app.route("/i18n.js")
def i18n_script():
    """The catalogue for the scripts of the page, loaded before them. ``?for=viewers``: in the language of the audience."""
    viewers = request.args.get("for") == "viewers"
    code = audience() if viewers else language()
    script = f"window.TN_LANG = {json.dumps(code)};\nwindow.TN_FOR = {json.dumps('viewers' if viewers else 'streamer')};\nwindow.TN_I18N = {json.dumps(catalogue(code), ensure_ascii=False)};\n{_PLURAL}"
    return Response(script, mimetype="application/javascript", headers={"Cache-Control": "no-store"})


@app.route("/api/i18n", methods=["GET", "POST"])
def api_i18n():
    if request.method == "POST":
        data, before = body(), (language(), audience())
        wanted = {key: str(data[key] or "") for key in DEFAULTS if key in data}
        known = {"", *(entry["code"] for entry in available())}
        cfg_update("ui", {key: code for key, code in wanted.items() if code in known}, DEFAULTS)
        if (language(), audience()) != before:       # docks and overlays in OBS show it without a refresh by hand
            emit("language_changed", {"language": language(), "audience": audience()})
    chosen = cfg_get("ui", DEFAULTS)
    return ok(language=language(), chosen=chosen["language"], audience=audience(), chosen_audience=chosen["audience"], languages=available(), version=VERSION)
