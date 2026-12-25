"""Translation: the streamer's translator, live translation of the chat, and
answers in a viewer's language.

A streamer with viewers from many countries needs both directions:

* What viewers write is translated into the streamer's language. The original
  is never replaced: the translation is stored and shown next to it.
* What the streamer answers is translated into that viewer's language, spoken
  on stream and shown as a subtitle.

Translation uses free public services, which only take so much. Three are
asked in turn, and each works out the language of a text by itself. The chat
is translated by one worker with a cap per minute; when the chat is faster
than that, the newest messages win and the rest stay untranslated.
"""
import collections
import queue
import threading
import time

import requests
from flask import request

from . import i18n, spelling, tts
from .core import ChatMessage, app, as_int, body, cfg_get, cfg_update, db, emit, fail, logger, notify, ok
from .state import session

LANGUAGES = {
    "en": "English", "de": "German", "fr": "French", "es": "Spanish", "pt": "Portuguese", "it": "Italian", "nl": "Dutch", "pl": "Polish",
    "tr": "Turkish", "ru": "Russian", "uk": "Ukrainian", "ar": "Arabic", "fa": "Persian", "ur": "Urdu", "hi": "Hindi", "bn": "Bengali",
    "id": "Indonesian", "ms": "Malay", "th": "Thai", "vi": "Vietnamese", "tl": "Filipino", "ja": "Japanese", "ko": "Korean",
    "zh-CN": "Chinese (simplified)", "zh-TW": "Chinese (traditional)", "sv": "Swedish", "da": "Danish", "no": "Norwegian", "fi": "Finnish",
    "cs": "Czech", "sk": "Slovak", "el": "Greek", "ro": "Romanian", "hu": "Hungarian", "bg": "Bulgarian", "hr": "Croatian", "sr": "Serbian",
    "he": "Hebrew", "ca": "Catalan", "af": "Afrikaans", "sw": "Swahili", "ne": "Nepali", "ta": "Tamil", "km": "Khmer", "my": "Burmese",
}
# How the services and the voice list name a few languages differently.
_ALIASES = {"iw": "he", "zh": "zh-CN", "zh-cn": "zh-CN", "zh-tw": "zh-TW", "zh-hans": "zh-CN", "zh-hant": "zh-TW", "nb": "no", "fil": "tl", "jw": "jv"}
_VOICE_LOCALE = {"zh-CN": "zh-CN", "zh-TW": "zh-TW", "no": "nb", "tl": "fil"}

DEFAULTS = {
    "my_language": "",       # the language the streamer reads and writes; "" = the one the app is shown in
    "chat": False,           # translate what viewers write into my language
    "min_letters": 3,        # shorter messages are not worth a translation
    "per_minute": 60,        # most chat messages translated in a minute
    "reply_speak": True,     # an answer is spoken on stream in the viewer's language
    "reply_show": True,      # ... and shown in the Subtitles overlay
    "reply_seconds": 8,      # how long a subtitle stays
    "autocorrect": True,     # typing mistakes are put right before an answer is translated and spoken
    "voices": {},            # {"es": voice id}: the voice for reading a language aloud
}
MAX_TEXT = 1500
_GOOGLE = "https://translate.googleapis.com/translate_a/single"
_GOOGLE_SECOND = "https://clients5.google.com/translate_a/t"
_MYMEMORY = "https://api.mymemory.translated.net/get"
_BROWSER = {"User-Agent": "Mozilla/5.0"}


class TranslationError(RuntimeError):
    """Something the streamer can be told in plain words."""


def config() -> dict:
    settings = cfg_get("translation", DEFAULTS)
    if not settings["my_language"]:
        shown = code_of(i18n.language())
        settings["my_language"] = shown if shown in LANGUAGES else "en"
    return settings


def code_of(language: str) -> str:
    """One spelling per language: ``ZH-cn`` and ``iw`` become ``zh-CN`` and ``he``."""
    text = str(language or "").strip()
    if text in LANGUAGES:
        return text
    lowered = text.lower()
    if lowered in _ALIASES:
        return _ALIASES[lowered]
    for candidate in (lowered, lowered.split("-")[0]):            # "de-DE" is German
        found = next((code for code in LANGUAGES if code.lower() == candidate), None)
        if found:
            return found
    return lowered


def name_of(language: str) -> str:
    code = code_of(language)
    return LANGUAGES.get(code) or (code.upper() if code else "")


def same_language(first: str, second: str) -> bool:
    return bool(first) and code_of(first) == code_of(second)


# ── The services ─────────────────────────────────────────────────────────────

_cache: "collections.OrderedDict[tuple, tuple[str, str]]" = collections.OrderedDict()
_cache_lock = threading.Lock()


def _google(text: str, target: str, source: str) -> tuple[str, str]:
    response = requests.get(_GOOGLE, params={"client": "gtx", "sl": source, "tl": target, "dt": "t", "q": text}, timeout=10, headers=_BROWSER)
    response.raise_for_status()
    data = response.json()
    translated = "".join(part[0] for part in data[0] if part and part[0])
    if not translated:
        raise ValueError("empty answer")
    return translated, code_of(data[2] if len(data) > 2 and isinstance(data[2], str) else "")


def _google_second(text: str, target: str, source: str) -> tuple[str, str]:
    """Another address of the same service, for when the first one refuses."""
    response = requests.get(_GOOGLE_SECOND, params={"client": "dict-chrome-ex", "sl": source, "tl": target, "q": text}, timeout=10, headers=_BROWSER)
    response.raise_for_status()
    data = response.json()
    first = data[0] if isinstance(data, list) and data else None
    if isinstance(first, list) and first and isinstance(first[0], str):          # [["Hello", "de"]]
        return first[0], code_of(first[1] if len(first) > 1 and isinstance(first[1], str) else ("" if source == "auto" else source))
    if isinstance(first, str):                                                   # ["Hello"] when the language was given
        return first, "" if source == "auto" else source
    raise ValueError("unexpected answer")


def _mymemory(text: str, target: str, source: str) -> tuple[str, str]:
    """A different service altogether. It finds out the language itself when none is given."""
    pair = ("Autodetect" if source == "auto" else source) + "|" + target
    response = requests.get(_MYMEMORY, params={"q": text[:450], "langpair": pair}, timeout=10)
    response.raise_for_status()
    data = response.json()
    answer = data.get("responseData") or {}
    translated = str(answer.get("translatedText") or "")
    if str(data.get("responseStatus")) != "200" or not translated or "MYMEMORY WARNING" in translated.upper():
        raise ValueError(f"refused ({data.get('responseStatus')})")
    return translated, code_of(answer.get("detectedLanguage") or ("" if source == "auto" else source))


def translate(text: str, target: str, source: str = "auto") -> tuple[str, str]:
    """Translate ``text`` and return (translation, language the text was in).

    Three services are asked in turn until one answers. Each of them works out
    the language itself when ``source`` is "auto"; none is ever told a guess.
    Raises TranslationError when none answers."""
    text = (text or "").strip()[:MAX_TEXT]
    target, source = code_of(target) or "en", code_of(source) if source and source != "auto" else "auto"
    if not text:
        raise TranslationError("There is nothing to translate.")
    key = (text, target, source)
    with _cache_lock:
        if key in _cache:
            _cache.move_to_end(key)
            return _cache[key]
    problems = []
    for service in (_google, _google_second, _mymemory):
        try:
            translated, language = service(text, target, source)
            if translated and translated.strip():
                break
            problems.append(f"{service.__name__}: empty")
        except Exception as error:  # noqa: BLE001 - any failure leads to the next service
            problems.append(f"{service.__name__}: {error.__class__.__name__}")
    else:
        logger.warning("Translation failed: %s", "; ".join(problems))
        raise TranslationError("No translation service answered. Is this computer online?")
    result = (translated.strip(), language)
    with _cache_lock:
        _cache[key] = result
        while len(_cache) > 800:
            _cache.popitem(last=False)
    return result


# ── Chat: what viewers write, in the streamer's language ─────────────────────

_pending: "queue.Queue[dict]" = queue.Queue(maxsize=120)
_stamps: "collections.deque[float]" = collections.deque()
_languages: dict[str, str] = {}          # the language each viewer last wrote in, for answering them
_pause = {"until": 0.0, "failures": 0}


def tells_the_language(message: str) -> bool:
    """A "lol" or a single word says little about the language somebody speaks. Writing without gaps between the words tells by its letters."""
    letters = [ch for ch in message if ch.isalpha()]
    if tts.NO_GAPS.search(message):
        return len(letters) >= 3
    return len(letters) >= 8 and len(message.split()) >= 2


def language_of(username: str) -> str:
    """The language a viewer last wrote in, or "". Needs an app context."""
    known = _languages.get(username)
    if known:
        return known
    rows = (ChatMessage.query.filter(ChatMessage.username == username, ChatMessage.language.isnot(None), ChatMessage.language != "")
            .order_by(ChatMessage.id.desc()).limit(30).all()) if username else []
    row = next((row for row in rows if tells_the_language(row.message or "")), rows[0] if rows else None)
    return row.language if row else ""


def language_for(row: ChatMessage | None, username: str) -> str:
    """The language of a chat message and of an answer to it. A short "lol" counts as the one its viewer last wrote a sentence in.
    "" if TikNova has not seen one yet. Needs an app context."""
    language = language_of(username)
    if row and row.language and (not language or tells_the_language(row.message or "")):
        return row.language
    return language


def on_chat(event: dict) -> None:
    """Called for every chat message. Returns at once; the worker does the translating."""
    settings = config()
    message = event.get("message") or ""
    if not settings["chat"] or message.startswith("!") or sum(ch.isalpha() for ch in message) < settings["min_letters"]:
        return
    item = {"id": event.get("id"), "username": event.get("username") or "", "nickname": event.get("nickname") or "", "message": message}
    while True:
        try:
            _pending.put_nowait(item)
            return
        except queue.Full:                # a chat faster than the services: the oldest waiting message gives way
            try:
                _pending.get_nowait()
            except queue.Empty:
                pass


def _translate_chat(item: dict) -> None:
    settings = config()
    now = time.time()
    if not settings["chat"] or now < _pause["until"]:
        return
    while _stamps and now - _stamps[0] > 60:
        _stamps.popleft()
    if len(_stamps) >= settings["per_minute"]:
        return
    _stamps.append(now)
    mine = settings["my_language"]
    try:
        translated, language = translate(item["message"], mine)
    except TranslationError:
        _pause["failures"] += 1
        if _pause["failures"] >= 3:       # no use asking again for every message
            _pause.update(until=now + 90, failures=0)
            notify("The translation service is not answering. Chat translation pauses for a moment.", "error")
        return
    _pause["failures"] = 0
    foreign = bool(translated) and not same_language(language, mine) and translated.casefold() != item["message"].strip().casefold()
    if language and (tells_the_language(item["message"]) or not language_of(item["username"])):
        _languages[item["username"]] = language
    row = db.session.get(ChatMessage, item["id"]) if item["id"] else None
    if row:
        row.language = language or None
        row.translated = translated if foreign else None
        db.session.commit()
    if foreign:
        emit("chat_translated", {"id": item["id"], "username": item["username"], "nickname": item["nickname"], "message": item["message"],
                                 "translated": translated, "language": language, "language_name": name_of(language)})


def process_pending() -> int:
    """Translate everything that waits. The worker's loop body; tests call it directly. Needs an app context."""
    done = 0
    while True:
        try:
            item = _pending.get_nowait()
        except queue.Empty:
            return done
        _translate_chat(item)
        done += 1


def _work() -> None:
    while True:
        item = _pending.get()
        try:
            with app.app_context():
                _translate_chat(item)
        except Exception:  # noqa: BLE001 - one message must not stop the worker
            logger.exception("A chat message could not be translated")
            with app.app_context():
                db.session.rollback()


def start_background() -> None:
    threading.Thread(target=_work, name="tiknova-translate", daemon=True).start()


# ── Answers: what the streamer says, in the viewer's language ────────────────

def voice_for(language: str) -> str:
    """The voice that reads ``language`` aloud: the one chosen for it, else the first that speaks it."""
    code = code_of(language)
    chosen = config()["voices"].get(code)
    prefix = _VOICE_LOCALE.get(code, code).lower()
    voices = [v for v in tts.all_voices() if v["locale"].lower() == prefix or v["locale"].lower().startswith(prefix + "-")]
    if chosen and any(v["id"] == chosen for v in voices):
        return chosen
    microsoft = [v for v in voices if v["group"] == "Microsoft"]
    return (microsoft or voices or [{"id": ""}])[0]["id"]


def without_mistakes(text: str) -> str:
    """What the streamer typed, with typing mistakes put right if they want that."""
    settings = config()
    return spelling.correct(text, settings["my_language"]) if settings["autocorrect"] else text


def reply(text: str, username: str = "", language: str = "") -> dict:
    """Say ``text`` to a viewer in their language: translated, spoken, shown as a subtitle. Needs an app context."""
    settings = config()
    text = " ".join((text or "").split())[:500]
    if not text:
        raise TranslationError("Type your answer first.")
    language = code_of(language) or language_of(username)
    if not language:
        raise TranslationError("TikNova does not know this viewer's language yet. Choose the language yourself.")
    typed, text = text, without_mistakes(text)
    translated = text if same_language(language, settings["my_language"]) else translate(text, language)[0]
    nickname = session.profiles.get(username, {}).get("nickname")
    if not nickname and username:                 # not seen since the app started: the chat log knows the name
        last = ChatMessage.query.filter_by(username=username).order_by(ChatMessage.id.desc()).first()
        nickname = last.nickname if last else ""
    nickname = nickname or username
    result = {"translated": translated, "original": text, "corrected": text if text != typed else "", "language": language, "language_name": name_of(language), "to": nickname,
              "spoken": False, "shown": bool(settings["reply_show"]), "note": ""}
    if settings["reply_show"]:
        emit("subtitle", {"text": translated, "original": text, "language": language, "language_name": result["language_name"], "to": nickname,
                          "seconds": settings["reply_seconds"]})
    if settings["reply_speak"]:
        voice = voice_for(language)
        if voice:
            tts.speak(translated, voice)
            result["spoken"] = True
        else:
            result["note"] = f"There is no voice for {result['language_name']}, so the answer was not spoken."
    return result


def voice_speaking(language: str, voice: str) -> str:
    """``voice`` if it speaks ``language``, else the one that reads this language aloud. If there is none, ``voice`` does its best."""
    code = code_of(language)
    return voice if not code or tts.language_of(voice) == _VOICE_LOCALE.get(code, code).split("-")[0].lower() else voice_for(code) or voice


# ── Routes ───────────────────────────────────────────────────────────────────

def _public_config() -> dict:
    settings = config()
    return dict(settings, my_language_name=name_of(settings["my_language"]))


@app.route("/api/translate/config", methods=["GET", "POST"])
def api_translate_config():
    if request.method == "POST":
        data = body()
        changes = {}
        if code_of(data.get("my_language")) in LANGUAGES:
            changes["my_language"] = code_of(data["my_language"])
        for key in ("chat", "reply_speak", "reply_show", "autocorrect"):
            if key in data:
                changes[key] = bool(data[key])
        for key, low, high in (("min_letters", 1, 50), ("per_minute", 1, 600), ("reply_seconds", 2, 60)):
            if key in data:
                changes[key] = as_int(data[key], DEFAULTS[key], low, high)
        if isinstance(data.get("voices"), dict):
            voices = dict(config()["voices"])
            for language, voice in data["voices"].items():
                if code_of(language) in LANGUAGES:
                    voices[code_of(language)] = str(voice or "")[:80]
            changes["voices"] = {k: v for k, v in voices.items() if v}
        cfg_update("translation", changes, DEFAULTS)
        emit("translation_config", _public_config())
    return ok(config=_public_config(), languages=[{"code": code, "name": name} for code, name in LANGUAGES.items()])


@app.route("/api/translate/voice", methods=["POST"])
def api_translate_voice():
    """{language, voice}: which voice reads this language aloud. "" is the first one that speaks it."""
    data = body()
    language = code_of(data.get("language"))
    if language not in LANGUAGES:
        return fail("There is no voice for this language.")
    voices = {**config()["voices"], language: data["voice"] if tts.is_voice(data.get("voice")) else ""}
    cfg_update("translation", {"voices": {code: voice for code, voice in voices.items() if voice}}, DEFAULTS)
    emit("translation_config", _public_config())
    return ok(config=_public_config())


@app.route("/api/translate", methods=["POST"])
def api_translate():
    data = body()
    typed = str(data.get("text") or "")[:MAX_TEXT]
    source = data.get("source") or "auto"
    # Only what the streamer writes in their own language is checked: "mine" says that it is.
    text = without_mistakes(typed) if data.get("mine") or same_language(source, config()["my_language"]) else typed
    try:
        translated, language = translate(text, data.get("target") or "en", source)
    except TranslationError as error:
        return fail(str(error), 502 if "service" in str(error) else 400)
    return ok(translated=translated, language=language, language_name=name_of(language), corrected=text if text != typed else "")


@app.route("/api/translate/language")
def api_translate_language():
    """The language to answer the viewer ``username`` in, who wrote the message with this ``id``."""
    language = language_for(db.session.get(ChatMessage, as_int(request.args.get("id"), 0)), str(request.args.get("username") or "")[:80])
    return ok(language=language, language_name=name_of(language) if language else "")


@app.route("/api/translate/reply", methods=["POST"])
def api_translate_reply():
    data = body()
    try:
        return ok(reply=reply(str(data.get("text") or ""), str(data.get("username") or "")[:80], str(data.get("language") or "")))
    except TranslationError as error:
        return fail(str(error))


@app.route("/api/translate/subtitle/test", methods=["POST"])
def api_translate_subtitle_test():
    emit("subtitle", {"text": "¡Gracias por estar aquí! Me alegra mucho verte.", "original": "Thank you for being here! I am so glad to see you.",
                      "language": "es", "language_name": "Spanish", "to": "Test Viewer", "seconds": config()["reply_seconds"]})
    return ok()
