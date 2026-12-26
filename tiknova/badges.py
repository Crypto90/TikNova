"""The badges beside a viewer's name in TikTok's chat: the level as a gifter, the streamer's team, place 1 to 3 of the gifters, moderator, Super Fan.

TikTok sends each of them ready to be drawn, with its sign, its words, its colour and the side of the name it stands on. They are taken as they
come, so a kind that is new on TikTok shows up here by itself. ``ART.badges`` (static/js/art.js) draws them the same way on every page; when a
sign cannot be loaded, our own drawing stands in for it.
"""
import json
import re

from .core import as_int, whole_signs

MOST = 6                                             # beside one name
KINDS = {"ADMIN": "moderator", "SUBSCRIBER": "subscriber", "NEW_SUBSCRIBER": "subscriber", "RANK_LIST": "rank", "USER_GRADE": "level", "FANS": "team"}
FIELDS = {"kind": str, "side": str, "text": str, "place": int, "icon": str, "picture": str, "color": str}
_COLOR = re.compile(r"#(?:([0-9A-Fa-f]{2}))?([0-9A-Fa-f]{6})")
_NUMBER = re.compile(r"No\. ?(\d{1,3})")


def _color(code) -> str:
    """TikTok writes how solid a colour is in front of it, a web page behind it."""
    found = _COLOR.fullmatch(str(code or ""))
    return f"#{found[2]}{found[1] or ''}" if found else ""


def _picture(image) -> str:
    urls = getattr(image, "url_list", None) or []
    return urls[0] if urls and re.fullmatch(r"https://[^\s\"'<>\\]{4,500}", str(urls[0])) else ""


def _one(badge) -> dict | None:
    if not getattr(badge, "display", False):         # the same badge once more, for apps of long ago
        return None
    scene = str(getattr(getattr(badge, "scene_type", None), "name", "") or "").replace("BADGE_SCENE_TYPE_", "")
    made, words = getattr(badge, "combine", None), getattr(badge, "text", None)
    written = getattr(made, "text", None) or words
    text = str(getattr(made, "str", "") or getattr(getattr(badge, "str", None), "str", "") or getattr(written, "default_pattern", "") or "")
    back = getattr(made, "background", None)
    one = {"kind": KINDS.get(scene, "other"), "side": "right" if "RIGHT" in str(getattr(getattr(badge, "position", None), "name", "")) else "left",
           "text": "" if "{" in text else whole_signs(text.strip()[:24]), "icon": _picture(getattr(made, "icon", None)), "color": _color(getattr(back, "background_color_code", "")),
           "picture": "" if made else _picture(getattr(getattr(badge, "image", None), "image", None))}      # a badge that is nothing but a picture
    style = as_int(getattr(made, "public_screen_show_style", 0))      # what of it the chat shows, as bits: 2 the words, 4 the sign, 8 the colour. A moderator is only a sign
    if style and not style & 2:
        one["text"] = ""
    if style and not style & 4:
        one["icon"] = ""
    place = _NUMBER.fullmatch(one["text"])
    if one["kind"] == "rank" and place:
        one["place"] = int(place[1])                 # the page says "No. 1" in its own language
    return {key: value for key, value in one.items() if value != ""} if one["text"] or one["icon"] or one["picture"] else None


def of(user) -> list[dict]:
    """What stands beside this viewer's name, in TikTok's order."""
    found = []
    for badge in getattr(user, "badge_list", None) or []:
        one = _one(badge)
        if one and one not in found:
            found.append(one)
    return found[:MOST]


def made_up(level=0, place=0, team="", fan=False) -> list[dict]:
    """Badges for a test message. They have no sign of TikTok, so our own drawings are seen."""
    level, place = as_int(level, 0, 0, 50), as_int(place, 0, 0, 3)
    return [badge for badge, wanted in (
        ({"kind": "level", "side": "left", "text": str(level), "color": "#2A19EEBF" if level >= 25 else "#475AFFB3" if level >= 15 else "#3F7DF699"}, level),
        ({"kind": "team", "side": "left", "text": whole_signs(str(team)[:24]), "color": "#FF5E3A80"}, team),
        ({"kind": "rank", "side": "right", "text": f"No. {place}", "place": place, "color": "#FE2C5566"}, place),
        ({"kind": "subscriber", "side": "right", "text": "Super Fan", "color": "#F5920099"}, fan)) if wanted]


def kept(badges: list[dict]) -> str | None:
    return json.dumps(badges, ensure_ascii=False, separators=(",", ":")) if badges else None


def again(text: str | None) -> list[dict]:
    """What was kept, field by field: one row of a damaged database never takes the whole chat with it."""
    try:
        found = json.loads(text or "[]")
    except (ValueError, TypeError, RecursionError):
        return []
    return [{key: value for key, value in one.items() if type(value) is FIELDS.get(key)} for one in found[:MOST] if isinstance(one, dict)] if isinstance(found, list) else []
