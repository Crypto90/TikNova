"""The list of past streams (tiknova/streams.py)."""
import time

import pytest

from tiknova import server, streams
from tiknova.core import StreamLog, app
from tiknova.engine import dispatch, make_event
from tiknova.state import session


@pytest.fixture()
def live(monkeypatch):
    """TikTok is connected as far as the list of streams is concerned."""
    monkeypatch.setitem(streams._live, "on", False)
    monkeypatch.setitem(streams._live, "open", False)
    streams.set_live(True)
    yield streams
    streams._live.update(on=False, open=False)


def gift(user, coins, count=1):
    dispatch(make_event("gift", user, user.title(), gift="Rose", diamonds=coins, count=count))


def says(text):
    dispatch(make_event("chat", "ada", "Ada", message=text))


def listed(api):
    return api.get("/api/streams")["streams"]


def end():
    streams.set_live(False)
    with app.app_context():
        streams.finish()


def test_a_stream_is_kept_with_its_numbers_and_who_did_the_most(api, live):
    session.began = session.started_at = time.time() - 5400
    for user, coins in (("mia", 100), ("tom", 300), ("kim", 20)):
        gift(user, coins, 2)
    says("hello")
    dispatch(make_event("viewer_count", count=41))
    api.sim(type="gift", username="only_a_test", gift="Lion", diamonds=30000, count=1)
    now, = listed(api)
    assert now["running"] is True and 5395 <= now["ended"] - now["began"] <= 5405
    assert [(one["username"], one["nickname"], one["value"]) for one in now["gifters"]] == [("tom", "Tom", 600), ("mia", "Mia", 200), ("kim", "Kim", 40)]      # nobody made up is thanked
    assert (now["peak_viewers"], now["messages"], now["writers"][0]["username"]) == (41, 1, "ada")
    end()
    says("between two streams")
    assert [(one["running"], one["messages"]) for one in listed(api)] == [(False, 1)]                # what is tried out in between is no stream

    streams.set_live(True)
    session.reset()
    session.began = session.started_at = time.time() + 5
    says("the next one")
    assert [(one["running"], one["messages"]) for one in listed(api)] == [(True, 1), (False, 1)]


def test_a_stream_in_which_nothing_happened_is_not_listed(api, live):
    assert listed(api) == []


def test_a_short_gap_does_not_end_the_stream(api, live):
    says("one")
    assert streams.set_live(False) is True
    streams.set_live(True)                       # back before the end was written down
    with app.app_context():
        streams.finish()
    says("two")
    assert [(one["running"], one["messages"]) for one in listed(api)] == [(True, 2)]


def test_a_forgotten_viewer_is_gone_from_the_past_streams_too(api, live):
    gift("mia", 5)
    gift("tom", 5)
    end()
    api.post("/api/economy/users/forget", {"username": "mia"})
    stream, = listed(api)
    assert [one["username"] for one in stream["gifters"]] == ["tom"] and stream["diamonds"] == 10     # the numbers stay
    api.post("/api/economy/reset", {"everything": True})
    assert listed(api)[0]["gifters"] == []
    assert api.post("/api/streams/delete", {"id": stream["id"]})["success"] and listed(api) == []
    assert api.post("/api/streams/delete", {"id": stream["id"]})["success"] is False


def test_closing_tiknova_during_a_live_writes_the_stream_down(api, live):
    says("hello")
    server.save_everything(20)
    with app.app_context():
        assert StreamLog.query.one().ended
