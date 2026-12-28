"""The connection to TikTok when its messages come out of TikTok's own page (tiknova/livepage.py): which way is taken when, and that a gift counts
once whatever way it came. The listener and the library are the real ones. tests/test_livepage.py is about the page alone; tests/test_round2_tiktok.py
plays everything else over both ways."""
import asyncio
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

pytest.importorskip("TikTokLive")

from fake_tiktok import FakeTikTok, _common, _packed, chat, control, follow, gift, like, person, until  # noqa: E402
from made_up_live import ROOM, STRANGER, MadeUpLive, of  # noqa: E402
from TikTokLiveProto.v3.webcast.model import message as messages  # noqa: E402

import app as launcher  # noqa: E402
from tiknova import integrations, livepage, livepage_trial, misc, room, tiktok  # noqa: E402
from tiknova.core import ChatMessage, app, cfg_get  # noqa: E402
from tiknova.livepage import Page  # noqa: E402
from tiknova.state import session  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BUILD = tiktok._build_client
LUNA, MIA = person("luna"), person("mia")


@pytest.fixture()
def stage(monkeypatch):
    monkeypatch.setattr(tiktok, "_build_client", BUILD)
    monkeypatch.setattr(tiktok, "AFTER_DROP", (0.05, 0.1, 0.15, 0.2))
    monkeypatch.setattr(tiktok, "RETRY_OFFLINE", 0.3)
    monkeypatch.setattr(integrations, "announce_live", lambda _name: None)
    if not any(thread.name == "tiknova-events" for thread in threading.enumerate()):
        threading.Thread(target=tiktok._event_worker, name="tiknova-events", daemon=True).start()
    fake = FakeTikTok(monkeypatch, page=True)
    yield fake
    tiktok.disconnect()
    fake.close()


def go_live(fake, way="page"):
    tiktok.connect("nova")
    assert until(lambda: tiktok.status()["state"] == "connected" and fake.sockets), tiktok.status()
    assert tiktok.status()["way"] == way


def settled(what, seconds=8):
    return until(lambda: what() and not tiktok._events.unfinished_tasks, seconds)


def chats() -> list[str]:
    with app.app_context():
        return [row.message for row in ChatMessage.query.order_by(ChatMessage.id)]


def limit(seconds):
    import httpx
    from TikTokLive.client.errors import SignatureRateLimitError
    return SignatureRateLimitError(None, "%s", response=httpx.Response(429, headers={"RateLimit-Remaining": "0", "Retry-After": str(seconds)}, request=httpx.Request("GET", "https://example.test/")))


# ── Which way when ───────────────────────────────────────────────────────────


def test_the_page_is_asked_first_and_the_service_not_at_all(stage, api):
    go_live(stage)
    stage.says(chat(LUNA, "hello"), gift(LUNA, "Lion", coins=29999, combo=False))
    assert settled(lambda: session.gifts == 1) and chats() == ["hello"]
    stage.drops()
    assert until(lambda: stage.signed == 2 and tiktok.status()["state"] == "connected")
    assert stage.service == 0 and api.get("/api/status")["way"] == "page" and "reads TikTok's own page" in misc.about_this_copy()
    tiktok.disconnect()
    assert api.get("/api/status")["way"] == "" and "page" not in misc.about_this_copy()


def test_a_page_that_brings_nothing_costs_no_try(stage, caplog):
    """The library follows at once, and the page is left alone for ten minutes, however often the connection drops."""
    caplog.set_level("INFO")
    stage.closed_page = True
    go_live(stage, "service")
    assert stage.asked == 1 and stage.service == 1 and "TikTok's page brought no messages (not-loaded). The LIVE is read the way it was before." in caplog.text
    page = tiktok._listener.page
    assert page.helper is None and 590 < page.until - time.monotonic() <= 600
    assert "connected through EulerStream, the page: not-loaded" in misc.about_this_copy()
    stage.closed_page = False
    stage.drops()
    assert until(lambda: stage.service == 2 and tiktok.status()["state"] == "connected") and tiktok.status()["way"] == "service"
    page.until = 0                                       # the rest is over: the connection that holds is not cut for it, the next one asks the page
    time.sleep(0.3)
    assert stage.signed == 2 and tiktok.status()["way"] == "service"
    stage.drops()
    assert until(lambda: tiktok.status()["way"] == "page") and stage.service == 2


def test_after_a_drop_the_program_stays_and_after_the_live_it_goes(stage, monkeypatch):
    told = []
    monkeypatch.setattr(tiktok, "emit", lambda name, data, **_to: told.append((data["state"], data["way"])) if name == "tiktok_status" else None)
    go_live(stage)
    program = livepage.Helper.latest
    stage.drops()
    assert until(lambda: stage.signed == 2 and tiktok.status()["state"] == "connected")
    assert livepage.Helper.latest is program and not program.closed
    stage.live = False
    stage.says(control("STREAM_ENDED"))
    assert until(lambda: tiktok.status()["state"] == "offline" and program.closed) and tiktok.status()["way"] == ""
    assert {way for state, way in told if state in ("offline", "idle", "error")} == {""}, "nothing is read any more"
    stage.live, stage.room = True, stage.room + 1
    assert until(lambda: tiktok.status()["state"] == "connected") and livepage.Helper.latest is not program


def test_no_page_is_opened_while_nobody_is_live(stage):
    stage.live = False
    tiktok.connect("nova")
    assert until(lambda: stage.asked >= 3) and tiktok.status()["state"] == "offline" and livepage.Helper.latest is None
    stage.live = True
    assert until(lambda: tiktok.status()["state"] == "connected") and stage.service == 0


def test_a_live_that_is_over_without_a_word_closes_the_page_too(stage):
    go_live(stage)
    program, stage.live = livepage.Helper.latest, False
    stage.drops()
    assert until(lambda: tiktok.status()["state"] == "offline" and program.closed)


def test_a_silent_page_rests_and_the_library_is_next(stage, monkeypatch):
    monkeypatch.setattr(tiktok, "SILENCE", 0.5)
    monkeypatch.setattr(tiktok, "SILENCE_PER_HOUR", 1)
    go_live(stage)
    program = livepage.Helper.latest
    assert until(lambda: tiktok.status()["way"] == "service") and program.closed
    assert tiktok.page_failed() == "silent" and stage.service == 1


def test_a_silent_service_makes_the_page_due(stage, monkeypatch):
    """A signed connection that stands and brings nothing: the page rests for ten minutes, but it is the only other way there is."""
    monkeypatch.setattr(tiktok, "SILENCE", 0.5)
    stage.closed_page = True
    go_live(stage, "service")
    assert tiktok._listener.page.until > time.monotonic() + 500
    stage.closed_page = False
    assert until(lambda: tiktok.status()["way"] == "page") and stage.service == 1


def test_a_silent_service_is_given_up_when_the_rest_of_the_page_is_over_however_often_that_was(stage, monkeypatch):
    """The connections of an hour are used up. That holds as long as nobody but the service could be next."""
    monkeypatch.setattr(tiktok, "SILENCE", 0.5)
    monkeypatch.setattr(tiktok, "SILENCE_PER_HOUR", 0)
    stage.closed_page = True
    go_live(stage, "service")
    stage.closed_page, page = False, tiktok._listener.page
    assert not until(lambda: stage.signed > 1, 2.2) and tiktok.status()["way"] == "service"
    page.until = 0
    assert until(lambda: tiktok.status()["way"] == "page") and stage.service == 1


def test_a_very_quiet_live_does_not_use_up_the_connections_of_the_hour(stage, monkeypatch):
    monkeypatch.setattr(tiktok, "SILENCE", 0.2)
    monkeypatch.setattr(tiktok, "SILENCE_PER_HOUR", 2)
    stage.closed_page = True
    go_live(stage, "service")
    assert until(lambda: stage.service == 3, 12)
    assert not until(lambda: stage.service > 3, 3) and tiktok.status()["state"] == "connected"


@pytest.mark.parametrize("used_up", [False, True])
def test_a_computer_that_was_asleep_is_no_silence_of_the_page(stage, monkeypatch, caplog, used_up):
    """The page is loaded again, and neither rests nor uses up what the signing service allows."""
    caplog.set_level("INFO")
    now = SimpleNamespace(plus=0.0)
    monkeypatch.setattr(tiktok, "time", SimpleNamespace(time=lambda: time.time() + now.plus, monotonic=time.monotonic, sleep=time.sleep))
    if used_up:
        monkeypatch.setattr(tiktok, "SILENCE_PER_HOUR", 0)
    go_live(stage)
    time.sleep(1.2)
    for n in (2, 3):
        now.plus += 3600
        assert until(lambda: stage.signed == n and tiktok.status()["state"] == "connected"), tiktok.status()
        assert tiktok.status()["way"] == "page" and stage.service == 0 and tiktok._listener.page.failures == 0 and not tiktok._listener.renewed
        time.sleep(1.2)
    assert "Nothing came from TikTok for 360" in caplog.text and "the computer was asleep. Connecting again." in caplog.text
    now.plus += 200                                      # not long enough by itself, and then nothing comes any more, because the line has died meanwhile
    time.sleep(1.2)
    monkeypatch.setattr(tiktok, "SILENCE", 201)
    assert until(lambda: stage.signed == 4 and tiktok.status()["state"] == "connected") and tiktok._listener.page.failures == 0
    monkeypatch.setattr(tiktok, "SILENCE", 0.5)          # and what stays silent while the computer is awake is silent
    if not used_up:
        assert until(lambda: tiktok.status()["way"] == "service") and tiktok.page_failed() == "silent"


def test_the_page_goes_on_to_somebody_else_on_the_same_socket(stage):
    """Not one gift of a stranger's LIVE counts, and the own one is found again."""
    go_live(stage)
    stage.says(*of(stage.room, gift(LUNA, "Lion", coins=29999, combo=False)), *of(STRANGER, *(gift(MIA, "Lion", coins=29999, combo=False) for _ in range(19))), *of(stage.room, chat(LUNA, "ours")))
    assert settled(lambda: chats() == ["ours"]) and session.gifts == 1 and stage.signed == 1
    stage.says(*of(STRANGER, *(chat(MIA, f"theirs {n}") for n in range(30))))
    assert until(lambda: stage.signed == 2 and tiktok.status()["state"] == "connected")
    assert settled(lambda: True) and chats() == ["ours"] and session.gifts == 1 and stage.service == 0


def test_messages_between_streamers_may_come_from_the_other_live(stage):
    go_live(stage)
    battle = _packed("WebcastLinkMicBattle", messages.WebcastLinkMicBattle(common=_common()))
    stage.says(*of(STRANGER, *[battle] * 40), chat(LUNA, "still here"))
    assert settled(lambda: chats() == ["still here"]) and stage.signed == 1


def test_a_stop_in_the_middle_of_opening_the_page_leaves_nothing_behind(stage, monkeypatch):
    monkeypatch.setattr(livepage.Helper, "go", lambda _self, _address: None)      # it opens and opens
    tiktok.connect("nova")
    program = until(lambda: livepage.Helper.latest)
    assert program and tiktok.status()["state"] == "connecting"
    began = time.monotonic()
    tiktok.disconnect()
    assert time.monotonic() - began < 2 and program.closed and tiktok.status()["state"] == "idle"


def test_the_app_ends_and_the_program_with_it(stage):
    go_live(stage)
    program = livepage.Helper.latest
    tiktok.shut_down()
    assert program.closed and program.over.is_set()


def test_a_program_that_does_not_end_by_itself_is_ended(stage, monkeypatch):
    """TikNova waits for it before it closes: an update on Windows could not take the place of a file that still runs."""
    monkeypatch.setattr(livepage, "END", 0.1 - 1)
    go_live(stage)
    program = livepage.Helper.latest
    monkeypatch.setattr(program, "close", lambda: None)
    tiktok.shut_down()
    assert program.over.is_set()


# ── While the service does not help either ───────────────────────────────────


def test_the_page_is_tried_while_the_service_wants_to_be_left_alone(stage, monkeypatch):
    """The service has said that it does not want to be asked for a quarter of an hour. It is not, and the page is, whatever its rest."""
    now = SimpleNamespace(plus=0.0)
    clock = SimpleNamespace(monotonic=lambda: time.monotonic() + now.plus, thread_time=time.thread_time)
    monkeypatch.setattr(livepage, "time", clock)
    monkeypatch.setattr(tiktok, "time", SimpleNamespace(time=time.time, monotonic=clock.monotonic, sleep=time.sleep))
    waits, real = [], asyncio.sleep

    async def sleep(seconds):
        if seconds > 2:
            waits.append(round(seconds))
            now.plus += seconds
            seconds = 0.01
        await real(seconds)
    monkeypatch.setattr(tiktok, "asyncio", SimpleNamespace(**{**{name: getattr(asyncio, name) for name in dir(asyncio) if not name.startswith("__")}, "sleep": sleep}))
    tries, begin = [], Page.begin

    async def count(page, number):
        tries.append(round(clock.monotonic()))
        return await begin(page, number)
    monkeypatch.setattr(livepage.Page, "begin", count)
    stage.error = limit(899)
    tiktok.connect("nova")
    assert until(lambda: len(waits) >= 7)
    error = tiktok.status()["error"]
    assert error == "Too many connections to TikTok in a short time. The next try follows by itself in 5 min." and tiktok.status()["state"] == "error"
    assert all(290 <= wait <= 300 for wait in waits[:7]) and len(tries) >= 7 and max(b - a for a, b in zip(tries, tries[1:])) < 310, "it is tried at least every five minutes"
    assert stage.service <= 1 + len(tries) // 3, "and the service only when its time has come"
    kept = tiktok._listener.signer_said
    frames, one = 0, kept.__traceback__
    while one:
        frames, one = frames + 1, one.tb_next
    assert kept is stage.error and frames < 12, "every try hangs its frames onto the same error"
    stage.error = None
    before = stage.service
    assert until(lambda: tiktok.status()["state"] == "connected") and tiktok.status()["way"] == "page" and stage.service == before


def test_a_page_that_rests_is_asked_all_the_same_while_the_service_must_not_be(stage):
    """Three short breaks in an hour, and the page would rest. That puts the service first, and there is nobody: for up to five minutes nobody listened."""
    stage.error, stage.closed_page = limit(3600), True
    tiktok.connect("nova")
    assert until(lambda: tiktok.status()["state"] == "error") and stage.service == 1
    listener = tiktok._listener
    assert listener.signer_rests > time.monotonic() + 3000
    stage.error, stage.closed_page = None, False
    tiktok.connect("nova")                               # a new listener does not know what the service has said
    listener, listener_before = tiktok._listener, listener
    listener.signer_rests, listener.signer_said = listener_before.signer_rests, listener_before.signer_said
    assert until(lambda: tiktok.status()["way"] == "page" and stage.sockets)
    listener.page.until = time.monotonic() + 1800
    signed = stage.signed
    stage.drops()
    assert until(lambda: stage.signed == signed + 1 and tiktok.status()["state"] == "connected") and tiktok.status()["way"] == "page" and stage.service == 1
    listener.page.until, stage.closed_page = time.monotonic() + 1800, True
    stage.drops()
    assert until(lambda: tiktok.status()["state"] == "error") and stage.service == 1, "it brings nothing: then the next try waits as before"
    assert tiktok.status()["error"].endswith("in 5 min.")


@pytest.mark.parametrize("spent, waits", [(True, (300, 200)), (False, (300,))])
def test_how_long_the_next_try_waits(monkeypatch, spent, waits):
    monkeypatch.setattr(livepage, "here", lambda: True)
    now, soon = SimpleNamespace(at=1000.0), []
    monkeypatch.setattr(tiktok, "time", SimpleNamespace(time=time.time, monotonic=lambda: now.at))
    listener = SimpleNamespace(drops=0, brief=0, failures=0, wasted=0, spent=spent, lost_at=0.0, ended=False, connected_at=0.0, signer_rests=0.0 if spent else 1900.0, signer_said=None, page=SimpleNamespace(soon=soon.append))
    error = limit(499)
    assert tiktok.Listener._what_now(listener, error)[2] == waits[0]
    if spent:
        assert listener.signer_said is error and listener.signer_rests == 1500
        listener.spent, now.at = False, 1300.0
        assert tiktok.Listener._what_now(listener, error)[2] == waits[1]      # so long it still has to be left alone, and not a second more
        assert listener.signer_rests == 1500
    assert soon == list(waits)


def test_every_failure_of_the_service_makes_the_page_due_soon_and_nothing_else_does(monkeypatch):
    from TikTokLive.client import errors
    monkeypatch.setattr(livepage, "here", lambda: True)
    soon = []

    def listener(**more):
        return SimpleNamespace(**{**dict(drops=0, brief=0, failures=0, wasted=0, spent=True, lost_at=0.0, ended=False, connected_at=0.0, signer_rests=0.0, signer_said=None, page=SimpleNamespace(soon=soon.append)), **more})
    refused = errors.SignAPIError(errors.SignAPIError.ErrorReason.SIGN_NOT_200, "x", response=SimpleNamespace(status_code=502))
    for error in (refused, OSError("no way to the socket"), asyncio.TimeoutError()):
        soon.clear()
        wait = tiktok.Listener._what_now(listener(), error)[2]
        assert soon == [wait]
        tiktok.Listener._what_now(listener(spent=False), error)
        assert soon == [wait], "the service was not asked: the rest of the page stands"
    soon.clear()
    just = listener(lost_at=time.time())
    just._soon = lambda: 2
    assert tiktok.Listener._what_now(just, refused)[2] == 2 and soon == [2]
    over = listener(lost_at=time.time(), connected_at=time.time() - 3, brief=9)
    over._soon = lambda: 2
    assert tiktok.Listener._what_now(over, None)[2] == 300 and soon == [2, 300], "hung up on every time is no connection either"


# ── Nothing counts twice ─────────────────────────────────────────────────────


def test_a_gift_is_still_known_after_thousands_of_likes(stage, monkeypatch):
    """Up to 2.5.2 the numbers of all messages shared one list. In a large LIVE likes and joins fill that within a minute, and a gift that TikTok
    repeats after a drop counted twice."""
    monkeypatch.setattr(room, "MESSAGES", 40)
    go_live(stage)
    latest = [gift(LUNA, "Lion", coins=29999, combo=False), chat(LUNA, "hello"), follow(MIA)]
    stage.says(*latest)
    stage.says(*(like(MIA, 1, n) for n in range(60)))
    assert settled(lambda: session.gifts == 1 and session.user_likes == {"mia": 60})
    stage.first = [*latest, chat(MIA, "in the gap")]
    stage.drops()
    assert settled(lambda: "in the gap" in chats()) and chats() == ["hello", "in the gap"]
    assert session.gifts == 1 and session.diamonds == 29999 and session.followers == 1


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


# ── The switch ───────────────────────────────────────────────────────────────


def test_the_switch_connects_again_at_once_the_other_way(stage, api):
    assert api.get("/api/settings")["own_page"] is True and api.get("/api/settings")["page_here"] is True
    with app.app_context():
        assert "own_page" not in cfg_get("tiktok"), "whoever has not touched it goes by the constant"
    api.post("/api/settings", {"tiktok_username": "nova"})
    assert until(lambda: tiktok.status()["way"] == "page")
    first = tiktok._listener
    assert api.post("/api/settings", {"own_page": True})["own_page"] is True and tiktok._listener is first      # nothing has changed
    assert api.post("/api/settings", {"own_page": False})["own_page"] is False
    assert until(lambda: tiktok.status()["way"] == "service") and stage.signed == 2 and livepage.Helper.latest.closed
    api.post("/api/settings", {"own_page": True})
    assert until(lambda: tiktok.status()["way"] == "page") and stage.service == 1
    tiktok.disconnect()
    api.post("/api/settings", {"own_page": False})
    assert not until(lambda: tiktok.status()["state"] != "idle", 0.3), "somebody who has disconnected stays disconnected"


def test_where_there_is_no_such_program_the_page_is_not_offered(api):
    assert api.get("/api/settings")["page_here"] is False                      # conftest.py; so it is on Linux


# ── The program of the Mac, the trial and the copy that tests itself ─────────


def test_the_app_hands_over_to_the_program_of_the_page(monkeypatch):
    asked = []
    monkeypatch.setitem(sys.modules, "tiknova.livepage_mac", SimpleNamespace(main=lambda origin: asked.append(origin) or 0))
    import tiknova
    monkeypatch.setattr(tiknova, "livepage_mac", sys.modules["tiknova.livepage_mac"], raising=False)
    monkeypatch.setattr(launcher, "_usable_output", lambda: None)
    monkeypatch.setattr(launcher, "_give_libraries_back", lambda: pytest.fail("too late"))
    monkeypatch.setattr(sys, "platform", "darwin")
    command = livepage._command(livepage.ORIGIN)
    monkeypatch.setattr(sys, "argv", command[command.index("--live-page") - 1:])
    with pytest.raises(SystemExit) as end:
        launcher.main()
    assert end.value.code == 0 and asked == ["https://www.tiktok.com"]


def test_the_trial_of_the_command_line_uses_a_folder_of_its_own(monkeypatch):
    asked, mine = [], os.environ["TIKNOVA_DATA_DIR"]
    monkeypatch.setenv("TIKNOVA_DATA_DIR", mine)
    monkeypatch.setattr(launcher, "_usable_output", lambda: None)
    monkeypatch.setattr(launcher, "_give_libraries_back", lambda: None)
    monkeypatch.setattr(launcher.logging, "shutdown", lambda: None)
    monkeypatch.setattr(livepage_trial, "main", lambda *how: asked.append((*how, os.environ["TIKNOVA_DATA_DIR"], os.path.isdir(os.environ["TIKNOVA_DATA_DIR"]))) or 1)
    for more in ([], ["--minutes", "7"], ["--hours", "9", "--report", "x.txt"]):
        monkeypatch.setattr(sys, "argv", ["app.py", "--live-page-trial", "@Nova", *more])
        with pytest.raises(SystemExit) as end:
            launcher.main()
        assert end.value.code == 1
    assert [one[:3] for one in asked] == [("@Nova", 180, ""), ("@Nova", 420, ""), ("@Nova", 32400, "x.txt")]
    assert all(there and folder != mine and not os.path.exists(folder) for *_how, folder, there in asked)


def test_the_trial_says_numbers_and_never_a_name(stage, monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(livepage_trial, "MINUTE", 0.6)
    monkeypatch.setattr(livepage_trial, "AGAIN", (0.05, 0.1))
    monkeypatch.setattr(livepage.Helper, "pid", os.getpid(), raising=False)
    monkeypatch.setattr(livepage.Helper, "processes", [], raising=False)
    stage.first = [chat(LUNA, "a secret word")]
    ended = []
    trial = threading.Thread(target=lambda: ended.append(livepage_trial.main("https://www.tiktok.com/@Nova", 3.5, str(tmp_path / "report.txt"))))
    trial.start()
    assert until(lambda: stage.sockets)
    stage.says(chat(LUNA, "another one"))
    stage.drops()
    trial.join(20)
    said = (tmp_path / "report.txt").read_text(encoding="utf-8")
    assert ended == [0] and said == capsys.readouterr().out and stage.service == 0
    assert said.count("the first message after") == 2 and "a break after 0.0 minutes: shut" in said and "minute 1: frames " in said and ", breaks 1: frames " in said and " MB, " in said
    assert not any(word in said.lower() for word in ("nova", "luna", "secret", "another", str(stage.room)))
    with app.app_context():
        assert ChatMessage.query.count() == 0 and not room._known["CommentEvent"]
    stage.closed_page = True
    assert livepage_trial.main("nova", 0.3) == 1 and "no message after 0.0 minutes: not-loaded" in capsys.readouterr().out
    stage.live = False
    assert livepage_trial.main("nova", 0.3) == 2 and "there is no LIVE" in capsys.readouterr().out


def test_a_library_that_keeps_its_connection_elsewhere_is_refused(tmp_path):
    from test_round2_app import self_test
    code, said, _left = self_test(tmp_path, "from TikTokLive.client.ws import ws_client; from TikTokLive import TikTokLiveClient; before = TikTokLiveClient.__init__; "
                                            "TikTokLiveClient.__init__ = lambda self, *a, **k: (before(self, *a, **k), setattr(self, '_ws', None))[0]")
    assert code == 1 and "failed TikTok:" in said and "NoneType" in said


# ── Everything together ──────────────────────────────────────────────────────


@pytest.mark.skipif(os.environ.get("TIKNOVA_BROWSER_TESTS") != "required", reason="opens a browser; set TIKNOVA_BROWSER_TESTS=required")
def test_from_the_page_in_a_real_browser_to_the_numbers_of_the_stream(monkeypatch):
    """The real script in a real browser with a made-up page, the real program's lines, the real core, listener and library: page, drop, the library
    because the page is gone, the page again, and the end of the LIVE. Every gift counts once."""
    monkeypatch.setattr(tiktok, "_build_client", BUILD)
    monkeypatch.setattr(tiktok, "AFTER_DROP", (0.05, 0.1, 0.15, 0.2))
    monkeypatch.setattr(tiktok, "RETRY_OFFLINE", 0.5)
    monkeypatch.setattr(integrations, "announce_live", lambda _name: None)
    monkeypatch.setattr(room, "MESSAGES", 60)
    monkeypatch.setattr(livepage, "possible", lambda: True)
    monkeypatch.setattr(livepage, "WANTED", True)
    monkeypatch.setattr(livepage, "BACK", 1)
    monkeypatch.setattr(livepage, "_command", lambda origin: ["node", str(ROOT / "tests" / "live_ear_check.mjs"), "reader", origin])
    monkeypatch.setitem(livepage.SAY, sys.platform, "function (t) { window.tn(t); }")
    if not any(thread.name == "tiknova-events" for thread in threading.enumerate()):
        threading.Thread(target=tiktok._event_worker, name="tiknova-events", daemon=True).start()
    service = FakeTikTok(monkeypatch)
    service.room, given, spoken = ROOM, [], []

    def news(word: str) -> list:
        """What happens in the LIVE next: a gift that is not in combos, one in a combo, a message."""
        n = len(given) + 1
        found = of(ROOM, gift(LUNA, "Lion", coins=1000 + n, combo=False), gift(MIA, count=n, group=n), chat(LUNA, word))
        given.extend((1000 + n, n)); spoken.append(word)
        return found

    def right() -> bool:
        return settled(lambda: session.diamonds == sum(given), 15) and not time.sleep(0.4) and session.diamonds == sum(given) and [text for text in chats() if not text.startswith("second ")] == spoken
    try:
        with MadeUpLive() as live:
            monkeypatch.setattr(livepage, "Page", lambda name, loop: Page(name, loop, live.origin))
            tiktok.connect("steady")                                           # this page has a socket with a word each second
            assert until(lambda: tiktok.status()["state"] == "connected" and live.sockets["steady"], 45), tiktok.status()
            assert tiktok.status()["way"] == "page" and service.service == 0
            latest = news("on the page")
            live.says("steady", *latest)
            assert right(), (session.diamonds, given, chats())
            live.says("steady", *of(ROOM, *(like(MIA, 1, n) for n in range(150))))      # the numbers of the likes push nothing else out
            live.says("steady", *of(STRANGER, gift(MIA, "Lion", coins=29999, combo=False), chat(MIA, "not for us")))
            assert right(), (session.diamonds, given, chats())

            program = livepage.Helper.latest                                   # a drop: the page is loaded again, and brings the latest once more
            live.drops("steady")
            assert until(lambda: live.loads["steady"] == 2 and tiktok.status()["state"] == "connected" and live.sockets["steady"], 40), tiktok.status()
            live.says("steady", *latest)
            latest += news("after the drop")
            live.says("steady", *latest)
            assert right() and livepage.Helper.latest is program and service.service == 0, (session.diamonds, given, chats())

            page = tiktok._listener.page                                       # the page rests: the library takes over with the same messages
            page.until = time.monotonic() + 600
            service.first = latest = latest + news("in the gap")
            live.drops("steady")
            assert until(lambda: tiktok.status()["way"] == "service" and service.sockets, 20), tiktok.status()
            assert right() and until(lambda: program.over.is_set(), 6) and not live.sockets["steady"], (session.diamonds, given, chats())
            latest += news("over the library")
            service.says(*latest[-3:])
            assert right(), (session.diamonds, given, chats())

            page.until = 0                                                     # and the page is there again
            latest += news("while nobody listened")
            service.drops()
            assert until(lambda: tiktok.status()["way"] == "page" and live.sockets["steady"], 45), tiktok.status()
            live.says("steady", *latest)
            assert right() and service.service == 1 and live.loads["steady"] == 3, (session.diamonds, given, chats())
            service.first = latest                                             # the page goes to somebody else, on the same socket: the third drop in an hour, so it rests
            live.says("steady", *of(STRANGER, *(gift(MIA, "Lion", coins=29999, combo=False) for _ in range(25))))
            assert until(lambda: tiktok.status()["way"] == "service" and service.sockets, 20) and tiktok.page_failed() == "left", tiktok.status()
            assert right() and page.until > time.monotonic() + 500, (session.diamonds, given, chats())
            page.until = 0
            service.drops()
            assert until(lambda: tiktok.status()["way"] == "page" and live.sockets["steady"], 45), tiktok.status()
            live.says("steady", *latest)
            assert right() and service.service == 2, (session.diamonds, given, chats())

            service.live = False                                               # the LIVE is over
            program = livepage.Helper.latest
            live.says("steady", *news("the last word"), *of(ROOM, control("STREAM_ENDED")))
            assert until(lambda: tiktok.status()["state"] == "offline", 10) and until(lambda: program.over.is_set(), 6)
            assert right() and live.asked["said"] == 0, (session.diamonds, given, chats())
            time.sleep(1.5)                                                    # it stays offline, and no page is opened for that
            assert tiktok.status()["state"] == "offline" and live.loads["steady"] == 4 and livepage.Helper.latest is program
            assert session.likes and session.gifts == len(given) // 2 + sum(given[1::2])
    finally:
        tiktok.disconnect()
        service.close()
        livepage.forget()


def test_both_programs_speak_the_lines_of_the_core():
    """tests/real_livepage.py tries them, but only on their own systems. This finds a line that was given another name on one side alone."""
    for source in ("windows/LivePage.cs", "tiknova/livepage_mac.py"):
        text = (ROOT / source).read_text(encoding="utf-8")
        for word in ('"script', '"ping', '"go', '"close', '"ready ', '"note ', '"page on', '"page failed ', '"pong ', "crashed", "processes" if source.endswith("mac.py") else '"failed '):
            assert word in text, (source, word)
