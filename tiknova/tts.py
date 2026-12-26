"""Text to speech: voices, synthesis with a fallback, and reading chat aloud."""
import asyncio
import base64
import collections
import concurrent.futures
import functools
import hashlib
import os
import random
import re
import threading
import time
import unicodedata
import uuid

import requests
from flask import request, send_from_directory

from . import economy, emojis, i18n, moderation, paths
from .core import ChatMessage, app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit, emit_audio, fail, logger, notify, ok, seldom
from .state import session
from .state import run_async

# The public TikTok voice service (it moved here from tiktok-tts.weilnet.workers.dev).
TIKTOK_TTS_URL = "https://ottsy.weilbyte.dev/api/generation"
MAX_CHARS = 300

DEFAULTS = {
    "enabled": False,
    "prefix": "!tts",
    "permissions": "everyone",  # everyone | followers | subscribers | fan_club | moderators | top_gifters
    "fan_level": 1,             # for "fan_club": from which level
    "top_n": 3,                 # for "top gifters": how many places may speak
    "random_voice": False,      # a different voice for every message
    "rate": 0,                  # speed in percent, -50 … +100 (Microsoft voices)
    "pitch": 0,                 # pitch in Hz, -50 … +50 (Microsoft voices)
    "coin_cost": 0,             # coins a viewer pays per message
    "skip_mentions": False,     # do not read messages that @mention someone
    "latin_only": False,        # do not read messages in other alphabets
    "read_translation": False,  # read chat in the streamer's language (set under Translator) instead of the original
    "voice": "",                # "" = one that speaks the language of the app
    "volume": 100,
    "max_length": 200,
    "user_cooldown": 10,
    "read_name": True,
    "filter_words": [],
}

# (id, label, group, locale, gender). The fallback voice is picked by locale and gender.
TIKTOK_VOICES = [
    ("en_us_001", "English (US) - Female 1", "English", "en-US", "Female"),
    ("en_us_002", "English (US) - Female 2", "English", "en-US", "Female"),
    ("en_us_006", "English (US) - Male 1", "English", "en-US", "Male"),
    ("en_us_007", "English (US) - Male 2", "English", "en-US", "Male"),
    ("en_uk_001", "English (UK) - Male 1", "English", "en-GB", "Male"),
    ("en_uk_003", "English (UK) - Male 2", "English", "en-GB", "Male"),
    ("en_au_001", "English (AU) - Female", "English", "en-AU", "Female"),
    ("en_au_002", "English (AU) - Male", "English", "en-AU", "Male"),
    ("en_us_ghostface", "Ghostface (Scream)", "Characters", "en-US", "Male"),
    ("en_us_chewbacca", "Chewbacca (Star Wars)", "Characters", "en-US", "Male"),
    ("en_us_c3po", "C3PO (Star Wars)", "Characters", "en-US", "Male"),
    ("en_us_stitch", "Stitch", "Characters", "en-US", "Male"),
    ("en_us_stormtrooper", "Stormtrooper", "Characters", "en-US", "Male"),
    ("en_us_rocket", "Rocket (Guardians)", "Characters", "en-US", "Male"),
    ("fr_001", "French - Male 1", "French", "fr-FR", "Male"),
    ("fr_002", "French - Male 2", "French", "fr-FR", "Male"),
    ("de_001", "German - Female", "German", "de-DE", "Female"),
    ("de_002", "German - Male", "German", "de-DE", "Male"),
    ("es_002", "Spanish (ES) - Male", "Spanish", "es-ES", "Male"),
    ("es_mx_002", "Spanish (MX) - Male", "Spanish", "es-MX", "Male"),
    ("br_001", "Portuguese (BR) - Female 1", "Portuguese", "pt-BR", "Female"),
    ("br_003", "Portuguese (BR) - Female 2", "Portuguese", "pt-BR", "Female"),
    ("br_004", "Portuguese (BR) - Male 1", "Portuguese", "pt-BR", "Male"),
    ("br_005", "Portuguese (BR) - Male 2", "Portuguese", "pt-BR", "Male"),
    ("jp_001", "Japanese - Female 1", "Japanese", "ja-JP", "Female"),
    ("jp_003", "Japanese - Female 2", "Japanese", "ja-JP", "Female"),
    ("jp_005", "Japanese - Female 3", "Japanese", "ja-JP", "Female"),
    ("jp_006", "Japanese - Male", "Japanese", "ja-JP", "Male"),
    ("kr_002", "Korean - Male 1", "Korean", "ko-KR", "Male"),
    ("kr_003", "Korean - Female", "Korean", "ko-KR", "Female"),
    ("kr_004", "Korean - Male 2", "Korean", "ko-KR", "Male"),
    ("id_001", "Indonesian - Female", "Indonesian", "id-ID", "Female"),
]

# Microsoft voices used when the TikTok service is down, and offered directly.
_EDGE_BY_LOCALE = {
    "en-US": ("en-US-AriaNeural", "en-US-GuyNeural"),
    "en-GB": ("en-GB-SoniaNeural", "en-GB-RyanNeural"),
    "en-AU": ("en-AU-NatashaNeural", "en-AU-WilliamNeural"),
    "fr-FR": ("fr-FR-DeniseNeural", "fr-FR-HenriNeural"),
    "de-DE": ("de-DE-KatjaNeural", "de-DE-ConradNeural"),
    "es-ES": ("es-ES-ElviraNeural", "es-ES-AlvaroNeural"),
    "es-MX": ("es-MX-DaliaNeural", "es-MX-JorgeNeural"),
    "pt-BR": ("pt-BR-FranciscaNeural", "pt-BR-AntonioNeural"),
    "ja-JP": ("ja-JP-NanamiNeural", "ja-JP-KeitaNeural"),
    "ko-KR": ("ko-KR-SunHiNeural", "ko-KR-InJoonNeural"),
    "id-ID": ("id-ID-GadisNeural", "id-ID-ArdiNeural"),
}
_TIKTOK_INDEX = {v[0]: v for v in TIKTOK_VOICES}
_EDGE_NAME = re.compile(r"edge:[a-z]{2,3}(?:-[A-Za-z]{2,12}){1,2}-[A-Za-z]+Neural")      # edge:de-AT-JonasNeural, edge:zh-CN-liaoning-XiaobeiNeural
# The voice of a streamer who has not chosen one, by the language of the app.
_FIRST_VOICE = {
    "en": "en_us_001", "de": "de_001", "fr": "fr_001", "es": "es_002", "pt": "br_001", "ja": "jp_001", "ko": "kr_003", "id": "id_001",
    "it": "edge:it-IT-ElsaNeural", "nl": "edge:nl-NL-ColetteNeural", "pl": "edge:pl-PL-ZofiaNeural", "tr": "edge:tr-TR-EmelNeural",
    "ru": "edge:ru-RU-SvetlanaNeural", "uk": "edge:uk-UA-PolinaNeural", "ms": "edge:ms-MY-YasminNeural", "vi": "edge:vi-VN-HoaiMyNeural",
    "th": "edge:th-TH-PremwadeeNeural", "tl": "edge:fil-PH-BlessicaNeural", "zh-CN": "edge:zh-CN-XiaoxiaoNeural", "zh-TW": "edge:zh-TW-HsiaoChenNeural",
    "hi": "edge:hi-IN-SwaraNeural", "ro": "edge:ro-RO-AlinaNeural", "cs": "edge:cs-CZ-VlastaNeural", "sv": "edge:sv-SE-SofieNeural",
    "el": "edge:el-GR-AthinaNeural", "hu": "edge:hu-HU-NoemiNeural",
}
# "Luna says …" in the language of the voice. In a language that is not here it is "Luna: …", which every voice reads as a pause.
_SAYS = {
    "en": "{name} says {text}", "de": "{name} sagt {text}", "fr": "{name} dit {text}", "es": "{name} dice {text}", "pt": "{name} diz {text}",
    "it": "{name} dice {text}", "nl": "{name} zegt {text}", "pl": "{name} mówi: {text}", "tr": "{name} diyor ki: {text}", "ru": "{name} говорит: {text}",
    "uk": "{name} каже: {text}", "cs": "{name} říká: {text}", "sk": "{name} hovorí: {text}", "ro": "{name} spune: {text}", "hu": "{name} azt mondja: {text}",
    "el": "{name} λέει: {text}", "bg": "{name} казва: {text}", "hr": "{name} kaže: {text}", "sv": "{name} säger {text}", "da": "{name} siger {text}",
    "nb": "{name} sier {text}", "fi": "{name} sanoo: {text}", "id": "{name} berkata: {text}", "ms": "{name} berkata: {text}", "vi": "{name} nói: {text}",
    "th": "{name} พูดว่า {text}", "ja": "{name}さん、{text}", "ko": "{name}님, {text}", "zh": "{name}说：{text}", "ar": "{name} يقول: {text}",
    "he": "{name} אומר: {text}", "hi": "{name} कहते हैं: {text}", "fil": "Sabi ni {name}: {text}",
}

_edge_voices: list[dict] | None = None
_edge_lock = threading.Lock()
_asked = {"at": 0.0}
_user_last: dict[str, float] = {}
_URL = re.compile(r"https?://\S+", re.I)
# What a viewer writes as a link without "http": www.…, name.com, name.tv/something. An ending that is also a word ("ok.me too") needs the slash.
_BARE_LINK = re.compile(r"\bwww\.\S+|\b(?:[\w-]+\.)+(?:com|net|org|tv|gg|io|xyz|info|biz|shop|store|online|site|club|vip|app|ly|ru)\b(?:/\S*)?|\b(?:[\w-]+\.)+[a-z]{2,}/\S+", re.I)


class SpeechError(RuntimeError):
    pass


def config() -> dict:
    settings = cfg_get("tts", DEFAULTS)
    settings["voice"] = settings["voice"] or _FIRST_VOICE.get(i18n.audience(), _FIRST_VOICE["en"])
    return settings


def _run(coro):
    return asyncio.run(coro)


def edge_voices() -> list[dict]:
    """All Microsoft voices, fetched once. Falls back to the built-in few offline."""
    global _edge_voices
    with _edge_lock:
        if _edge_voices is None:
            try:
                import edge_tts
                raw = _run(edge_tts.list_voices())
                _edge_voices = [
                    {"id": "edge:" + v["ShortName"], "label": v.get("FriendlyName", v["ShortName"]).replace("Microsoft ", "").replace(" Online (Natural)", ""),
                     "group": "Microsoft", "locale": v["Locale"], "gender": v.get("Gender", "")}
                    for v in raw
                ]
            except Exception as error:  # noqa: BLE001 - offline or package missing
                logger.warning("Could not load the Microsoft voice list: %s", error)
                fallback = []
                for locale, (female, male) in _EDGE_BY_LOCALE.items():
                    fallback.append({"id": "edge:" + female, "label": female, "group": "Microsoft", "locale": locale, "gender": "Female"})
                    fallback.append({"id": "edge:" + male, "label": male, "group": "Microsoft", "locale": locale, "gender": "Male"})
                fallback += [{"id": voice, "label": voice[5:], "group": "Microsoft", "locale": "-".join(voice[5:].split("-")[:2]), "gender": "Female"}
                             for voice in _FIRST_VOICE.values() if voice.startswith("edge:")]
                return fallback  # not cached, so the next call tries again
        return list(_edge_voices)


def all_voices() -> list[dict]:
    voices = [{"id": v[0], "label": v[1], "group": v[2], "locale": v[3], "gender": v[4]} for v in TIKTOK_VOICES]
    return voices + edge_voices()


def is_voice(name) -> bool:
    """Whether a voice may be called this. Asks nobody, so a Microsoft voice that does not exist may still pass."""
    return isinstance(name, str) and (name in _TIKTOK_INDEX or bool(_EDGE_NAME.fullmatch(name)))


def language_of(voice: str) -> str:
    """The language a voice speaks: "de" for de_001 and for edge:de-AT-JonasNeural."""
    locale = voice[5:] if voice.startswith("edge:") else _TIKTOK_INDEX[voice][3] if voice in _TIKTOK_INDEX else "en"
    return locale.split("-")[0].lower()


def _any_voice(like: str) -> str:
    """A voice by chance that speaks the language of ``like``. Where TikTok has only a few, the Microsoft ones join in. Asks nobody, so it never waits."""
    language = language_of(like)
    choice = [v[0] for v in TIKTOK_VOICES if v[2] != "Characters" and v[3].split("-")[0] == language]
    if len(choice) < 5:
        if _edge_voices is None and time.time() - _asked["at"] > 300:      # the whole list is there for one of the next messages
            _asked["at"] = time.time()
            run_async(edge_voices)
        known = [v["id"] for v in _edge_voices] if _edge_voices else ["edge:" + name for pair in _EDGE_BY_LOCALE.values() for name in pair]
        choice += [voice for voice in known if language_of(voice) == language]
    return random.choice(choice or [like])


def _edge_fallback_for(voice: str) -> str:
    entry = _TIKTOK_INDEX.get(voice)
    locale = entry[3] if entry else "en-US"
    female, male = _EDGE_BY_LOCALE.get(locale, _EDGE_BY_LOCALE["en-US"])
    return male if entry and entry[4] == "Male" else female


def _complain(what: str, *about) -> None:
    """A line in the log, once a minute for each kind: a busy chat without internet would push everything else out of there."""
    if seldom(what):
        logger.warning(what, *about, stacklevel=2)


def _tiktok_synthesize(text: str, voice: str) -> bytes | None:
    try:
        response = requests.post(TIKTOK_TTS_URL, json={"text": text, "voice": voice}, timeout=15)
        if response.ok:
            payload = response.json()
            if payload.get("success") and payload.get("data"):
                return base64.b64decode(payload["data"])
        _complain("TikTok voice service answered %s", response.status_code)
    except (requests.RequestException, ValueError) as error:
        _complain("TikTok voice service failed: %s", error)
    return None


def _edge_synthesize(text: str, voice: str, rate: int = 0, pitch: int = 0) -> bytes | None:
    try:
        import edge_tts

        async def collect() -> bytes:
            chunks = []
            async for part in edge_tts.Communicate(text, voice, rate=f"{rate:+d}%", pitch=f"{pitch:+d}Hz").stream():
                if part["type"] == "audio":
                    chunks.append(part["data"])
            return b"".join(chunks)

        data = _run(collect())
        return data or None
    except Exception as error:  # noqa: BLE001
        _complain("Microsoft voice %s failed: %s", voice, error)
        return None


def clean_text(text: str) -> str:
    text = emojis.said_once(_URL.sub("", text or ""))
    text = re.sub(r"(.)\1{5,}", r"\1\1\1", text)  # "loooooool" stays short
    return re.sub(r"\s+", " ", text).strip()[:MAX_CHARS]


def _prune_cache(keep: int = 300) -> None:
    try:
        files = [os.path.join(paths.TTS_CACHE_DIR, f) for f in os.listdir(paths.TTS_CACHE_DIR) if f.endswith(".mp3")]
        if len(files) <= keep:
            return
        files.sort(key=os.path.getmtime)
        for path in files[: len(files) - keep]:
            os.remove(path)
    except OSError:
        pass


def synthesize(text: str, voice: str, rate: int = 0, pitch: int = 0) -> str:
    """Create (or reuse) the audio for ``text`` and return its URL. Speed and
    pitch apply to the Microsoft voices; the TikTok voices have one way of speaking."""
    text = clean_text(text)
    if not text:
        raise SpeechError("Nothing to say.")
    voice = voice or config()["voice"]
    rate, pitch = max(-50, min(100, int(rate or 0))), max(-50, min(50, int(pitch or 0)))
    name = hashlib.sha1(f"{voice}|{rate}|{pitch}|{text}".encode("utf-8")).hexdigest() + ".mp3"
    target = os.path.join(paths.TTS_CACHE_DIR, name)
    if not os.path.exists(target):
        if voice.startswith("edge:"):
            data = _edge_synthesize(text, voice[5:], rate, pitch)
        else:
            data = _tiktok_synthesize(text, voice) or _edge_synthesize(text, _edge_fallback_for(voice), rate, pitch)
        if not data:
            raise SpeechError("No voice service answered. Check the internet connection.")
        tmp = f"{target}.{uuid.uuid4().hex}.part"          # the same text may be made twice at this moment
        try:
            with open(tmp, "wb") as handle:
                handle.write(data)
            os.replace(tmp, target)
        except OSError:                                    # Windows does not replace a file that is being played: then the same text is there already
            if os.path.exists(tmp):
                os.remove(tmp)
            if not os.path.exists(target):
                raise
        _prune_cache()
    return "/tts/" + name


# ── Words that are never spoken ──────────────────────────────────────────────

_INVISIBLE = re.compile("[\u00ad\u034f\u061c\u115f\u1160\u180b-\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0"
                        "\u0640\u064b-\u065f\u0670\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]")      # Arabic and Hebrew are read the same without their marks
_LOOKS_LIKE = str.maketrans("аверсохутікмнѕјԁɡһωαβεηικνορτυχıøłđʀɪᴀʙᴄᴅᴇɢʜᴊᴋʟᴍɴᴏᴘꜱᴛᴜᴠᴡʏᴢ", "abepcoxytikmhsjdghwabenikvoptuxioldriabcdeghjklmnopstuvwyz")
_LOOKS_LIKE.update({first + i: chr(97 + i) for first in (0x1F150, 0x1F170) for i in range(26)})      # white letters on a round or square button
_FOR_LETTERS = str.maketrans("013457@$€!|", "oieastaseii")
_SPACED = re.compile(r"(?<![^\W_])[^\W_](?:[\W_]+[^\W_](?![^\W_]))+")
_NOT_AT_THE_END = re.compile(r"[!|]+(?=\W|$)")
NO_GAPS = re.compile("[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u9fff\uac00-\ud7af]")      # writing that puts no gap between two words, or hangs an ending on
# A mark on a letter is a disguise in most languages ("bádwörd"). In these it makes another letter, and so another, harmless word:
# Turkish "sık" (often), Swedish "höra" (to hear), Spanish "año" (year), Vietnamese "các" (in every other sentence).
_EVERY = "*"
_OWN_LETTERS = {"vi": _EVERY, "tr": "ıçğöşü", "az": "ıçğöşü", "es": "ñ", "sv": "åäö", "fi": "åäö", "da": "åæø", "nb": "åæø", "hu": "áéíóöőúüű"}


def own_letters() -> str:
    """The letters with a mark that belong to the language of this stream: that of the audience or that of the voice."""
    own = [_OWN_LETTERS.get(language, "") for language in (language_of(config()["voice"]), i18n.audience().split("-")[0])]
    return _EVERY if _EVERY in own else "".join(own)


def _bare(text: str, own: str = "") -> str:
    """A text without the disguises: small letters, no accents, nothing invisible, "$h1t" and Cyrillic look-alikes in plain letters.
    The letters in ``own`` stay as they are."""
    out, latin = [], False
    for ch in unicodedata.normalize("NFC", _INVISIBLE.sub("", unicodedata.normalize("NFKD", text)).casefold()):
        parts = unicodedata.normalize("NFKD", ch)
        if ch in own or (own == _EVERY and (ch in "ıøłđ" or (len(parts) > 1 and parts[0] < "\u0530"))):
            out.append(ch)
            latin = True
            continue
        for part in parts:
            if unicodedata.combining(part) and latin:
                continue                                # accents go; in Hindi, Thai or Japanese the marks are part of the letter
            latin = part < "\u0530"
            out.append(part.translate(_LOOKS_LIKE))
    words = unicodedata.normalize("NFC", "".join(out)).split()
    return " ".join(_NOT_AT_THE_END.sub("", word).translate(_FOR_LETTERS) if any(ch.isalpha() for ch in word) else word for word in words)


@functools.lru_cache(maxsize=2000)
def _pattern(bare: str, alone: bool) -> "re.Pattern[str]":
    """Finds a word however often its letters are repeated. "god" is not found in "good", but "goood" and, from four letters on, one letter more is enough.
    ``alone``: only as a word of its own."""
    parts = []
    for match in re.finditer(r"(.)\1*", bare, re.S):
        ch, count = re.escape(match.group(1)), len(match.group(0))
        if match.group(1).isspace():
            parts.append(r"[\W_]*")
        elif len(bare) >= 4 or count >= 3:
            parts.append(f"{ch}{{{count},}}")
        else:
            parts.append(f"(?:{ch}{{{max(3, count + 1)},}}|{ch}{{{count}}}(?!{ch}))")
    text = "".join(parts)
    return re.compile(r"(?<![^\W_])" + text + r"(?![^\W_])" if alone else text)


def has_word(text: str, words: list, whole: bool = False, own: str = "") -> bool:
    """Whether one of the words is in the text, also when it is spelled "b a d", "baaad" or with letters that only look alike.
    ``whole``: only as a word of its own, so that "hell" does not keep "Hello" out. ``own``: see ``own_letters``."""
    words = [word for word in words or [] if word.strip()]
    if not text or not words:
        return False
    plain, texts = text.lower(), {}

    def written(bare: str, keep: str, alone: bool) -> bool:
        if keep not in texts:
            once = _bare(text, keep)
            texts[keep] = (once, _SPACED.sub(lambda match: re.sub(r"[\W_]+", "", match.group(0)), once))
        return any(_pattern(bare, alone).search(version) for version in texts[keep])

    def found(word: str) -> bool:
        if not whole and word.lower() in plain:
            return True
        alone = whole and not NO_GAPS.search(word)
        bare, marked = _bare(word, own) or word.casefold(), _bare(word, _EVERY) or word.casefold()
        if bare == marked:
            return written(bare, own, alone)
        return written(marked, _EVERY, alone) or (len(bare) > 2 and written(bare, _EVERY, True))      # "cabrón" is also "cabron", but "coño" is not in "economía"
    return any(found(word) for word in words)


def _bad(text: str) -> bool:
    return has_word(text, config()["filter_words"], own=own_letters())


def fit_to_say(event: dict) -> dict:
    """The event for a text that is read aloud: a viewer's name with a filtered word in it is left out."""
    return dict(event, **{key: "" if _bad(event.get(key) or "") else event.get(key) or "" for key in ("nickname", "username")})


# ── Speaking, in the order it was asked for ──────────────────────────────────
# Speech is made side by side, because the services take from half a second to many. It is sent in the order the
# messages were written: whatever is ready waits for those before it, but not for long.

PATIENCE = 5               # seconds a message is waited for; one that comes later is sent on its own


class _Place:
    """One place in the line. ``about``: whose words these are, see moderation.about. ``said`` becomes True when the speech went to
    the pages, False if there was nothing to hear, or a text that says why it was kept back."""

    def __init__(self):
        self.since, self.ready, self.audio, self.about = time.monotonic(), False, None, moderation.asked_about()
        self.said: concurrent.futures.Future = concurrent.futures.Future()


_line: "collections.deque[_Place]" = collections.deque()
_line_lock = threading.RLock()
_alarm: threading.Timer | None = None
_mine = threading.local()          # .place: the place taken when the message came, for a job that translates first


def _take_place() -> _Place:
    place = _Place()
    with _line_lock:
        _line.append(place)
    return place


def _hand_in(place: _Place, audio: dict | None) -> None:
    """The speech of this place is ready, or there is none: None if it could not be made, {} if it was stopped before."""
    with _line_lock:
        place.ready, place.audio = True, audio
        gone = _move_on() if place in _line else [(place, _send(place))]
    _settle(gone)


def _send(place: _Place) -> bool | str:
    """It took a moment to make, and it may have waited its turn: meanwhile the message may have been taken off, or all speech stopped."""
    if place.audio is None:
        return False
    try:
        with app.app_context():
            if not place.audio or not moderation.may_speak(place.about):
                return i18n.t("stopped before it was read")
            emit_audio("play_tts", {**place.audio, "id": place.about["id"], "username": place.about["username"]})
            return True
    except Exception:  # noqa: BLE001 - whoever comes after this one must be heard all the same, and somebody may wait for the answer
        logger.exception("Speech could not be sent")
        return False


def _move_on() -> list[tuple[_Place, bool | str]]:
    """Send what is ready and has nobody before it. Needs the lock; the answer is for ``_settle``, without the lock."""
    global _alarm
    gone = []
    while _line and (_line[0].ready or time.monotonic() - _line[0].since >= PATIENCE):
        place = _line.popleft()
        gone.append((place, _send(place)))
    if _alarm is None and any(place.ready for place in _line):          # somebody waits for the first one: look again when its time is up
        _alarm = threading.Timer(max(0.05, PATIENCE - (time.monotonic() - _line[0].since)), _time_is_up)
        _alarm.daemon = True
        _alarm.start()
    return gone


def _time_is_up() -> None:
    global _alarm
    with _line_lock:
        _alarm = None
        gone = _move_on()
    _settle(gone)


def _settle(gone: list[tuple[_Place, bool | str]]) -> None:
    """Whoever waits to hear how it ended may give coins back, so the line must not be held up by it."""
    for place, said in gone:
        if place.ready and not place.said.done():       # one whose time was up while it was still being made comes later
            place.said.set_result(said)


def _speak_now(place: _Place, text: str, voice: str, volume: int, rate: int = 0, pitch: int = 0) -> bool:
    """Returns whether there was something to hear."""
    audio = None
    try:
        if moderation.may_speak(place.about):
            audio = {"url": synthesize(text, voice, rate, pitch), "volume": max(0, min(100, volume)) / 100, "text": text}
        else:
            audio = {}                                  # stopped while it waited to be made: so a long line ends at once, and no service is asked for it
    except SpeechError as error:
        notify(f"Text-to-speech: {error}", "error")
    except Exception:  # noqa: BLE001 - a full disk, for example
        logger.exception("Speech could not be made")
    finally:
        _hand_in(place, audio)
    return bool(audio)


def speak(text: str, voice: str | None = None, volume: int | None = None):
    """Say something on stream. Returns at once; the audio follows. Whoever reads a viewer's words does it inside
    ``moderation.about(event)``, so that the speech goes when the chat message or the viewer has to go. What it returns is for
    ``_when_done``, and says in the end whether it was heard (see _Place)."""
    settings = config()
    place = getattr(_mine, "place", None) or _take_place()
    _mine.place = None
    run_async(_speak_now, place, text, voice or settings["voice"], settings["volume"] if volume is None else volume, settings["rate"], settings["pitch"])
    return place.said


def speak_checked(text: str, voice: str | None = None, volume: int | None = None):
    """Say something that may hold what a viewer wrote. Not said, and None, if there is a filtered word in it; otherwise what ``speak`` returns."""
    if _bad(text):
        _note({"nickname": "TikNova", "message": text}, _filtered())
        return None
    return speak(text, voice, volume)


def _filtered() -> str:
    return i18n.t("blocked: contains a filtered word")


def _when_done(result, act) -> None:
    """Call ``act`` with the answer of a job, when it is there. ``result`` is what ``run_async`` gave back."""
    if isinstance(result, concurrent.futures.Future):
        def later(job):
            answer = job.result()                       # None: it broke off, and the app log says why
            with app.app_context():
                _when_done(False if answer is None else answer, act)
        result.add_done_callback(later)
    else:
        act(result)


def says(name: str, text: str, voice: str) -> str:
    """"Luna says hello", in the language of the voice."""
    return _SAYS.get(language_of(voice), "{name}: {text}").format(name=name, text=text) if name else text


def _speak_translated(place: _Place, text: str, name: str, voice: str, volume: int):
    """Read a chat message in the streamer's language. Without a translation the original is read."""
    from . import translate
    said = None
    try:
        mine = translate.config()["my_language"]
        translated, language = translate.translate(text, mine)
        if translated and not translate.same_language(language, mine):
            text = translated
    except translate.TranslationError:
        pass
    try:
        if _bad(text):
            return _filtered()
        _mine.place = place
        said = speak(says(name, text, voice), voice, volume)
        return said
    finally:
        _mine.place = None
        if said is None and not place.ready:
            _hand_in(place, None)


# What happened to each chat message: read aloud, or why not. Shown in the dashboard.
_log: "collections.deque[dict]" = collections.deque(maxlen=120)


def _note(event: dict, status: str, text: str = "", read: bool | None = False) -> dict:
    """``read``: True if it was heard, None while nobody knows yet."""
    entry = {"at": time.time(), "username": event.get("username") or "", "nickname": event.get("nickname") or event.get("username") or "",
             "text": (text or event.get("message") or "")[:200], "status": status, "read": read}
    _log.appendleft(entry)
    return entry


def viewers() -> dict:
    """Viewers with their own voice or a ban from speech: {username: {voice, blocked}}."""
    return cfg_get("tts_users")


def _allowed(permission: str, roles: dict, username: str = "", top_n: int = 3, fan_level: int = 1) -> bool:
    if roles.get("moderator"):
        return True
    if permission == "moderators":
        return False
    if permission == "top_gifters":
        return username in {row["username"] for row in session.top("gifters", top_n)}
    if permission == "subscribers":
        return bool(roles.get("subscriber"))
    if permission == "fan_club":
        return as_int(roles.get("fan_level")) >= fan_level
    if permission == "followers":
        return bool(roles.get("follower") or roles.get("subscriber"))
    return True


def _other_alphabet(text: str) -> bool:
    for char in text:
        if char.isalpha() and "LATIN" not in unicodedata.name(char, "LATIN"):
            return True
    return False


def _without_links(message: str, settings: dict) -> str:
    """What of a chat message is read aloud, as long as the settings allow."""
    return " ".join(_BARE_LINK.sub("", _URL.sub("", message)).split())[: as_int(settings.get("max_length"), 200, 10, MAX_CHARS)]


def _ended(answer, fine: str) -> tuple[bool, str]:
    """Whether speech was heard, and what the log says about it. ``answer`` is what ``_when_done`` gives: False if no speech could be
    made, or a text that says why it was not read."""
    heard = answer is not False and not isinstance(answer, str)
    return heard, answer if isinstance(answer, str) else fine if heard else i18n.t("failed: no voice service answered")


def handle_chat(event: dict) -> bool:
    """Read a chat message aloud if the settings say so. Returns True if it was queued."""
    settings = config()
    if not settings["enabled"]:
        return False
    message = (event.get("message") or "").strip()
    prefix = (settings.get("prefix") or "").strip()
    if prefix:
        if not message.lower().startswith(prefix.lower()):
            return False
        rest = message[len(prefix):]
        if rest and not rest[0].isspace():
            return False  # "!ttsfoo" is not "!tts foo"
        message = rest.strip()
    elif message.startswith("!"):
        return False  # with no prefix every message is read, but not commands
    if not message:
        return False
    username = event.get("username") or ""
    personal = viewers().get(username.lower(), {})
    if personal.get("blocked"):
        _note(event, i18n.t("blocked: this viewer may not use speech"), message)
        return False
    if not _allowed(settings["permissions"], event.get("roles") or {}, username, as_int(settings.get("top_n"), 3, 1), as_int(settings.get("fan_level"), 1, 1)):
        _note(event, {"followers": i18n.t("not allowed: followers only"), "subscribers": i18n.t("not allowed: subscribers only"),
                      "top_gifters": i18n.t("not allowed: top gifters only"), "fan_club": i18n.t("not allowed: Fan Club members only")}.get(settings["permissions"]) or i18n.t("not allowed: moderators only"), message)
        return False
    if _bad(message):
        _note(event, _filtered(), message)
        return False
    if settings.get("skip_mentions") and "@" in message:
        _note(event, i18n.t("skipped: mentions someone"), message)
        return False
    if settings.get("latin_only") and _other_alphabet(message):
        _note(event, i18n.t("skipped: other alphabet"), message)
        return False
    to_read = _without_links(message, settings)
    if not clean_text(to_read):
        _note(event, i18n.t("skipped: only a link"), message)
        return False
    cooldown = as_int(settings.get("user_cooldown"), 0, 0)
    last = _user_last.get(username, 0.0)
    if cooldown and time.time() - last < cooldown:
        _note(event, i18n.t("skipped: this viewer has to wait"), message)
        return False
    cost = as_int(settings.get("coin_cost"), 0, 0)
    if cost:
        if not economy.spend(username, cost, "text-to-speech"):
            _note(event, i18n.t("not enough coins ({cost} needed)", cost=cost), message)
            return False
        db.session.commit()
    _user_last[username] = time.time()
    named = fit_to_say(event)
    name = (named["nickname"] or named["username"]) if settings.get("read_name") else ""
    voice = personal.get("voice") or (_any_voice(settings["voice"]) if settings.get("random_voice") else settings["voice"])
    entry = _note(event, i18n.t("on its way"), to_read, read=None)

    def done(answer) -> None:
        """Only now the log may say "read"."""
        heard, status = _ended(answer, i18n.t("read aloud in your language") if settings.get("read_translation") else i18n.t("read aloud"))
        if not heard and cost:
            economy.earn(username, cost, "text-to-speech given back", counts_for_level=False)
            db.session.commit()
        entry.update(status=status + (" " + i18n.t("(coins given back)") if cost and not heard else ""), read=heard)

    with moderation.about(event):
        if settings.get("read_translation"):
            _when_done(run_async(_speak_translated, _take_place(), to_read, name, voice, settings["volume"]), done)
        else:
            _when_done(speak(says(name, to_read, voice), voice, settings["volume"]), done)
    return True


def read_message(number: int, translated: bool | None = None) -> None:
    """Read a message of the chat log aloud, because the streamer wants it heard: in the language it was written in, or ``translated`` into
    theirs (None: as the settings say). So nobody asks who may use speech, how often and for how many coins. Filtered words and what was
    taken off the stream stay unheard all the same. Raises SpeechError if it cannot be read. Needs an app context."""
    from . import translate
    settings, row = config(), db.session.get(ChatMessage, number)
    if row is None:
        raise SpeechError("This message is not in the chat log any more.")
    # The moment is this one: what is stopped or taken off while the translation is on its way is not heard any more.
    event = {"id": row.id, "username": row.username or "", "nickname": row.nickname or "", "message": row.message or "", **moderation.moment()}
    if not moderation.may_speak(event):
        raise SpeechError("What was taken off the stream is not read aloud.")
    text, prefix = event["message"].strip(), (settings["prefix"] or "").strip()
    if prefix and re.match(re.escape(prefix) + r"\s", text, re.I):
        text = text[len(prefix):]
    text, language = _without_links(text, settings), translate.language_for(row, event["username"])
    if not clean_text(text):
        raise SpeechError("There is nothing to read in this message.")
    into, bad = settings["read_translation"] if translated is None else translated, _bad(text)
    # Chat that is not translated has no language in the log: the service says which one a sentence is in. What its viewer wrote in before is
    # the answer for a "lol", and if no service has one.
    unsure = not language or (not row.language and translate.tells_the_language(text))
    if not bad and (into or unsure):
        mine = translate.config()["my_language"]
        db.session.commit()                              # the service takes its time: meanwhile somebody else can have this line to the database
        try:
            said, found = translate.translate(text, mine)
        except translate.TranslationError as error:
            if into:
                raise SpeechError(str(error)) from error
            said, found = text, ""
        if into:
            text, language = text if translate.same_language(found, mine) else said[:MAX_CHARS], mine
        else:
            language = found or language
        bad = _bad(text)
    if bad:
        raise SpeechError("Not spoken: a filtered word is in it.")
    named = fit_to_say(event)
    own = viewers().get(event["username"].lower(), {}).get("voice")
    voice = own or translate.voice_speaking(language, settings["voice"])
    if not own and settings["random_voice"]:
        voice = _any_voice(voice)
    entry = _note(event, i18n.t("on its way"), text, read=None)

    def done(answer) -> None:
        heard, status = _ended(answer, i18n.t("read aloud in your language") if into else i18n.t("read aloud"))
        entry.update(status=status, read=heard)

    with moderation.about(event):
        _when_done(speak(says((named["nickname"] or named["username"]) if settings["read_name"] else "", text, voice), voice), done)


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/tts/<path:filename>")
def tts_file(filename):
    return send_from_directory(paths.TTS_CACHE_DIR, filename, max_age=3600)


@app.route("/api/tts/voices")
def api_tts_voices():
    return ok(voices=all_voices())


@app.route("/api/tts/config", methods=["GET", "POST"])
def api_tts_config():
    if request.method == "POST":
        data = body()
        changes = {}
        if "enabled" in data:
            changes["enabled"] = bool(data["enabled"])
        if "read_name" in data:
            changes["read_name"] = bool(data["read_name"])
        if "prefix" in data:
            changes["prefix"] = str(data["prefix"]).strip()[:20]
        if data.get("permissions") in ("everyone", "followers", "subscribers", "fan_club", "moderators", "top_gifters"):
            changes["permissions"] = data["permissions"]
        for key in ("random_voice", "skip_mentions", "latin_only", "read_translation"):
            if key in data:
                changes[key] = bool(data[key])
        if "top_n" in data:
            changes["top_n"] = as_int(data["top_n"], 3, 1, 100)
        if "fan_level" in data:
            changes["fan_level"] = as_int(data["fan_level"], 1, 1, 1000)
        if "rate" in data:
            changes["rate"] = as_int(data["rate"], 0, -50, 100)
        if "pitch" in data:
            changes["pitch"] = as_int(data["pitch"], 0, -50, 50)
        if "coin_cost" in data:
            changes["coin_cost"] = as_int(data["coin_cost"], 0, 0, 1_000_000)
        if is_voice(data.get("voice")):
            changes["voice"] = data["voice"]
        if "volume" in data:
            changes["volume"] = as_int(data["volume"], 100, 0, 100)
        if "max_length" in data:
            changes["max_length"] = as_int(data["max_length"], 200, 10, MAX_CHARS)
        if "user_cooldown" in data:
            changes["user_cooldown"] = as_int(data["user_cooldown"], 10, 0, 3600)
        if "filter_words" in data:
            words = data["filter_words"]
            if isinstance(words, str):
                words = re.split(r"[,\n]", words)
            changes["filter_words"] = [w.strip()[:40] for w in words if isinstance(w, str) and w.strip()][:200]
        cfg_update("tts", changes, DEFAULTS)
        emit("tts_config", config(), to="dashboard")
    return ok(config=config())


@app.route("/api/tts/log")
def api_tts_log():
    return ok(log=list(_log))


@app.route("/api/tts/users", methods=["GET", "POST"])
def api_tts_users():
    """Viewers with their own voice or a ban. POST {username, voice, blocked}; an entry with neither is removed."""
    if request.method == "POST":
        data = body()
        username = str(data.get("username") or "").strip().lstrip("@").lower()[:60]
        if not username:
            return fail("Enter the viewer's TikTok username.")
        current = viewers()
        entry = {"voice": str(data.get("voice") or "")[:80], "blocked": bool(data.get("blocked"))}
        if data.get("remove") or not (entry["voice"] or entry["blocked"]):
            current.pop(username, None)
        else:
            current[username] = entry
        cfg_set("tts_users", current)
    return ok(users=[dict(v, username=k) for k, v in sorted(viewers().items())])


@app.route("/api/tts/message", methods=["POST"])
def api_tts_message():
    """{id} reads this message of the chat log aloud on stream; with {translated} it is said whether in the streamer's language."""
    data = body()
    try:
        read_message(as_int(data.get("id"), 0, 0), bool(data["translated"]) if "translated" in data else None)
    except SpeechError as error:
        return fail(str(error))
    return ok()


@app.route("/api/tts/speak", methods=["POST"])
def api_tts_speak():
    """Synthesize once and return the audio link (used by the test buttons and the translator)."""
    data = body()
    text = (data.get("text") or "").strip()
    if not text:
        return fail("Type something to say first.")
    try:
        settings = config()
        url = synthesize(text, data["voice"] if is_voice(data.get("voice")) else settings["voice"], as_int(data.get("rate"), settings["rate"], -50, 100),
                         as_int(data.get("pitch"), settings["pitch"], -50, 50))
    except SpeechError as error:
        return fail(str(error), 502)
    if data.get("on_stream"):
        emit_audio("play_tts", {"url": url, "volume": as_int(data.get("volume"), settings["volume"], 0, 100) / 100, "text": text})
    return ok(url=url)
