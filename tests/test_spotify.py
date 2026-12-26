"""The Spotify app beside TikNova, against stand-ins (tests/fake_spotify.py): a player on a D-Bus of its own and the small program
Spotify ships with its app."""
import json
import shutil
import subprocess
import sys
import time
import types
from pathlib import Path

import fake_spotify
import pytest

from tiknova import music, songboard, songs, spotify
from tiknova.core import Song, app, cfg_set, db

FIRST, SECOND, THIRD = ("spotify:track:" + song[0] for song in fake_spotify.SONGS)
REAL = {name: getattr(spotify, name) for name in ("_system", "cli_path", "_process_runs")}      # conftest.py takes them away from every test
linux = pytest.mark.skipif(sys.platform != "linux" or not shutil.which("dbus-daemon") or fake_spotify.message_bus is None, reason="needs a D-Bus")


def until(test, seconds=12):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if test():
            return True
        time.sleep(0.02)
    return False


def refresh():
    with app.app_context():
        return spotify.refresh()


@pytest.fixture(autouse=True)
def spotify_is_looked_for(monkeypatch):
    for name, real in REAL.items():
        monkeypatch.setattr(spotify, name, real)
    monkeypatch.setenv("DBUS_SESSION_BUS_ADDRESS", "unix:path=/nowhere")


@pytest.fixture()
def bus(monkeypatch, spotify_is_looked_for):
    address, end = fake_spotify.start_bus()
    monkeypatch.setenv("DBUS_SESSION_BUS_ADDRESS", address)
    monkeypatch.setattr(spotify, "_process_runs", lambda: False)
    monkeypatch.setenv("PATH", "/usr/bin:/bin")            # no spotify_cli of this computer
    spotify.forget()
    yield address
    end()


@pytest.fixture()
def cli(tmp_path, monkeypatch):
    """Spotify's own program is there. Returns everything it was asked."""
    log = fake_spotify.write_cli(str(tmp_path))
    monkeypatch.setenv("PATH", str(tmp_path) + ":/usr/bin:/bin")
    spotify.forget()

    def asked():
        try:
            with open(log, encoding="utf-8") as handle:
                return [json.loads(line) for line in handle]
        except OSError:
            return []
    return asked


@linux
def test_the_player_shows_what_the_app_plays_and_obeys_every_button(api, bus, sockets):
    dashboard = sockets("dashboard")
    assert refresh()["running"] is False
    player = fake_spotify.Player(bus)
    player.go_to(42)
    now = refresh()
    assert (now["running"], now["playing"], now["title"], now["artist"], now["duration"], now["uri"]) == (True, True, "Morning Orbit", "The Test Tones", 200, FIRST)
    assert 42 <= now["position"] < 43 and now["cover"].startswith("https://i.scdn.co/image/ab67616d00001e02")      # the larger picture
    shown = [data for name, data in dashboard.events() if name == "spotify_state"]
    assert shown[-1]["title"] == "Morning Orbit" and "seek" in shown[-1]["can"] and shown[-1]["search"] is False

    def press(action, value=None):
        answer = api.post("/api/spotify/" + action, {"value": value})
        assert answer["success"], answer
        return answer["spotify"]
    assert press("pause")["playing"] is False and not player.playing
    assert press("toggle")["playing"] is True and player.playing
    assert press("seek", 100)["position"] == pytest.approx(100, abs=0.5) and player.now() == pytest.approx(100, abs=0.5)
    assert press("volume", 30)["volume"] == 30 and player.facts["Volume"] == ("d", 0.3)
    assert press("shuffle", True)["shuffle"] is True and player.facts["Shuffle"] == ("b", True)
    assert press("repeat", "one")["repeat"] == "one" and player.facts["LoopStatus"] == ("s", "Track")
    press("next")
    assert refresh()["uri"] == SECOND and player.at == 1
    press("start", "https://open.spotify.com/intl-de/track/" + THIRD[14:] + "?si=1")
    assert refresh()["uri"] == THIRD
    assert not api.post("/api/spotify/start", {"value": "https://example.org/track/" + THIRD[14:]})["success"]
    assert not api.post("/api/spotify/fly")["success"]


@linux
def test_another_program_of_a_similar_name_is_not_taken_for_spotify(bus):
    fake_spotify.Player(bus, name="org.mpris.MediaPlayer2.spotifyd.instance7")
    assert refresh()["running"] is False


@linux
def test_the_time_is_counted_when_the_app_does_not_say_it(bus, monkeypatch):
    clock = types.SimpleNamespace(now=1000.0)
    monkeypatch.setattr(spotify, "clock", lambda: clock.now)
    player = fake_spotify.Player(bus, says_no_position=True)
    refresh()
    clock.now += 7
    assert refresh()["position"] == pytest.approx(7)
    player.play_song(1)
    assert refresh()["position"] == 0


@linux
def test_only_news_is_sent(bus, sockets, monkeypatch):
    clock = types.SimpleNamespace(now=1000.0)
    monkeypatch.setattr(spotify, "clock", lambda: clock.now)
    player = fake_spotify.Player(bus)
    player.go_to(10, False)
    page = sockets("dashboard")
    refresh()
    page.events()
    for _ in range(5):
        clock.now += 1
        refresh()
    assert not [name for name, _data in page.events() if name == "spotify_state"]
    player.go_to(90)                                        # the streamer jumped inside Spotify
    refresh()
    assert [data["position"] for name, data in page.events() if name == "spotify_state"] == [90]


@pytest.mark.skipif(sys.platform == "win32", reason="the stand-in is a script")
def test_search_lists_and_queue_come_from_spotifys_own_program(api, cli):
    found = api.post("/api/spotify/search", {"query": "moon"})["results"]
    assert found == [{"video_id": SECOND, "platform": "spotify", "title": "Second \"Moon\" à la carte", "channel": "Luna", "duration": 180,
                      "thumbnail_url": "https://i.scdn.co/image/ab67616d00001e02" + SECOND[14:]}]
    api.post("/api/spotify/search", {"query": "--help; rm -rf /"})
    assert cli()[-1][:2] == ["search", " --help; rm -rf /"]                         # one word, and never a flag
    assert [song["title"] for song in api.get("/api/spotify/browse?what=queue")["queue"]] == ["Second \"Moon\" à la carte"]      # not the song that plays
    assert api.get("/api/spotify/browse?what=playlists")["playlists"] == [{"uri": "spotify:playlist:" + "p" * 22, "title": "Stream music"}]
    assert api.post("/api/spotify/queue", {"value": THIRD})["success"] and cli()[-1][:3] == ["queue", "add", THIRD]
    with pytest.raises(spotify.SpotifyError):
        spotify.cli("fail")


def test_without_the_program_a_search_says_what_to_do(api, monkeypatch):
    monkeypatch.setattr(spotify, "cli_path", lambda: "")
    answer = api.post("/api/spotify/search", {"query": "moon"})
    assert answer["success"] is False and "paste a link" in answer["error"]


# ── The other two systems, with their answers written down ───────────────────


def test_macos_reads_everything_in_one_question_and_asks_first(api, monkeypatch):
    monkeypatch.setattr(spotify.sys, "platform", "darwin")
    monkeypatch.setattr(spotify, "cli_path", lambda: "")
    monkeypatch.setattr(spotify, "_process_runs", lambda: True)
    asked, answers = [], []

    def run(command, timeout=10):  # noqa: ARG001
        asked.append(command)
        return types.SimpleNamespace(returncode=0, stderr="", stdout=answers.pop(0) if answers else "ok") if not answers or answers[0] != "refused" else types.SimpleNamespace(
            returncode=1, stdout="", stderr="execution error: Not authorized to send Apple events to Spotify. (-1743)")
    monkeypatch.setattr(spotify, "_run", run)
    refresh()
    assert not asked and api.get("/api/spotify")["spotify"]["ask"] is True          # nothing is asked before the streamer pressed the button
    answers.append(json.dumps({"state": "playing", "position": 12.5, "volume": 49, "shuffle": False, "repeat": True, "uri": FIRST, "name": "Morning Orbit", "artist": "The Test Tones",
                               "album": "Test Album", "duration": 200000, "artworkUrl": "https://i.scdn.co/image/x"}))
    shown = api.post("/api/spotify/allow")["spotify"]
    assert (shown["title"], shown["duration"], shown["repeat"], shown["ask"]) == ("Morning Orbit", 200, "all", False) and shown["position"] >= 12.5
    assert api.post("/api/spotify/volume", {"value": 50})["success"] and asked[-1][-2:] == ["volume", "50"]
    answers.append(json.dumps({"state": "paused", "position": 13, "volume": 49, "shuffle": False, "repeat": True, "uri": FIRST}))
    now = refresh()
    assert now["volume"] == 50 and now["title"] == "Morning Orbit" and now["playing"] is False      # one less than told, and the song is remembered
    answers.append("refused")
    assert refresh()["problem"] == "not_allowed"


def test_windows_reads_the_media_controls(api, monkeypatch):
    """The names are those of the packages winrt-Windows.Media.Control and its companions; here they are stand-ins."""
    from datetime import datetime, timedelta, timezone
    orders = []

    def soon(value):
        async def answer():
            return value
        return answer()

    class Session:
        source_app_user_model_id = "Spotify.exe"

        def get_playback_info(self):
            return types.SimpleNamespace(playback_status=4, is_shuffle_active=True, auto_repeat_mode=2)

        def get_timeline_properties(self):
            return types.SimpleNamespace(position=timedelta(seconds=30), start_time=timedelta(0), end_time=timedelta(seconds=200), last_updated_time=datetime.now(timezone.utc) - timedelta(seconds=5))

        def try_get_media_properties_async(self):
            return soon(types.SimpleNamespace(title="Morning Orbit", artist="The Test Tones", album_title="Test Album", thumbnail=None))

        def __getattr__(self, name):
            return lambda *values: orders.append((name, *values)) or soon(True)
    browser = types.SimpleNamespace(source_app_user_model_id="chrome.exe")
    manager = types.SimpleNamespace(request_async=lambda: soon(types.SimpleNamespace(get_sessions=lambda: [browser, Session()])))
    for name, content in {"winrt.windows.media": {"MediaPlaybackAutoRepeatMode": types.SimpleNamespace(NONE=0, TRACK=1, LIST=2)},
                          "winrt.windows.media.control": {"GlobalSystemMediaTransportControlsSessionManager": manager},
                          "winrt.windows.storage.streams": {"Buffer": None, "DataReader": None, "InputStreamOptions": None}}.items():
        monkeypatch.setitem(sys.modules, name, types.SimpleNamespace(**content))
    monkeypatch.setattr(spotify, "_backend", spotify._Windows())
    monkeypatch.setattr(spotify, "cli_path", lambda: "")
    now = refresh()
    assert (now["title"], now["duration"], now["shuffle"], now["repeat"], now["playing"]) == ("Morning Orbit", 200, True, "all", True) and now["position"] == pytest.approx(35, abs=1)
    for action, value in (("seek", 60), ("repeat", "one"), ("next", None), ("shuffle", False)):
        assert api.post("/api/spotify/" + action, {"value": value})["success"]
    assert orders == [("try_change_playback_position_async", 600_000_000), ("try_change_auto_repeat_mode_async", 1), ("try_skip_next_async",), ("try_change_shuffle_active_async", False)]


# ── Requests and Spotify: only one is heard ──────────────────────────────────


def ask(client, page, song=None, position=0, here=False):
    query = f"titles=1&page={page}" + ("&here=1" if here else "") + (f"&song={song}&position={position}&duration=200" if song else "")
    return client.get("/api/widget_sync?" + query).get_json()


def tick():
    with app.app_context():
        return music.tick()


@linux
def test_spotify_is_quiet_while_a_request_plays_and_goes_on_afterwards(api, client, bus, monkeypatch):
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(music, "clock", lambda: clock.now)
    player = fake_spotify.Player(bus)
    refresh()
    api.post("/api/add_manual", {"video_id": "one", "title": "One"})
    assert ask(client, "obs1")["command"] == "stop"                    # first Spotify is paused …
    assert until(lambda: not player.playing)
    assert until(lambda: ask(client, "obs1")["command"] == "play")     # … then the request starts
    song = ask(client, "obs1")["song"]
    assert song["title"] == "One" and spotify.held()
    api.post("/api/mark_played", {"id": song["id"]})
    tick()
    assert not player.playing                                          # not at once: another request may follow
    clock.now += 3
    tick()
    assert until(lambda: player.playing) and not spotify.held()


@linux
def test_a_request_right_after_the_start_looks_at_spotify_first(api, client, bus):
    """TikNova did not know yet that Spotify played, began, and then took it for a press on play by the streamer."""
    player = fake_spotify.Player(bus)
    api.post("/api/add_manual", {"video_id": "one", "title": "One"})
    assert ask(client, "obs1")["command"] == "stop"
    assert until(lambda: ask(client, "obs1")["command"] == "play") and not player.playing and spotify.held()
    refresh()
    tick()
    assert ask(client, "obs1")["playback_state"] == "playing"


@linux
def test_the_streamer_wins_over_a_request(api, client, bus, monkeypatch):
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(spotify, "clock", lambda: clock.now)
    player = fake_spotify.Player(bus)
    refresh()
    api.post("/api/add_manual", {"video_id": "one", "title": "One"})
    ask(client, "obs1")
    assert until(lambda: ask(client, "obs1")["command"] == "play") and not player.playing
    clock.now += 10
    player.go_to(5, True)                                              # play pressed in Spotify, in the middle of the request
    refresh()
    tick()
    assert ask(client, "obs1")["playback_state"] == "paused" and player.playing
    api.post("/api/songs/config", {"hold_spotify": False})             # and who wants both gets both
    api.post("/api/music/play")
    tick()
    assert ask(client, "obs1")["playback_state"] == "playing"


@linux
def test_requests_can_play_in_the_spotify_app(api, client, bus, run_now, monkeypatch):
    player = fake_spotify.Player(bus)
    player.go_to(0, False)
    refresh()
    monkeypatch.setattr(songs, "spotify_track", lambda url: {"video_id": "spotify:track:" + url[-22:], "platform": "spotify", "title": "Asked", "channel": "x", "duration": 0, "thumbnail_url": "https://i.scdn.co/x"})
    monkeypatch.setattr(songs, "yt_search", lambda query, count=5: [{"video_id": "yt", "title": query, "duration": 100}])
    api.sim(type="chat", username="anna", message="!sr https://open.spotify.com/track/" + THIRD[14:])
    assert api.get("/api/queue")["queue"][0]["platform"] == "youtube"  # off until the streamer switches it on
    api.post("/api/action", {"action": "clear"})
    api.post("/api/songs/config", {"in_spotify": True})
    api.sim(type="chat", username="anna", message="!sr https://open.spotify.com/track/" + THIRD[14:])
    api.sim(type="chat", username="bob", message="!sr https://open.spotify.com/track/" + SECOND[14:])
    assert [song["platform"] for song in api.get("/api/queue")["queue"]] == ["spotify", "spotify"]
    assert ask(client, "obs1")["command"] == "stop"                    # the page has nothing to do with these
    tick()
    assert player.at == 2 and player.playing
    tick()
    state = api.get("/api/music")
    assert state["queue"][0]["is_playing"] and state["position"]["duration"] == 240
    api.post("/api/music/pause")
    assert not player.playing
    tick()
    api.post("/api/music/play")
    player.go_to(238)
    tick()
    player.play_song(0)                                                # the song is over: Spotify goes on with something of its own
    tick()
    assert player.at == 1                                              # and the next request takes its place
    tick()
    player.go_to(178)
    tick()
    player.play_song(0)
    tick()
    assert until(lambda: not player.playing) and api.get("/api/queue")["queue"] == []      # nothing played there before, so silence follows


@pytest.mark.skipif(sys.platform == "win32", reason="the stand-in is a script")
def test_a_request_by_name_is_looked_up_in_spotify(api, cli, run_now, monkeypatch):
    monkeypatch.setitem(spotify._state, "running", True)
    monkeypatch.setattr(songs, "resolve", lambda text: [{"video_id": "yt", "title": text}])
    api.post("/api/songs/config", {"in_spotify": True})
    api.sim(type="chat", username="anna", message="!sr third rock")
    api.sim(type="chat", username="bob", message="!sr no such song")
    assert [(song["platform"], song["title"]) for song in api.get("/api/queue")["queue"]] == [("spotify", "Third Rock"), ("youtube", "no such song")]


def test_a_song_for_spotify_needs_a_real_address(api):
    api.post("/api/add_manual", {"video_id": "spotify:track:../../x", "platform": "spotify", "title": "Odd"})
    assert api.get("/api/queue")["queue"][0]["platform"] == "youtube"


def test_the_setting_of_macos_is_not_part_of_a_backup(api):
    with app.app_context():
        cfg_set("spotify", {"allowed": True})
    assert "spotify" not in api.get("/api/backup/export")["settings"]


# ── Faults that a review proved ──────────────────────────────────────────────


@linux
@pytest.mark.parametrize("ending", ["the same song again", "stopped at its beginning"])
def test_a_request_in_spotify_always_ends(api, bus, monkeypatch, ending):
    """Some versions repeat the song at its end, others stop at its beginning. The queue waited for ever then."""
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(music, "clock", lambda: clock.now)
    player = fake_spotify.Player(bus)
    player.go_to(0, False)
    refresh()
    api.post("/api/songs/config", {"in_spotify": True})
    api.post("/api/add_manual", {"video_id": THIRD, "platform": "spotify", "title": "Third Rock"})
    tick()
    tick()
    assert api.get("/api/music")["queue"][0]["is_playing"]
    player.go_to(238)
    tick()
    assert api.get("/api/music")["queue"], "it is not over yet"
    player.go_to(0, ending == "the same song again")
    tick()
    assert api.get("/api/music")["queue"] == []


def test_a_player_that_hangs_is_a_message_and_not_a_crash(api, monkeypatch):
    import concurrent.futures
    import subprocess
    for trouble in (subprocess.TimeoutExpired("osascript", 8), concurrent.futures.TimeoutError(), OSError("gone")):
        class Hangs:
            can = {"pause", "start"}

            def read(self):
                raise trouble  # noqa: B023

            act = read
        monkeypatch.setattr(spotify, "_backend", types.SimpleNamespace(can={"pause", "start"}, read=Hangs().read, act=lambda *_: Hangs().read()))
        monkeypatch.setattr(spotify, "cli_path", lambda: "")
        monkeypatch.setattr(spotify, "_process_runs", lambda: True)
        assert refresh()["running"] is True and api.get("/api/spotify")["spotify"]["title"] == ""
        answer = api.post("/api/spotify/pause")
        assert answer["success"] is False and "Spotify" in answer["error"]


@linux
def test_songs_the_streamer_plays_in_spotify_are_in_the_history_too(api, bus, monkeypatch):
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(music, "clock", lambda: clock.now)
    player = fake_spotify.Player(bus)

    def listen(seconds):
        for _ in range(seconds):
            clock.now += 1
            refresh()
            tick()
    listen(5)
    player.play_song(1)                                                # skipped after five seconds: not worth a line
    listen(40)
    player.go_to(50, False)
    listen(10)
    player.go_to(50, True)                                             # paused in between: still one line
    listen(40)
    rows = api.get("/api/history")["history"]
    assert [(row["title"], row["channel"], row["requester"], row["platform"], row["video_id"]) for row in rows] == [("Second \"Moon\" à la carte", "Luna", "", "spotify", SECOND)]
    assert api.get("/api/charts")["total_plays"] == 0                  # the charts are about requests
    api.post("/api/songs/config", {"log_spotify": False})
    player.play_song(2)
    listen(40)
    assert len(api.get("/api/history")["history"]) == 1


@pytest.mark.skipif(sys.platform != "win32", reason="the media controls of Windows")
def test_the_real_packages_for_windows_fit():
    spotify._Windows().read()                                          # no Spotify there, but every name has to exist


# ── Requests in the Spotify app: what can go wrong ───────────────────────────


@pytest.fixture()
def in_app(api, client, bus, monkeypatch):
    """Requests play in the Spotify app. begin(own) starts one, with or without music of the streamer before it."""
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(music, "clock", lambda: clock.now)
    player = fake_spotify.Player(bus)
    api.post("/api/songs/config", {"in_spotify": True})

    def wait(seconds, refresh_too=True):
        for _ in range(seconds):
            clock.now += 1
            if refresh_too:
                refresh()
            tick()

    def begin(own=False):
        player.go_to(30, own)
        refresh()
        api.post("/api/add_manual", {"video_id": THIRD, "platform": "spotify", "title": "Third Rock"})
        wait(3)
        assert player.at == 2 and player.playing and api.get("/api/queue")["queue"][0]["is_playing"]
        player.go_to(60)
        wait(1)
    return types.SimpleNamespace(player=player, begin=begin, wait=wait, clock=clock, titles=lambda: [song["title"] for song in api.get("/api/queue")["queue"]])


@linux
def test_play_now_pauses_spotify(api, client, bus):
    player = fake_spotify.Player(bus)
    refresh()
    api.post("/api/add_manual", {"video_id": "one", "title": "One"})
    assert api.post("/api/music/play_now", {"value": api.get("/api/queue")["queue"][0]["id"]})["success"]
    assert until(lambda: ask(client, "obs1")["command"] == "play") and not player.playing
    refresh()
    tick()
    assert ask(client, "obs1")["playback_state"] == "playing"


@linux
@pytest.mark.parametrize("how", ["panel", "songs tab", "clear", "remove", "chat"])
@pytest.mark.parametrize("own", [False, True])
def test_a_request_can_be_ended_from_everywhere(api, in_app, how, own):
    in_app.begin(own)
    {"panel": lambda: api.post("/api/music/skip"), "songs tab": lambda: api.post("/api/action", {"action": "skip"}), "clear": lambda: api.post("/api/action", {"action": "clear"}),
     "remove": lambda: api.post("/api/action", {"action": "remove", "id": api.get("/api/queue")["queue"][0]["id"]}),
     "chat": lambda: api.sim(type="chat", username="mod", message="!skip", moderator=True)}[how]()
    in_app.wait(1)
    assert until(lambda: in_app.player.at != 2 if own else not in_app.player.playing)      # music goes on if there was music before
    in_app.wait(30)
    assert in_app.titles() == [] and in_app.player.playing is own
    assert [row["requester"] for row in api.get("/api/history")["history"] if row["title"] == "Third Rock"] in (["Host"], [])


@linux
def test_the_player_in_obs_says_what_plays_in_spotify(client, in_app):
    in_app.begin()
    answer = ask(client, "obs1")
    assert answer["command"] == "stop" and (answer["show"]["title"], answer["show"]["requester"]) == ("Third Rock", "Host")


@linux
def test_pause_on_the_songs_tab_holds(api, in_app):
    in_app.begin()
    api.post("/api/action", {"action": "toggle_playback"})
    in_app.wait(3)
    assert not in_app.player.playing and api.get("/api/queue")["playback_state"] == "paused"
    api.post("/api/action", {"action": "toggle_playback"})
    in_app.wait(1)
    assert in_app.player.playing and in_app.titles() == ["Third Rock"]


@linux
def test_songs_keep_their_place_while_spotify_is_just_starting(api, in_app, monkeypatch):
    real, tries = spotify.play, []

    def not_yet(uri):
        tries.append(uri)
        raise spotify.SpotifyError("starting")
    monkeypatch.setattr(spotify, "play", not_yet)
    in_app.player.go_to(0, False)
    refresh()
    for number, uri in enumerate((SECOND, THIRD)):
        api.post("/api/add_manual", {"video_id": uri, "platform": "spotify", "title": "Song " + str(number)})
    in_app.wait(8)
    assert in_app.titles() == ["Song 0", "Song 1"] and len(tries) == 2 and api.get("/api/history")["history"] == []
    monkeypatch.setattr(spotify, "play", real)
    in_app.wait(8)
    assert in_app.player.at == 1 and in_app.player.playing
    monkeypatch.setattr(spotify, "play", not_yet)                       # and if it never works, the queue does not hang either
    api.post("/api/music/skip")
    in_app.wait(60)
    assert in_app.titles() == []


@linux
def test_an_advertisement_before_the_song_does_not_end_it(api, in_app, monkeypatch):
    in_app.player.go_to(0, False)
    refresh()
    real, state = spotify.refresh, {"ad": True}

    def with_ad():
        now = real()
        return dict(now, ad=True, title="Advertisement", artist="", uri="spotify:ad:1") if state["ad"] else now
    monkeypatch.setattr(spotify, "refresh", with_ad)
    api.post("/api/add_manual", {"video_id": THIRD, "platform": "spotify", "title": "Third Rock"})
    in_app.wait(25)
    assert in_app.titles() == ["Third Rock"]
    state["ad"] = False
    in_app.wait(3)
    assert in_app.titles() == ["Third Rock"] and in_app.player.playing


@linux
def test_what_the_streamer_starts_in_spotify_plays_on(api, in_app):
    in_app.begin()
    api.post("/api/add_manual", {"video_id": FIRST, "platform": "spotify", "title": "Next"})
    in_app.player.play_song(1)
    in_app.wait(5)
    assert in_app.player.at == 1 and in_app.player.playing and in_app.titles() == ["Next"] and api.get("/api/queue")["playback_state"] == "paused"


@linux
def test_one_failed_look_does_not_end_a_song(api, in_app, monkeypatch):
    in_app.begin()
    monkeypatch.setattr(spotify, "_backend", types.SimpleNamespace(can=set(), read=lambda: (_ for _ in ()).throw(TimeoutError())))
    monkeypatch.setattr(spotify, "_process_runs", lambda: True)
    in_app.wait(3)
    assert in_app.titles() == ["Third Rock"]
    in_app.wait(30)
    assert in_app.titles() == []                                        # but a Spotify that says nothing any more does


@linux
@pytest.mark.parametrize(("own", "first"), [(True, "app"), (True, "page"), (False, "app"), (False, "page")])
def test_requests_of_both_kinds_leave_spotify_as_it_was(api, client, in_app, own, first):
    player = in_app.player
    player.go_to(30, own)
    refresh()
    entries = [{"video_id": THIRD, "platform": "spotify", "title": "App"}, {"video_id": "yt", "title": "Page"}]
    ask(client, "obs1")                                                # the player is open in OBS all the time
    for entry in entries if first == "app" else entries[::-1]:
        api.post("/api/add_manual", entry)
    for title in ("App", "Page") if first == "app" else ("Page", "App"):
        if title == "App":
            in_app.wait(4)
            assert player.at == 2 and player.playing and in_app.titles()[0] == "App"
            player.go_to(238)
            in_app.wait(1)
            player.play_song(0)                                        # Spotify goes on with something of its own
            in_app.wait(1)
        else:
            def on_the_page():
                in_app.wait(1)
                return ask(client, "obs1")["command"] == "play"
            assert until(on_the_page) and not player.playing
            api.post("/api/music/skip")
    in_app.wait(8)
    assert until(lambda: player.playing is own), "music plays on only if there was music before"
    assert in_app.titles() == []


@linux
def test_spotify_goes_on_when_nobody_plays_the_request_any_more(api, client, bus, monkeypatch):
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(music, "clock", lambda: clock.now)
    player = fake_spotify.Player(bus)
    refresh()
    api.post("/api/songs/config", {"here": False})
    api.post("/api/add_manual", {"video_id": "one", "title": "One"})
    assert until(lambda: ask(client, "obs1")["command"] == "play") and not player.playing
    for _ in range(15):                                                # OBS is closed in the middle of the song
        clock.now += 1
        refresh()
        tick()
    assert until(lambda: player.playing) and api.get("/api/queue")["playback_state"] == "playing"
    assert until(lambda: ask(client, "obs2")["command"] == "play") and not player.playing      # the next stream takes the song up again, alone


@linux
def test_a_spotify_that_does_not_obey_does_not_block_the_queue(api, client, bus, monkeypatch):
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(spotify, "clock", lambda: clock.now)
    fake_spotify.Player(bus)
    monkeypatch.setattr(spotify._Linux, "act", lambda *_: True)
    refresh()
    api.post("/api/add_manual", {"video_id": "one", "title": "One"})
    answers = []
    for _ in range(12):
        refresh()
        answers.append(ask(client, "obs1")["command"])
        clock.now += 5
        time.sleep(0.02)
    assert answers[0] == "stop" and answers[-1] == "play"


@linux
def test_a_page_in_the_background_is_woken_when_spotify_is_quiet(api, client, bus, sockets):
    fake_spotify.Player(bus)
    page = sockets("dashboard")
    api.post("/api/add_manual", {"video_id": "one", "title": "One"})
    seen = []
    assert ask(client, "window", here=True)["command"] == "stop"

    def woken():
        seen.extend(name for name, _data in page.events())
        return "music_ask" in seen
    assert until(woken)
    seen.clear()
    ask(client, "window", here=True)
    assert until(woken) and ask(client, "window", here=True)["command"] == "play"


def test_requests_need_a_spotify_that_starts_songs_by_itself(api, monkeypatch):
    """A link opened on Windows brings Spotify to the front and does not always play. Good enough for a press, not for requests."""
    monkeypatch.setattr(spotify.sys, "platform", "win32")
    monkeypatch.setattr(spotify, "cli_path", lambda: "")
    monkeypatch.setattr(spotify, "_backend", types.SimpleNamespace(can={"play", "pause"}))
    monkeypatch.setitem(spotify._state, "running", True)
    shown = api.get("/api/spotify")["spotify"]
    assert "start" in shown["can"] and shown["requests"] is False
    monkeypatch.setattr(spotify, "cli_path", lambda: "C:\\spotify_cli.exe")
    assert api.get("/api/spotify")["spotify"]["requests"] is True


def test_the_length_limit_counts_for_spotify_links(monkeypatch):
    page = '<meta property="og:title" content="Long"/><meta property="og:description" content="Artist · Song"/><meta name="music:duration" content="5400"/><meta property="og:image" content="https://i.scdn.co/x"/>'
    monkeypatch.setattr(songs.requests, "get", lambda *_a, **_k: types.SimpleNamespace(text=page, raise_for_status=lambda: None, status_code=200, ok=True))
    track = songs.spotify_track("https://open.spotify.com/track/" + THIRD[14:])
    assert (track["title"], track["channel"], track["duration"]) == ("Long", "Artist", 5400)


# ── A request lets the song in Spotify finish ────────────────────────────────


@pytest.fixture()
def beside(api, client, run_now, monkeypatch):
    """TikNova beside a Spotify that plays the streamer's own list, on every system. go(seconds) lets time pass with a player open in OBS."""
    clock = types.SimpleNamespace(now=5000.0)
    page = {"song": 0, "position": 0, "title": ""}

    def start(in_app=False, wait=True, **how):
        app_ = fake_spotify.Playlist(clock, **how)
        monkeypatch.setattr(music, "clock", lambda: clock.now)
        monkeypatch.setattr(spotify, "clock", lambda: clock.now)
        monkeypatch.setattr(spotify, "_system", lambda: app_)
        monkeypatch.setattr(spotify, "_backend", app_)
        monkeypatch.setattr(spotify, "cli_path", lambda: "")
        monkeypatch.setattr(spotify, "ready", lambda: spotify._state["running"])      # on Windows only with spotify_cli, which is not here
        monkeypatch.setattr(spotify, "_aside", lambda work: work())
        found = {"app": lambda text: [{"video_id": SECOND if text == "two" else THIRD, "platform": "spotify", "title": text, "duration": 240}], "page": lambda text: [{"video_id": "yt" + text, "title": text, "duration": 60}]}
        monkeypatch.setattr(songs, "find", lambda text: found["app" if in_app else "page"](text))
        api.post("/api/songs/config", {"wait_spotify": wait, "in_spotify": in_app})
        go(2)
        return app_

    def go(seconds):
        for _ in range(seconds):
            clock.now += 1
            refresh()                                                  # the app looks at Spotify in a thread of its own
            answer = client.get(f"/api/widget_sync?titles=1&page=obs1&song={page['song']}&position={page['position']}&duration={60 if page['song'] else 0}").get_json()
            if answer["command"] != "play":
                page.update(song=0, position=0, title="")
            elif answer["song"]["id"] != page["song"]:
                page.update(song=answer["song"]["id"], position=0, title=answer["song"]["title"])
            elif answer["playback_state"] == "playing":
                page["position"] += 1
                if page["position"] >= 60:
                    api.post("/api/mark_played", {"id": page["song"]})
                    page.update(song=0, position=0, title="")
            tick()
    return types.SimpleNamespace(start=start, go=go, page=page, clock=clock, ask=lambda name: api.sim(type="chat", username="v" + name, message="!sr " + name),
                                 titles=lambda: [song["title"] for song in api.get("/api/queue")["queue"]])


def test_without_the_setting_a_request_starts_at_once(beside):
    own = beside.start(wait=False, position=50)
    beside.ask("one")
    beside.go(3)
    assert beside.page["title"] == "one" and not own.playing and own.song[1] == "Morning Orbit"


def test_a_request_waits_until_the_song_in_spotify_is_over(beside):
    own = beside.start(position=100)
    beside.ask("one")
    beside.ask("two")
    beside.go(90)
    assert own.playing and own.orders == [] and beside.page["title"] == "" and beside.titles() == ["one", "two"]
    beside.go(12)
    assert beside.page["title"] == "one" and not own.playing and own.song[1].startswith("Second")      # the first song was heard to its end
    beside.go(62)
    assert beside.page["title"] == "two" and own.orders == ["pause"]    # those that wait play in a row, not after one more song each
    beside.go(70)
    assert beside.titles() == [] and own.playing and own.song[1].startswith("Second") and own.orders == ["pause", "play"]
    beside.ask("three")
    beside.go(30)
    assert own.playing and beside.titles() == ["three"] and beside.page["title"] == ""      # and the next one waits again


def test_a_request_in_the_app_waits_too(beside):
    own = beside.start(in_app=True, position=150)
    beside.ask("one")
    beside.go(40)
    assert own.orders == [] and own.song[1] == "Morning Orbit" and beside.titles() == ["one"]
    beside.go(12)
    assert own.orders == ["start"] and own.song[1] == "Third Rock" and own.playing


@pytest.mark.parametrize("what", ["play now", "play", "paused", "skipped", "switched off"])
def test_what_ends_the_waiting_early(api, beside, what):
    own = beside.start(position=20)
    beside.ask("one")
    beside.go(5)
    assert beside.page["title"] == "" and own.playing
    if what == "play now":
        api.post("/api/music/play_now", {"value": api.get("/api/queue")["queue"][0]["id"]})
    elif what == "play":
        api.post("/api/music/toggle")
    elif what == "paused":
        own.act("pause", None)
    elif what == "skipped":
        own.act("next", None)
    else:
        api.post("/api/songs/config", {"wait_spotify": False})
    beside.go(7 if what == "paused" else 4)
    assert beside.page["title"] == "one" and not own.playing


@pytest.mark.parametrize("in_app", [False, True])
def test_a_song_the_streamer_starts_meanwhile_is_let_finish_too(api, beside, in_app):
    own = beside.start(in_app=in_app, position=20)
    beside.ask("one")
    beside.go(5)
    api.post("/api/spotify/start", {"value": "spotify:track:" + "b" * 22})
    beside.go(170)
    assert own.playing and own.song[1].startswith("Second") and own.orders == ["start"] and beside.titles() == ["one"] and beside.page["title"] == ""
    beside.go(15)
    assert own.orders == (["start", "start"] if in_app else ["start", "pause"])      # at its end it is the turn of the request
    assert own.song[1] == "Third Rock" if in_app else beside.page["title"] == "one"


def test_a_start_that_fails_is_no_choice(client, beside, monkeypatch):
    own = beside.start(position=180)
    beside.ask("one")
    beside.go(2)
    monkeypatch.setattr(spotify, "play", lambda _uri: (_ for _ in ()).throw(spotify.SpotifyError("Spotify is not running.")))
    client.post("/api/spotify/start", json={"value": "spotify:track:" + "b" * 22})
    beside.go(22)
    assert beside.page["title"] == "one" and not own.playing


@pytest.mark.parametrize("in_app", [False, True])
@pytest.mark.parametrize("at", [100, 176])
def test_a_moment_of_silence_is_not_the_end_of_the_song(beside, in_app, at):
    """A slow line: Spotify says for two seconds that it does not play, in the middle of a song or while it loads the next one."""
    own = beside.start(in_app=in_app, position=at)
    beside.ask("one")
    own.silent(20, 23)
    beside.go(19)
    assert own.orders == [] and beside.titles() == ["one"]
    beside.go(200 - at)
    assert own.orders == (["start"] if in_app else ["pause"]) and not (own.playing and beside.page["title"])
    beside.go(80 if not in_app else 250)
    assert own.playing and beside.titles() == []       # and afterwards the streamer's own music goes on


def test_music_goes_on_after_a_change_of_songs_that_shows_late(beside):
    own = beside.start(position=180, slow=6)
    beside.ask("one")
    beside.go(30)
    assert beside.page["title"] == "one" and not own.playing
    beside.go(70)
    assert own.playing and own.orders == ["pause", "play"]


def test_a_request_beside_spotify_takes_no_turn(api, beside, monkeypatch):
    """Spotify is not paused for songs from YouTube, so one of them is no reason to cut the streamer's song off for the next request."""
    own = beside.start(in_app=True, position=20)
    api.post("/api/songs/config", {"hold_spotify": False})
    with app.app_context():
        db.session.add(Song(title="page", video_id="yt", platform="youtube", duration=60, requester="v1"))
        db.session.commit()
    beside.go(5)
    assert beside.page["title"] == "page" and own.playing
    beside.ask("one")
    beside.go(80)
    assert beside.titles() == ["one"] and own.orders == [] and own.song[1] == "Morning Orbit"


@pytest.mark.parametrize("what", ["paused", "play"])
def test_a_player_in_the_background_is_woken_when_the_waiting_is_over(api, beside, sockets, what):
    page = sockets("dashboard")
    own = beside.start(position=20)
    beside.ask("one")
    beside.go(3)
    assert beside.page["title"] == ""
    page.events()
    own.act("pause", None) if what == "paused" else api.post("/api/music/play")
    for _ in range(6):                                 # nobody asks meanwhile
        beside.clock.now += 1
        refresh()
        tick()
    assert "music_ask" in [name for name, _data in page.events()]


def test_play_pressed_before_the_player_is_open_counts(api, beside):
    own = beside.start(position=20)
    beside.ask("one")
    beside.clock.now += 20                             # the player is closed
    refresh()
    tick()
    assert music.where() == ""
    api.post("/api/music/play")
    tick()
    beside.go(3)
    assert beside.page["title"] == "one" and not own.playing


def test_a_song_on_repeat_does_not_keep_the_requests_waiting(beside):
    own = beside.start(position=170, repeat=True)
    beside.ask("one")
    beside.go(25)
    assert own.playing and beside.page["title"] == ""
    beside.go(10)
    assert beside.page["title"] == "one" and not own.playing


def test_one_failed_look_does_not_cut_the_song_off(beside, monkeypatch):
    own = beside.start(position=20)
    monkeypatch.setattr(spotify, "_process_runs", lambda: True)
    beside.ask("one")
    beside.go(5)
    real = own.read
    monkeypatch.setattr(own, "read", lambda: (_ for _ in ()).throw(TimeoutError()))
    beside.go(4)
    assert beside.page["title"] == "" and own.orders == []
    monkeypatch.setattr(own, "read", real)
    beside.go(5)
    assert beside.page["title"] == "" and own.playing


@pytest.mark.parametrize("late", [0, 2, 3, 4])
@pytest.mark.parametrize("at", [190, 193, 195])
@pytest.mark.parametrize("wait", [False, True])
def test_a_time_that_comes_late_does_not_end_a_request(beside, wait, at, late):
    """The title was new, the time still that of the song before, which was at its end. The request was taken for over after two seconds."""
    own = beside.start(in_app=True, wait=wait, position=at, late=late)
    beside.ask("one")
    beside.go(20)
    assert own.song[1] == "Third Rock" and beside.titles() == ["one"] and own.orders == ["start"]


@pytest.mark.parametrize("after", [1, 2, 3, 6])
def test_what_the_streamer_picks_right_after_a_start_plays_on(beside, after):
    """Also while the time is still that of the song before: this is no end of the request, and the next one must not start over it."""
    own = beside.start(in_app=True, wait=False, position=100, late=3)
    beside.ask("one")
    beside.ask("two")
    while "start" not in own.orders:
        beside.go(1)
    beside.go(after)
    own.act("next", None)
    beside.go(10)
    assert own.orders == ["start", "next"] and own.song[1] != "Third Rock" and own.playing and beside.titles() == ["two"]


# ── What the player in OBS shows, and the list of what comes next ────────────


@pytest.fixture()
def titles(client, beside):
    """go(seconds) lets time pass and returns the titles that came up on the stream meanwhile."""
    last = {"id": 0}

    def go(seconds):
        came = []
        for _ in range(seconds):
            beside.go(1)
            show = client.get("/api/widget_sync?waiting=yet&titles=1&page=second").get_json()["show"]      # a second scene without YouTube shows the same
            if show and show["id"] != last["id"]:
                last["id"] = show["id"]
                came.append((show["title"], show["requester"] or show["artist"]))
        return came
    return go


ONE, TWO, THREE = ((song[1], song[2]) for song in fake_spotify.SONGS)


def test_every_change_of_songs_is_shown_whoever_makes_it(api, beside, titles):
    own = beside.start(wait=False, position=150)
    assert titles(3) == [ONE]
    assert titles(60) == [TWO]                                         # the list moves on by itself
    own.act("next", None)                                              # pressed in Spotify
    assert titles(4) == [ONE]
    assert api.post("/api/spotify/next")["success"] and titles(4) == [TWO]
    assert api.post("/api/spotify/start", {"value": THIRD})["success"] and titles(4) == [THREE]
    own.act("pause", None)
    assert titles(5) == []
    own.act("play", None)
    assert titles(5) == []                                             # the same song goes on
    beside.ask("one")
    assert titles(6) == [("one", "vone")]
    assert api.post("/api/music/skip")["success"] and titles(8) == [THREE]      # Spotify goes on
    beside.ask("one")
    titles(4)
    beside.ask("two")
    assert titles(75) == [("two", "vtwo")] and titles(60) == [THREE]   # one request after the other, and then the streamer's music again


def test_the_list_for_viewers_follows_spotify_too(api, beside, titles, sockets, monkeypatch):
    """The overlay "Next Songs" (tiknova/songboard.py): what is really heard, and the requests that are still to come."""
    monkeypatch.setattr(songboard, "CALM", 0)                          # what is sent is looked at here, not how often
    page = sockets("songreply")
    own = beside.start(wait=True, position=150)

    def seen():
        here = api.get("/api/songs/board")["board"]
        return here["now"] and (here["now"]["title"], here["now"]["requester"] or here["now"]["artist"]), [song["title"] for song in here["next"]], here["waiting"]
    titles(3)
    assert seen() == (ONE, [], 0)
    beside.ask("one")
    beside.ask("two")
    first, second = [data for name, data in page.events() if name == "song_reply"]
    assert seen() == (ONE, ["one", "two"], 2)                          # they wait for the end of what plays in Spotify
    assert (first["place"], second["place"]) == (1, 2) and 40 <= first["wait"] <= 50 and second["wait"] == first["wait"] + 60      # a request here is a minute long
    for _ in range(60):
        if seen()[0] != ONE:
            break
        beside.go(1)
    beside.go(3)
    assert seen() == (("one", "vone"), ["two"], 1)
    own.act("play", None)                                              # the streamer starts their own music over it: the request is paused, and comes first again
    titles(6)
    assert seen() in ((ONE, ["one", "two"], 2), (TWO, ["one", "two"], 2))
    api.post("/api/songs/config", {"show_spotify": False})             # songs of the streamer are not to be seen on the stream: what remains is the request, which is paused
    assert seen() == (("one", "vone"), ["two"], 1) and api.get("/api/songs/board")["board"]["now"]["paused"]
    api.post("/api/music/play")
    titles(6)
    assert seen() == (("one", "vone"), ["two"], 1)


def test_songs_that_are_skipped_at_once_do_not_flicker(beside, titles):
    own = beside.start(wait=False)
    titles(3)
    came = []
    for _ in range(3):
        own.act("next", None)
        came += titles(1)
    assert came + titles(3) == [TWO]


def test_what_the_streamer_hears_while_the_requests_are_paused_is_shown(api, beside, titles):
    own = beside.start(wait=False)
    titles(3)
    beside.ask("one")
    assert titles(6) == [("one", "vone")]
    own.act("play", None)                                              # in Spotify: that is what they want to hear
    assert titles(6) == [ONE] and api.get("/api/queue")["playback_state"] == "paused"
    own.act("next", None)
    assert titles(4) == [TWO]
    api.post("/api/music/play")
    assert titles(6) == [("one", "vone")]


@pytest.mark.parametrize("playing", [True, False])
def test_a_request_in_the_app_is_shown_once_and_with_its_viewer(beside, titles, playing):
    own = beside.start(in_app=True, wait=False, playing=playing)
    before = titles(3)
    assert before == ([ONE] if playing else [])
    beside.ask("three")
    assert titles(200) == [("three", "vthree")] and own.song[1] == THREE[0]
    after = titles(60)
    assert len(after) == (1 if playing else 0) and THREE not in after  # over: the app's own name for it never comes up


@pytest.mark.parametrize("how", ["pause", "gap", "advertisement"])
def test_a_paused_request_does_not_come_up_when_spotify_is_silent(api, beside, titles, monkeypatch, how):
    own = beside.start(wait=False)
    beside.ask("one")
    titles(6)
    own.act("play", None)
    assert titles(6) == [ONE] and api.get("/api/queue")["playback_state"] == "paused"
    if how == "pause":
        own.act("pause", None)
        assert titles(6) == []
        own.act("play", None)
        assert titles(6) == []
    elif how == "gap":
        own.act("next", None)
        own.silent(0, 3)
        assert titles(10) == [TWO]
    else:
        real = own.read
        monkeypatch.setattr(own, "read", lambda: dict(real(), title="Advertisement", artist="", album="", uri="spotify:ad:1"))
        assert titles(6) == []
        monkeypatch.setattr(own, "read", real)
        assert titles(6) == []


def test_a_song_skipped_between_two_slow_looks_is_not_shown(client, beside):
    """On a Mac Spotify is looked at every two seconds."""
    own, came = beside.start(wait=False), []
    began = beside.clock.now

    def at(second, look=False, press=False):
        beside.clock.now = began + second
        if press:
            own.act("next", None)
        if look:
            refresh()
        show = ask(client, "obs1")["show"]
        if show and show["title"] not in came[-1:]:
            came.append(show["title"])
    at(0, look=True)
    at(1.5, look=True)
    assert came == [ONE[0]]
    at(10, press=True)
    at(10.1, look=True)
    seen = own.song[1]
    own.act("start", THIRD)                                            # what was seen is over already
    at(11.3)
    at(12.1, look=True)
    at(13.2, look=True)
    assert seen == TWO[0] and came == [ONE[0], THREE[0]]


def test_a_request_that_no_player_can_play_does_not_stand_in_the_way(api, client, beside):
    own, came = beside.start(wait=False), []

    def watch(seconds):
        """Only a player that does not reach YouTube is open."""
        for _ in range(seconds):
            beside.clock.now += 1
            refresh()
            tick()
            show = client.get("/api/widget_sync?waiting=1&titles=1&page=obs2").get_json()["show"]
            if show and show["title"] not in came[-1:]:
                came.append(show["title"])
    watch(60)                                                          # the page of beside is gone for long
    beside.ask("one")
    api.post("/api/music/play_now", {"value": api.get("/api/queue")["queue"][0]["id"]})
    own.act("play", None)
    watch(8)
    own.act("next", None)
    watch(5)
    assert came == [ONE[0], TWO[0]]


def test_a_page_that_opens_late_does_not_show_the_song_before(client, beside):
    own = beside.start(wait=False)
    beside.go(3)
    own.act("next", None)
    beside.clock.now += 9                                              # nobody watched: Spotify is looked at every ten seconds
    assert ask(client, "new")["show"] is None                          # it asks Spotify at once instead
    beside.clock.now += 1
    refresh()
    assert ask(client, "new")["show"]["title"] == TWO[0]


def test_play_now_is_tried_again_before_the_others(api, beside, monkeypatch):
    own = beside.start(in_app=True, wait=False, playing=False)
    api.post("/api/music/pause")
    beside.ask("two")
    beside.ask("three")
    number = {song["title"]: song["id"] for song in api.get("/api/queue")["queue"]}
    real, tried = own.act, []

    def act(action, value):
        if action == "start":
            tried.append(value)
            if len(tried) == 1:
                raise OSError("busy")
        return real(action, value)
    monkeypatch.setattr(own, "act", act)
    monkeypatch.setattr(spotify, "_open", lambda uri: (_ for _ in ()).throw(spotify.SpotifyError("busy")))
    api.post("/api/music/play_now", {"value": number["three"]})
    beside.go(8)
    assert tried == [THIRD, THIRD] and own.song[1] == THREE[0]


def test_the_streamer_can_keep_their_own_songs_off_the_stream(api, beside, titles):
    beside.start(wait=False)
    api.post("/api/songs/config", {"show_spotify": False})
    assert titles(5) == []
    beside.ask("one")
    assert titles(5) == [("one", "vone")]
    api.post("/api/songs/config", {"show_spotify": True})
    api.post("/api/music/skip")
    assert titles(8) == [ONE]


def test_an_advertisement_is_not_shown(beside, titles, monkeypatch):
    own = beside.start(wait=False)
    titles(3)
    real = own.read
    monkeypatch.setattr(own, "read", lambda: dict(real(), title="Advertisement", artist="", album="", uri="spotify:ad:1"))
    assert titles(5) == []


def test_the_cover_of_windows_reaches_the_stream(client, beside, monkeypatch):
    own = beside.start(wait=False)
    real = own.read
    monkeypatch.setattr(own, "read", lambda: dict(real(), cover=""))
    beside.go(3)
    first = ask(client, "obs1")["show"]
    assert first["thumbnail_url"] == "/static/icon-96.png"
    monkeypatch.setattr(own, "read", lambda: dict(real(), cover="/api/spotify/cover?of=1"))      # the picture comes a little later
    beside.go(1)
    then = ask(client, "obs1")["show"]
    assert then["thumbnail_url"] == "/api/spotify/cover?of=1" and then["id"] == first["id"]


def test_the_app_is_followed_while_only_the_player_in_obs_is_open(client, monkeypatch):
    looked = []
    monkeypatch.setattr(spotify, "refresh", lambda: looked.append(1) or dict(spotify._NOTHING))
    monkeypatch.setattr(spotify, "_system", object)                    # as on Windows and Linux, where there is always something to ask
    monkeypatch.setattr(spotify, "_aside", lambda work: None)          # a page that opens asks once by itself: here only the loop counts

    def stop(_seconds):
        raise SystemExit
    monkeypatch.setattr(spotify.time, "sleep", stop)
    with pytest.raises(SystemExit):
        spotify._loop()
    assert not looked
    for number, said in enumerate(("", "&waiting=yet", "&waiting=1")):      # also when it does not reach YouTube
        client.get("/api/widget_sync?titles=1&page=obs1" + said)
        with pytest.raises(SystemExit):
            spotify._loop()
        assert len(looked) == number + 1
        with app.app_context():
            music.tick(music.clock() + 1000)                           # and it is forgotten when it is gone
        with pytest.raises(SystemExit):
            spotify._loop()
        assert len(looked) == number + 1


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_the_page_in_obs_brings_up_every_title_once():
    root = Path(__file__).resolve().parents[1]
    result = subprocess.run(["node", str(root / "tests/widget_check.mjs"), str(root / "templates/widget.html")], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert result.returncode == 0, "\n".join(line for line in result.stdout.splitlines() if not line.startswith("ok")) + result.stderr[-1500:]


class Queue:
    """spotify_cli in front of an app with a list and with songs that were queued by hand. ``deaf``: it takes no new ones."""

    def __init__(self, queued, rest, deaf=False):
        self.now, self.queued, self.rest, self.deaf, self.asked = "a", list(queued), list(rest), deaf, []

    def __call__(self, *words, **_flags):
        self.asked.append(" ".join(words))
        if words == ("queue", "list"):
            return {"currently_playing": {"uri": self.uri(self.now)}, "next_tracks": [{"uri": self.uri(name), "name": name, "artist": "x", "provider": "queue" if number < len(self.queued) else "context"}
                                                                                      for number, name in enumerate(self.queued + self.rest)]}
        if words[:2] == ("queue", "add") and not self.deaf:
            self.queued.append(words[2][-1])
        elif words == ("next",):
            self.now = (self.queued or self.rest).pop(0)
        elif words[0] == "play":
            self.now = words[1][-1]
        return {}

    @staticmethod
    def uri(name):
        return "spotify:track:" + name * 22


@pytest.mark.parametrize("queued, rest, chosen, left", [
    ("", "bcde", "b", "cde"), ("", "bcde", "d", "bcde"), ("q", "bcd", "q", "bcd"), ("qr", "bcd", "r", "qbcd"), ("qr", "bcd", "b", "qrcd"), ("qr", "bcd", "d", "qrbcd")])
def test_a_song_further_down_plays_now_and_the_list_goes_on(api, monkeypatch, queued, rest, chosen, left):
    app_ = Queue(queued, rest)
    monkeypatch.setattr(spotify, "cli", app_)
    monkeypatch.setitem(spotify._state, "running", True)
    monkeypatch.setitem(spotify._state, "playing", True)
    rows = api.get("/api/spotify/browse?what=queue")["queue"]
    assert [row["queued"] for row in rows] == [True] * len(queued) + [False] * len(rest)
    place = next(number for number, row in enumerate(rows) if row["title"] == chosen)
    assert api.post("/api/spotify/jump", {"value": rows[place]["video_id"], "place": place})["success"]
    assert app_.now == chosen and "".join(app_.queued + app_.rest) == left and "resume" not in app_.asked


def test_a_second_press_does_not_start_the_song_again(api, monkeypatch):
    app_ = Queue("", "bcb")
    monkeypatch.setattr(spotify, "cli", app_)
    monkeypatch.setitem(spotify._state, "running", True)
    monkeypatch.setitem(spotify._state, "playing", True)
    for _press in range(2):
        assert api.post("/api/spotify/jump", {"value": Queue.uri("b"), "place": 0})["success"]
    assert app_.now == "b" and app_.rest == ["c", "b"] and app_.asked == ["queue list", "next", "queue list"]


def test_the_song_that_plays_can_be_played_again_from_the_list(api, monkeypatch):
    app_ = Queue("a", "bca")
    monkeypatch.setattr(spotify, "cli", app_)
    monkeypatch.setitem(spotify._state, "running", True)
    monkeypatch.setitem(spotify._state, "playing", True)
    assert api.post("/api/spotify/jump", {"value": Queue.uri("a"), "place": 0})["success"]
    assert app_.now == "a" and app_.queued == [] and app_.asked == ["queue list", "next"]


def test_a_song_far_down_does_not_start_the_program_a_hundred_times(api, monkeypatch):
    app_ = Queue("q" * 59, "bcd")
    monkeypatch.setattr(spotify, "cli", app_)
    monkeypatch.setattr(spotify, "cli_path", lambda: "x")
    monkeypatch.setitem(spotify._state, "running", True)
    monkeypatch.setitem(spotify._state, "playing", True)
    assert api.post("/api/spotify/jump", {"value": Queue.uri("c"), "place": 60})["success"]
    assert app_.now == "c" and len(app_.asked) <= 3 and len(app_.queued) == 59


def test_a_list_that_moved_on_or_does_not_obey_still_plays_the_song(api, monkeypatch):
    app_ = Queue("", "bcd")
    monkeypatch.setattr(spotify, "cli", app_)
    monkeypatch.setattr(spotify, "cli_path", lambda: "x")
    monkeypatch.setitem(spotify._state, "running", True)
    assert api.post("/api/spotify/jump", {"value": Queue.uri("c"), "place": 0})["success"]
    assert app_.now == "c" and app_.rest == ["b", "c", "d"] and app_.asked[-1] == "resume"      # it was paused
    app_.deaf = True
    assert api.post("/api/spotify/jump", {"value": Queue.uri("d"), "place": 2})["success"] and app_.now == "d"
    assert api.post("/api/spotify/jump", {"value": Queue.uri("z"), "place": 1})["success"] and app_.now == "z"      # not on the list any more
    assert not api.post("/api/spotify/jump", {"value": "nonsense"})["success"]
