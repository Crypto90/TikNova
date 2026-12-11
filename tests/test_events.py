"""The event pipeline: what one TikTok event sets in motion."""
from types import SimpleNamespace

from tiknova import tiktok
from tiknova.core import ChatMessage, Viewer, app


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


def test_a_gift_streak_is_counted_once():
    """TikTok sends one message per step of a streak. Only the last counts."""
    gift = SimpleNamespace(name="Rose", diamond_count=1, image=SimpleNamespace(url_list=["https://example.test/rose.png"]))
    running = SimpleNamespace(streaking=True, gift=gift, repeat_count=4)
    finished = SimpleNamespace(streaking=False, gift=gift, repeat_count=10)
    assert tiktok.gift_event_data(running) is None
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
