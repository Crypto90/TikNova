"""World clock: the chosen audiences, the hours of the streamer's own streams, and the arithmetic of the page."""
import shutil
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from tiknova import engine, worldclock
from tiknova.core import ChatMessage, app, db
from tiknova.state import session

ROOT = Path(__file__).resolve().parent.parent
BERLIN, TOKYO = {"zone": "Europe/Berlin", "country": "DE", "main": False}, {"zone": "Asia/Tokyo", "country": "JP", "main": True}


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_arithmetic_of_the_page():
    done = subprocess.run(["node", str(ROOT / "tests" / "worldclock_check.js")], capture_output=True, text=True, timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-1500:]


def test_audiences_are_kept_and_cleaned(api, sockets):
    page = sockets("dashboard")
    saved = api.post("/api/worldclock/config", {"places": [BERLIN, TOKYO, BERLIN, {"zone": "<b>x</b>", "country": "DE"}, {"zone": "Europe/Paris", "country": "fr"}, 7]})
    assert saved["config"]["places"] == [BERLIN, TOKYO]
    assert api.get("/api/worldclock")["config"] == {"places": [BERLIN, TOKYO], "on_live": True}
    assert [data["places"] for name, data in page.events() if name == "worldclock_updated"] == [[BERLIN, TOKYO]]
    assert not api.post("/api/worldclock/config", {"places": [{"zone": "nowhere", "country": "DE"}]})["success"]
    many = [{"zone": f"Area/City_{number}", "country": "DE"} for number in range(40)]
    assert len(api.post("/api/worldclock/config", {"places": many})["config"]["places"]) == worldclock.MOST_PLACES
    assert api.post("/api/worldclock/config", {"places": []})["config"]["places"] == []


def test_only_real_viewers_are_counted_hour_by_hour(api, monkeypatch):
    moment = [datetime(2026, 1, 14, 18, 59, 30)]
    monkeypatch.setattr(session, "began", 0.0)
    monkeypatch.setattr(worldclock, "now", lambda: moment[0])

    def viewers(count, **extra):
        with app.app_context():
            engine._handle({**engine.make_event("viewer_count", count=count), **extra})
    viewers(10)
    viewers(30)
    viewers(900, simulated=True)                      # the test button
    viewers(0)
    moment[0] += timedelta(minutes=1)
    viewers(50)
    hours = api.get("/api/worldclock")["hours"]
    assert [(datetime.fromtimestamp(hour["at"], timezone.utc).hour, hour["viewers"], hour["peak"]) for hour in hours] == [(18, 20.0, 30), (19, 50.0, 50)]
    viewers(70)                                       # the same hour goes on after it was read
    assert api.get("/api/worldclock")["hours"][-1] == {"at": hours[-1]["at"], "viewers": 60.0, "peak": 70, "share": 1.0}
    assert [hour["share"] for hour in hours] == [1.0, 0.5]
    moment[0] += timedelta(days=worldclock.KEPT_DAYS + 2)
    viewers(5)
    moment[0] += timedelta(hours=1)
    assert len(api.get("/api/worldclock")["hours"]) == 1      # what is older than a year says little about today
    api.post("/api/worldclock/forget")
    assert api.get("/api/worldclock")["hours"] == []


def test_a_stream_that_has_just_begun_and_the_minutes_before_the_hour_are_no_hour(api, monkeypatch):
    """The room fills up in the first minutes. Counted, they would make the hour in which somebody always begins look bad."""
    moment, clock = [datetime(2026, 1, 14, 18, 55)], [1_000_000.0]
    monkeypatch.setattr(worldclock, "now", lambda: moment[0])
    monkeypatch.setattr(worldclock.time, "time", lambda: clock[0])
    monkeypatch.setattr(session, "began", clock[0])

    def run(minutes, viewers):
        for _ in range(minutes):
            with app.app_context():
                engine._handle(engine.make_event("viewer_count", count=viewers))
            moment[0] += timedelta(minutes=1)
            clock[0] += 60
    run(10, 3)                                        # nobody is there yet: 18:55 to 19:05
    assert api.get("/api/worldclock")["hours"] == []
    run(55, 40)
    session.began -= 100_000
    run(60, 40)
    moment[0] = datetime(2026, 1, 15, 18, 55)
    run(5, 9)                                         # five minutes of the hour before
    hours = api.get("/api/worldclock")["hours"]
    assert [(datetime.fromtimestamp(hour["at"], timezone.utc).hour, hour["viewers"]) for hour in hours] == [(19, 40.0), (20, 40.0)]


def test_another_setup_changes_the_clocks_of_every_open_page(api, sockets):
    api.post("/api/worldclock/config", {"places": [TOKYO]})
    api.post("/api/profiles", {"name": "Tokyo nights"})
    api.post("/api/worldclock/config", {"places": [BERLIN]})
    page = sockets("dashboard")
    page.events()
    assert api.post("/api/profiles/load", {"name": "Tokyo nights"})["success"]
    assert [data["places"] for name, data in page.events() if name == "worldclock_updated"] == [[TOKYO]]


def test_a_statistic_never_stands_in_the_way_of_an_event(api, monkeypatch):
    monkeypatch.setattr(worldclock, "_save", lambda: (_ for _ in ()).throw(RuntimeError("disk full")))
    with app.app_context():
        engine._handle(engine.make_event("viewer_count", count=12))
    monkeypatch.undo()
    assert api.get("/api/stats")["stats"]["viewers"] == 12


def test_the_languages_of_the_chat_hint_at_the_audience(api):
    with app.app_context():
        for name, language in (("mia", "de"), ("mia", "de"), ("tom", "de"), ("yuki", "ja"), ("x", ""), ("y", None)):
            db.session.add(ChatMessage(username=name, message="hi", language=language))
        db.session.commit()
    assert api.get("/api/worldclock")["languages"] == [{"language": "de", "viewers": 2}, {"language": "ja", "viewers": 1}]


def test_the_audiences_are_part_of_a_backup(api, client):
    api.post("/api/worldclock/config", {"places": [TOKYO]})
    assert client.get("/api/backup/export").get_json()["settings"]["worldclock"]["places"] == [TOKYO]


def test_one_place_at_a_time(api, sockets):
    """As a phone changes them: it does not send back a list that may be old."""
    page, paris = sockets("dashboard"), {"zone": "Europe/Paris", "country": "FR", "main": False}
    api.post("/api/worldclock/config", {"places": [BERLIN, TOKYO]})
    assert api.post("/api/worldclock/place", paris)["config"]["places"] == [BERLIN, TOKYO, paris]
    assert api.post("/api/worldclock/place", {**TOKYO, "main": True})["config"]["places"] == [BERLIN, {**TOKYO, "main": True}, paris]      # it stays where it is
    assert api.post("/api/worldclock/place", {**TOKYO, "remove": True})["config"]["places"] == [BERLIN, paris]
    assert api.post("/api/worldclock/place", {**TOKYO, "remove": True})["config"]["places"] == [BERLIN, paris]
    assert len([1 for name, _data in page.events() if name == "worldclock_updated"]) == 5
    assert not api.post("/api/worldclock/place", {"zone": "nowhere", "country": "DE"})["success"]
    api.post("/api/worldclock/config", {"places": [{"zone": f"Test/Zone{number}", "country": "DE"} for number in range(worldclock.MOST_PLACES)]})
    assert "no room" in api.post("/api/worldclock/place", paris)["error"]
    assert len(api.get("/api/worldclock")["config"]["places"]) == worldclock.MOST_PLACES
