"""Stand-ins for the helper process that writes down speech (tiknova/dictation_worker.py). They run in a process of their own, like the
real one, so they live in a file that loads nothing else."""
import os
import time


def work(pipe, path, threads):
    """Says what it was asked, instead of listening."""
    pipe.send({"ready": True})
    while True:
        try:
            sound, language, code = pipe.recv()
        except EOFError:
            return
        pipe.send({"text": f"{len(sound)} {language} {code} {os.path.basename(path)}"})


def dies(pipe, path, threads):
    """A processor that cannot do what the model wants ends the process without a word."""
    pipe.send({"ready": True})
    pipe.recv()
    os._exit(132)


def cannot_start(pipe, path, threads):
    pipe.send({"error": "no such library", "broken": True})


def hangs(pipe, path, threads):
    pipe.send({"ready": True})
    time.sleep(600)
