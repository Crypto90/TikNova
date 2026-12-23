"""The folder a packed TikNova lies in on Linux: what belongs to the program, and what the streamer put next to it.

Imports nothing of the app, because the launcher needs it before the data folder is known: that folder may be one of the
things that have to be moved first.
"""
import os

PROGRAM = ("TikNova", "_internal")                  # all that a download brings


def take_along(old: str, new: str, stay: tuple = PROGRAM) -> list[str]:
    """Move what the streamer keeps in the folder ``old`` (recordings, notes, a data folder of their own) into the folder ``new``
    that takes its place. Two folders of one name are put together. Returns what could not be moved; nothing is ever overwritten."""
    left = []
    try:
        names = sorted(os.listdir(old))
    except OSError:
        return [old]
    for name in names:
        if name in stay:
            continue
        source, target = os.path.join(old, name), os.path.join(new, name)
        if not os.path.lexists(target):
            try:
                os.rename(source, target)
            except OSError:
                left.append(source)
        elif os.path.isdir(source) and os.path.isdir(target) and not os.path.islink(source) and not os.path.islink(target):
            left += take_along(source, target, ())
        else:
            left.append(source)
    return left
