"""Speaking instead of typing: the model that is downloaded once, the helper process, and what the page is told."""
import hashlib
import http.server
import math
import os
import re
import subprocess
import sys
import threading
import time
import types
from array import array
from pathlib import Path

import fake_dictation
import pytest
from fake_tiktok import until

from tiknova import dictation, dictation_worker

ROOT = Path(__file__).resolve().parent.parent
CONTENT = bytes(range(256)) * 4000                    # a model of one megabyte


def speech(seconds=1.0, loud=0.3):
    return array("h", [int(32767 * loud * math.sin(index / 9)) for index in range(int(seconds * dictation.RATE))]).tobytes()


@pytest.fixture()
def shelf(monkeypatch, tmp_path):
    """A place on the web that has the model, and an empty data folder."""
    place = types.SimpleNamespace(content=CONTENT, asked=[], breaks_at=None, gate=threading.Event(), whole=False)
    place.gate.set()

    class Shelf(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            asked = self.headers.get("Range")
            place.asked.append(asked)
            start = int(re.match(r"bytes=(\d+)-", asked).group(1)) if asked and not place.whole else 0
            self.send_response(206 if start else 200)
            self.send_header("Content-Length", str(len(place.content) - start))
            self.end_headers()
            for at in range(start, len(place.content), 1 << 16):
                if place.breaks_at is not None and at >= place.breaks_at:
                    return                              # the connection is cut in the middle
                try:
                    self.wfile.write(place.content[at:at + (1 << 16)])
                except OSError:
                    return
                place.gate.wait(10)

        def log_message(self, *_args):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Shelf)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setitem(dictation.MODEL, "url", f"http://127.0.0.1:{server.server_port}/model.bin")
    monkeypatch.setitem(dictation.MODEL, "size", len(CONTENT))
    monkeypatch.setitem(dictation.MODEL, "sha256", hashlib.sha256(CONTENT).hexdigest())
    monkeypatch.setattr(dictation.paths, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(dictation, "able", lambda: True)
    dictation._load.update(stage="", done=0, error="", stop=False)
    yield place
    place.gate.set()
    dictation._load["stop"] = True
    assert until(lambda: not dictation._load["stage"])
    dictation._helper.end()
    server.shutdown()
    server.server_close()


@pytest.fixture()
def model(shelf):
    """The model is there."""
    os.makedirs(os.path.dirname(dictation.model_path()))
    with open(dictation.model_path(), "wb") as handle:
        handle.write(CONTENT)
    return shelf


def said(client, sound, language=""):
    return client.post("/api/dictation/text?language=" + language, data=sound, content_type="application/octet-stream").get_json()


def status(api):
    return api.get("/api/dictation")["dictation"]


# ── The one download ─────────────────────────────────────────────────────────


def test_nothing_is_downloaded_before_somebody_asks_for_it(api, client, shelf):
    assert status(api)["ready"] is False and said(client, speech())["error"] == "The speech model is not here yet."
    api.post("/api/dictation/wake")
    assert shelf.asked == [] and not os.path.exists(os.path.dirname(dictation.model_path()))


def test_the_model_is_downloaded_once_and_the_page_sees_how_far_it_is(api, shelf, sockets):
    page = sockets("dashboard")
    api.post("/api/dictation/download")
    api.post("/api/dictation/download")                 # pressed twice
    assert until(lambda: status(api)["ready"])
    assert until(lambda: not status(api)["stage"])
    stages = [data["stage"] for name, data in page.events() if name == "dictation_changed"]
    assert stages[0] == "downloading" and "checking" in stages and stages[-1] == "" and shelf.asked == [None]
    assert not os.path.exists(dictation.model_path() + ".part")
    api.post("/api/dictation/download")
    assert shelf.asked == [None]


@pytest.mark.parametrize("whole", [False, True], ids=["goes on", "server begins again"])
def test_a_download_that_broke_off_goes_on_where_it_stopped(api, shelf, whole):
    shelf.breaks_at = 1 << 18
    api.post("/api/dictation/download")
    assert until(lambda: status(api)["error"]) == "The speech model could not be downloaded. Check your internet connection and try it again."
    have = os.path.getsize(dictation.model_path() + ".part")
    assert 0 < have < len(CONTENT)
    shelf.breaks_at, shelf.whole = None, whole
    api.post("/api/dictation/download")
    assert until(lambda: status(api)["ready"]) and status(api)["error"] == ""
    assert shelf.asked == [None, f"bytes={have}-"]


def test_a_damaged_download_is_thrown_away(api, shelf):
    shelf.content = CONTENT[:-1] + b"x"
    api.post("/api/dictation/download")
    assert until(lambda: status(api)["error"]) == "The download was damaged. Please try it again."
    assert os.listdir(os.path.dirname(dictation.model_path())) == [] and status(api)["ready"] is False


def test_a_download_can_be_stopped(api, shelf):
    shelf.gate.clear()
    api.post("/api/dictation/download")
    assert until(lambda: shelf.asked)
    api.post("/api/dictation/cancel")
    shelf.gate.set()
    assert until(lambda: not status(api)["stage"])
    assert status(api)["ready"] is False and status(api)["error"] == "" and os.listdir(os.path.dirname(dictation.model_path())) == []


def test_a_stop_is_no_error_when_nothing_comes_any_more(api, shelf, monkeypatch):
    def stalls(part):
        Path(part).write_bytes(b"some of it")
        dictation._load["stop"] = True                       # what /api/dictation/cancel does
        raise dictation.requests.ConnectionError("read timed out")
    monkeypatch.setattr(dictation, "_fetch", stalls)
    api.post("/api/dictation/download")
    assert until(lambda: not status(api)["stage"])
    assert status(api)["error"] == "" and os.listdir(os.path.dirname(dictation.model_path())) == []


def test_a_download_that_is_wanted_after_all_goes_on(api, shelf):
    shelf.gate.clear()
    api.post("/api/dictation/download")
    assert until(lambda: shelf.asked)
    api.post("/api/dictation/cancel")
    api.post("/api/dictation/download")
    shelf.gate.set()
    assert until(lambda: status(api)["ready"]) and shelf.asked == [None]


def test_a_full_disk_is_said_before_the_download_begins(api, shelf, monkeypatch):
    monkeypatch.setattr(dictation.shutil, "disk_usage", lambda _folder: types.SimpleNamespace(free=1000))
    api.post("/api/dictation/download")
    assert until(lambda: status(api)["error"]) == "There is not enough room on the disk." and shelf.asked == []


def test_the_room_that_is_needed_is_only_that_for_the_rest(api, shelf, monkeypatch):
    os.makedirs(os.path.dirname(dictation.model_path()))
    part = Path(dictation.model_path() + ".part")
    part.write_bytes(CONTENT[:900_000])
    monkeypatch.setattr(dictation.shutil, "disk_usage", lambda _folder: types.SimpleNamespace(free=dictation.SPARE + len(CONTENT) - 900_000 - 1))
    api.post("/api/dictation/download")
    assert until(lambda: status(api)["error"]) == "There is not enough room on the disk." and not part.exists()      # and the room is given back
    part.write_bytes(CONTENT[:900_000])
    monkeypatch.setattr(dictation.shutil, "disk_usage", lambda _folder: types.SimpleNamespace(free=dictation.SPARE + len(CONTENT) - 900_000))
    api.post("/api/dictation/download")
    assert until(lambda: status(api)["ready"]) and shelf.asked == ["bytes=900000-"]


def test_the_model_can_be_deleted_again(api, client, model, monkeypatch):
    monkeypatch.setattr(dictation, "work", fake_dictation.work)
    assert status(api)["ready"] and said(client, speech())["success"]
    helper = dictation._helper.process
    api.post("/api/dictation/remove")
    assert status(api)["ready"] is False and not os.path.exists(dictation.model_path()) and not helper.is_alive()


# ── Writing down ─────────────────────────────────────────────────────────────


def test_what_is_said_comes_back_as_text_in_the_streamers_language(api, client, model, monkeypatch):
    monkeypatch.setattr(dictation, "work", fake_dictation.work)
    api.post("/api/translate/config", {"my_language": "zh-TW"})
    sound = speech(1.5)
    assert said(client, sound)["text"] == f"{len(sound)} zh-TW zh ggml-small-q5_1.bin"
    first = dictation._helper.process.pid
    assert said(client, sound, "de")["text"].split()[1:3] == ["de", "de"]
    assert dictation._helper.process.pid == first                                             # the model is loaded once
    assert int(said(client, speech(70))["text"].split()[0]) == dictation.SECONDS_MOST * dictation.RATE * 2


def test_silence_and_a_slip_of_the_finger_are_not_written_down(client, model, monkeypatch):
    monkeypatch.setattr(dictation, "work", fake_dictation.cannot_start)                       # it is not even asked
    assert said(client, b"\0\0" * dictation.RATE)["error"] == "Nothing was heard. Is the right microphone switched on?"
    assert said(client, speech(2, loud=0.003))["error"] == "Nothing was heard. Is the right microphone switched on?"
    assert said(client, speech(0.1))["error"] == "That was too short."
    assert said(client, b"\0\0" * dictation.RATE * 3 + speech(0.3))["error"] != "Nothing was heard. Is the right microphone switched on?"      # one word at the end


@pytest.mark.parametrize("broken", [fake_dictation.dies, fake_dictation.cannot_start])
def test_a_helper_that_breaks_takes_nothing_with_it_and_is_started_again(client, model, monkeypatch, broken):
    monkeypatch.setattr(dictation, "work", broken)
    assert said(client, speech())["error"] == "Speech recognition does not run on this computer. Details are in the app log."
    monkeypatch.setattr(dictation, "work", fake_dictation.work)
    assert said(client, speech())["success"]


def test_a_helper_that_was_refused_once_is_tried_again(api, client, model, monkeypatch):
    """Too little memory beside a game and OBS, or too many open files."""
    monkeypatch.setattr(dictation, "work", fake_dictation.work)
    real = dictation.multiprocessing.get_context

    def refused(kind):
        context = real(kind)

        class Process(context.Process):
            def start(self):
                raise OSError(24, "Too many open files")
        return types.SimpleNamespace(Pipe=context.Pipe, Process=Process)
    monkeypatch.setattr(dictation.multiprocessing, "get_context", refused)
    api.post("/api/dictation/wake")
    assert said(client, speech())["error"] == "This computer is too busy to write it down."
    monkeypatch.setattr(dictation.multiprocessing, "get_context", real)
    assert said(client, speech())["success"]
    api.post("/api/dictation/remove")
    assert status(api)["ready"] is False


def test_a_sentence_that_waited_while_the_model_was_deleted_is_told_so(client, model):
    os.unlink(dictation.model_path())
    with pytest.raises(dictation.DictationError, match="The speech model is not here yet."):
        dictation._helper.write_down(speech(), "de")
    assert dictation._helper.process is None


def test_the_helper_ends_with_the_app_even_in_the_middle_of_a_sentence(tmp_path):
    sign, script = tmp_path / "sign", tmp_path / "start.py"
    script.write_text(f"""
import multiprocessing, os, sys, time
sys.path[:0] = [{str(ROOT)!r}, {str(ROOT / "tests")!r}]
import fake_dictation
if __name__ == "__main__":
    context = multiprocessing.get_context("spawn")
    ours, theirs = context.Pipe()
    context.Process(target=fake_dictation.writes, args=(theirs, {str(sign)!r}, 2), daemon=True).start()
    ours.recv()
    time.sleep(0.5)
    os._exit(0)                     # as when TikNova is ended or replaced by a new version
""", encoding="utf-8")
    subprocess.run([sys.executable, str(script)], timeout=60, check=True)
    assert until(lambda: sign.exists() and time.time() - sign.stat().st_mtime > 2, 20)


@pytest.mark.parametrize("answer, said_words", [
    (" Thank you for the roses.", "Thank you for the roses."), ("[Musik]", ""), (" (wind blowing)  [BLANK_AUDIO]", ""), ("* Applaus *", ""), ("...", ""), ("\u266a la la \u266a", ""),
    ("（音楽）", ""), ("[Musik] Vielen Dank! [Mus", "Vielen Dank!"), ("Sous-titres réalisés par la communauté d'Amara.org", ""), ("5 * 3 is 15", "5 * 3 is 15"), ("谢谢你的玫瑰", "谢谢你的玫瑰"),
])
def test_music_and_a_fan_are_not_words(answer, said_words):
    assert dictation_worker.words(answer) == said_words


def test_what_the_model_is_asked(monkeypatch):
    """Its captions for noise are allowed, and a long recording is cut where a sentence ends."""
    asked, sent, questions = [], [], [(speech(5), "de", "de"), (speech(45), "zh-TW", "zh"), (speech(5), "tlh", "tlh")]

    class Model:
        def __init__(self, path, **settings):
            assert "suppress_nst" not in settings and "no_timestamps" not in settings

        def available_languages(self):
            return ["de", "zh"]

        def transcribe(self, samples, **settings):
            asked.append((len(samples) // dictation.RATE, settings))
            return [types.SimpleNamespace(text=" Hallo"), types.SimpleNamespace(text=" [Musik]")]

    class Pipe:
        send = staticmethod(sent.append)

        def recv(self):
            if not questions:
                raise EOFError
            return questions.pop(0)
    monkeypatch.setitem(sys.modules, "pywhispercpp.model", types.SimpleNamespace(Model=Model))
    dictation_worker.work(Pipe(), "model.bin", 2)
    assert sent == [{"ready": True}] + [{"text": "Hallo"}] * 3
    assert [(seconds, settings["language"], settings["no_timestamps"], settings["audio_ctx"]) for seconds, settings in asked] == [(5, "de", True, 512), (45, "zh", False, 1500), (5, "auto", True, 512)]
    assert "繁體" in asked[1][1]["initial_prompt"] and asked[0][1]["initial_prompt"] == ""


def test_a_model_that_was_damaged_later_is_downloaded_again(api, client, model, monkeypatch):
    with open(dictation.model_path(), "r+b") as handle:
        handle.write(b"broken")
    monkeypatch.setattr(dictation, "work", fake_dictation.dies)
    assert said(client, speech())["error"] == "The download was damaged. Please try it again." and status(api)["ready"] is False


def test_a_helper_that_hangs_is_ended(client, model, monkeypatch):
    monkeypatch.setattr(dictation, "work", fake_dictation.hangs)
    monkeypatch.setattr(dictation, "ANSWER_SECONDS", 0.5)
    began = time.monotonic()
    for seconds in (1, 50):                               # a long recording does not fit into the pipe: handing it over would wait as well
        assert said(client, speech(seconds))["error"] == "This computer is too busy to write it down."
        assert dictation._helper.process is None
    assert time.monotonic() - began < 30


def test_the_helper_gives_its_memory_back_when_nobody_speaks(api, client, model, monkeypatch):
    monkeypatch.setattr(dictation, "work", fake_dictation.work)
    monkeypatch.setattr(dictation, "IDLE_SECONDS", 0.6)
    api.post("/api/dictation/wake")
    assert until(lambda: dictation._helper.process is not None)
    helper = dictation._helper.process
    assert until(lambda: dictation._helper.process is None) and not helper.is_alive()
    assert said(client, speech())["success"]                                                  # and is there again when it is needed


def test_the_helper_loads_nothing_of_the_app():
    """It gets the model and nothing else: a second copy of the app would open its database and take its memory."""
    source = Path(dictation_worker.__file__).read_text(encoding="utf-8")
    assert not re.search(r"^\s*(?:from|import) (?:\.|tiknova)", source, re.M)


# ── The pages ────────────────────────────────────────────────────────────────


def test_the_button_stands_beside_every_field_the_streamer_speaks_into(client):
    page = client.get("/").get_data(as_text=True)
    fields = re.findall(r'data-mic="([^"]+)"', page)
    assert fields.count("[data-bar='text']") == page.count("data-answer-bar data-submit") and {"#reply-text", "#trans-text", "#tts-test-text"} <= set(fields)
    for field in fields:
        assert field.startswith("[") or f'id="{field[1:]}"' in page, field
    assert "dictation.js" in page
    assert page.index('id="mic-modal"') > page.index('id="reply-modal"')      # the download can be asked for from the answer window, and must lie on top of it


def test_a_mac_is_told_why_the_microphone_is_needed():
    assert "NSMicrophoneUsageDescription" in (ROOT / "scripts" / "mac_permissions.sh").read_text(encoding="utf-8")
