"""The connection to TikTok and what TikNova remembers about a stream, played through with the real library
(tests/fake_tiktok.py says what is real about it)."""
import asyncio
import json
import os
import re
import threading
import time
from email.utils import formatdate
from pathlib import Path
from types import SimpleNamespace

import pytest

pytest.importorskip("TikTokLive")

from fake_tiktok import FakeTikTok, badge, chat, control, drawn, follow, gift, join, like, person, share, until, viewers  # noqa: E402
from TikTokLiveProto.v3.webcast.model.data import UserIdentity  # noqa: E402

from tiknova import engine, gifts, goals, integrations, paths, room, state, tiktok  # noqa: E402
from tiknova.core import ChatMessage, GoalConfig, Viewer, app, cfg_get, cfg_set, db, ensure_schema  # noqa: E402
from tiknova.state import session  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BUILD, LIST = tiktok._build_client, tiktok._list_client      # conftest takes them away from every test, so none reaches TikTok by accident


@pytest.fixture()
def stage(monkeypatch):
    """The stand-in for TikTok, the worker that takes the events, and a note of who was announced."""
    monkeypatch.setattr(tiktok, "_build_client", BUILD)
    monkeypatch.setattr(tiktok, "_list_client", LIST)
    monkeypatch.setattr(tiktok, "AFTER_DROP", (0.05, 0.1, 0.15, 0.2))
    monkeypatch.setattr(tiktok, "RETRY_OFFLINE", 0.3)
    fake = FakeTikTok(monkeypatch)
    fake.announced = []
    monkeypatch.setattr(integrations, "announce_live", fake.announced.append)
    if not any(thread.name == "tiknova-events" for thread in threading.enumerate()):
        threading.Thread(target=tiktok._event_worker, name="tiknova-events", daemon=True).start()
    yield fake
    tiktok.disconnect()
    fake.close()


def go_live(fake, name="nova"):
    tiktok.connect(name)
    assert until(lambda: tiktok.status()["state"] == "connected" and fake.sockets), tiktok.status()
    settle()


def settle():
    """Everything that was heard has been taken in."""
    assert until(lambda: not tiktok._events.unfinished_tasks)


def said(text):
    with app.app_context():
        return ChatMessage.query.filter_by(message=text).count()


# ── One connection at a time ─────────────────────────────────────────────────


def test_a_message_goes_all_the_way_through_the_real_library(stage):
    go_live(stage)
    stage.says(chat(person("luna", "Luna"), "hello"), like(person("luna"), 5, 105), follow(person("mia")), share(person("mia")), viewers(42))
    assert until(lambda: session.viewers == 42)
    assert said("hello") == 1 and session.followers == 1 and session.shares == 1 and session.user_likes == {"luna": 5}
    assert stage.announced == ["nova"]


def test_connecting_again_while_it_still_connects_leaves_one_connection(stage):
    """'Save and connect' pressed in the first seconds: from then on everything ran twice."""
    stage.think = 0.4
    tiktok.connect("nova")
    assert until(lambda: stage.asked == 1)
    tiktok.connect("nova")
    tiktok.connect("nova")
    assert until(lambda: tiktok.status()["state"] == "connected" and stage.sockets)
    time.sleep(0.7)
    assert len(stage.sockets) == 1
    stage.says(gift(person("luna"), count=5))
    assert until(lambda: session.gifts) and not time.sleep(0.2)
    assert session.gifts == 5
    assert [thread.name for thread in threading.enumerate()].count("tiknova-tiktok") == 1


def test_disconnect_ends_a_connection_that_is_still_being_made(stage):
    stage.think = 0.4
    tiktok.connect("nova")
    assert until(lambda: stage.asked == 1)
    began = time.monotonic()
    tiktok.disconnect()
    assert time.monotonic() - began < 2
    time.sleep(0.7)
    assert not stage.sockets and tiktok.status()["state"] == "idle"


def test_a_corrected_username_stops_the_wrong_one(stage):
    stage.think = 0.3
    tiktok.connect("wrong.name")
    assert until(lambda: stage.asked == 1)
    go_live(stage, "nova")
    time.sleep(0.5)
    assert stage.names == ["wrong.name", "nova"] and len(stage.sockets) == 1
    tiktok.disconnect()
    assert until(lambda: not stage.sockets) and tiktok.status()["state"] == "idle"


def test_what_an_ended_connection_still_hears_does_not_count(stage):
    go_live(stage)
    old = tiktok._listener
    old.stopped = True                      # as if closing took a while
    stage.says(chat(person("luna"), "too late"))
    time.sleep(0.2)
    old.tell("error", "old news")
    assert said("too late") == 0 and tiktok.status()["state"] == "connected"


# ── Dropped connections ──────────────────────────────────────────────────────


def test_a_dropped_connection_is_back_at_once_and_nothing_counts_twice(stage):
    """TikTok greets every new connection with the latest messages."""
    latest = [chat(person("luna"), "!send 50 @mia"), gift(person("luna"), count=3, group=11)]
    go_live(stage)
    stage.says(*latest)
    assert until(lambda: session.gifts == 3)
    stage.first = [*latest, chat(person("mia"), "in the gap")]
    stage.drops()
    assert until(lambda: said("in the gap"))
    settle()
    assert said("!send 50 @mia") == 1 and session.gifts == 3
    assert stage.signed == 2 and tiktok.status()["state"] == "connected" and stage.announced == ["nova"]


def test_the_wait_grows_only_while_the_connection_does_not_hold(monkeypatch):
    listener = SimpleNamespace(drops=0, brief=0, failures=0, wasted=0, spent=False, lost_at=0.0, ended=False, connected_at=time.time() - 5)
    after = lambda error=None: tiktok.Listener._what_now(listener, error)       # noqa: E731
    listener._soon = lambda: tiktok.Listener._soon(listener)
    waits = []
    for _ in range(10):
        listener.connected_at = time.time() - 5
        state_, message, wait = after()
        waits.append((state_, wait))
        assert message == (tiktok.DROPPED if wait <= 60 else f"The connection to TikTok dropped. The next try follows by itself in {wait // 60} min.")
    assert waits == [("connecting", wait) for wait in (2, 5, 15, 30)] + [("error", wait) for wait in (60, 120, 240, 300, 300, 300)], "each of them counts at the signing service"
    listener.connected_at = time.time() - 3600
    assert after()[2] == 2                                                      # it had held for an hour
    listener.connected_at = 0.0
    state_, message, wait = after(ConnectionError("no net"))
    assert (state_, wait) == ("connecting", 5) and "internet" in message        # the internet is still away: soon again
    from TikTokLive.client.errors import UserNotFoundError
    state_, message, wait = after(UserNotFoundError("nova", "not found"))
    assert (state_, message, wait) == ("connecting", tiktok.DROPPED, 15)        # the name was right a moment ago, so nothing about its spelling


@pytest.mark.parametrize("held", [11, 20, 50, 59])
def test_a_line_that_half_works_is_taken_up_again_within_half_a_minute(monkeypatch, held):
    """On a phone in the street the connection may break every half minute. It brings gifts in between, so nobody waits five minutes for the next one."""
    clock = SimpleNamespace(now=1_000_000.0)
    monkeypatch.setattr(tiktok, "time", SimpleNamespace(time=lambda: clock.now))
    listener = SimpleNamespace(drops=0, brief=0, failures=0, wasted=0, spent=True, lost_at=0.0, ended=False, connected_at=0.0)
    listener._soon = lambda: tiktok.Listener._soon(listener)
    waits, heard = [], 0
    while clock.now < 1_000_000 + 3600:
        listener.connected_at = clock.now
        clock.now, heard = clock.now + held, heard + held
        said = tiktok.Listener._what_now(listener, None)
        waits.append(said[2])
        assert said[:2] == ("connecting", tiktok.DROPPED)
        clock.now += said[2]
    assert waits[:4] == [2, 5, 15, 30] and set(waits[4:]) == {30} and heard / 3600 > held / (held + 31)
    for _ in range(3):                                                          # the router starts again, and the line is there for a moment in between
        listener.spent, listener.lost_at = False, clock.now
        tiktok.Listener._what_now(listener, OSError("no net"))
    listener.connected_at = clock.now - 3
    assert tiktok.Listener._what_now(listener, None) == ("connecting", tiktok.DROPPED, 30)


def test_a_try_that_counts_at_the_signing_service_is_repeated_less_and_less_often(monkeypatch):
    """It lets everybody connect only so often in an hour. What it never heard of keeps its waits."""
    import httpx
    from TikTokLive.client import errors

    def answer(status, **headers):
        return httpx.Response(status, headers={"RateLimit-Remaining": "0", **headers}, request=httpx.Request("GET", "https://api.eulerstream.com/"))

    def waits(spent, *problems):
        listener = SimpleNamespace(drops=0, brief=0, failures=0, wasted=0, spent=spent, lost_at=0.0, ended=False, connected_at=0.0)
        return [tiktok.Listener._what_now(listener, problem)[2] for problem in problems]
    broken = errors.SignAPIError(errors.SignAPIError.ErrorReason.SIGN_NOT_200, "x", response=answer(502))
    assert waits(True, *[broken] * 5) == [60, 120, 240, 300, 300]
    assert waits(True, *[httpx.ReadTimeout("")] * 6) == waits(True, *[ConnectionRefusedError(61, "refused")] * 6) == [30, 60, 120, 240, 300, 300]
    assert waits(False, *[httpx.ConnectError("no net")] * 6) == [30] * 6
    assert waits(False, *[RuntimeError("weird")] * 4) == [30, 60, 120, 120]
    limit = lambda **headers: errors.SignatureRateLimitError(None, "try again in %s seconds.", response=answer(429, **headers))      # noqa: E731
    assert waits(True, *[limit(**{"Retry-After": "39600"})] * 3) == [3600] * 3
    listener = SimpleNamespace(drops=0, brief=0, failures=0, wasted=0, spent=True, lost_at=0.0, ended=False, connected_at=0.0)
    said = [tiktok.Listener._what_now(listener, limit(**{"Retry-After": "59"}))[1:] for _ in range(4)]
    assert said == [(f"Too many connections to TikTok in a short time. The next try follows by itself in {minutes} min.", wait) for minutes, wait in ((1, 60), (2, 120), (4, 240), (5, 300))], "the sentence names the wait that it is"
    listener = SimpleNamespace(drops=0, brief=0, failures=0, wasted=0, spent=True, lost_at=0.0, ended=False, connected_at=0.0)
    said = [tiktok.Listener._what_now(listener, broken)[1] for _ in range(4)]
    assert said == ["The signing service did not answer. Trying again shortly."] + [f"The signing service did not answer. The next try follows by itself in {minutes} min." for minutes in (2, 4, 5)]
    for _ in range(9):                                                          # the internet was away for a while, and nothing of that reached the service
        listener.spent, listener.wasted = False, 0
        tiktok.Listener._what_now(listener, httpx.ConnectError("no net"))
    listener.spent = True
    assert tiktok.Listener._what_now(listener, broken)[2] == 60
    listener.lost_at, listener.wasted, listener._soon = time.time(), 0, lambda: 2                # a moment ago it was still connected:
    assert tiktok.Listener._what_now(listener, broken)[0::2] == ("connecting", 2)                # then it is asked soon,
    assert tiktok.Listener._what_now(listener, limit(**{"Retry-After": "40"}))[0::2] == ("error", 41)      # but not when it has said how long to wait


def test_a_connection_sets_the_waits_back(stage, monkeypatch):
    monkeypatch.setattr(tiktok, "RETRY_ERROR", 0.02)
    stage.error = RuntimeError("it has no signature today")
    tiktok.connect("nova")
    assert until(lambda: tiktok._listener.wasted >= 3)
    stage.error = None
    assert until(lambda: tiktok.status()["state"] == "connected") and tiktok._listener.wasted == 0


def test_while_offline_the_badge_stays_offline(stage, sockets):
    stage.live = False
    page = sockets("dashboard")
    tiktok.connect("nova")
    assert until(lambda: stage.asked >= 3)
    states = [data["state"] for name, data in page.events() if name == "tiktok_status"]
    assert states[:3] == ["idle", "connecting", "offline"] and "connecting" not in states[2:]


def test_timed_rules_and_watch_time_go_on_over_a_short_gap(stage):
    go_live(stage)
    stage.think = 0.4
    stage.drops()
    assert until(lambda: tiktok.status()["state"] == "connecting")
    assert engine._connected.is_set()
    stage.live = False
    assert until(lambda: tiktok.status()["state"] == "offline") and not engine._connected.is_set()


def test_a_gap_that_gets_long_ends_what_runs_only_while_live(stage, monkeypatch):
    """After a drop the signing service can ask for a wait of many minutes; watch time and timed rules must not run on until then."""
    import httpx
    from TikTokLive.client.errors import SignatureRateLimitError
    monkeypatch.setattr(tiktok, "STEADY", 1.5)
    go_live(stage)
    stage.error = SignatureRateLimitError(None, "%s", response=httpx.Response(429, headers={"RateLimit-Remaining": "0", "Retry-After": "900"}, request=httpx.Request("GET", "https://example.test/")))
    stage.drops()
    assert until(lambda: tiktok.status()["state"] == "error")
    told = tiktok.status()
    assert "in 15 min" in told["error"]
    assert until(lambda: not engine._connected.is_set()) and tiktok.status() == told               # and the page still says why


def test_a_drop_is_explained_beside_connecting():
    """core.js showed the sentence of a connection only when it was an error, so nobody ever read this one."""
    core = (ROOT / "static/js/dashboard/core.js").read_text(encoding="utf-8")
    assert re.search(r'const told = status\.state === "error" \|\| status\.state === "connecting" \? status\.error : "";', core) and "errorBox.textContent = told;" in core


def test_a_connection_that_went_silent_is_made_anew_but_not_for_ever(stage, monkeypatch):
    monkeypatch.setattr(tiktok, "SILENCE", 0.5)
    monkeypatch.setattr(tiktok, "SILENCE_PER_HOUR", 2)
    go_live(stage)
    assert until(lambda: stage.signed == 3)
    time.sleep(2.2)
    assert stage.signed == 3 and tiktok.status()["state"] == "connected"        # a quiet room is not an error


def test_a_pause_is_a_state_of_its_own_and_the_end_ends(stage, api):
    go_live(stage)
    stage.says(control("STREAM_PAUSED"))
    assert until(lambda: tiktok.status()["state"] == "paused")
    assert api.get("/api/status")["connected"] is True and engine._connected.is_set()
    stage.says(control("STREAM_UNPAUSED"))
    assert until(lambda: tiktok.status()["state"] == "connected")
    stage.live = False
    stage.says(control("STREAM_ENDED"))
    assert until(lambda: tiktok.status()["state"] == "offline") and until(lambda: not stage.sockets)
    core = (ROOT / "static/js/dashboard/core.js").read_text(encoding="utf-8")
    live = (ROOT / "static/js/dashboard/live.js").read_text(encoding="utf-8")
    assert re.search(r"\bpaused: \[", core) and re.search(r'\bpaused: "', live) and 'state === "paused"' in live


def test_a_stream_that_was_paused_is_still_paused_after_a_drop(stage):
    go_live(stage)
    stage.first = [control("STREAM_PAUSED")]                                    # TikTok repeats it, as it does with the latest chat
    stage.says(*stage.first)
    assert until(lambda: tiktok.status()["state"] == "paused")
    stage.drops()
    assert until(lambda: stage.signed == 2 and tiktok.status()["state"] == "paused")


# ── Gift combos ──────────────────────────────────────────────────────────────


def test_a_combo_counts_once_at_its_end(stage):
    go_live(stage)
    luna = person("luna")
    for count in (1, 5, 9):
        stage.says(gift(luna, count=count, end=False, group=1))
    time.sleep(0.2)
    assert session.gifts == 0
    stage.says(gift(luna, count=10, group=1), gift(luna, "Lion", count=1, coins=29999, combo=False))
    assert until(lambda: session.gifts == 11)
    assert session.diamonds == 10 + 29999 and session.top_streak["count"] == 10


def test_a_combo_whose_end_never_comes_is_counted_when_the_live_ends(stage):
    go_live(stage)
    stage.says(gift(person("luna"), count=7, end=False, group=1))
    stage.live = False
    stage.says(control("STREAM_ENDED"))
    assert until(lambda: session.gifts == 7)


def test_a_late_end_of_a_combo_adds_only_what_is_new(stage, monkeypatch):
    monkeypatch.setattr(room.Combos, "WAIT", 0.3)
    go_live(stage)
    luna = person("luna")
    stage.says(gift(luna, count=40, end=False, group=5))
    stage.first = [gift(luna, count=60, group=5)]
    stage.drops()
    assert until(lambda: session.gifts == 60)
    settle()
    assert session.top_streak["count"] == 60                      # back in time: one gift of sixty
    stage.says(gift(luna, count=10, end=False, group=6))
    assert until(lambda: session.gifts == 70)                     # nothing more for a while: ten are counted …
    stage.says(gift(luna, count=12, group=6))
    assert until(lambda: session.gifts == 72)                     # … and the late end brings the other two


def test_disconnecting_counts_an_open_combo_and_does_not_count_it_again_afterwards(stage):
    go_live(stage)
    luna = person("luna")
    stage.says(gift(luna, count=3, end=False, group=8))
    assert until(lambda: room.combos.open)
    tiktok.disconnect()
    settle()
    assert session.gifts == 3
    stage.first = [gift(luna, count=4, group=8)]
    go_live(stage)
    assert until(lambda: session.gifts == 4)


def test_a_combo_left_open_by_a_crash_counts_in_the_stream_it_belongs_to(stage):
    go_live(stage)
    stage.says(gift(person("mia"), count=5), gift(person("leo"), count=8, end=False, group=4))
    assert until(lambda: session.gifts == 5 and room.combos.open)
    settle()
    room.save()
    kept = json.loads(Path(room.FILE).read_text(encoding="utf-8"))
    tiktok.disconnect()
    settle()
    for entry in kept["combos"].values():
        entry["at"] -= 60                                                       # TikNova was away for a minute
    room.forget()
    session.reset()
    Path(room.FILE).write_text(json.dumps(kept), encoding="utf-8")
    room.load()
    stage.think = 1.3                                                           # longer than the look at open combos, once a second
    go_live(stage)
    assert until(lambda: session.gifts == 13) and session.user_diamonds == {"mia": 5, "leo": 8}
    kept["combos"] = {"leo|rose": {"count": 8, "booked": 0, "over": False, "event": {"type": "gift"}, "at": time.time() - 86400}}
    Path(room.FILE).write_text(json.dumps(kept), encoding="utf-8")
    room.load()
    room.let_go()
    assert room.late_combos(everything=True) == []                              # a gift of yesterday is no news today


def test_combos_without_a_number_of_their_own_are_told_apart_by_their_steps():
    combos, book = room.Combos(), lambda *steps: [event["count"] for step in steps for event in combos.step("luna|rose", False, *step, {"gift": "Rose"})]
    assert book((1, True), (2, True), (3, False)) == [3]
    assert book((1, True), (2, False)) == [2]                                    # the next one, smaller than the last
    assert book((4, True), (1, True)) == [4] and book((1, False)) == [1]          # the end of the first got lost


# ── Who a viewer is ──────────────────────────────────────────────────────────


def heard(stage, message, kind):
    """What the app gets to know of a message, by the real library."""
    got = []
    original = engine.dispatch
    engine.dispatch = got.append
    try:
        stage.says(message)
        assert until(lambda: got)
    finally:
        engine.dispatch = original
    assert got[0]["type"] == kind
    return got[0]["roles"]


def test_the_library_alone_does_not_know_a_moderator_of_today():
    """If this fails the library has caught up, and tiktok._roles could ask it again."""
    from TikTokLive.proto.custom_proto import ExtendedUser
    assert not ExtendedUser.from_user(person("mo", admin=True, badges=[badge("ADMIN")])).is_moderator


def test_moderators_super_fans_and_the_fan_club_are_known_by_what_tiktok_sends(stage):
    go_live(stage)
    nobody = {"follower": False, "subscriber": False, "moderator": False, "fan_level": 0}
    assert heard(stage, join(person("a")), "join") == nobody
    assert heard(stage, join(person("b", admin=True)), "join") == {**nobody, "moderator": True}
    assert heard(stage, like(person("c", badges=[badge("ADMIN")]), 1, 1), "like") == {**nobody, "moderator": True}
    assert heard(stage, share(person("d", badges=[badge("SUBSCRIBER")])), "share") == {**nobody, "subscriber": True}
    assert heard(stage, join(person("e", badges=[badge("FANS", "12"), badge("USER_GRADE", "30")])), "join") == {**nobody, "fan_level": 12}
    assert heard(stage, chat(person("f", fan_level=7), "hi", UserIdentity(is_follower_of_anchor=True)), "chat") == {**nobody, "follower": True, "fan_level": 7}
    assert heard(stage, follow(person("g")), "follow") == {**nobody, "follower": True}                    # that is what a follow makes of a viewer


def test_the_badges_beside_a_name_are_those_of_tiktoks_chat(stage, client):
    """Read in a real LIVE: level and team stand before the name, the place among the gifters and the moderator's sign behind it."""
    go_live(stage)
    cdn = "https://p16-webcast.tiktokcdn.com/webcast-va/"
    names = {member.name.replace("BADGE_SCENE_TYPE_", ""): member.name for member in type(badge("ADMIN").scene_type)}
    right = next(member.name for member in type(drawn("ADMIN").position) if member.name.endswith("RIGHT"))
    worn = [badge(names["RANK_LIST"]), drawn(names["USER_GRADE"], words="26", sign=cdn + "grade.png", color="#BF2A19EE"), drawn(names["FANS"], words="Meli", sign=cdn + "fans.png", color="#80FF5E3A"),
            drawn(names["RANK_LIST"], right, pattern="No. 2", sign=cdn + "gifter.png", color="#66FE2C55"), drawn(names["ADMIN"], right, pattern="Moderator", sign=cdn + "mod.png", color="#803F3F3F", style=12),
            drawn(names["USER_GRADE"], words="26", sign=cdn + "grade.png", color="#BF2A19EE"), drawn(names["ACTIVITY"], words="x", sign='http://evil.example/"onerror=', color="red;top:0")]
    stage.says(chat(person("mia", badges=worn), "hi"))
    assert until(lambda: client.get("/api/chat").get_json()["messages"])
    assert client.get("/api/chat").get_json()["messages"][0]["badges"] == [
        {"kind": "level", "side": "left", "text": "26", "icon": cdn + "grade.png", "color": "#2A19EEBF"},
        {"kind": "team", "side": "left", "text": "Meli", "icon": cdn + "fans.png", "color": "#FF5E3A80"},
        {"kind": "rank", "side": "right", "text": "No. 2", "icon": cdn + "gifter.png", "color": "#FE2C5566", "place": 2},
        {"kind": "moderator", "side": "right", "icon": cdn + "mod.png", "color": "#3F3F3F80"},      # the chat shows its sign without the word
        {"kind": "other", "side": "left", "text": "x"}]


def test_a_damaged_row_never_takes_the_whole_chat_with_it(client):
    deep = "[" * 100_000
    odd = [deep, "[" * 980 + "]" * 980, '[{"kind":"rank","place":1e999}]', "[NaN]", '[{"kind":{"toString":1},"text":[1]}]', "5", "{}", "null", '[null, "x", {"kind":"level","text":"9","more":1}]']
    with app.app_context():
        db.session.add_all(ChatMessage(username=f"v{number}", nickname="V", message="hi", badges=text) for number, text in enumerate(odd))
        db.session.commit()
    answer = client.get("/api/chat")
    assert answer.status_code == 200 and "Infinity" not in answer.get_data(as_text=True) and "NaN" not in answer.get_data(as_text=True)
    assert [row["badges"] for row in reversed(answer.get_json()["messages"])] == [[], [], [{"kind": "rank"}], [], [{}], [], [], [], [{"kind": "level", "text": "9"}]]


def test_the_badge_of_the_fan_club_alone_makes_a_member(stage):
    """A badge without a level that can be read: "Fan Club members" from level 1 on includes its owner."""
    go_live(stage)
    assert heard(stage, join(person("a", badges=[badge("FANS")])), "join")["fan_level"] == 1
    assert heard(stage, join(person("b", badges=[badge("USER_GRADE", "30")])), "join")["fan_level"] == 0


def test_a_moderators_only_rule_runs_when_a_moderator_joins(stage, api, run_now):
    rule = api.post("/api/actions", {"name": "Fanfare", "trigger_type": "join", "trigger": {"who": "moderators"}, "action_type": "coins", "action": {"amount": 5}})["rule"]["id"]
    ran = lambda: next(r for r in api.get("/api/actions")["rules"] if r["id"] == rule)["last"]        # noqa: E731
    go_live(stage)
    stage.says(join(person("guest")))
    settle(); time.sleep(0.1)
    assert ran() is None
    stage.says(chat(person("mo"), "hello", UserIdentity(is_moderator_of_anchor=True)), join(person("mo")))     # said with the chat message only
    assert until(ran)


def test_what_a_chat_message_said_counts_until_the_next_one_says_otherwise():
    mod, plain = {"moderator": True}, {"moderator": False}
    assert session.roles_of("mo", mod, True)["moderator"] and session.roles_of("mo", plain, False)["moderator"]
    assert not session.roles_of("mo", plain, True)["moderator"] and not session.roles_of("mo", plain, False)["moderator"]


def test_the_fan_club_is_an_audience_everywhere(api, monkeypatch):
    from tiknova import actions, giveaway, songs, tts
    member, other = {"fan_level": 9}, {"fan_level": 2, "follower": True, "subscriber": True}
    assert actions._audience_ok("fan_club", member, fan_level=5) and not actions._audience_ok("fan_club", other, fan_level=5)
    assert tts._allowed("fan_club", member, fan_level=5) and not tts._allowed("fan_club", other, fan_level=5) and tts._allowed("fan_club", {"moderator": True})
    assert songs._may_request("fan_club", member, 5) and not songs._may_request("fan_club", other, 5)
    api.post("/api/giveaway/config", {"who": "fan_club", "fan_level": 5, "word": "!win"})
    api.post("/api/giveaway/open")
    api.sim(type="chat", message="!win", username="old", fan_level=9)
    api.sim(type="chat", message="!win", username="young", fan_level=2)
    with app.app_context():
        assert giveaway.public()["count"] == 1 and giveaway.public()["refused"] == {"fan_club": 1}
    assert api.post("/api/tts/config", {"permissions": "fan_club", "fan_level": 5})["config"]["fan_level"] == 5
    assert api.post("/api/songs/config", {"who": "fan_club", "fan_level": 5})["config"]["who"] == "fan_club"
    rule = api.post("/api/actions", {"trigger_type": "chat", "trigger": {"who": "fan_club", "fan_level": 5, "keyword": "hi"}, "action_type": "coins", "action": {"amount": 1}})["rule"]
    assert (rule["trigger"]["who"], rule["trigger"]["fan_level"]) == ("fan_club", 5)
    assert actions.normalize_trigger("chat", {"keyword": "hi"})["fan_level"] == 1                            # a rule from an earlier version


# ── Followers, likes and goals ───────────────────────────────────────────────


def dispatch(kind, username, **data):
    engine.dispatch(engine.make_event(kind, username, **data))


def goal_values(api):
    return {goal["name"]: goal["current_value"] for goal in api.get("/api/goals")["goals"]}


def test_one_viewer_who_follows_again_and_again_counts_once(api, run_now):
    api.post("/api/goals", {"name": "Fans", "goal_type": "follow", "target_value": 100})
    api.post("/api/timer/config", {"default_seconds": 600, "add_follow": 30})
    api.post("/api/economy/config", {"coins_per_follow": 20})
    rule = api.post("/api/actions", {"trigger_type": "follow", "trigger": {}, "action_type": "chat", "action": {"text": "Hi {user}"}})["rule"]["id"]
    api.post("/api/timer/reset"); api.post("/api/timer/start")
    for _ in range(3):
        dispatch("follow", "luna")
    dispatch("follow", "mia")
    assert goal_values(api) == {"Fans": 2} and session.followers == 2
    assert 655 <= api.get("/api/timer")["timer"]["remaining"] <= 660
    assert [user["coins"] for user in api.get("/api/economy/users")["users"]] == [20, 20]
    assert len(api.get("/api/events")["events"]) == 4 and said("Hi luna") == 3                # still shown, and rules have a pause per viewer of their own
    api.post("/api/stats/reset")
    dispatch("follow", "luna")
    assert session.followers == 0 and goal_values(api) == {"Fans": 2}
    api.sim(type="follow", username="tester"); api.sim(type="follow", username="tester")       # a test does what the button says
    assert session.followers == 2 and rule


def test_the_like_goal_keeps_up_with_the_number_viewers_see(api):
    api.post("/api/goals", {"name": "Since I am here", "goal_type": "like", "target_value": 100000})
    api.post("/api/goals", {"name": "This stream", "goal_type": "like", "target_value": 100000, "each_stream": True})
    dispatch("like", "luna", count=10, total=1010)                                              # a thousand were there before
    assert session.likes == 1010 and goal_values(api) == {"Since I am here": 10, "This stream": 1010}
    dispatch("like", "luna", count=5, total=1500)                                               # 485 came in messages that never arrived
    assert session.likes == 1500 and goal_values(api) == {"Since I am here": 500, "This stream": 1500}
    dispatch("like", "mia", count=4, total=1498)                                                # out of order: they are in the number already
    dispatch("like", "mia", count=1, total=1501)
    assert session.likes == 1501 and goal_values(api) == {"Since I am here": 501, "This stream": 1501}


def test_likes_of_the_test_button_always_move_the_goal(api):
    """TikTok's total was ahead of the likes that were heard, and a test like was taken for one of those."""
    api.post("/api/goals", {"name": "Likes", "goal_type": "like", "target_value": 100000})
    api.sim(type="like", username="tester", count=20)
    assert session.likes == 20 and goal_values(api) == {"Likes": 20}
    dispatch("like", "luna", count=10, total=1010)
    dispatch("like", "luna", count=10, total=1510)                                              # 490 of them never arrived
    assert session.likes == 1530 and goal_values(api) == {"Likes": 530}
    api.sim(type="like", username="tester", count=100)
    assert session.likes == 1630 and goal_values(api) == {"Likes": 630}
    dispatch("like", "luna", count=10, total=1520)
    assert session.likes == 1640 and goal_values(api) == {"Likes": 640}


def test_after_a_reset_likes_really_start_at_zero(api):
    dispatch("like", "luna", count=10, total=1010)
    assert api.post("/api/stats/reset")["stats"]["likes"] == 0
    dispatch("like", "luna", count=3, total=1020)
    assert session.likes == 10
    session.reset()
    api.post("/api/stats/reset")                                                                # before TikTok has named any number
    dispatch("like", "luna", count=3, total=5000)
    assert session.likes == 3


def test_goals_of_one_stream_start_again_and_the_others_go_on(api, stage):
    api.post("/api/goals", {"name": "Today", "goal_type": "gift", "target_value": 10, "on_complete": "raise", "each_stream": True})
    api.post("/api/goals", {"name": "For ever", "goal_type": "follow", "target_value": 1000, "current_value": 812})
    go_live(stage)
    stage.says(gift(person("luna"), count=25))
    assert until(lambda: goal_values(api)["Today"] == 25)
    stage.drops()
    assert until(lambda: stage.signed == 2 and tiktok.status()["state"] == "connected")
    settle()
    assert goal_values(api) == {"Today": 25, "For ever": 812}                                   # the same stream
    stage.room += 1
    stage.drops()
    assert until(lambda: goal_values(api)["Today"] == 0)
    today = next(goal for goal in api.get("/api/goals")["goals"] if goal["name"] == "Today")
    assert today["target_value"] == 10 and goal_values(api)["For ever"] == 812
    assert until(lambda: stage.announced == ["nova", "nova"])


def test_all_goals_can_be_set_back_at_once(api):
    for name in ("A", "B"):
        api.post("/api/goals", {"name": name, "goal_type": "custom", "target_value": 10, "current_value": 7})
    assert [goal["current_value"] for goal in api.post("/api/goals/reset")["goals"]] == [0, 0]
    page = (ROOT / "static/js/dashboard/goals.js").read_text(encoding="utf-8")
    assert re.search(r'TN\.on\("goals\.resetAll", async function \(\) \{\s*if \(!\(await TN\.confirm', page)     # one press alone wipes nothing


def test_goals_of_an_earlier_version_do_not_start_again_by_themselves():
    with app.app_context():
        db.session.execute(db.text("ALTER TABLE goal_config DROP COLUMN each_stream"))
        db.session.execute(db.text("INSERT INTO goal_config (name, goal_type, target_value, current_value, active) VALUES ('Old', 'follow', 100, 42, 1)"))
        db.session.commit()
        ensure_schema()
        goals.new_stream()
        goal = GoalConfig.query.one()
        assert goal.current_value == 42 and goals.serialize(goal)["each_stream"] is False


# ── A restart in the middle of a live ────────────────────────────────────────


def restart():
    """TikNova closes and starts again."""
    tiktok.shut_down()
    kept = Path(room.FILE).read_text(encoding="utf-8")
    room.forget()
    session.reset()
    Path(room.FILE).write_text(kept, encoding="utf-8")
    room.load()


def test_a_restart_in_the_middle_of_a_live_goes_on_where_it_was(stage, api):
    api.post("/api/goals", {"name": "Likes", "goal_type": "like", "target_value": 100000, "each_stream": True})
    go_live(stage)
    latest = [chat(person("luna", "Luna"), "!song please"), gift(person("mia"), count=5, group=3), follow(person("mia"))]
    stage.says(*latest, like(person("luna"), 10, 500), gift(person("leo"), count=8, end=False, group=4))
    assert until(lambda: session.likes == 500 and session.gifts == 5)
    started = session.started_at
    restart()
    assert session.gifts == 0
    stage.first = [*latest, gift(person("leo"), count=9, group=4), like(person("luna"), 1, 700)]
    go_live(stage)
    assert until(lambda: session.likes == 700)
    assert session.gifts == 14 and session.followers == 1 and session.user_diamonds == {"mia": 5, "leo": 9}      # eight were counted at the end, the ninth now
    assert said("!song please") == 1 and session.started_at == started and "luna" in session.profiles
    assert stage.announced == ["nova"] and goal_values(api) == {"Likes": 700}


def test_after_a_restart_another_stream_is_another_stream(stage):
    go_live(stage)
    stage.says(gift(person("mia"), count=5))
    assert until(lambda: session.gifts == 5)
    restart()
    stage.room += 1
    go_live(stage)
    assert session.gifts == 0 and until(lambda: len(stage.announced) == 2)


def test_going_back_to_a_stream_does_not_announce_it_again(stage):
    go_live(stage)
    own = stage.room
    stage.room += 5
    go_live(stage, "somebody.else")
    stage.room = own
    go_live(stage)
    assert until(lambda: len(stage.announced) == 2) and not until(lambda: len(stage.announced) > 2, 0.4)
    assert stage.announced == ["nova", "somebody.else"]


def test_counters_set_to_zero_after_a_restart_stay_at_zero(stage, api):
    go_live(stage)
    stage.says(gift(person("mia"), count=5))
    assert until(lambda: session.gifts == 5)
    restart()
    api.post("/api/stats/reset")
    go_live(stage)
    assert session.gifts == 0


def test_forgetting_all_viewers_forgets_those_of_the_last_stream(stage, api):
    go_live(stage)
    stage.says(gift(person("mia"), count=5))
    assert until(lambda: session.gifts == 5)
    settle()
    api.post("/api/economy/reset", {"everything": True})
    assert session.gifts == 5                                                                   # a live that is running goes on
    tiktok.disconnect()
    api.post("/api/economy/reset", {"everything": True})
    room.save()
    assert session.gifts == 0 and "mia" not in Path(room.FILE).read_text(encoding="utf-8")


def test_the_stream_is_written_down_now_and_then_and_a_broken_file_is_no_harm(stage, monkeypatch):
    go_live(stage)
    stage.says(gift(person("mia"), count=5))
    assert until(lambda: session.gifts == 5 and not tiktok._events.unfinished_tasks)
    assert room.save(due=True) is False                                                         # not that often
    monkeypatch.setattr(room, "SAVE_SECONDS", 0)
    assert room.save(due=True) is True and room.save(due=True) is False                          # and only if there is something new
    assert json.loads(Path(room.FILE).read_text(encoding="utf-8"))["session"]["gifts"] == 5
    room.forget()
    for broken in ("", "{", "[]", '{"room": "1"}'):
        Path(room.FILE).write_text(broken, encoding="utf-8")
        room.load()
    assert os.path.dirname(room.FILE) == paths.DATA_DIR


def test_every_way_out_of_tiknova_writes_the_stream_down(monkeypatch):
    from tiknova import misc, updater
    with monkeypatch.context() as broken:
        broken.setattr(room, "save", lambda: 1 / 0)
        tiktok.shut_down()                                                                      # nothing keeps TikNova from closing
    done = []
    monkeypatch.setattr(tiktok, "shut_down", lambda: done.append("written"))
    for module, leave in ((misc, misc._quit_now), (updater, updater._quit)):
        monkeypatch.setattr(module.os, "_exit", lambda _code: done.append("closed"))
        leave()
    assert done == ["written", "closed"] * 2
    assert re.search(r"server\.tiktok\.shut_down\(\)\n\s*state\.finish\(\)[^\n]*\n\s*server\.save_everything\(\)\n\s*updater\.let_it_finish\(\)\n\s*logger\.info\(\"TikNova shut down", (ROOT / "app.py").read_text(encoding="utf-8"))


def test_closing_the_window_writes_the_stream_down(monkeypatch):
    """On a Mac, Cmd+Q ends the program inside the window toolkit: what stands after webview.start() never runs."""
    import sys

    import app as program

    class Hook(list):
        def __iadd__(self, handler):
            self.append(handler)
            return self
    window = SimpleNamespace(width=1280, height=800, x=10, y=10, events=SimpleNamespace(shown=Hook(), closing=Hook(), closed=Hook()), localization={})
    written = []

    def start(**_how):
        for close in window.events.closing:
            close()
        assert written == ["written"]
    monkeypatch.setitem(sys.modules, "webview", SimpleNamespace(settings={}, screens=[], windows=[], create_window=lambda *_a, **_k: window, start=start))
    monkeypatch.setattr(room, "save", lambda: written.append("written"))
    monkeypatch.setattr(program.time, "sleep", lambda _seconds: None)
    assert program._open_window("http://127.0.0.1/", SimpleNamespace(update=lambda *_a: None, close=lambda: None)) is True


# ── The signing service and what the streamer reads ──────────────────────────


def made(monkeypatch):
    monkeypatch.setattr(tiktok, "_build_client", BUILD)
    return tiktok._build_client(SimpleNamespace(username="nova", stopped=False, on_connect=None, on_gift=None, on_end=None))


def test_the_signing_service_has_to_prove_who_it_is(monkeypatch, tmp_path):
    """The address of the messages and the gifts comes from there."""
    import asyncio
    import ssl
    import subprocess
    monkeypatch.setenv("NO_PROXY", "localhost")              # read when the client is made
    monkeypatch.setenv("SIGN_API_KEY", "secret")             # the library would take it
    client = made(monkeypatch)
    assert client.web.signer.sign_api_key is None
    web = client.web.signer.sdk_client.get_async_httpx_client()
    assert web._transport._pool._ssl_context.verify_mode == ssl.CERT_REQUIRED and web._transport._pool._ssl_context.check_hostname
    assert "X-Api-Key" not in web.headers and web.headers["User-Agent"].startswith("TikTokLive.py/") and str(web.base_url).startswith("https://") and web.timeout.read == tiktok.SIGN_TIMEOUT
    # and tried out: a server with a certificate of its own making
    pair = tmp_path / "pair.pem"
    made_it = subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", str(pair), "-out", str(tmp_path / "cert.pem")], capture_output=True, check=False)
    if made_it.returncode:
        pytest.skip("no openssl here")
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(tmp_path / "cert.pem", pair)
    read = []

    async def ask():
        import httpx

        async def answer(reader, writer):
            read.append(await reader.read(2000))
            writer.close()
        server = await asyncio.start_server(answer, "127.0.0.1", 0, ssl=context)
        with pytest.raises(httpx.ConnectError, match="(?i)certificate"):
            await web.get(f"https://localhost:{server.sockets[0].getsockname()[1]}/", headers={"X-Something": "secret"})
        server.close()
    asyncio.run(ask())
    assert not any(b"secret" in part for part in read)


def test_nobody_is_asked_for_a_key(api):
    assert "sign_api_key" not in json.dumps(api.get("/api/settings"))
    api.post("/api/settings", {"sign_api_key": "secret"})
    with app.app_context():
        assert "sign_api_key" not in cfg_get("tiktok")
    for name in ("static/js/dashboard/settings.js", "templates/dashboard/settings.html"):
        assert not re.search("sign.?key|api.?key", (ROOT / name).read_text(encoding="utf-8"), re.I), name


def test_every_failure_has_a_sentence_for_the_streamer(monkeypatch):
    import httpx
    from TikTokLive.client import errors
    from TikTokLive.client.web.routes.fetch_is_live import MissingRoomIdInResponse
    from TikTokLive.client.web.routes.fetch_room_id_live_html import FailedParseRoomIdError
    reason = errors.SignAPIError.ErrorReason

    def answer(status, **headers):
        return httpx.Response(status, headers=headers, request=httpx.Request("GET", "https://api.eulerstream.com/"))
    say = lambda error: tiktok._describe(error)[1]                                             # noqa: E731
    assert tiktok._describe(errors.UserOfflineError())[:2] == ("offline", "")
    unreadable = {say(json.JSONDecodeError("Expecting value", "", 0)), say(FailedParseRoomIdError("x")), say(MissingRoomIdInResponse("x")), say(KeyError("message"))}
    away = {say(httpx.ConnectError("[Errno -2] Name or service not known")), say(httpx.ReadTimeout("")), say(ConnectionResetError(104, "reset"))}
    silent = {say(errors.SignAPIError(reason.CONNECT_ERROR, "x")), say(errors.UnexpectedSignatureError("x", response=answer(500))), say(errors.SignatureMissingTokensError("x", response=answer(200)))}
    refused = {say(errors.SignAPIError(reason.SIGN_NOT_200, "x", response=answer(401))), say(errors.PremiumEndpointError("x", api_message="no", response=answer(200)))}
    unknown = {say(TypeError("int() argument must be a string, not 'NoneType'")), say(RuntimeError("weird"))}
    groups = [unreadable, away, silent, refused, unknown]
    assert all(len(group) == 1 for group in groups) and len(set.union(*groups)) == 5
    for group in groups:
        for text in group:
            assert not re.search(r"Errno|argument|Exception|TikTokLive|None", text) and text.endswith(".")
            assert tiktok._in_minutes(text, 60) == text and tiktok._in_minutes(text, 240).endswith(" The next try follows by itself in 4 min.")      # "shortly" would not be true
    catalogue = json.loads((ROOT / "static/i18n/_texts.json").read_text(encoding="utf-8"))
    assert set(tiktok.IN_MINUTES) | set(tiktok.IN_MINUTES.values()) <= set(catalogue) and tiktok._in_minutes("The stream ended.", 240) == "The stream ended."
    with monkeypatch.context() as other:                                                                       # another program has its own words for it
        other.setattr(tiktok, "host", SimpleNamespace(words={tiktok.IN_MINUTES[tiktok.DROPPED]: "The game waits {0} min."}.get))
        assert tiktok._in_minutes(tiktok.DROPPED, 300) == "The game waits 5 min."
    from TikTokLive.client.errors import SignatureRateLimitError
    limit = lambda **headers: SignatureRateLimitError(None, "try again in %s seconds.", response=answer(429, **{"RateLimit-Remaining": "0"}, **headers))      # noqa: E731
    assert tiktok._describe(limit(**{"RateLimit-Reset": str(int(time.time()) + 90)}))[2] in range(85, 95)      # a moment, as the library says …
    assert tiktok._describe(limit(**{"RateLimit-Reset": "40"}))[2] == 41                                       # … or seconds, as the standard says
    for off in (-12 * 3600, -3600, 3600):                                                                      # and this computer's clock is wrong
        there = time.time() + off
        assert tiktok._describe(limit(**{"RateLimit-Reset": str(int(there) + 45), "Date": formatdate(there, usegmt=True)}))[2] in range(45, 48), off
    assert tiktok._describe(limit(**{"RateLimit-Reset": str(int(time.time()) + 90), "Date": "some day"}))[2] in range(85, 95)
    often = "Too many connections to TikTok in a short time. The next try follows by itself in {} min."
    assert tiktok._describe(limit(**{"Retry-After": "39600"}))[1:] == (often.format(60), 3600) and tiktok._describe(limit(**{"Retry-After": "3600"}))[1:] == (often.format(60), 3601)
    assert tiktok._describe(limit())[1:] == (often.format(5), tiktok.RETRY_RATE_LIMIT)


def test_what_went_wrong_reaches_the_dashboard_without_technical_words(stage):
    stage.error = RuntimeError("[Errno 7] something only a programmer understands")
    tiktok.connect("nova")
    assert until(lambda: tiktok.status()["state"] == "error")
    assert "Errno" not in tiktok.status()["error"] and "App Logs" in tiktok.status()["error"]


# ── Gifts: the list, the spelling, the guests ────────────────────────────────


def test_tiktoks_own_gift_list_fills_the_catalogue(stage, api):
    from TikTokLiveProto.v3.webcast.model import Gift, base
    rows = [Gift(name="Rose", diamond_count=1, image=base.ImageModel(url_list=["https://example.test/rose.png"])), Gift(name="Lion", diamond_count=29999)]
    for gift_ in rows:
        assert {"name", "diamond_count", "image"} <= set(type(gift_).__dataclass_fields__)      # what the app looks for is what the library calls it
    rows = [{"name": g.name, "diamond_count": g.diamond_count, "image": {"url_list": list(g.image.url_list)} if g.image else None, "id": 1} for g in rows]
    stage.gifts = {"gifts": rows[:1], "pages": [{"page_name": "Gifts", "gifts": rows}]}
    with app.app_context():
        gifts.remember("Rose", "https://example.test/seen-on-stream.png", 1)
    go_live(stage)
    assert until(lambda: len(api.get("/api/gifts")["gifts"]) == 2)
    assert api.get("/api/gifts")["gifts"] == [{"name": "Rose", "coins": 1, "image_url": "https://example.test/seen-on-stream.png"}, {"name": "Lion", "coins": 29999, "image_url": ""}]
    assert gifts.list_is_due() is False


def test_a_gift_list_that_does_not_come_changes_nothing(stage, api):
    from TikTokLive.client.web.routes.fetch_gift_list import FailedFetchGiftListError
    stage.gifts = FailedFetchGiftListError("blocked")
    go_live(stage)
    stage.says(gift(person("luna")))
    assert until(lambda: session.gifts == 1) and tiktok.status()["state"] == "connected"
    with app.app_context():
        assert gifts.learn({"weird": [1, None, {"name": 5}]}) == 0
        for broken in ({"gifts": [{"name": "A", "diamond_count": None}]}, {"gifts": [{"name": f"Gift {n}", "diamond_count": n + 1} for n in range(gifts.LIST_LEAST - 1)]}):
            assert gifts.learn(broken) and cfg_get("gift_list") == {}                            # half an answer: it is asked for again, not in three days


def test_the_gift_list_comes_without_a_live(stage, api, sockets, monkeypatch):
    """Whoever sets up a game in the afternoon sees names, prices and pictures as well."""
    monkeypatch.setattr(gifts, "LIST_LEAST", 1)
    closed, close = [], tiktok._close

    async def closes(client):
        closed.append(client)
        await close(client)
    monkeypatch.setattr(tiktok, "_close", closes)
    stage.live, stage.gifts = False, {"gifts": [{"name": "Rose", "diamond_count": 1, "is_global_gift": True}]}
    page = sockets("dashboard")
    assert api.post("/api/gifts/refresh")["asked"] is True
    assert until(lambda: api.get("/api/gifts")["gifts"]) == [{"name": "Rose", "coins": 1, "image_url": ""}]
    assert until(lambda: not state._jobs) and len(closed) == 1 and closed[0].web.httpx_client.is_closed
    assert ("gift_catalog", {"gifts": 1}) in page.events()
    assert tiktok.status()["state"] == "idle" and not stage.asked and not stage.signed          # no stream was looked for
    assert api.post("/api/gifts/refresh")["asked"] is False                                     # it is there for three days
    with app.app_context():
        cfg_set("gift_list", {"at": time.time() - gifts.LIST_SECONDS - 1})
    assert api.post("/api/gifts/refresh")["asked"] is False                                     # asked a moment ago
    gifts._asked_at -= gifts.CLICK_SECONDS
    assert api.post("/api/gifts/refresh")["asked"] is True and until(lambda: not state._jobs)   # or it would ask the real TikTok, in the middle of the next test


def test_a_gift_list_that_did_not_come_is_asked_for_again(stage, api):
    """Until 2.4.2 one failed try kept the list away for a whole day."""
    stage.gifts = RuntimeError("blocked")
    assert api.post("/api/gifts/refresh")["asked"] is True and until(lambda: not state._jobs)
    assert api.get("/api/gifts")["gifts"] == [] and api.post("/api/gifts/refresh")["asked"] is False
    gifts._asked_at -= gifts.CLICK_SECONDS
    assert gifts.list_is_due()                                                                  # who looked at gifts before the LIVE has not used up the try that comes with it
    gifts._asked_at -= gifts.CLICK_SECONDS
    assert not gifts.list_is_due()                                                              # by itself not every minute …
    stage.gifts = {"gifts": [{"name": "Rose", "diamond_count": 1}]}
    assert api.post("/api/gifts/refresh")["asked"] is True and until(lambda: api.get("/api/gifts")["gifts"])
    gifts._asked_at -= gifts.CLICK_SECONDS
    gifts._tried_at -= gifts.RETRY_SECONDS
    assert gifts.list_is_due()                                                                  # … but every hour


def test_closing_does_not_wait_for_the_gift_list(api, monkeypatch):
    """The window is gone, and TikTok hangs: the app is not to stay open for half a minute."""
    async def hangs():
        await asyncio.sleep(30)
    monkeypatch.setattr(tiktok, "_gift_list", hangs)
    assert api.post("/api/gifts/refresh")["asked"] is True and until(lambda: tiktok._reading)
    began = time.monotonic()
    tiktok.shut_down()                                                                          # as app.py does it
    state.finish(10)
    assert time.monotonic() - began < 5 and not state._jobs and not tiktok._reading
    tiktok.shut_down()                                                                          # with nothing under way


def test_a_name_that_stands_in_the_list_with_two_prices_has_the_one_of_the_gift_sold_everywhere(api):
    car = lambda coins, everywhere: {"name": "Sports Car", "diamond_count": coins, "is_global_gift": everywhere}      # noqa: E731
    with app.app_context():
        for rows in ([car(7000, True), car(4999, False)], [car(4999, False), car(7000, True)]):
            assert gifts.learn({"gifts": rows, "pages": [{"gifts": rows}]}) == 1 and gifts.price("sports car") == 7000
        for rows in ([12000, 1], [1, 12000]):                                                   # both are sold everywhere: the cheap one must not make the dear one cheap
            gifts.learn({"gifts": [{"name": "Red Lightning", "diamond_count": coins, "is_global_gift": True} for coins in rows]})
            assert gifts.price("Red Lightning") == 12000
        gifts.remember("Red Lightning", "", 1)
        assert gifts.price("Red Lightning") == 12000
        gifts.learn({"gifts": [{"name": "Red Lightning", "diamond_count": 9000}]})
        assert gifts.price("Red Lightning") == 9000                                             # TikTok's list can lower a price, a gift on a stream cannot


def test_gifts_for_a_guest_can_be_left_out(stage, api, run_now):
    api.post("/api/goals", {"name": "Coins", "goal_type": "gift", "target_value": 1000})
    rule = {"trigger_type": "gift", "trigger": {}, "action_type": "chat", "action": {"text": "Thanks {user}"}}
    api.post("/api/actions", rule)
    go_live(stage)
    stage.says(gift(person("luna"), count=2, to=person("Nova")), gift(person("mia"), count=3, to=person("guest", "The Guest")))
    assert until(lambda: session.gifts == 5)
    settle()
    assert goal_values(api) == {"Coins": 5}                                                     # as before: every gift counts
    api.post("/api/settings", {"guest_gifts": False})
    stage.says(gift(person("mia"), count=3, to=person("guest", "The Guest")), gift(person("luna"), count=1, to=person("nova")))
    assert until(lambda: session.gifts == 6)
    settle()
    assert goal_values(api) == {"Coins": 6} and until(lambda: said("Thanks Luna") == 2) and said("Thanks Mia") == 1
    shown = [event["data"] for event in api.get("/api/events")["events"]]
    assert len(shown) == 4 and [data["to_guest"] for data in shown if data["to_guest"]] == [{"username": "guest", "nickname": "The Guest"}] * 2
    assert api.get("/api/settings")["guest_gifts"] is False


def test_a_gift_that_does_not_count_shows_to_the_streamer_only(api, sockets):
    """Left out means the camera frame and the buddies in OBS do not celebrate it either; the dashboard and the dock list it."""
    dashboard, dock, overlay = sockets("dashboard"), sockets("dock"), sockets("frame")
    seen = lambda page: [data["username"] for name, data in page.events() if name == "live_event"]     # noqa: E731
    api.post("/api/settings", {"guest_gifts": False})
    dispatch("gift", "mia", gift="Boat Party", diamonds=5, count=1, to_guest={"username": "guest", "nickname": "Guest"})
    assert (seen(dashboard), seen(dock), seen(overlay)) == (["mia"], ["mia"], [])
    assert [gift_["name"] for gift_ in api.get("/api/gifts")["gifts"]] == ["Boat Party"]        # seen is seen
    dispatch("gift", "leo", gift="Rose", diamonds=1, count=1)
    assert (seen(dashboard), seen(dock), seen(overlay)) == (["leo"], ["leo"], ["leo"])
    page = (ROOT / "templates/dock.html").read_text(encoding="utf-8")
    assert "guest: e.data.to_guest" in page and "guest: e.to_guest" in page and '"sent {0} to {1}"' in page


def test_a_gift_picture_from_another_server_is_the_same_picture(monkeypatch):
    """TikTok names its picture servers in turn. With TikTok's whole list in it, writing the catalogue down for every gift takes its time."""
    written = []
    with app.app_context():
        gifts.remember("Rose", "https://p16.example.test/img/rose~x.webp", 1)
        monkeypatch.setattr(gifts, "cfg_set", lambda *what: written.append(what))
        gifts.remember("Rose", "https://p19.example.test/img/rose~x.webp", 1)
        gifts.remember("Rose", "", 1)
        assert not written
        gifts.remember("Rose", "https://p16.example.test/img/new-rose~x.webp", 1)
        assert len(written) == 1


# ── Profile pictures ─────────────────────────────────────────────────────────


@pytest.fixture()
def pictures(monkeypatch):
    """The folder with the pictures, empty, and a note of what was fetched."""
    fetched = []

    def get(url, timeout):
        fetched.append(url)
        return SimpleNamespace(status_code=200 if "gone" not in url else 403, content=url.encode())
    monkeypatch.setattr(state, "requests", SimpleNamespace(get=get, RequestException=Exception))
    monkeypatch.setattr(state, "run_async", lambda fn, *args: fn(*args))
    state.forget_avatars()
    yield fetched
    state.forget_avatars()


def test_a_new_profile_picture_replaces_the_old_one(pictures):
    link = "https://p16.example.test/{}.jpg".format
    dispatch("chat", "luna", avatar_url=link("one"), message="hi")
    dispatch("chat", "luna", avatar_url=link("two"), message="hi again")
    assert pictures == [link("one")]                                                            # not with every message
    path = state._avatar_file("luna")
    first = state.avatar_for("luna", None)
    os.utime(path, (time.time() - 8 * 86400,) * 2)
    state._avatar_tried.clear()
    dispatch("like", "luna", avatar_url=link("three"))
    assert pictures == [link("one"), link("three")] and Path(path).read_bytes() == link("three").encode()
    assert first.startswith("/avatars/luna.jpg?v=") and state.avatar_for("luna", None) != state.avatar_for("luna", None).split("?")[0]


def test_a_picture_that_cannot_be_fetched_is_not_asked_for_with_every_like(pictures):
    for _ in range(5):
        dispatch("like", "luna", avatar_url="https://p16.example.test/gone.jpg")
    assert len(pictures) == 1


def test_who_only_looks_in_leaves_no_picture(pictures, api):
    dispatch("join", "passer.by", avatar_url="https://p16.example.test/x.jpg")
    api.get("/api/stats"); api.get("/api/stats/top?by=here")
    assert not pictures and session._person("passer.by")["avatar_url"] == "https://p16.example.test/x.jpg"


def test_pictures_nobody_needs_any_more_are_deleted(pictures, api):
    from datetime import timedelta

    from tiknova.core import now
    old = time.time() - 90 * 86400
    with app.app_context():
        db.session.add_all([Viewer(username="regular", last_seen=now()), Viewer(username="gone", last_seen=now() - timedelta(days=90)),
                            Viewer(username="best", last_seen=now() - timedelta(days=90), total_gifts_coins=5000)])
        db.session.add_all([Viewer(username=f"top{i}", last_seen=now(), coins=1000, total_earned=1000, total_gifts_coins=1000) for i in range(100)])
        db.session.commit()
    for name in ("regular", "gone", "best", "stranger", "new"):
        Path(state._avatar_file(name)).write_bytes(b"x")
        if name != "new":
            os.utime(state._avatar_file(name), (old, old))
    with app.app_context():
        engine._tidy_avatars()
    assert sorted(os.listdir(paths.AVATARS_DIR)) == ["best.jpg", "new.jpg", "regular.jpg"]
    api.post("/api/economy/reset", {"everything": True})
    assert until(lambda: os.listdir(paths.AVATARS_DIR) == []) or not os.listdir(paths.AVATARS_DIR)


# ── When TikNova falls behind ────────────────────────────────────────────────


def test_events_that_have_to_wait_are_worth_a_line(monkeypatch, api, caplog):
    monkeypatch.setattr(tiktok, "_delay", {"told": time.monotonic() - 100, "slowest": 0.0, "kind": ""})
    tiktok._watch_delay(0.1, 0.02, "chat")
    tiktok._watch_delay(0.2, 6.5, "gift")
    assert not caplog.records
    tiktok._watch_delay(6.4, 0.01, "chat")
    tiktok._watch_delay(6.5, 0.01, "chat")                                                      # said once a minute
    assert len(caplog.records) == 1 and "waited 6.4 seconds" in caplog.text and "a gift with 6.5 seconds" in caplog.text
    assert api.get("/api/status")["waiting"] == 0


# ── The pages ────────────────────────────────────────────────────────────────


def test_every_list_of_viewers_offers_what_the_server_understands():
    from tiknova import actions, giveaway, songs
    page = lambda name: (ROOT / "templates/dashboard" / name).read_text(encoding="utf-8")       # noqa: E731
    speech = re.search(r'data\.get\("permissions"\) in \(([^)]*)\)', (ROOT / "tiknova/tts.py").read_text(encoding="utf-8")).group(1)
    for name, field, known in (("_modals.html", "rule-who", actions.AUDIENCES), ("songs.html", "songs-who", songs.REQUESTERS), ("giveaway.html", "giveaway-who", giveaway.WHO),
                               ("tts.html", "tts-permissions", re.findall(r'"(\w+)"', speech))):
        options = dict(re.findall(r'<option value="(\w+)">([^<]+)</option>', re.search(rf'<select[^>]*id="{field}".*?</select>', page(name), re.S).group(0)))
        assert set(options) == set(known), name
        assert options["subscribers"] == "Super Fans (subscribers)" and options["fan_club"] == "Fan Club members"
    for name in ("tts", "songs", "giveaway"):
        assert f'id="{name}-fan-field"' in page(name + ".html") and f'TN.fanField("#{name}-fan-field")' in (ROOT / f"static/js/dashboard/{name}.js").read_text(encoding="utf-8")


def test_a_login_of_an_earlier_version_is_gone_from_the_disk_as_well():
    """Deleting a setting leaves its old text in the database file and in the one with the latest changes until something else takes the place."""
    from tiknova import chatbot
    files = [os.path.join(paths.DATA_DIR, name) for name in os.listdir(paths.DATA_DIR) if name.startswith("tiknova.db")]
    kept = lambda: any(b"secret-login" in Path(name).read_bytes() for name in files if os.path.exists(name))      # noqa: E731
    with app.app_context():
        cfg_set("chatbot", {"session_id": "secret-login " * 9, "seeded": True})
        db.session.execute(db.text("PRAGMA secure_delete = OFF"))                               # some systems have it on from the start
        assert kept()
        chatbot.seed_defaults()
    assert not kept()


def test_what_happens_to_an_answer_is_said_in_the_language_of_the_app():
    """The parts were put together first, and a sentence made of parts is in no catalogue."""
    page = (ROOT / "static/js/dashboard/translator.js").read_text(encoding="utf-8")
    assert '.map(function (what) { return TN.t(what); }).join(", ") || TN.t("only translated")' in page


def test_nothing_offers_to_write_into_the_tiktok_chat(api):
    for path in [*(ROOT / "templates").rglob("*.html"), *(ROOT / "static/js/dashboard").glob("*.js"), *(ROOT / "tiknova").glob("*.py")]:
        text = path.read_text(encoding="utf-8")
        assert "reply_chat" not in text and "send_room_chat" not in text and "chatbot-session" not in text, path.name
    assert "reply_chat" not in api.get("/api/translate/config")["config"]


def test_every_kind_that_costs_something_has_its_own_list_of_numbers():
    for number in range(room.MESSAGES):
        assert not room.seen(f"GiftEvent {number}")
    for number in range(3 * room.MESSAGES):
        assert not room.seen(f"LikeEvent {number}") and not room.seen(f"JoinEvent {number}")
    for number in range(room.MESSAGES):
        assert not room.seen(f"CommentEvent {number}") and not room.seen(f"FollowEvent {number}") and not room.seen(f"SubNotifyEvent {number}")
    assert all(room.seen(f"{kind} {number}") for kind in room.APART for number in (0, 1, room.MESSAGES - 1))
    assert room.seen(f"LikeEvent {3 * room.MESSAGES - 1}") and not room.seen("LikeEvent 0")
    assert not room.seen(f"GiftEvent {room.MESSAGES}") and not room.seen("GiftEvent 0"), "the oldest one goes"
    assert sum(map(len, room._known.values())) == 5 * room.MESSAGES


def test_the_numbers_outlive_a_restart_also_in_the_file_of_an_older_version_and_back():
    room.enter("7")
    for number in range(room.MESSAGES):
        room.seen(f"LikeEvent {number}")
    room.seen("GiftEvent 5"); room.seen("CommentEvent 6")
    room.save()
    kept = json.loads(Path(room.FILE).read_text(encoding="utf-8"))
    assert kept["messages"][-1] == "GiftEvent 5" and kept["messages"][-room.MESSAGES:].count("CommentEvent 6") == 1      # an older version keeps the last 4000
    kept["messages"] = ["GiftEvent 1", "LikeEvent 2", "JoinEvent 3", "CommentEvent 4", "RoomUserSeqEvent 5"]                 # what one has written
    room.forget()
    Path(room.FILE).write_text(json.dumps(kept), encoding="utf-8")
    room.load()
    assert all(room.seen(one) for one in kept["messages"]) and not room.seen("GiftEvent 2")
