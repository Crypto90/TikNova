"""Settings for overlays that show the streamer's own content: the social media
rotator and the list of things viewers can do."""
import re

from flask import request

from . import actions, songs, tts
from .core import ActionRule, ChatCommand, app, as_int, body, cfg_get, cfg_set, emit, ok

PLATFORMS = ("tiktok", "instagram", "youtube", "twitch", "discord", "x", "facebook", "snapchat", "kick", "telegram", "whatsapp", "website")
SOCIAL_DEFAULTS = {"items": [], "seconds": 6}
_HANDLE = re.compile(r"[\x00-\x1f<>]")


def socials() -> dict:
    return cfg_get("socials", SOCIAL_DEFAULTS)


_ABOUT = {"coins": "See how many coins you have", "song": "See which song is playing", "commands": "See all commands"}      # the commands every installation starts with


def _about(command: ChatCommand) -> str:
    """What a command is good for. Its answer has gaps the chatbot fills ({user}, {coins}); viewers must never read those."""
    text = command.response_template or ""
    return _ABOUT.get(command.command, "") if "{" in text else text[:60]


def interactions() -> list[dict]:
    """What viewers can do on this stream, in their words: built from the
    enabled rules, the chat commands and the features that are switched on."""
    items = []
    for row in ActionRule.query.filter_by(enabled=True).order_by(ActionRule.id.asc()).all():
        rule = actions.serialize(row)
        trigger, kind = rule["trigger"], rule["trigger_type"]
        if kind == "gift":
            what = f"Send {trigger['gift_name']}" if trigger["gift_name"] else (f"Send a gift worth {trigger['min_coins']}+ coins" if trigger["min_coins"] else "Send a gift")
            items.append({"art": "giftbox", "title": what, "detail": rule["name"], "gift": trigger["gift_name"]})
        elif kind == "chat":
            items.append({"art": "chat", "title": "Type " + trigger["keyword"], "detail": rule["name"]})
        elif kind == "like":
            items.append({"art": "thumb", "title": f"Tap {trigger['min_likes']} times" if trigger["min_likes"] > 1 else "Tap the screen", "detail": rule["name"]})
        elif kind in ("follow", "share", "subscribe"):
            items.append({"art": {"follow": "heart", "share": "share", "subscribe": "star"}[kind],
                          "title": {"follow": "Follow", "share": "Share the stream", "subscribe": "Subscribe"}[kind], "detail": rule["name"]})
    for command in ChatCommand.query.filter_by(enabled=True).order_by(ChatCommand.command.asc()).all():
        items.append({"art": "bot", "title": "Type !" + command.command, "detail": _about(command)})
    song_config = songs.config()
    if song_config["enabled"]:
        items.append({"art": "note", "title": f"Type {song_config['command']} and a song", "detail": "Request music for the stream"})
    speech = cfg_get("tts", tts.DEFAULTS)
    if speech["enabled"] and speech["prefix"]:
        items.append({"art": "mic", "title": f"Type {speech['prefix']} and your text", "detail": "Have your message read aloud"})
    return items


@app.route("/api/widgets/socials", methods=["GET", "POST"])
def api_socials():
    if request.method == "POST":
        data = body()
        current = socials()
        if isinstance(data.get("items"), list):
            cleaned = []
            for item in data["items"][:20]:
                platform = str((item or {}).get("platform") or "") if isinstance(item, dict) else ""
                handle = _HANDLE.sub("", str(item.get("handle") or "")).strip()[:60] if isinstance(item, dict) else ""
                if platform in PLATFORMS and handle:
                    cleaned.append({"platform": platform, "handle": handle})
            current["items"] = cleaned
        if "seconds" in data:
            current["seconds"] = as_int(data["seconds"], 6, 2, 120)
        cfg_set("socials", current)
        emit("socials_updated", current)
    return ok(socials=socials(), platforms=PLATFORMS)


@app.route("/api/interactions")
def api_interactions():
    return ok(interactions=interactions())
