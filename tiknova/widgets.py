"""Settings for overlays that show the streamer's own content: the social media
rotator and the list of things viewers can do."""
import re

from flask import request

from . import actions, games, giveaway, i18n, songs, tts
from .core import ActionRule, ChatCommand, app, as_int, body, cfg_get, cfg_set, emit, ok
from .i18n import said

PLATFORMS = ("tiktok", "instagram", "youtube", "twitch", "discord", "x", "facebook", "snapchat", "kick", "telegram", "whatsapp", "website")
SOCIAL_DEFAULTS = {"items": [], "seconds": 6}
_HANDLE = re.compile(r"[\x00-\x1f<>]")


def socials() -> dict:
    return cfg_get("socials", SOCIAL_DEFAULTS)


_ABOUT = {"coins": "See how many coins you have", "song": "See which song is playing", "commands": "See all commands"}      # the commands every installation starts with


def _about(command: ChatCommand) -> str:
    """What a command is good for. Its answer has gaps the chatbot fills ({user}, {coins}); viewers must never read those."""
    text = command.response_template or ""
    return said(_ABOUT.get(command.command, "")) if "{" in text else text[:60]


def running() -> list[dict]:
    """What is going on at this moment and waits for viewers. The overlay shows these at once and again and again."""
    items = []
    draw, drop, poll, penalty, match = giveaway.public(), games.public("pointsdrop"), games.public("poll"), games.public("penalty"), games.public("coinmatch")
    if draw["phase"] == "open":
        items.append({"art": "trophy", "title": said("Type {word}", word=draw["word"]), "detail": said("Enter the giveaway: {prize}", prize=draw["prize"]) if draw["prize"] else said("Enter the giveaway")})
    if drop["running"]:
        items.append({"art": "parachute", "title": said("Type {word}", word=drop["command"]), "detail": said("Catch {amount} {currency}", amount=drop["amount"], currency=drop["currency"])})
    if poll["running"]:
        items.append({"art": "chat", "title": said("Type a number, 1 to {most}", most=len(poll["options"])), "detail": said("Vote: {question}", question=poll["question"])})
    if match["running"]:
        items.append({"art": "gem", "title": said("Send gifts to bid"), "detail": match["title"]})
    if penalty["running"]:
        items.append({"art": "soccer", "title": said("Every gift is a penalty kick"), "detail": penalty["title"]})
    return [dict(item, now=True) for item in items]


def interactions() -> list[dict]:
    """What viewers can do on this stream, in their words: built from the
    enabled rules, the chat commands and the features that are switched on."""
    items = running()
    names = {name: said(rule["name"]) for rule in actions.STARTER for name in (rule["name"], i18n.t(rule["name"]))}      # those were not typed by the streamer
    for row in ActionRule.query.filter_by(enabled=True).order_by(ActionRule.id.asc()).all():
        rule = actions.serialize(row)
        trigger, kind = rule["trigger"], rule["trigger_type"]
        rule["name"] = names.get(rule["name"], rule["name"])
        if kind == "gift":
            what = (said("Send {gift}", gift=trigger["gift_name"]) if trigger["gift_name"] else said("Send a gift worth {coins} coins or more", coins=trigger["min_coins"]) if trigger["min_coins"]
                    else said("Send a gift"))
            items.append({"art": "giftbox", "title": what, "detail": rule["name"], "gift": trigger["gift_name"]})
        elif kind == "chat":
            items.append({"art": "chat", "title": said("Type {word}", word=trigger["keyword"]), "detail": rule["name"]})
        elif kind == "like":
            items.append({"art": "thumb", "title": said("Tap {count} times", count=trigger["min_likes"]) if trigger["min_likes"] > 1 else said("Tap the screen"), "detail": rule["name"]})
        elif kind in ("follow", "share", "subscribe"):
            items.append({"art": {"follow": "heart", "share": "share", "subscribe": "star"}[kind],
                          "title": {"follow": said("Follow the channel"), "share": said("Share the stream"), "subscribe": said("Become a subscriber")}[kind], "detail": rule["name"]})
    for command in ChatCommand.query.filter_by(enabled=True).order_by(ChatCommand.command.asc()).all():
        items.append({"art": "bot", "title": said("Type {word}", word="!" + command.command), "detail": _about(command)})
    song_config = songs.config()
    if song_config["enabled"]:
        items.append({"art": "note", "title": said("Type {word} and a song", word=song_config["command"]), "detail": said("Request music for the stream")})
    speech = cfg_get("tts", tts.DEFAULTS)
    if speech["enabled"] and speech["prefix"]:
        items.append({"art": "mic", "title": said("Type {word} and your text", word=speech["prefix"]), "detail": said("Have your message read aloud")})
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


# Whatever changes one of these changes what viewers can do.
_SOURCES = re.compile(r"/api/(actions(/\d+)?|commands(/\d+)?|songs/config|tts/config|profiles/load|backup/import)$")


@app.after_request
def _tell_the_viewers(response):
    if request.method != "GET" and response.status_code < 400 and _SOURCES.match(request.path):
        emit("interactions_updated")
    return response


@app.route("/api/interactions")
def api_interactions():
    return ok(interactions=interactions())
