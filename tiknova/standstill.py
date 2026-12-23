"""Clocks that stand still while nobody can answer.

The countdown of a giveaway, the time a winner has to write something, the end of an auction or a poll: each is stored as
the moment it is over, so every page shows the same and a restart loses nothing. But while TikNova is closed, while the
computer sleeps and while the connection to TikTok is gone, no viewer can do anything. So that moment has to move on by as
long as that lasted, or a winner is crossed out for not answering a question nobody could hear.

A running game keeps two fields for this. ``live``: it has run on a real stream, so a lost connection matters (what the
streamer tries out with made-up viewers just runs). ``still``: the moment its clocks stopped, 0 while they run.
"""
import threading
import time

from .core import cfg_get, cfg_set

SILENT = 5.0            # no look at the clock for longer than this: TikNova was closed, or the computer slept
BEAT = 5.0              # how often the moment of the last look is written down

_live = threading.Event()
_lock = threading.Lock()
_last: dict = {"look": None, "written": 0.0}       # look: the last one before TikNova was closed, read once


def set_live(value: bool) -> None:
    if value:
        _live.set()
    else:
        _live.clear()


def forget() -> None:
    """Drop what is kept in memory (tests)."""
    with _lock:
        _live.clear()
        _last.update(look=None, written=0.0)


def _look_before(at: float) -> float:
    with _lock:
        if _last["look"] is None:
            _last["look"] = float(cfg_get("last_look", {"at": 0.0})["at"])
        return _last["look"] or at


def write_down(at: float | None = None) -> None:
    """TikNova is still here. Written every few seconds while a clock runs. Needs an app context."""
    at = at or time.time()
    with _lock:
        if _last["look"] is None:
            return                                 # nobody has read the old one yet
        _last["written"] = at
    cfg_set("last_look", {"at": at})


def now_of(game: dict, at: float) -> float:
    """The time a game goes by: the moment its clocks stopped, or the real time while they run."""
    return game.get("still") or at


def fresh() -> dict:
    """The two fields of a game that starts now."""
    return {"live": _live.is_set(), "still": 0.0}


class Watch:
    """One feature's look at the clock, a few times a second."""

    def __init__(self):
        self.forget()

    def forget(self) -> None:
        self._at, self.gap = None, 0.0

    def look(self, at: float, running: bool = True) -> None:
        """``running``: one of the feature's clocks runs, so the next start has to know when this one ended. Needs an app context."""
        before = _look_before(at) if self._at is None else self._at
        self._at, self.gap = at, at - before
        if running and abs(at - _last["written"]) >= BEAT:
            write_down(at)

    def move(self, game: dict) -> float | None:
        """Stop the clocks of a game or let them run again. Returns the seconds by which its stored moments have to move on;
        None if nothing has changed, otherwise the game is to be stored and the pages told."""
        connected, known, still = _live.is_set(), bool(game.get("live")), game.get("still") or 0.0
        if connected and not known:
            game["live"] = True
        if known and not connected:
            if still:
                return None
            game["still"] = self._at - self.gap        # the connection went after the last look, or while TikNova was closed
            return 0.0
        if still:
            game["still"] = 0.0
            return self._at - still
        if abs(self.gap) > SILENT:
            return self.gap
        return None if known or not connected else 0.0
