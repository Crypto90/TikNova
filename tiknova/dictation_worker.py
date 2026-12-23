"""The helper process that writes down what was said (see dictation.py). It holds the speech model in memory and nothing else of
TikNova, so it must not import any other module of the app."""
import sys

RATE = 16000
CONTEXT = 1500                      # what the model listens to at once: 30 seconds in steps of 20 ms
LEAST_CONTEXT = 512                 # with less than this it begins to make things up; more takes longer and is no better
BEAM = 5                            # how many readings of a sentence it follows at once: a fifth fewer wrong words for a little more time
# A few words in the right script. Without them Chinese comes out in either one, whichever the model feels like.
HINTS = {"zh-TW": "以下是繁體中文的句子。", "zh-CN": "以下是简体中文的句子。"}


def _load(path: str, threads: int):
    from pywhispercpp.model import Model
    return Model(path, params_sampling_strategy=1, beam_search={"beam_size": BEAM, "patience": -1.0},
                 redirect_whispercpp_logs_to=None if sys.stderr else False, n_threads=threads, print_progress=False, print_realtime=False,
                 print_timestamps=False, no_context=True, no_timestamps=True, suppress_nst=True)


def work(pipe, path: str, threads: int) -> None:
    """Answer one question after another until the pipe is closed. A question is (sound as 16 bit numbers, language, its code
    for the model); the answer is {"text": …} or {"error": …}."""
    try:
        import numpy
        model = _load(path, threads)
        known = set(model.available_languages())
        pipe.send({"ready": True})
        while True:
            sound, language, code = pipe.recv()
            samples = numpy.frombuffer(sound, dtype="<i2").astype("float32") / 32768.0
            steps = int(len(samples) / RATE * 50) + 128
            try:
                parts = model.transcribe(samples, language=code if code in known else "auto", initial_prompt=HINTS.get(language, ""),
                                         audio_ctx=CONTEXT if steps >= CONTEXT else max(LEAST_CONTEXT, steps))
                pipe.send({"text": " ".join(" ".join(part.text for part in parts).split())})
            except Exception as error:  # noqa: BLE001 - this one could not be written down, the next one may
                pipe.send({"error": repr(error)})
    except (EOFError, OSError):
        return                                      # TikNova has ended, or does not need the helper any more
    except Exception as error:  # noqa: BLE001 - it could not even start: the answer to every question
        try:
            pipe.send({"error": repr(error), "broken": True})
        except OSError:
            pass
