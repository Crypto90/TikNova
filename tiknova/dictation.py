"""Speaking instead of typing: what the streamer says into the microphone becomes text in a field of the dashboard.

What is said stays on this computer. The page records while its button is held (static/js/dashboard/dictation.js) and sends the
sound here, where Whisper writes it down. That happens in a process of its own (dictation_worker.py): the model takes about half
a gigabyte of memory, which is given back when nobody speaks for a while, and whatever goes wrong with it, the stream goes on.
The model is one file. It is downloaded once, after the streamer has said yes, and can be deleted again in the Settings.
"""
import hashlib
import importlib.util
import multiprocessing
import os
import shutil
import threading
import time
from array import array

import requests
from flask import request

from . import paths, translate
from .core import app, emit, fail, logger, ok
from .dictation_worker import RATE, work

MODEL = {
    "name": "Whisper small", "file": "ggml-small-q5_1.bin", "size": 190_085_487,
    "sha256": "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
    "url": "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin",
}
SECONDS_MOST = 60                   # of one recording
IDLE_SECONDS = 300                  # after this long without a word the helper ends and gives its memory back
START_SECONDS, ANSWER_SECONDS = 60, 90
QUIET = 0.004                       # of full loudness: below that nobody spoke, and the model would make something up
SPARE = 200_000_000                 # bytes that stay free on the disk
# Languages the model calls by another name than TikNova does. One it does not know at all it finds out by itself.
CODES = {"zh-CN": "zh", "zh-TW": "zh"}

_lock = threading.RLock()
_load = {"stage": "", "done": 0, "error": "", "stop": False}      # stage: "", "downloading" or "checking"


# ── The model ────────────────────────────────────────────────────────────────


def model_path() -> str:
    return os.path.join(paths.DATA_DIR, "models", MODEL["file"])


def _here() -> bool:
    try:
        return os.path.getsize(model_path()) == MODEL["size"]
    except OSError:
        return False


def able() -> bool:
    """Whether this copy of TikNova has what it takes. Started from the source code it may not be installed."""
    return importlib.util.find_spec("pywhispercpp") is not None


def status() -> dict:
    with _lock:
        return {"able": able(), "ready": _here(), "stage": _load["stage"], "percent": min(100, _load["done"] * 100 // MODEL["size"]), "error": _load["error"],
                "name": MODEL["name"], "megabytes": round(MODEL["size"] / 1_000_000), "seconds": SECONDS_MOST}


def _tell() -> None:
    emit("dictation_changed", status(), to="dashboard")


class _Stopped(Exception):
    """The streamer has changed their mind."""


def _fetch(part: str) -> None:
    """Download into ``part``. What is there from an earlier try is kept, and the rest is asked for."""
    have = os.path.getsize(part) if os.path.isfile(part) else 0
    if have >= MODEL["size"]:
        have = 0
    answer = requests.get(MODEL["url"], headers={"Range": f"bytes={have}-"} if have else {}, stream=True, timeout=(15, 15))      # a line that stands still is noticed soon, and so is "Stop"
    answer.raise_for_status()
    if answer.status_code != 206:                   # the whole file comes, whatever was asked for
        have = 0
    told = time.monotonic()
    with answer, open(part, "ab" if have else "wb") as handle:
        _load["done"] = have
        for piece in answer.iter_content(1 << 18):
            if _load["stop"]:
                raise _Stopped
            handle.write(piece)
            _load["done"] += len(piece)
            if time.monotonic() - told > 0.5:
                told = time.monotonic()
                _tell()


def _is_the_model(part: str) -> bool:
    digest = hashlib.sha256()
    with open(part, "rb") as handle:
        while piece := handle.read(1 << 20):
            digest.update(piece)
    return digest.hexdigest() == MODEL["sha256"]


def _download() -> None:
    part, error = model_path() + ".part", ""
    try:
        with app.app_context():
            os.makedirs(os.path.dirname(part), exist_ok=True)
            have = os.path.getsize(part) if os.path.isfile(part) else 0
            if shutil.disk_usage(os.path.dirname(part)).free < MODEL["size"] - have + SPARE:
                _forget_file(part)                  # somebody who is short of room gets back what was taken
                error = "There is not enough room on the disk."
            else:
                _tell()
                _fetch(part)
                _load["stage"] = "checking"
                _tell()
                if _is_the_model(part):
                    os.replace(part, model_path())
                else:
                    os.unlink(part)
                    error = "The download was damaged. Please try it again."
    except _Stopped:
        _forget_file(part)
    except requests.RequestException as problem:
        if _load["stop"]:                           # the streamer has stopped it while nothing came
            _forget_file(part)
        else:                                       # what has arrived stays, and the next try goes on from there
            logger.warning("The speech model could not be downloaded: %s", problem)
            error = "The speech model could not be downloaded. Check your internet connection and try it again."
    except Exception:  # noqa: BLE001 - a folder that cannot be written to, for example
        logger.exception("The speech model could not be stored")
        error = "The speech model could not be stored. Details are in the app log."
    finally:
        with _lock:
            _load.update(stage="", done=0, stop=False, error=error)
        with app.app_context():
            _tell()


def _forget_file(path: str) -> None:
    try:
        os.unlink(path)
    except OSError:
        pass


# ── The helper ───────────────────────────────────────────────────────────────


class _Gone(Exception):
    """The helper is not there any more, or never was."""


class DictationError(Exception):
    """It could not be written down. The text is for the streamer."""


class _Helper:
    """The process with the model in it. It is started when somebody presses the button and ends when nobody has for a while."""

    def __init__(self):
        self.lock, self.process, self.pipe, self.timer = threading.Lock(), None, None, None
        self.loaded = False

    def _start(self) -> None:
        if self.process is not None and self.process.is_alive():
            return
        self._end()
        context = multiprocessing.get_context("spawn")          # a copy of this process would take its locks and its server along
        self.pipe, theirs = context.Pipe()
        cores = os.cpu_count() or 2
        process = context.Process(target=work, args=(theirs, model_path(), max(2, min(6, cores // 2))), name="tiknova-dictation", daemon=True)
        try:
            process.start()                         # it can be refused, for example when there is no memory left
        finally:
            theirs.close()
        self.process = process
        self.loaded = False

    def _end(self) -> None:
        if self.pipe is not None:
            self.pipe.close()                       # the helper notices and goes
        if self.process is not None:
            self.process.join(0.5)
            if self.process.is_alive():
                self.process.kill()
                self.process.join(2)
        self.process = self.pipe = None

    def _answer(self, seconds: float) -> dict:
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            if self.pipe.poll(0.2):
                answer = self.pipe.recv()
                if answer.get("broken"):
                    raise _Gone(answer["error"])
                return answer
            if not self.process.is_alive():
                raise _Gone(f"the helper has ended ({self.process.exitcode})")
        raise TimeoutError

    def _ask(self, question: tuple) -> None:
        """Hand a question over. A helper that hangs does not take it, and then this would wait for ever; so it is ended after a while."""
        late, process = threading.Event(), self.process

        def give_up():
            late.set()
            process.kill()
        guard = threading.Timer(ANSWER_SECONDS, give_up)
        guard.daemon = True
        guard.start()
        try:
            self.pipe.send(question)
        except OSError as error:
            if late.is_set():
                raise TimeoutError from error
            raise
        finally:
            guard.cancel()

    def _rest(self) -> None:
        if self.timer is not None:
            self.timer.cancel()
        self.timer = threading.Timer(IDLE_SECONDS, self.end)
        self.timer.daemon = True
        self.timer.start()

    def wake(self) -> None:
        """Load the model while the streamer still speaks."""
        with self.lock:
            if not _here():                         # deleted a moment ago
                return
            try:
                self._start()
            except OSError as error:                # the question itself will say it
                logger.warning("The helper for speech recognition could not be started: %r", error)
            self._rest()

    def write_down(self, sound: bytes, language: str) -> str:
        with self.lock:
            if not _here():                         # deleted while this one waited
                raise DictationError("The speech model is not here yet.")
            try:
                self._start()
                if not self.loaded:
                    self._answer(START_SECONDS)
                    self.loaded = True
                self._ask((sound, language, CODES.get(language, language)))
                answer = self._answer(ANSWER_SECONDS + len(sound) / 2 / RATE)
            except TimeoutError as error:
                self._end()
                raise DictationError("This computer is too busy to write it down.") from error
            except (OSError, EOFError, _Gone) as error:
                if self.process is None:
                    logger.error("The helper for speech recognition could not be started: %r", error)
                    self._end()
                    raise DictationError("This computer is too busy to write it down.") from error
                self.process.join(1)
                logger.error("The helper for speech recognition has ended: %r, exit code %s", error, self.process.exitcode)
                self._end()
                if not _is_the_model(model_path()):        # the file was whole when it came, but disks fail
                    _forget_file(model_path())
                    _tell()
                    raise DictationError("The download was damaged. Please try it again.") from error
                raise DictationError("Speech recognition does not run on this computer. Details are in the app log.") from error
            finally:
                self._rest()
            if answer.get("error"):
                logger.error("What was said could not be written down: %s", answer["error"])
                raise DictationError("That could not be written down. Please say it again.")
            return answer["text"]

    def end(self, forget: bool = False) -> None:
        """End the helper; with ``forget`` the model goes as well, before anybody else can start a new helper with it."""
        with self.lock:
            if self.timer is not None:
                self.timer.cancel()
            self.timer = None
            self._end()
            if forget:
                _forget_file(model_path())
                _forget_file(model_path() + ".part")


_helper = _Helper()


def _loudness(sound: bytes) -> float:
    """How loud the loudest tenth of a second was, from 0 to 1."""
    samples = array("h", sound)
    step, best = RATE // 10, 0.0
    for start in range(0, len(samples), step):
        part = samples[start:start + step:4]        # every fourth is enough to tell a voice from silence
        best = max(best, sum(abs(sample) for sample in part) / len(part) / 32768)
    return best


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/dictation")
def api_dictation():
    return ok(dictation=status())


@app.route("/api/dictation/<action>", methods=["POST"])
def api_dictation_action(action):
    """``download`` the model, ``cancel`` that, ``remove`` the model from the disk, or ``wake`` the helper because somebody speaks."""
    if action == "download":
        if not able():
            return fail("This copy of TikNova cannot write down speech.")
        with _lock:
            if _load["stage"]:
                _load["stop"] = False                # stopped a moment ago, and now wanted after all
            elif not _here():
                _load.update(stage="downloading", done=0, error="", stop=False)
                threading.Thread(target=_download, name="tiknova-speech-model", daemon=True).start()
    elif action == "cancel":
        _load["stop"] = True
    elif action == "remove":
        with _lock:
            if _load["stage"]:
                return fail("The speech model is being downloaded right now.")
        _helper.end(forget=True)
        _tell()
    elif action == "wake":
        if able() and _here():
            threading.Thread(target=_helper.wake, name="tiknova-dictation-wake", daemon=True).start()
    else:
        return fail("Unknown action.", 404)
    return ok(dictation=status())


@app.route("/api/dictation/text", methods=["POST"])
def api_dictation_text():
    """The sound as it was recorded: 16 bit, one channel, 16,000 a second. ``language``: what is spoken, or the streamer's own."""
    if not _here() or not able():
        return fail("The speech model is not here yet.")
    sound = request.get_data(cache=False)
    sound = sound[:min(len(sound) // 2, SECONDS_MOST * RATE) * 2]
    if len(sound) < RATE // 2:
        return fail("That was too short.")
    if _loudness(sound) < QUIET:
        return fail("Nothing was heard. Is the right microphone switched on?")
    language = str(request.args.get("language") or "") or translate.config()["my_language"]
    try:
        text = _helper.write_down(sound, language)
    except DictationError as error:
        return fail(str(error))
    if not text:
        return fail("Nothing was understood. Please say it again.")
    return ok(text=text)
