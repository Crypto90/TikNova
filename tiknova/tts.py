"""Text to speech: voices, synthesis with a fallback, and reading chat aloud."""
import asyncio
import base64
import collections
import hashlib
import os
import random
import re
import threading
import time
import unicodedata

import requests
from flask import request, send_from_directory

from . import paths
from . import economy
from .core import app, as_int, body, cfg_get, cfg_set, cfg_update, db, emit_audio, fail, logger, notify, ok
from .state import session
from .state import run_async

# The public TikTok voice service (it moved here from tiktok-tts.weilnet.workers.dev).
TIKTOK_TTS_URL = "https://ottsy.weilbyte.dev/api/generation"
MAX_CHARS = 300

DEFAULTS = {
    "enabled": False,
    "prefix": "!tts",
    "permissions": "everyone",  # everyone | followers | subscribers | moderators | top_gifters
    "top_n": 3,                 # for "top gifters": how many places may speak
    "random_voice": False,      # a different voice for every message
    "rate": 0,                  # speed in percent, -50 … +100 (Microsoft voices)
    "pitch": 0,                 # pitch in Hz, -50 … +50 (Microsoft voices)
    "coin_cost": 0,             # coins a viewer pays per message
    "skip_mentions": False,     # do not read messages that @mention someone
    "latin_only": False,        # do not read messages in other alphabets
    "read_translation": False,  # read chat in the streamer's language (set under Translator) instead of the original
    "voice": "en_us_001",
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

_edge_voices: list[dict] | None = None
_edge_lock = threading.Lock()
_user_last: dict[str, float] = {}
_URL = re.compile(r"https?://\S+", re.I)


class SpeechError(RuntimeError):
    pass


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
                return fallback  # not cached, so the next call tries again
        return list(_edge_voices)


def all_voices() -> list[dict]:
    voices = [{"id": v[0], "label": v[1], "group": v[2], "locale": v[3], "gender": v[4]} for v in TIKTOK_VOICES]
    return voices + edge_voices()


def _edge_fallback_for(voice: str) -> str:
    entry = _TIKTOK_INDEX.get(voice)
    locale = entry[3] if entry else "en-US"
    female, male = _EDGE_BY_LOCALE.get(locale, _EDGE_BY_LOCALE["en-US"])
    return male if entry and entry[4] == "Male" else female


def _tiktok_synthesize(text: str, voice: str) -> bytes | None:
    try:
        response = requests.post(TIKTOK_TTS_URL, json={"text": text, "voice": voice}, timeout=15)
        if response.ok:
            payload = response.json()
            if payload.get("success") and payload.get("data"):
                return base64.b64decode(payload["data"])
        logger.warning("TikTok voice service answered %s", response.status_code)
    except (requests.RequestException, ValueError) as error:
        logger.warning("TikTok voice service failed: %s", error)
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
        logger.warning("Microsoft voice %s failed: %s", voice, error)
        return None


def clean_text(text: str) -> str:
    text = _URL.sub("", text or "")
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
    voice = voice or DEFAULTS["voice"]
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
        tmp = target + ".part"
        with open(tmp, "wb") as handle:
            handle.write(data)
        os.replace(tmp, target)
        _prune_cache()
    return "/tts/" + name


def _speak_now(text: str, voice: str, volume: int, rate: int = 0, pitch: int = 0) -> None:
    try:
        url = synthesize(text, voice, rate, pitch)
    except SpeechError as error:
        notify(f"Text-to-speech: {error}", "error")
        return
    emit_audio("play_tts", {"url": url, "volume": max(0, min(100, volume)) / 100, "text": text})


def speak(text: str, voice: str | None = None, volume: int | None = None) -> None:
    """Say something on stream. Returns at once; the audio follows."""
    config = cfg_get("tts", DEFAULTS)
    run_async(_speak_now, text, voice or config["voice"], config["volume"] if volume is None else volume, config["rate"], config["pitch"])


def _speak_translated(text: str, name: str, voice: str, volume: int) -> None:
    """Read a chat message in the streamer's language. Without a translation the original is read."""
    from . import translate
    with app.app_context():
        try:
            mine = translate.config()["my_language"]
            translated, language = translate.translate(text, mine)
            if translated and not translate.same_language(language, mine):
                text = translated
        except translate.TranslationError:
            pass
        speak(f"{name} says {text}" if name else text, voice, volume)


# What happened to each chat message: read, or why not. Shown in the dashboard.
_log: "collections.deque[dict]" = collections.deque(maxlen=120)


def _note(event: dict, status: str, text: str = "") -> None:
    _log.appendleft({"at": time.time(), "username": event.get("username") or "", "nickname": event.get("nickname") or event.get("username") or "",
                     "text": (text or event.get("message") or "")[:200], "status": status})


def viewers() -> dict:
    """Viewers with their own voice or a ban from speech: {username: {voice, blocked}}."""
    return cfg_get("tts_users")


def _allowed(permission: str, roles: dict, username: str = "", top_n: int = 3) -> bool:
    if roles.get("moderator"):
        return True
    if permission == "moderators":
        return False
    if permission == "top_gifters":
        return username in {row["username"] for row in session.top("gifters", top_n)}
    if permission == "subscribers":
        return bool(roles.get("subscriber"))
    if permission == "followers":
        return bool(roles.get("follower") or roles.get("subscriber"))
    return True


def _other_alphabet(text: str) -> bool:
    for char in text:
        if char.isalpha() and "LATIN" not in unicodedata.name(char, "LATIN"):
            return True
    return False


def handle_chat(event: dict) -> bool:
    """Read a chat message aloud if the settings say so. Returns True if it was queued."""
    config = cfg_get("tts", DEFAULTS)
    if not config["enabled"]:
        return False
    message = (event.get("message") or "").strip()
    prefix = (config.get("prefix") or "").strip()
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
        _note(event, "blocked: this viewer may not use speech", message)
        return False
    if not _allowed(config["permissions"], event.get("roles") or {}, username, as_int(config.get("top_n"), 3, 1)):
        _note(event, "not allowed: " + config["permissions"].replace("_", " ") + " only", message)
        return False
    lowered = message.lower()
    if any(word and word.lower() in lowered for word in config.get("filter_words") or []):
        _note(event, "blocked: contains a filtered word", message)
        return False
    if config.get("skip_mentions") and "@" in message:
        _note(event, "skipped: mentions someone", message)
        return False
    if config.get("latin_only") and _other_alphabet(message):
        _note(event, "skipped: other alphabet", message)
        return False
    cooldown = as_int(config.get("user_cooldown"), 0, 0)
    last = _user_last.get(username, 0.0)
    if cooldown and time.time() - last < cooldown:
        _note(event, "skipped: this viewer has to wait", message)
        return False
    cost = as_int(config.get("coin_cost"), 0, 0)
    if cost:
        if not economy.spend(username, cost, "text-to-speech"):
            _note(event, f"not enough coins ({cost} needed)", message)
            return False
        db.session.commit()
    _user_last[username] = time.time()
    message = message[: as_int(config.get("max_length"), 200, 10, MAX_CHARS)]
    name = (event.get("nickname") or username) if config.get("read_name") else ""
    voice = personal.get("voice") or (random.choice(TIKTOK_VOICES[:8])[0] if config.get("random_voice") else config["voice"])
    if config.get("read_translation"):
        run_async(_speak_translated, message, name, voice, config["volume"])
        _note(event, "read in your language", message)
    else:
        speak(f"{name} says {message}" if name else message, voice, config["volume"])
        _note(event, "read", message)
    return True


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
        if data.get("permissions") in ("everyone", "followers", "subscribers", "moderators", "top_gifters"):
            changes["permissions"] = data["permissions"]
        for key in ("random_voice", "skip_mentions", "latin_only", "read_translation"):
            if key in data:
                changes[key] = bool(data[key])
        if "top_n" in data:
            changes["top_n"] = as_int(data["top_n"], 3, 1, 100)
        if "rate" in data:
            changes["rate"] = as_int(data["rate"], 0, -50, 100)
        if "pitch" in data:
            changes["pitch"] = as_int(data["pitch"], 0, -50, 50)
        if "coin_cost" in data:
            changes["coin_cost"] = as_int(data["coin_cost"], 0, 0, 1_000_000)
        if data.get("voice"):
            changes["voice"] = str(data["voice"])[:80]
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
        return ok(config=cfg_update("tts", changes, DEFAULTS))
    return ok(config=cfg_get("tts", DEFAULTS))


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


@app.route("/api/tts/speak", methods=["POST"])
def api_tts_speak():
    """Synthesize once and return the audio link (used by the test buttons and the translator)."""
    data = body()
    text = (data.get("text") or "").strip()
    if not text:
        return fail("Type something to say first.")
    try:
        settings = cfg_get("tts", DEFAULTS)
        url = synthesize(text, data.get("voice") or settings["voice"], as_int(data.get("rate"), settings["rate"], -50, 100),
                         as_int(data.get("pitch"), settings["pitch"], -50, 50))
    except SpeechError as error:
        return fail(str(error), 502)
    if data.get("on_stream"):
        emit_audio("play_tts", {"url": url, "volume": as_int(data.get("volume"), 100, 0, 100) / 100, "text": text})
    return ok(url=url)
