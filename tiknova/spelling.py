"""Typing mistakes in what the streamer writes, put right before it is translated and spoken.

A mistyped word spoils more than itself: the translation guesses, and the voice says the guess aloud. So an answer is checked
first, by the translation service, which knows the sentence around the word. If it does not answer, LanguageTool is asked, an open
spelling service. Only words that look mistyped are changed. Names of viewers and gifts, @names, links, commands, numbers and
words in capitals stay as they were typed, and whatever goes wrong here, the answer goes out the way it was written.
"""
import difflib
import html
import re

import requests

from . import gifts
from .core import logger
from .state import session

_GOOGLE = "https://translate.googleapis.com/translate_a/single"
_LANGUAGETOOL = "https://api.languagetool.org/v2/check"
_VARIANTS = {"en": "en-US", "de": "de-DE", "pt": "pt-BR", "zh-CN": "zh", "zh-TW": "zh", "no": "nb", "tl": "tl-PH"}      # languages that need a country, or have another name there
_PIECES = re.compile(r"(\S+)(\s*)")
_WORD = re.compile(r"[^\W\d_]+(?:['’\-][^\W\d_]+)*")
_SLANG = {"lol", "omg", "gg", "wp", "ggwp", "afk", "brb", "btw", "idk", "imo", "irl", "xd", "rofl", "lmao", "thx", "pls", "plz", "ez", "noob", "yolo", "sus", "bro", "bruh", "fyp", "poggers", "pog"}


def _google(text: str, language: str) -> str:
    response = requests.get(_GOOGLE, params={"client": "gtx", "sl": language, "tl": "es" if language == "en" else "en", "dt": ["t", "qca"], "q": text}, timeout=4, headers={"User-Agent": "Mozilla/5.0"})
    response.raise_for_status()
    data = response.json()
    hint = data[7] if len(data) > 7 else None          # the text again, with the changed words in <b><i>, or nothing when all is well
    if not isinstance(hint, list) or not hint or not isinstance(hint[0], str):
        return text
    return html.unescape(re.sub(r"</?(?:b|i|em)>", "", hint[0]))


def _languagetool(text: str, language: str) -> str:
    response = requests.post(_LANGUAGETOOL, data={"text": text, "language": _VARIANTS.get(language, language), "enabledCategories": "TYPOS", "enabledOnly": "true"}, timeout=4)
    response.raise_for_status()
    units = text.encode("utf-16-le")                    # it counts the way Java does, where an emoji is two
    for match in sorted(response.json().get("matches") or [], key=lambda found: found["offset"], reverse=True):
        start, end = match["offset"] * 2, (match["offset"] + match["length"]) * 2
        written, better = units[start:end].decode("utf-16-le"), (match.get("replacements") or [{}])[0].get("value") or ""
        # It knows no names and no context: only a word one or two letters away from a real one is safe to change.
        if better and len(written) > 3 and written.islower() and difflib.SequenceMatcher(None, written, better.casefold()).ratio() > 0.72:
            units = units[:start] + better.encode("utf-16-le") + units[end:]
    return units.decode("utf-16-le")


def _untouchable() -> set[str]:
    """Words of this stream that no dictionary knows."""
    names = set(_SLANG)
    with session.lock:
        for username, profile in session.profiles.items():
            names.update(word.casefold() for word in _WORD.findall(f"{username} {profile.get('nickname') or ''}"))
    for gift in gifts.all_gifts():
        names.update(word.casefold() for word in _WORD.findall(str(gift.get("name") or "")))
    return names


def _may_change(old: list[str], new: list[str], names: set[str]) -> bool:
    before, after = " ".join(old), " ".join(new)
    for piece in old:
        word = "".join(_WORD.findall(piece))
        if re.search(r"[@#/\d_]|^!|\.\w", piece) or word.casefold() in names or re.sub(r"['’]?s$", "", word.casefold()) in names or (len(word) > 1 and word.isupper()) or not word:
            return False
    return difflib.SequenceMatcher(None, before.casefold(), after.casefold()).ratio() >= 0.5


def _merge(typed: str, better: str) -> str:
    """Take over only what looks like a typing mistake. Everything else, spaces included, stays as it was typed."""
    pieces, new, names = _PIECES.findall(typed), better.split(), _untouchable()
    old, out = [word for word, _space in pieces], typed[:len(typed) - len(typed.lstrip())]
    for what, a, b, c, d in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        # Neighbours that all changed are looked at one by one, as long as there are as many as before. A word that was not
        # there, or one that is gone, is no typing mistake.
        for i, j, k, m in ([(a + n, a + n + 1, c + n, c + n + 1) for n in range(b - a)] if b - a == d - c else [(a, b, c, d)]):
            if what == "replace" and _may_change(old[i:j], new[k:m], names):
                out += " ".join(new[k:m]) + pieces[j - 1][1]
            else:
                out += "".join(word + space for word, space in pieces[i:j])
    return out


def correct(text: str, language: str) -> str:
    """``text`` without typing mistakes. Returns it unchanged when there are none, or when nobody can tell."""
    if len(_WORD.findall(text)) < 1 or not language:
        return text
    for service in (_google, _languagetool):
        try:
            return _merge(text, service(text, language))
        except Exception as error:  # noqa: BLE001 - an answer must never fail because of this
            logger.info("Spelling was not checked (%s: %s)", service.__name__, error.__class__.__name__)
    return text
