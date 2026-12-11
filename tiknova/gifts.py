"""The gift catalogue: every TikTok gift the app has seen, with its picture and price.

TikTok does not hand out a fixed list, so the catalogue fills up by itself
from every gift that arrives on a stream. It feeds the gift browser and the
gift name pickers.
"""
import threading

from .core import app, cfg_get, cfg_set, ok

_lock = threading.Lock()


def remember(name: str, image_url: str = "", coins: int = 0) -> None:
    """Add or refresh one gift. Needs an app context."""
    name = (name or "").strip()
    if not name:
        return
    with _lock:
        catalog = cfg_get("gift_catalog")
        known = catalog.get(name.lower()) or {}
        entry = {"name": name, "image_url": image_url or known.get("image_url", ""), "coins": coins or known.get("coins", 0)}
        if known != entry:
            catalog[name.lower()] = entry
            cfg_set("gift_catalog", catalog)


def all_gifts() -> list[dict]:
    return sorted(cfg_get("gift_catalog").values(), key=lambda g: (g["coins"], g["name"].lower()))


@app.route("/api/gifts")
def api_gifts():
    return ok(gifts=all_gifts())
