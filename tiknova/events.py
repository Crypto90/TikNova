"""What happens on a stream, in the one shape that everything here understands, wherever it comes from."""
from .core import as_int


def make_event(event_type: str, username: str = "", nickname: str = "", avatar_url: str = "",
               roles: dict | None = None, **data) -> dict:
    """Build an event in the one shape the whole app understands."""
    username = (username or "").strip().lstrip("@")[:60]
    event = {
        "type": event_type,
        "username": username,
        "nickname": (nickname or username)[:80],
        "avatar_remote": avatar_url or "",
        "roles": {**{key: bool((roles or {}).get(key)) for key in ("follower", "subscriber", "moderator")},
                  "fan_level": as_int((roles or {}).get("fan_level"), 0, 0, 1000)},      # in the streamer's Fan Club, 0 = not a member
    }
    event.update(data)
    return event
