"""Who plays the requested songs, the controls of the music panel, and the rest of the Live page."""
import json
import types

import pytest

from tiknova import music
from tiknova.core import app, cfg_set


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(music, "clock", lambda: clock.now)
    return clock


def ask(client, page, song=None, position=0, here=False, blocked=False, seek=None):
    query = f"titles=1&page={page}" + (f"&seek={seek}" if seek is not None else "") + ("&here=1" if here else "") + (f"&song={song}&position={position}&duration=200" if song else "") + ("&blocked=1" if blocked else "")
    return client.get("/api/widget_sync?" + query).get_json()


def tick():
    with app.app_context():
        return music.tick()


def add(api, *titles):
    for title in titles:
        assert api.post("/api/add_manual", {"video_id": "id-" + title, "title": title})["success"]


def test_songs_play_on_the_computer_when_no_player_is_open_in_obs(api, client, sockets, clock):
    """Somebody streams from a phone: TikNova runs beside it on a computer with speakers."""
    dashboard = sockets("dashboard")
    add(api, "one")
    song = ask(client, "window", here=True)["song"]
    assert song["title"] == "one" and api.get("/api/music")["where"] == "here"
    assert ask(client, "second-window", here=True)["command"] == "stop"            # never twice
    ask(client, "window", song["id"], 61, here=True)
    taken = ask(client, "obs")                                                     # the player in OBS is opened: it takes over …
    assert taken["command"] == "play" and taken["start"] == 61                     # … where the song was
    assert ask(client, "window", song["id"], 62, here=True)["command"] == "stop"
    assert [data["where"] for name, data in dashboard.events() if name == "music_player"] == ["here", "obs"]
    clock.now += 5
    assert ask(client, "window", here=True)["command"] == "stop"                   # OBS changes the scene: a short silence is no goodbye
    clock.now += music.SILENT_AFTER + 1
    assert ask(client, "window", here=True)["command"] == "play"


def test_the_computer_stays_silent_if_the_streamer_wants_that(api, client):
    api.post("/api/songs/config", {"here": False})
    add(api, "one")
    assert ask(client, "window", here=True)["command"] == "stop" and api.get("/api/music")["where"] == ""
    assert ask(client, "obs")["command"] == "play"


def test_the_dashboard_knows_when_the_player_is_gone(api, client, sockets, clock):
    ask(client, "obs")
    page = sockets("dashboard")
    page.events()
    clock.now += music.SILENT_AFTER + 1
    tick()
    assert ("music_player", {"where": ""}) in page.events()


def test_position_seek_and_volume(api, client, sockets):
    page = sockets("dashboard")
    add(api, "one", "two")
    song = ask(client, "obs")["song"]
    ask(client, "obs", song["id"], 30)
    told = [data for name, data in page.events() if name == "music_position"][-1]
    assert (told["song"], told["position"], told["duration"], told["blocked"]) == (song["id"], 30, 200, False)
    assert api.get("/api/queue")["queue"][0]["duration"] == 200                    # a length nobody knew before
    before = ask(client, "obs", song["id"], 31)["seek"]["n"]
    assert api.post("/api/music/seek", {"value": 120})["success"]
    page.events()
    order = ask(client, "obs", song["id"], 32, seek=before)["seek"]
    assert order["n"] == before + 1 and order["to"] == 120
    assert not [data for name, data in page.events() if name == "music_position"]      # it said 32 before it knew of the jump: the slider must not go back
    ask(client, "obs", song["id"], 121, seek=before + 1)
    assert [data["position"] for name, data in page.events() if name == "music_position"] == [121]
    assert api.post("/api/songs/config", {"volume": 250})["config"]["volume"] == 100
    api.post("/api/songs/config", {"volume": 35})
    assert ask(client, "obs", song["id"], 120)["volume"] == 35
    ask(client, "obs", song["id"], 0, blocked=True)
    assert [data for name, data in page.events() if name == "music_position"][-1]["blocked"] is True      # the browser wants a click first


def test_play_now_pause_and_skip(api, client):
    add(api, "one", "two", "three")
    ask(client, "obs")
    third = api.get("/api/queue")["queue"][2]["id"]
    assert api.post("/api/music/play_now", {"value": third})["success"]
    assert ask(client, "obs")["song"]["title"] == "three" and [song["title"] for song in api.get("/api/queue")["queue"]] == ["two", "three"]
    api.post("/api/music/toggle")
    assert ask(client, "obs")["playback_state"] == "paused"
    api.post("/api/music/play")
    assert ask(client, "obs")["playback_state"] == "playing"
    api.post("/api/music/skip")
    assert ask(client, "obs")["song"]["title"] == "two"
    assert not api.post("/api/music/play_now", {"value": 99999})["success"] and not api.post("/api/music/dance")["success"]


def test_a_waiting_song_can_be_moved_to_the_front(api, client):
    add(api, "one", "two", "three", "four")
    titles = lambda: [song["title"] for song in api.get("/api/queue")["queue"]]      # noqa: E731
    number = {song["title"]: song["id"] for song in api.get("/api/queue")["queue"]}
    assert api.post("/api/action", {"action": "first", "id": number["three"]})["success"] and titles() == ["three", "one", "two", "four"]
    api.post("/api/action", {"action": "first", "id": number["three"]})
    api.post("/api/action", {"action": "first", "id": number["four"]})
    assert titles() == ["four", "three", "one", "two"]
    assert ask(client, "obs")["song"]["title"] == "four"
    api.post("/api/action", {"action": "first", "id": number["two"]})
    api.post("/api/music/skip")
    assert ask(client, "obs")["song"]["title"] == "two"
    add(api, "five")
    assert [title for title in titles() if title != "two"] == ["three", "one", "five"]      # a new one waits at the end
    assert not api.post("/api/action", {"action": "first", "id": number["four"]})["success"]      # it was played


def test_play_next_wakes_the_songs_from_last_time(api, client, monkeypatch):
    add(api, "one", "two", "three")
    monkeypatch.setitem(music._left, "id", max(song["id"] for song in api.get("/api/queue")["queue"]))
    add(api, "four")
    number = {song["title"]: song["id"] for song in api.get("/api/queue")["queue"]}
    api.post("/api/action", {"action": "first", "id": number["three"]})
    assert ask(client, "window", here=True)["song"]["title"] == "three"


def test_after_the_charts_were_reset_the_next_title_is_a_new_one(api, client):
    add(api, "one")
    first = ask(client, "obs")
    api.post("/api/mark_played", {"id": first["song"]["id"]})
    assert ask(client, "obs")["show"] is None
    api.post("/api/charts/reset")
    add(api, "two")
    then = ask(client, "obs")
    assert then["song"]["id"] == first["song"]["id"] and then["show"]["id"] > first["show"]["id"]      # the row's number is given again


def test_a_page_from_before_the_update_is_not_told_the_titles_it_shows_itself(api, client):
    add(api, "one")
    assert client.get("/api/widget_sync?page=obs").get_json()["show"] is None and ask(client, "obs")["show"]["title"] == "one"


def test_the_title_comes_with_the_song_and_again_with_the_next(api, client):
    add(api, "one", "two")
    first = ask(client, "obs")
    assert first["show"]["title"] == "one" and first["show"]["requester"] and not first["show"]["own"] and first["show"]["thumbnail_url"].startswith("https://i.ytimg.com/")
    assert ask(client, "scene two")["show"] == first["show"] == ask(client, "obs", first["song"]["id"], 5)["show"]
    api.post("/api/music/skip")
    then = ask(client, "obs")["show"]
    assert then["title"] == "two" and then["id"] > first["show"]["id"]
    api.post("/api/music/toggle")
    api.post("/api/music/toggle")
    assert ask(client, "obs")["show"]["id"] == then["id"]                          # a pause is no change


def test_a_player_page_of_an_older_version_still_works(api, client):
    add(api, "one")
    answer = client.get("/api/widget_sync").get_json()
    assert answer["command"] == "play" and answer["song"]["title"] == "one" and answer["playback_state"] == "playing"


def test_clear_empties_the_live_page_and_nothing_else(api, sockets):
    api.sim(type="chat", username="mia", message="first")
    api.sim(type="follow", username="mia")
    page = sockets("dashboard")
    assert api.post("/api/live/clear", {"what": "chat"})["success"] and ("live_cleared", {"what": "chat"}) in page.events()
    api.sim(type="chat", username="mia", message="second")
    assert [message["message"] for message in api.get("/api/chat?live=1")["messages"]] == ["second"]
    assert [message["message"] for message in api.get("/api/chat")["messages"]] == ["second", "first"]      # the chat log keeps it
    assert len(api.get("/api/events?live=1")["events"]) == 1
    api.post("/api/live/clear", {"what": "activity"})
    assert api.get("/api/events?live=1")["events"] == [] and len(api.get("/api/events")["events"]) == 1
    assert api.get("/api/stats")["stats"]["messages"] == 2 and not api.post("/api/live/clear", {"what": "everything"})["success"]


def test_the_live_page_gets_the_likes_back_after_a_reload(api, monkeypatch):
    from tiknova import state
    from tiknova.state import Session, session
    moment = types.SimpleNamespace(now=1_800_000_000.0)
    monkeypatch.setattr(state.time, "time", lambda: moment.now)
    assert "liked_at" in session.saved() and api.get("/api/events?live=1")["likes"] == []
    for name in ("mia", "tom", "mia"):
        moment.now += 10
        api.sim(type="like", username=name, nickname=name.title(), count=15)
    likes = api.get("/api/events?live=1")["likes"]
    assert [(who["nickname"], who["total"], who["at"]) for who in likes] == [("Mia", 30, 1_800_000_030.0), ("Tom", 15, 1_800_000_020.0)]      # whoever tapped last is first
    assert set(api.get("/api/events")) == {"success", "events"}                   # the dock and the phone get what they always got
    moment.now += 5
    api.post("/api/live/clear", {"what": "activity"})
    assert api.get("/api/events?live=1")["likes"] == []
    api.post("/api/live/clear", {"what": "chat"})
    moment.now += 5
    api.sim(type="like", username="tom", count=1)
    assert [(who["username"], who["total"]) for who in api.get("/api/events?live=1")["likes"]] == [("tom", 16)]      # all of this stream, not only those since then
    # a restart in the middle of a stream, also with what an older version kept
    kept = json.loads(json.dumps(session.saved()))
    again = Session()
    again.restore(kept)
    assert [(who["username"], who["at"]) for who in again.tappers(1)] == [("tom", 1_800_000_040.0)]
    again.restore({key: value for key, value in kept.items() if key not in ("liked_at", "tapping_since")})
    assert again.tappers(9) == [] and again.user_likes == {"mia": 30, "tom": 16}
    session.forget({"tom"})
    assert [who["username"] for who in session.tappers(9)] == ["mia"]
    api.post("/api/stats/reset")
    assert session.tappers(9) == [] and session.liked_at == {} == session.tapping_since


def test_the_likes_come_with_the_time_the_tapping_began(api, monkeypatch):
    """The page puts the row there. By the last like, everybody who still taps would stand under the gifts after a reload."""
    from tiknova import state
    from tiknova.state import session
    moment = types.SimpleNamespace(now=1_800_000_000.0)
    monkeypatch.setattr(state.time, "time", lambda: moment.now)

    def since(name):
        return next(who["since"] for who in api.get("/api/events?live=1")["likes"] if who["username"] == name) - 1_800_000_000
    for _ in range(4):                                                            # two minutes without a like are still the same tapping
        api.sim(type="like", username="mia", count=15)
        moment.now += 120
    api.sim(type="like", username="tom", count=1)
    assert (since("mia"), since("tom")) == (0, 480)
    moment.now += 1
    api.sim(type="like", username="mia", count=15)
    assert since("mia") == 481 and session.user_likes["mia"] == 75
    del session.tapping_since["mia"]                                              # an older version did not write it down
    assert since("mia") == 481
    session.forget({"mia"})
    assert "mia" not in session.tapping_since


def test_the_live_page_remembers_whether_it_shows_likes_and_joins(api, sockets):
    with app.app_context():
        cfg_set("live_view", {"chat": 0, "activity": 0})                          # as an older version stored it
    api.sim(type="follow", username="mia")
    assert api.get("/api/events?live=1")["view"] == {"likes": True, "joins": True} and len(api.get("/api/events?live=1")["events"]) == 1
    page = sockets("dashboard")
    assert api.post("/api/live/view", {"likes": False, "chat": 99})["view"] == {"likes": False, "joins": True}
    assert ("live_view", {"likes": False, "joins": True}) in page.events()        # every open window follows
    api.post("/api/live/clear", {"what": "activity"})
    assert api.get("/api/events?live=1")["view"] == {"likes": False, "joins": True} and api.get("/api/events?live=1")["events"] == []
    assert api.post("/api/live/view", {"likes": True, "joins": False})["view"] == {"likes": True, "joins": False}
    api.sim(type="chat", username="mia", message="still here")
    assert len(api.get("/api/chat?live=1")["messages"]) == 1


def test_one_kind_of_activity_reaches_further_back(api):
    api.sim(type="gift", username="mia", gift="Rose", diamonds=1, count=2)
    for number in range(50):
        api.sim(type="share", username=f"v{number}")
    assert "gift" not in {event["type"] for event in api.get("/api/events?live=1&limit=40")["events"]}
    found = api.get("/api/events?live=1&type=gift&limit=80")["events"]
    assert [(event["type"], event["username"], event["data"]["gift"]) for event in found] == [("gift", "mia", "Rose")]
    assert len(api.get("/api/events?type=share&limit=80")["events"]) == 50 and api.get("/api/events?live=1&type=follow")["events"] == []
    refused = api.get("/api/events?live=1&type=shoe-size")
    assert not refused["success"] and refused["error"] == "Unknown event type."
    api.post("/api/live/clear", {"what": "activity"})
    assert api.get("/api/events?live=1&type=gift")["events"] == []


def test_the_gifts_of_this_stream(api, monkeypatch):
    from sqlalchemy import event as listen

    from tiknova import engine
    from tiknova.core import db
    empty = api.get("/api/stats/gifts")
    assert (empty["gifts"], empty["coins"], empty["viewers"], empty["entries"], empty["each"], empty["by_viewer"], empty["by_gift"]) == (0, 0, 0, 0, [], [], [])
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=5)
    api.sim(type="gift", username="tom", nickname="Tom", gift="Galaxy", diamonds=1000, count=1)
    api.sim(type="gift", username="tom", nickname="Tom", gift="Rose", diamonds=1, count=3, gift_image="https://p16.example/rose.png")
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=4)
    guest = {"username": "guest", "nickname": "The Guest"}
    engine.dispatch(engine.make_event("gift", "eva", "Eva", gift="Rose", diamonds=1, count=2, to_guest=guest))
    api.post("/api/settings", {"guest_gifts": False})
    engine.dispatch(engine.make_event("gift", "eva", "Eva", gift="Lion", diamonds=29999, count=1, to_guest=guest))
    asked = []
    note = lambda *what: asked.append(what[2])  # noqa: E731 - it is taken away again under this name
    with app.app_context():
        database = db.engine
    listen.listen(database, "before_cursor_execute", note)
    try:
        found = api.get("/api/stats/gifts")
    finally:
        listen.remove(database, "before_cursor_execute", note)
    assert len(asked) < 8, asked                                                  # not one more for every gift or viewer
    stats = api.get("/api/stats")["stats"]
    assert (found["gifts"], found["coins"]) == (stats["gifts"], stats["diamonds"]) == (15, 1014)      # the tiles say the same
    assert found["viewers"] == 3 and found["entries"] == 6 and found["kinds"] == 2
    assert [(one["nickname"], one["gift"], one["count"], one["coins"], one["counted"]) for one in found["each"]] == [
        ("Eva", "Lion", 1, 29999, False), ("Eva", "Rose", 2, 2, True), ("Mia", "Rose", 4, 4, True), ("Tom", "Rose", 3, 3, True), ("Tom", "Galaxy", 1, 1000, True), ("Mia", "Rose", 5, 5, True)]
    assert found["each"][0]["to_guest"] == guest and not found["each"][2]["to_guest"] and found["each"][0]["created_at"]
    assert [(who["nickname"], who["count"], who["coins"], [(gift["gift"], gift["count"]) for gift in who["gifts"]]) for who in found["by_viewer"]] == [
        ("Tom", 4, 1003, [("Galaxy", 1), ("Rose", 3)]), ("Mia", 9, 9, [("Rose", 9)]), ("Eva", 2, 2, [("Rose", 2)])]
    assert [(one["gift"], one["price"], one["count"], one["coins"], one["from"]["nickname"], one["from"]["count"]) for one in found["by_gift"]] == [
        ("Galaxy", 1000, 1, 1000, "Tom", 1), ("Rose", 1, 14, 14, "Mia", 9)]
    assert found["by_gift"][1]["image_url"] == "https://p16.example/rose.png" == found["by_viewer"][1]["gifts"][0]["image_url"]      # Mia's own came without one
    api.post("/api/live/clear", {"what": "activity"})
    assert api.get("/api/stats/gifts")["gifts"] == 15                             # "Clear" is only about the list
    monkeypatch.setattr(engine, "LISTED", 4)
    short = api.get("/api/stats/gifts")
    assert len(short["each"]) == 4 and (short["gifts"], short["coins"], short["entries"]) == (15, 1014, 6)      # the sums count all of them
    api.post("/api/stats/reset")
    assert api.get("/api/stats/gifts")["entries"] == 0
    api.sim(type="gift", username="mia", gift="Rose", diamonds=1, count=1)
    assert (api.get("/api/stats/gifts")["gifts"], api.get("/api/stats/gifts")["entries"]) == (1, 1)


def test_a_restart_in_the_middle_of_a_stream_keeps_its_gifts(api):
    """They come from the log, not from the memory of the running app."""
    from tiknova.state import session
    api.sim(type="gift", username="mia", gift="Rose", diamonds=1, count=5)
    kept = json.loads(json.dumps(session.saved()))
    session.reset()
    assert api.get("/api/stats/gifts")["gifts"] == 0
    session.restore(kept)
    assert api.get("/api/stats/gifts")["gifts"] == 5


def test_who_followed_in_this_stream(api):
    from tiknova import engine
    assert api.get("/api/stats/followers") == {"success": True, "total": 0, "viewers": []}
    for name in ("mia", "tom", "mia"):                                            # the button was pressed again: no new follower
        engine.dispatch(engine.make_event("follow", name, name.title()))
    found = api.get("/api/stats/followers")
    assert found["total"] == 2 == api.get("/api/stats")["stats"]["followers"] and [who["nickname"] for who in found["viewers"]] == ["Tom", "Mia"]
    assert all(who["created_at"] for who in found["viewers"]) and len(api.get("/api/events?type=follow")["events"]) == 3
    api.post("/api/stats/reset")
    assert api.get("/api/stats/followers")["total"] == 0


def test_the_search_finds_a_word_however_it_is_written(api):
    for text in ("Öl und Äpfel", "mehr öl", "ÖL!", "Rose", "a ROSE", "nothing"):
        api.sim(type="chat", username="mia", message=text)
    assert [api.get("/api/chat?limit=100&search=" + word)["total"] for word in ("öl", "ÖL", "Öl", "rose", "ROSE", "äpfel")] == [3, 3, 3, 2, 2, 1]


def test_the_best_viewers_of_this_stream(api, monkeypatch):
    from tiknova import state
    moment = types.SimpleNamespace(now=1_800_000_000.0)
    monkeypatch.setattr(state.time, "time", lambda: moment.now)
    with app.app_context():
        from tiknova import economy
        from tiknova.core import db
        economy.viewer("tom", "Tom", "")
        db.session.commit()
    for _ in range(3):
        api.sim(type="chat", username="mia", nickname="Mia", message="hi")
        moment.now += 100
    api.sim(type="gift", username="tom", nickname="Tom", gift="Rose", diamonds=1, count=5)
    api.sim(type="like", username="tom", nickname="Tom", count=40)
    api.sim(type="share", username="eva", nickname="Eva")
    leaders = api.get("/api/stats")["stats"]["leaders"]
    assert {kind: (who["nickname"], who["value"]) for kind, who in leaders.items() if kind != "time"} == {
        "messages": ("Mia", 3), "coins": ("Tom", 5), "likes": ("Tom", 40), "shares": ("Eva", 1)}
    assert leaders["time"]["nickname"] == "Mia" and leaders["time"]["value"] == 300
    moment.now += 3600                                                     # silent for an hour: five minutes of it count
    ranking = api.get("/api/stats/top?by=time")["viewers"]
    assert ranking[0]["nickname"] == "Mia" and ranking[0]["time"] == 200 + 300 and ranking[0]["messages"] == 3
    assert {row["nickname"]: row["new"] for row in ranking} == {"Mia": True, "Tom": False, "Eva": True}
    assert not api.get("/api/stats/top?by=shoe-size")["success"]
    api.post("/api/stats/reset")
    assert api.get("/api/stats")["stats"]["leaders"] == {}


def test_the_history_says_who_asked_and_when_it_was_played(api, client, monkeypatch):
    from datetime import datetime

    from tiknova.core import Song, db
    times = iter([datetime(2026, 5, 1, 20, 0), datetime(2026, 5, 1, 20, 30), datetime(2026, 5, 1, 20, 34)])
    monkeypatch.setattr(music, "utc", lambda: next(times))
    api.sim(type="chat", username="anna", message="hi")
    add(api, "first", "second", "third")
    with app.app_context():
        for song in Song.query:
            song.requester, song.created_at = {"first": "anna", "second": "bob", "third": "anna"}[song.title], datetime(2026, 5, 1, 19, 0)
        db.session.commit()
    third = api.get("/api/queue")["queue"][2]["id"]
    api.post("/api/music/play_now", {"value": third})                      # the order of playing is not the order of asking
    api.post("/api/music/skip")
    ask(client, "obs")
    api.post("/api/music/skip")
    ask(client, "obs")
    rows = api.get("/api/history")["history"]
    assert [(row["title"], row["requester"], row["played_at"][11:16], row["created_at"][11:16]) for row in rows] == [("first", "anna", "20:30", "19:00"), ("third", "anna", "20:00", "19:00")]
    assert api.post("/api/history/readd", {"id": rows[1]["id"]})["success"] and api.get("/api/queue")["queue"][-1]["title"] == "third"


def test_the_dashboard_in_the_background_keeps_its_seat(api, client, clock):
    """A browser lets a page in the background speak once a minute only."""
    ask(client, "window", here=True)
    clock.now += 60
    tick()
    assert api.get("/api/music")["where"] == "here"
    ask(client, "second-window", here=True)                                # but another open window takes over from a silent one
    add(api, "one")
    assert ask(client, "second-window", here=True)["command"] == "play" and ask(client, "window", here=True)["command"] == "stop"


def test_songs_from_last_time_wait_for_the_streamer_on_the_speakers(api, client, sockets, monkeypatch):
    add(api, "yesterday 1", "yesterday 2")
    ask(client, "window", here=True)                                       # the first one was playing when TikNova was closed
    monkeypatch.setattr(music.threading, "Thread", lambda **_k: types.SimpleNamespace(start=lambda: None))
    music.forget()
    music.start_background()
    assert ask(client, "window", here=True)["command"] == "stop" and api.get("/api/music")["left"]
    add(api, "today")
    assert ask(client, "window", here=True)["song"]["title"] == "today"    # a new request does not have to wait for them
    page = sockets("dashboard")
    api.post("/api/music/play")
    assert ("music_left", {"id": 0}) in page.events()
    api.post("/api/music/skip")
    assert ask(client, "window", here=True)["song"]["title"] == "yesterday 1"


def test_songs_from_last_time_go_on_in_obs(api, client, monkeypatch):
    add(api, "one")
    ask(client, "obs")
    monkeypatch.setattr(music.threading, "Thread", lambda **_k: types.SimpleNamespace(start=lambda: None))
    music.forget()
    music.start_background()
    assert ask(client, "obs", api.get("/api/queue")["queue"][0]["id"], 40)["command"] == "play"      # an update in the middle of a stream


def test_play_with_nothing_playing_does_not_pause_the_queue(api, client):
    ask(client, "obs")
    api.post("/api/music/toggle")
    add(api, "one")
    assert ask(client, "obs")["playback_state"] == "playing"


def test_the_live_page_fills_again_after_the_logs_were_deleted(api):
    for kind, clear, path, key in (("chat", "/api/chat/clear", "/api/chat?live=1", "messages"), ("follow", "/api/events/clear", "/api/events?live=1", "events")):
        for _ in range(3):
            api.sim(type=kind, username="mia", message="x")
        api.post("/api/live/clear", {"what": "chat" if kind == "chat" else "activity"})
        api.post(clear)
        api.sim(type=kind, username="mia", message="new")
        assert len(api.get(path)[key]) == 1                                # the database counts from one again


def test_every_player_in_obs_shows_and_plays_the_song(api, client, sockets):
    """A streamer has one in each scene."""
    page = sockets("dashboard")
    add(api, "one")
    song = ask(client, "scene-1")["song"]
    ask(client, "scene-1", song["id"], 50)
    second = ask(client, "scene-2")
    assert second["command"] == "play" and second["song"]["id"] == song["id"] and second["start"] == 50
    page.events()
    ask(client, "scene-2", song["id"], 49)
    assert not [data for name, data in page.events() if name == "music_position"]      # one of them says how far it is
    assert ask(client, "window", here=True)["command"] == "stop"


def test_clear_queue_keeps_the_song_that_was_playing_in_the_history(api, client):
    add(api, "heard", "never heard")
    ask(client, "obs")
    api.post("/api/action", {"action": "clear"})
    assert [row["title"] for row in api.get("/api/history")["history"]] == ["heard"] and api.get("/api/queue")["queue"] == []


def test_somebody_new_stays_new_when_the_counters_are_reset(api):
    api.sim(type="chat", username="mia", message="hi")
    api.post("/api/stats/reset")
    with app.app_context():
        from tiknova import economy
        from tiknova.core import db
        economy.viewer("mia", "Mia", "")
        db.session.commit()
    api.sim(type="chat", username="mia", message="hi again")
    assert api.get("/api/stats/top?by=messages")["viewers"][0]["new"] is True


def test_a_restored_backup_reaches_the_music_panel(api, client, sockets):
    api.post("/api/songs/config", {"panel": False, "volume": 40})
    backup = client.get("/api/backup/export").get_json()
    api.post("/api/songs/config", {"panel": True, "volume": 90})
    page = sockets("dashboard")
    assert api.post("/api/backup/import", {"data": backup, "settings": True})["success"]
    assert [data["volume"] for name, data in page.events() if name == "music_settings"] == [40]


def test_a_reloaded_dashboard_goes_on_at_once(api, client):
    """It waited eight seconds for the page that was gone. A player in OBS says goodbye at every change of scene: that is no reason to change over."""
    add(api, "one")
    song = ask(client, "window", here=True)["song"]
    ask(client, "window", song["id"], 30, here=True)
    client.get("/api/widget_sync?bye=1&page=window")
    after = ask(client, "window-again", here=True)
    assert after["command"] == "play" and after["start"] == 30
    ask(client, "scene-1")
    client.get("/api/widget_sync?bye=1&page=scene-1")
    assert ask(client, "window-again", here=True)["command"] == "stop"
