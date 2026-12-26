"""The event pipeline: what one TikTok event sets in motion."""
from types import SimpleNamespace

from tiknova import emojis, tiktok, tts
from tiknova.core import ChatMessage, Viewer, app, db


def test_gift_reaches_stats_coins_goal_and_overlays(api, sockets):
    overlay = sockets("giftfeed")
    api.post("/api/goals", {"name": "Coins", "goal_type": "gift", "target_value": 100})
    api.sim(type="gift", gift="Rose", diamonds=1, count=5, username="anna")
    stats = api.get("/api/stats")
    assert stats["stats"]["diamonds"] == 5 and stats["stats"]["gifts"] == 5
    assert stats["lastx"]["gifter"]["username"] == "anna"
    assert api.get("/api/goals")["goals"][0]["current_value"] == 5
    assert api.get("/api/economy/users")["users"][0]["coins"] == 5
    names = [name for name, _ in overlay.events()]
    for expected in ("live_event", "gift_drop", "gift_stats", "goals_updated", "last_x_update"):
        assert expected in names


def test_what_a_gift_message_is_worth():
    """The steps of a combo are counted in tests/test_round2_tiktok.py."""
    gift = SimpleNamespace(name="Rose", diamond_count=1, image=SimpleNamespace(url_list=["https://example.test/rose.png"]))
    finished = SimpleNamespace(gift=gift, repeat_count=10)
    assert tiktok.gift_event_data(finished) == {"gift": "Rose", "diamonds": 1, "count": 10, "gift_image": "https://example.test/rose.png"}


def test_likes_count_every_like_not_every_event(api):
    api.post("/api/goals", {"name": "Likes", "goal_type": "like", "target_value": 1000})
    api.sim(type="like", count=30, username="bob")
    api.sim(type="like", count=12, username="bob")
    assert api.get("/api/goals")["goals"][0]["current_value"] == 42
    assert api.get("/api/stats")["stats"]["likes"] == 42
    assert api.get("/api/leaderboard?kind=likers")["rows"][0] == {"username": "bob", "nickname": "Bob", "avatar_url": "", "value": 42}


def test_chat_is_stored_as_text_and_marked_as_command(api):
    api.sim(type="chat", message="<img src=x onerror=alert(1)>", username="eve")
    api.sim(type="chat", message="!coins", username="eve")
    messages = api.get("/api/chat")["messages"]
    assert any(m["message"] == "<img src=x onerror=alert(1)>" for m in messages)  # stored as written, escaped when shown
    assert [m["is_command"] for m in messages if m["username"] == "eve"] == [True, False]
    with app.app_context():
        assert ChatMessage.query.filter_by(username="eve").count() == 2
        assert Viewer.query.filter_by(username="eve").first().total_messages == 2


def test_emojis_of_tiktok_are_shown_as_emojis(api, sockets):
    """TikTok sends its own ones as words in brackets, and only its app draws them. Every one it has is known, and nothing else in brackets is touched."""
    every = """smile happy angry cry embarrassed surprised wronged shout flushed yummy complacent drool scream weep speechless funnyface laughwithtears wicked
               facewithrollingeyes sulk thinking lovely greedy wow joyful hehe slap tears stun cute blink disdain astonish rage cool excited proud smileface evil
               angel laugh pride nap loveface awkward shock laughcry""".split()
    assert len(every) == 47 and all(len(emojis.shown(f"[{name}]")) == 1 for name in every)
    live = sockets("dashboard")
    api.sim(type="chat", username="mia", message="[wow][wow] so nice [Laugh] [wowsers] [1] :[")
    wow, laugh = chr(0x1F62E), chr(0x1F923)
    said = f"{wow}{wow} so nice {laugh} [wowsers] [1] :["
    assert [data["message"] for name, data in live.events() if name == "chat_message"] == [said]
    with app.app_context():
        assert ChatMessage.query.one().message == said
        db.session.add(ChatMessage(username="tom", nickname="Tom", message="[wow]", translated="[laugh] ja"))      # kept by an older version
        db.session.commit()
    older = api.get("/api/chat")["messages"][0]
    assert (older["message"], older["translated"]) == (wow, f"{laugh} ja")
    assert tts.clean_text(f"{wow}{wow} {wow} so nice {laugh}{wow}") == f"{wow} so nice {laugh}{wow}"      # the voice says it once


def test_viewer_count_and_peak(api, sockets):
    overlay = sockets("viewers")
    api.sim(type="viewer_count", count=120)
    api.sim(type="viewer_count", count=80)
    stats = api.get("/api/stats")["stats"]
    assert (stats["viewers"], stats["peak_viewers"]) == (80, 120)
    assert ("viewer_update", {"viewer_count": 80}) in overlay.events()


def test_top_gift_and_streak(api):
    api.sim(type="gift", gift="Rose", diamonds=1, count=60, username="anna")
    api.sim(type="gift", gift="Lion", diamonds=29999, count=1, username="cara")
    gifts = api.get("/api/stats")["gifts"]
    assert gifts["top_gift"]["username"] == "cara" and gifts["top_gift"]["coins"] == 29999
    assert gifts["top_streak"]["username"] == "anna" and gifts["top_streak"]["count"] == 60
    assert {g["gift"]: g["count"] for g in gifts["gifts"]} == {"Rose": 60, "Lion": 1}


def test_only_this_computer_may_talk_to_the_server(client):
    assert client.get("/api/status").status_code == 200
    assert client.get("/api/status", headers={"Host": "evil.example"}).status_code == 403
    assert client.post("/api/simulate", json={"type": "follow"}, headers={"Origin": "https://evil.example"}).status_code == 403
    assert client.post("/api/simulate", json={"type": "follow"}, headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert client.post("/api/simulate", json={"type": "follow"}, headers={"Origin": "http://127.0.0.1:5000"}).status_code == 200


def test_sound_goes_to_the_alerts_overlay_when_it_is_open(api, sockets, run_now, tmp_path):
    from tiknova import paths
    with open(paths.SOUNDS_DIR + "/ding.mp3", "wb") as handle:
        handle.write(b"ID3")
    dashboard = sockets("dashboard")
    api.post("/api/sounds/play", {"filename": "ding.mp3"})
    assert "play_sound" in [name for name, _ in dashboard.events()]   # nothing in OBS yet: play in the app
    alerts = sockets("alerts")
    dashboard.events()
    api.post("/api/sounds/play", {"filename": "ding.mp3"})
    assert "play_sound" in [name for name, _ in alerts.events()]
    assert "play_sound" not in [name for name, _ in dashboard.events()]  # never twice


def test_who_is_here_now(api, monkeypatch):
    """Whoever gave a sign of life in the last five minutes, and whom TikTok itself names with the number of viewers."""
    from tiknova import engine, state
    moment = SimpleNamespace(now=1_800_000_000.0)
    monkeypatch.setattr(state.time, "time", lambda: moment.now)

    def person(name, nickname):
        return SimpleNamespace(rank=1, score=5, user=SimpleNamespace(unique_id=name, nickname=nickname, follow_info=None, is_subscribe=False, avatar_thumb=SimpleNamespace(url_list=[])))

    def count(total, *people):
        message = SimpleNamespace(total=total, ranks=list(people), seats=list(people[:1]))
        with app.app_context():
            engine._handle(engine.make_event("viewer_count", count=total, listed=tiktok.listed_viewers(message)))
    api.sim(type="join", username="early", nickname="Early")
    moment.now += 280
    api.sim(type="chat", username="mia", nickname="Mia", message="hi")
    count(12, person("quiet", "Quiet One"), person("mia", "Mia"), person("", "nobody"))
    here = api.get("/api/stats/top?by=here")
    assert (here["total"], here["known"]) == (12, 3)
    assert [(who["nickname"], who["sign"], who["ago"]) for who in here["viewers"]] == [("Mia", "chat", 0), ("Early", "join", 280), ("Quiet One", "", None)]
    faces = api.get("/api/stats")["stats"]["here"]
    assert faces["count"] == 3 and faces["faces"][0]["nickname"] == "Mia"
    moment.now += 60
    assert [who["nickname"] for who in api.get("/api/stats/top?by=here")["viewers"]] == ["Mia", "Quiet One"]      # five silent minutes …
    assert [(who["nickname"], who["ago"]) for who in api.get("/api/stats/top?by=here")["recent"]] == [("Early", 340)]             # … and the viewer is among those who were here recently
    moment.now += 60
    count(11)
    assert [who["nickname"] for who in api.get("/api/stats/top?by=here")["viewers"]] == ["Mia"]                    # not in TikTok's list any more
    assert [(who["nickname"], who["ago"]) for who in api.get("/api/stats/top?by=here")["recent"]] == [("Quiet One", 120), ("Early", 400)]
    api.sim(type="like", username="early", nickname="Early")
    here = api.get("/api/stats/top?by=here")
    assert [who["nickname"] for who in here["viewers"]] == ["Early", "Mia"] and [who["nickname"] for who in here["recent"]] == ["Quiet One"]      # any sign brings somebody back
    moment.now += 1900
    here = api.get("/api/stats/top?by=here")
    assert here["viewers"] == [] and here["recent"] == []
    from tiknova.state import session
    assert "quiet" not in session.active_users(9999) and "quiet" not in session.profiles      # being listed earns nothing, and their first message is still a first


def test_the_real_message_of_tiktok_has_the_names():
    """The fields are those of the library, not of our stand-ins."""
    import pytest
    events = pytest.importorskip("TikTokLive.events")
    assert {"ranks", "seats", "total"} <= {field for field in events.RoomUserSeqEvent.__dataclass_fields__}
