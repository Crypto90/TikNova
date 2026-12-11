"""A plain event feed for other programs (bots, lighting, own tools).

Everything that happens on the stream is offered as Server-Sent Events at
``/events``: one line of JSON per event, readable with a few lines of code in
any language. See docs/event-api.md.
"""
import json
import queue
import threading
import time

from flask import Response

from .core import app

_listeners: "set[queue.Queue]" = set()
_lock = threading.Lock()
MAX_LISTENERS = 20


def publish(kind: str, data: dict) -> None:
    """Offer one event to every connected program. Never blocks the pipeline."""
    if not _listeners:
        return
    line = json.dumps({"event": kind, "data": data, "time": time.time()}, default=str)
    with _lock:
        for listener in list(_listeners):
            try:
                listener.put_nowait(line)
            except queue.Full:  # a program that does not read is dropped
                _listeners.discard(listener)


@app.route("/events")
def event_stream():
    if len(_listeners) >= MAX_LISTENERS:
        return Response("Too many listeners.\n", status=429, mimetype="text/plain")
    mine: "queue.Queue[str]" = queue.Queue(maxsize=500)
    with _lock:
        _listeners.add(mine)

    def stream():
        try:
            yield ": TikNova event feed\n\n"
            while mine in _listeners:
                try:
                    yield "data: " + mine.get(timeout=15) + "\n\n"
                except queue.Empty:
                    yield ": keep-alive\n\n"
        finally:
            with _lock:
                _listeners.discard(mine)

    return Response(stream(), mimetype="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
