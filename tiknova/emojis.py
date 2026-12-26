"""TikTok's own emojis. The app of TikTok sends them as words in square brackets, "[wow][wow]", and only draws the faces itself: they are in
no font, and the drawings belong to TikTok. So a message gets the emoji of the same meaning that every system can show, before anything
else sees it: the Live page, the overlays, the companion, the translator and the voice that reads the chat.

The faces are given by their numbers: there is no emoji in our own code, only in what viewers write.
"""
import re

_FACES = {
    # the round ones
    "smile": 0x1F642, "happy": 0x1F606, "angry": 0x1F620, "cry": 0x1F62D, "embarrassed": 0x1F613, "surprised": 0x1F632, "wronged": 0x1F97A, "shout": 0x1F624,
    "flushed": 0x1F633, "yummy": 0x1F60B, "complacent": 0x1F60E, "drool": 0x1F924, "scream": 0x1F631, "weep": 0x1F622, "speechless": 0x1F611, "funnyface": 0x1F61C,
    "laughwithtears": 0x1F602, "wicked": 0x1F608, "facewithrollingeyes": 0x1F644, "sulk": 0x1F621, "thinking": 0x1F914, "lovely": 0x1F61A, "greedy": 0x1F911,
    # the ones that look like a tooth
    "wow": 0x1F62E, "joyful": 0x1F604, "hehe": 0x1F60F, "slap": 0x1F635, "tears": 0x1F62D, "stun": 0x1F628, "cute": 0x1F97A, "blink": 0x1F609, "disdain": 0x1F612,
    "astonish": 0x1F627, "rage": 0x1F621, "cool": 0x1F60E, "excited": 0x1F606, "proud": 0x1F60C, "smileface": 0x1F60A, "evil": 0x1F47F, "angel": 0x1F607,
    "laugh": 0x1F923, "pride": 0x1F619, "nap": 0x1F62A, "loveface": 0x1F60D, "awkward": 0x1F605, "shock": 0x1F631,
    # in no list yet, seen in a LIVE on 26 Dec 2026
    "laughcry": 0x1F602,
}
_CODE = re.compile(r"\[(" + "|".join(_FACES) + r")\]", re.I)
_AGAIN = re.compile("([\u2600-\u27bf\U0001f000-\U0001faff]\ufe0f?)(?:\\s*\\1)+")


def shown(text: str | None) -> str:
    """A message as TikTok's own app would show it. Any other word in brackets stays as it was typed."""
    return _CODE.sub(lambda found: chr(_FACES[found[1].lower()]), text or "")


def said_once(text: str) -> str:
    """For the voice: ten times the same face are one."""
    return _AGAIN.sub(r"\1", text)
