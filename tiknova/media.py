"""The streamer's own files: sounds for alerts, pictures and clips for visual alerts."""
import json
import os

from flask import request, send_from_directory
from werkzeug.utils import secure_filename

from . import paths
from .core import app, as_int, body, emit_audio, fail, ok

SOUND_TYPES = (".mp3", ".wav", ".ogg", ".m4a")
MEDIA_TYPES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".webm", ".mp4")
_PEAKS_FILE = os.path.join(paths.DATA_DIR, "sounds_cache.json")


def _list(directory: str, extensions: tuple) -> list[str]:
    try:
        names = [f for f in os.listdir(directory) if f.lower().endswith(extensions)]
    except OSError:
        return []
    return sorted(names, key=str.lower)


def _free_name(directory: str, filename: str) -> str:
    """Never overwrite an existing file: add -2, -3 … to the name instead."""
    stem, extension = os.path.splitext(filename)
    candidate, number = filename, 2
    while os.path.exists(os.path.join(directory, candidate)):
        candidate = f"{stem}-{number}{extension}"
        number += 1
    return candidate


def _upload(directory: str, extensions: tuple):
    file = request.files.get("file")
    if not file or not file.filename:
        return fail("Choose a file first.")
    filename = secure_filename(file.filename)
    if not filename.lower().endswith(extensions):
        return fail("This file type is not supported. Allowed: " + ", ".join(e.lstrip(".") for e in extensions))
    filename = _free_name(directory, filename)
    file.save(os.path.join(directory, filename))
    return ok(filename=filename)


def _rename(directory: str, extensions: tuple):
    data = body()
    old = paths.safe_join(directory, str(data.get("old_name") or ""))
    wanted = secure_filename(str(data.get("new_name") or ""))
    if not old or not os.path.isfile(old):
        return fail("File not found.", 404)
    if not wanted:
        return fail("Enter a new name.")
    old_extension = os.path.splitext(old)[1]
    if not wanted.lower().endswith(extensions):
        wanted = os.path.splitext(wanted)[0] + old_extension  # keep the type when it was left out
    if os.path.splitext(wanted)[1].lower() != old_extension.lower():
        return fail("The file type cannot be changed by renaming.")
    if os.path.basename(old) == wanted:
        return ok(new_name=wanted)
    if os.path.exists(os.path.join(directory, wanted)):
        return fail("A file with that name already exists.")
    os.rename(old, os.path.join(directory, wanted))
    return ok(new_name=wanted, old_name=os.path.basename(old))


def _delete(directory: str, filename: str):
    target = paths.safe_join(directory, filename)
    if not target or not os.path.isfile(target):
        return fail("File not found.", 404)
    os.remove(target)
    return ok()


def _peaks() -> dict:
    try:
        with open(_PEAKS_FILE, "r", encoding="utf-8") as handle:
            data = json.load(handle)
            return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_peaks(data: dict) -> None:
    tmp = _PEAKS_FILE + ".part"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle)
    os.replace(tmp, _PEAKS_FILE)


# ── Sounds ───────────────────────────────────────────────────────────────────


@app.route("/user/sounds/<path:filename>")
def user_sound(filename):
    return send_from_directory(paths.SOUNDS_DIR, filename)


@app.route("/api/sounds")
def api_sounds():
    cache = _peaks()
    names = _list(paths.SOUNDS_DIR, SOUND_TYPES)
    return ok(sounds=[{"filename": n, "duration": (cache.get(n) or {}).get("duration", 0),
                       "peaks": (cache.get(n) or {}).get("peaks")} for n in names])


@app.route("/api/sounds/upload", methods=["POST"])
def api_sounds_upload():
    return _upload(paths.SOUNDS_DIR, SOUND_TYPES)


@app.route("/api/sounds/rename", methods=["POST"])
def api_sounds_rename():
    response = _rename(paths.SOUNDS_DIR, SOUND_TYPES)
    data = response.get_json() if not isinstance(response, tuple) else None
    if data and data.get("old_name"):
        cache = _peaks()
        if data["old_name"] in cache:
            cache[data["new_name"]] = cache.pop(data["old_name"])
            _save_peaks(cache)
    return response


@app.route("/api/sounds/delete", methods=["POST"])
def api_sounds_delete():
    filename = str(body().get("filename") or "")
    response = _delete(paths.SOUNDS_DIR, filename)
    cache = _peaks()
    if cache.pop(filename, None) is not None:
        _save_peaks(cache)
    return response


@app.route("/api/sounds/peaks", methods=["POST"])
def api_sounds_peaks():
    """The dashboard draws each waveform once and stores it here."""
    data = body()
    filename = str(data.get("filename") or "")
    peaks = data.get("peaks")
    if not paths.safe_join(paths.SOUNDS_DIR, filename) or not isinstance(peaks, list) or len(peaks) > 4000:
        return fail("Invalid waveform data.")
    cache = _peaks()
    cache[filename] = {"peaks": peaks, "duration": float(data.get("duration") or 0)}
    _save_peaks(cache)
    return ok()


@app.route("/api/sounds/play", methods=["POST"])
def api_sounds_play():
    """Soundboard: play a sound on stream right now."""
    data = body()
    filename = str(data.get("filename") or "")
    target = paths.safe_join(paths.SOUNDS_DIR, filename)
    if not target or not os.path.isfile(target):
        return fail("File not found.", 404)
    emit_audio("play_sound", {"url": "/user/sounds/" + filename, "volume": as_int(data.get("volume"), 100, 0, 100) / 100})
    return ok()


# ── Alert pictures and clips ─────────────────────────────────────────────────


@app.route("/user/media/<path:filename>")
def user_media(filename):
    return send_from_directory(paths.MEDIA_DIR, filename)


@app.route("/api/media")
def api_media():
    return ok(files=_list(paths.MEDIA_DIR, MEDIA_TYPES))


@app.route("/api/media/upload", methods=["POST"])
def api_media_upload():
    return _upload(paths.MEDIA_DIR, MEDIA_TYPES)


@app.route("/api/media/rename", methods=["POST"])
def api_media_rename():
    return _rename(paths.MEDIA_DIR, MEDIA_TYPES)


@app.route("/api/media/delete", methods=["POST"])
def api_media_delete():
    return _delete(paths.MEDIA_DIR, str(body().get("filename") or ""))
