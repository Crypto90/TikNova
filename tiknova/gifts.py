"""The gift catalogue: every TikTok gift the app has seen, with its picture and price.

It fills up by itself from every gift that arrives on a stream, and with
TikTok's own list whenever that can be read. It feeds the gift browser and
the gift name pickers.
"""
import threading
import time

from .core import app, as_int, cfg_get, cfg_set, emit, logger, ok

LIST_SECONDS = 3 * 86400          # how often TikTok's list is asked for

RENAMED = {"hand hearts": "hand heart"}      # TikTok gives a gift another name now and then; what a streamer has set with the old one goes on working

_lock = threading.Lock()


def key(name) -> str:
    """What a gift is compared by: capital letters do not count, and an old name is as good as the new one."""
    name = str(name or "").strip().lower()
    return RENAMED.get(name, name)


def _picture(link: str) -> str:
    """Which picture a link leads to, whichever server it names."""
    return link.split("://", 1)[-1].partition("/")[2]


def remember(name: str, image_url: str = "", coins: int = 0) -> None:
    """Add or refresh one gift. Needs an app context."""
    name = (name or "").strip()
    if not name:
        return
    with _lock:
        catalog = cfg_get("gift_catalog")
        known = catalog.get(name.lower()) or {}
        if _picture(image_url) == _picture(known.get("image_url", "")):
            image_url = known.get("image_url", "")       # from another of TikTok's servers this time: not worth writing the whole list down again
        entry = {"name": name, "image_url": image_url or known.get("image_url", ""), "coins": coins or known.get("coins", 0)}
        if known != entry:
            catalog[name.lower()] = entry
            cfg_set("gift_catalog", catalog)


_asked_at = 0.0


def list_is_due() -> bool:
    """Whether it is time to ask TikTok for its gift list. Says so once a day at most, also when nothing comes back."""
    global _asked_at
    with app.app_context():
        read_at = cfg_get("gift_list", {"at": 0})["at"]
    now = time.time()
    if now - read_at < LIST_SECONDS or now - _asked_at < 86400:
        return False
    _asked_at = now
    return True


def _found(data) -> list[dict]:
    """The gifts in TikTok's answer, wherever they stand in it: whatever has a name and a price in coins, called as in its messages."""
    if isinstance(data, list):
        return [gift for part in data for gift in _found(part)]
    if not isinstance(data, dict):
        return []
    if isinstance(data.get("name"), str) and "diamond_count" in data:
        image = data.get("image") if isinstance(data.get("image"), dict) else {}
        links = image.get("url_list")
        return [{"name": " ".join(data["name"].split())[:60], "coins": as_int(data["diamond_count"], 0, 0),
                 "image_url": str(links[0]) if isinstance(links, list) and links else ""}]
    return [gift for part in data.values() for gift in _found(part)]


def learn(data) -> int:
    """Take TikTok's gift list into the catalogue. What was seen on a stream keeps its picture. Needs an app context."""
    found = [gift for gift in _found(data) if gift["name"]][:5000]
    if not found:
        logger.info("TikTok's gift list had no gifts in it")
        return 0
    with _lock:
        catalog = cfg_get("gift_catalog")
        for gift in found:
            known = catalog.get(gift["name"].lower()) or {}
            catalog[gift["name"].lower()] = {"name": gift["name"], "image_url": known.get("image_url") or gift["image_url"], "coins": gift["coins"] or known.get("coins", 0)}
        cfg_set("gift_catalog", catalog)
        cfg_set("gift_list", {"at": time.time()})
    emit("gift_catalog", {"gifts": len(catalog)}, to="dashboard")
    logger.info("TikTok's gift list was read: %d gifts", len(found))
    return len(found)


def all_gifts() -> list[dict]:
    return sorted(cfg_get("gift_catalog").values(), key=lambda g: (g["coins"], g["name"].lower()))


@app.route("/api/gifts")
def api_gifts():
    return ok(gifts=all_gifts())
