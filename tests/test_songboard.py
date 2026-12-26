"""What viewers see of the song requests: the list of the next songs and the answers to requests. What the two pages do with it is
played through in Node (songboard_check.js), what the server says is tested here."""
import re
import shutil
import subprocess
import threading
import types
from pathlib import Path

import pytest

from tiknova import backup, chatbot, economy, moderation, music, pages, songboard, songs
from tiknova.core import OVERLAY_HOST, Song, app, cfg_get, cfg_update, db

ROOT = Path(__file__).resolve().parent.parent
CHECK = ROOT / "tests" / "songboard_check.js"
NODE = shutil.which("node")
CASES = re.findall(r"^  (?:async )?([a-z]\w+)\(\) \{$", CHECK.read_text(encoding="utf-8"), re.M)


@pytest.mark.skipif(not NODE, reason="needs Node")
@pytest.mark.parametrize("case", CASES)
def test_page(case):
    result = subprocess.run([NODE, str(CHECK), case], capture_output=True, encoding="utf-8", timeout=60)
    assert result.returncode == 0, result.stderr


def test_every_case_was_found():
    assert len(CASES) >= 15


@pytest.fixture(autouse=True)
def at_once(monkeypatch):
    """Most checks look at what is sent, not at how often: see test_the_list_changes_once_a_second_at_most."""
    monkeypatch.setattr(songboard, "CALM", 0)


@pytest.fixture()
def clock(monkeypatch):
    clock = types.SimpleNamespace(now=5000.0)
    monkeypatch.setattr(music, "clock", lambda: clock.now)
    monkeypatch.setattr(songs.time, "monotonic", lambda: clock.now)
    return clock


@pytest.fixture()
def found(monkeypatch, run_now, clock):
    """What a search finds: the text itself as a song of 100 seconds, or what ``special`` has for it."""
    special = {}
    monkeypatch.setattr(songs, "find", lambda text: special.get(text, [{"video_id": "v-" + text, "title": text, "channel": "Band of " + text, "duration": 100, "thumbnail_url": f"https://i.ytimg.com/{text}.jpg"}]))
    return special


@pytest.fixture()
def wish(api, found, clock):
    """wish("mia", "one"): a viewer asks for songs in the chat. A little time lies between two wishes, so nobody is a crowd."""
    def ask(username, *texts):
        for text in texts:
            clock.now += 25
            api.sim(type="chat", username=username, nickname=username.title(), message="!sr " + text)
    return ask


def play(client, song=0, position=0, duration=200, page="obs"):
    """The player in OBS asks for its song, or says how far it is."""
    query = f"titles=1&page={page}" + (f"&song={song}&position={position}&duration={duration}" if song else "")
    return client.get("/api/widget_sync?" + query).get_json()


def board(api):
    return api.get("/api/songs/board")["board"]


def names(api):
    return [song["title"] for song in board(api)["next"]]


def number(title):
    with app.app_context():
        return Song.query.filter_by(title=title, is_played=False).one().id


def replies(page):
    return [data for name, data in page.events() if name == "song_reply"]


def lists(page):
    return [data for name, data in page.events() if name == "songs_board"]


def look():
    with app.app_context():
        songboard.look()


# ── A song is in the queue ───────────────────────────────────────────────────


def test_a_viewer_is_told_at_which_place_the_song_is(client, sockets, wish, clock):
    page = sockets("songreply")
    play(client)                                                          # the player is open in OBS
    wish("mia", "one")
    first = replies(page)[-1]
    assert first["added"] and (first["requester"], first["title"], first["artist"], first["place"], first["wait"]) == ("mia", "one", "Band of one", 1, 0)
    assert first["cover"] == "https://i.ytimg.com/one.jpg" and first["message"] == ""
    song = play(client)["song"]
    clock.now += 1
    play(client, song["id"], 61)
    wish("tom", "two")
    second = replies(page)[-1]
    assert (second["place"], second["wait"]) == (1, 200 - 61 - 25)        # the song before is 200 seconds long, and time goes on between two reports
    play(client, song["id"], 86)
    clock.now -= 25
    wish("zoe", "three")
    third = replies(page)[-1]
    assert (third["place"], third["wait"]) == (2, 200 - 86 + 100)


def test_no_time_is_promised_that_nobody_knows(api, client, sockets, wish, found):
    page = sockets("songreply")
    last = lambda: [(one["place"], one["wait"]) for one in replies(page)][-1]      # noqa: E731
    wish("mia", "nobody plays")                                           # no player is open
    assert last() == (1, None)
    song = play(client)["song"]
    play(client, song["id"], 10)
    found["unknown"] = [{"video_id": "u", "title": "unknown", "duration": 0}]
    wish("tom", "unknown")
    assert last()[1] is not None                                          # its own length does not matter
    play(client, song["id"], 20)
    wish("tom", "after it")
    assert last() == (2, None)
    api.post("/api/action", {"action": "remove", "id": number("unknown")})
    api.post("/api/action", {"action": "toggle_playback"})
    wish("zoe", "while paused")
    assert last()[1] is None


def test_the_chatbot_confirms_a_song_only_if_the_streamer_wants_it(api, client, sockets, wish):
    chat = sockets("chat")
    lines = lambda: [data["text"] for name, data in chat.events() if name == "chatbot_message"]      # noqa: E731
    play(client)
    wish("mia", "one")
    assert lines() == []                                                  # as in every version before
    assert api.post("/api/songs/config", {"answer_added": True})["config"]["answer"] is True
    wish("mia", "two")
    song = play(client)["song"]
    play(client, song["id"], 5)
    wish("tom", "three")
    assert lines() == ["@mia: “two” is in the queue, place 2.", "@tom: “three” is in the queue, place 2."]
    api.post("/api/action", {"action": "clear"})
    wish("tom", "four")
    assert lines() == ["@tom: “four” is up next."]


def test_the_streamers_own_songs_are_not_answered(api, client, sockets, found):
    page = sockets("songreply")
    assert api.post("/api/add_manual", {"video_id": "x", "title": "mine"})["success"]
    assert replies(page) == []


# ── And why it is not ────────────────────────────────────────────────────────


REASONS = {
    "Only followers can request songs.": {"who": "followers"},
    "Only subscribers can request songs.": {"who": "subscribers"},
    "Only members of the Fan Club can request songs.": {"who": "fan_club"},
    "Only moderators can request songs.": {"who": "moderators"},
    "A song request costs 5 Coins.": {"cost": 5},
    "That song is too long. The most is 1 minutes.": {"max_duration": 60},
    "That song is not played here.": {"blocked_words": "wanted"},
}


@pytest.mark.parametrize("message", REASONS)
def test_every_rule_says_why(api, sockets, wish, message):
    api.post("/api/songs/config", REASONS[message])
    page = sockets("songreply")
    wish("mia", "wanted")
    told = replies(page)
    assert [(one["added"], one["requester"], one["message"]) for one in told] == [(False, "mia", message)] and board(api)["waiting"] == 0
    assert told[0]["title"] == ("wanted" if "max_duration" in REASONS[message] or "blocked_words" in REASONS[message] else "")      # known only once it was looked up


def test_the_other_reasons(api, client, sockets, wish, found):
    page = sockets("songreply")
    reason = lambda: (replies(page) or [{"message": "-"}])[-1]["message"]      # noqa: E731
    found["nothing"], found["radio"] = [], [{"video_id": "r", "title": "radio", "live": True}]
    wish("mia", "nothing")
    assert reason() == "No song found."
    wish("mia", "radio")
    assert reason() == "A live stream cannot be requested."
    wish("mia", "one")
    reason()
    wish("tom", "one")
    assert reason() == "That song is already in the queue."
    api.post("/api/songs/config", {"max_per_user": 1})
    wish("mia", "two")
    assert "waiting" in reason()
    api.post("/api/songs/config", {"queue_limit": 1})
    wish("zoe", "three")
    assert "full" in reason().lower() and board(api)["full"] is True


def test_a_song_that_turns_out_not_to_play_is_answered_too(api, client, sockets, wish):
    api.post("/api/songs/config", {"cost": 5})
    with app.app_context():
        economy.earn("mia", 5, "test")
        db.session.commit()
    page = sockets("songreply")
    wish("mia", "one")
    song = play(client)["song"]
    assert client.post("/api/mark_played", json={"id": song["id"], "failed": True}).get_json()["success"]
    told = replies(page)
    assert [one["added"] for one in told] == [True, False] and told[1]["message"] == "Your song cannot be played here. Your coins are back."
    assert (told[1]["title"], told[1]["cover"], told[1]["requester"]) == ("one", "https://i.ytimg.com/one.jpg", "mia")


def test_the_streamer_can_silence_the_chatbot_and_keep_the_overlay(api, sockets, wish):
    api.post("/api/songs/config", {"answer": False, "who": "moderators"})
    page, chat = sockets("songreply"), sockets("chat")
    wish("mia", "one")
    assert len(replies(page)) == 1 and not [1 for name, _data in chat.events() if name == "chatbot_message"]


# ── Who is not answered, and a crowd ─────────────────────────────────────────


def test_a_blocked_or_ignored_viewer_is_not_answered(api, sockets, wish, found, monkeypatch):
    api.post("/api/songs/config", {"blocked_viewers": "troll"})
    page = sockets("songreply")
    wish("troll", "one")
    api.post("/api/ignored", {"username": "mia"})
    wish("mia", "one")
    assert replies(page) == []
    real = songs.find

    def slow(text):                                                       # they are ignored while the song is looked up
        moderation.ignore("tom")
        return real(text)
    monkeypatch.setattr(songs, "find", slow)
    wish("tom", "one")
    assert replies(page) == [] and board(api)["waiting"] == 0


@pytest.mark.parametrize("text, added", [("one", True), ("nothing", False)])
def test_a_line_that_was_taken_off_has_no_answer(api, sockets, wish, found, monkeypatch, text, added):
    found["nothing"] = []
    page, chat, real = sockets("songreply"), sockets("chat"), songs.find
    api.post("/api/songs/config", {"answer_added": True})

    def slow(wanted):                                                     # the streamer takes the line off while the song is looked up
        moderation.take_off([[data["id"] for name, data in chat.events() if name == "chat_message"][-1]])
        return real(wanted)
    monkeypatch.setattr(songs, "find", slow)
    wish("tom", text)
    assert replies(page) == [] and not [1 for name, _data in chat.events() if name == "chatbot_message"]
    assert board(api)["waiting"] == (1 if added else 0)                   # the song itself stays, as before


def test_an_answer_names_the_line_it_belongs_to(sockets, wish):
    page, chat = sockets("songreply"), sockets("chat")
    wish("mia", "one")
    line = [data["id"] for name, data in chat.events() if name == "chat_message"][-1]
    assert line and replies(page)[-1]["line"] == line                     # so the page can take it down with the line


def test_a_crowd_that_is_refused_does_not_flood_the_stream(api, sockets, found, clock):
    api.post("/api/songs/config", {"who": "moderators"})
    page = sockets("songreply")
    for viewer in range(30):
        api.sim(type="chat", username=f"viewer{viewer}", message="!sr one")
    assert len(replies(page)) == songs.ANSWERS
    clock.now += 11
    api.sim(type="chat", username="viewer0", message="!sr one")           # the same viewer again, too soon
    api.sim(type="chat", username="viewer29", message="!sr one")
    assert [one["requester"] for one in replies(page)] == ["viewer29"]


# ── The list ─────────────────────────────────────────────────────────────────


def test_the_list_follows_every_change(api, client, sockets, wish):
    page = sockets("nextsongs")
    play(client)
    wish("mia", "one", "two")
    song = play(client)["song"]
    play(client, song["id"], 5)
    wish("tom", "three", "four")
    wish("zoe", "five")

    def now():
        """What the page was told last is what a page that is loaded now gets."""
        said = lists(page)
        here = board(api)
        assert said[-1] == here and [one["n"] for one in said] == sorted({one["n"] for one in said})
        return [one["title"] for one in here["next"]], here["waiting"], here["now"] and here["now"]["title"]
    assert now() == (["two", "three", "four", "five"], 4, "one")
    assert [(row["requester"], row["artist"], row["duration"]) for row in board(api)["next"]][0] == ("mia", "Band of two", 100)
    api.post("/api/action", {"action": "first", "id": number("five")})    # the streamer moves it to the front, in the dashboard or on the Companion
    assert now()[0] == ["five", "two", "three", "four"]
    api.post("/api/action", {"action": "remove", "id": number("three")})
    assert now() == (["five", "two", "four"], 3, "one")
    api.sim(type="chat", username="tom", message="!revoke")
    assert now()[0] == ["five", "two"]
    api.post("/api/action", {"action": "skip"})
    assert play(client)["song"]["title"] == "five"
    look()                                                                # the watcher does this once a second
    assert now() == (["two"], 1, "five")
    api.post("/api/ignored", {"username": "mia"})                         # their songs go, also from the stream
    assert now() == ([], 0, "five")
    wish("tom", "six")
    api.post("/api/action", {"action": "clear"})
    look()
    assert now() == ([], 0, None)


def test_a_song_whose_turn_it_is_waits_first_while_nobody_hears_it(api, client, wish, clock):
    wish("mia", "one", "two")
    assert board(api)["now"] is None and names(api) == ["one", "two"] and board(api)["waiting"] == 2
    song = play(client)["song"]
    play(client, song["id"], 5)
    here = board(api)
    assert here["now"]["title"] == "one" and here["now"]["requester"] == "mia" and not here["now"]["paused"] and names(api) == ["two"]
    api.post("/api/action", {"action": "toggle_playback"})
    assert board(api)["now"]["paused"] is True and names(api) == ["two"]
    clock.now += 60                                                       # OBS was closed, and the watcher notices
    with app.app_context():
        music.tick()
    assert board(api)["now"] is None and names(api) == ["one", "two"] and board(api)["waiting"] == 2


def test_more_songs_than_the_list_can_show_are_counted(api, wish):
    api.post("/api/songs/config", {"max_per_user": 0})
    wish("mia", *[f"song {n}" for n in range(14)])
    here = board(api)
    assert len(here["next"]) == songboard.ROWS_MOST and here["waiting"] == 14 and here["next"][0]["title"] == "song 0"


def test_the_list_knows_how_to_ask_for_a_song(api, sockets):
    page = sockets("nextsongs")
    look()
    assert {key: board(api)[key] for key in ("command", "enabled", "who", "cost", "full")} == {"command": "!sr", "enabled": True, "who": "everyone", "cost": 0, "full": False}
    lists(page)
    api.post("/api/songs/config", {"command": "!song", "who": "fan_club", "fan_level": 3, "cost": 20, "enabled": False})
    api.post("/api/settings", {"theme": "gold"})
    look()
    said = lists(page)[-1]
    assert (said["command"], said["who"], said["fan_level"], said["cost"], said["currency"], said["enabled"], said["look"]) == ("!song", "fan_club", 3, 20, "Coins", False, "gold")


def test_nothing_is_sent_twice_and_nothing_is_looked_up_for_nobody(api, sockets, wish, monkeypatch):
    page = sockets("nextsongs")
    wish("mia", "one")
    lists(page)
    look(); look()
    assert lists(page) == []
    page.disconnect()
    monkeypatch.setattr(songboard, "board", lambda: pytest.fail("no page shows the list"))
    look()
    wish("mia", "two")


def test_a_page_that_is_loaded_again_gets_a_number_that_is_not_older(api, wish):
    before = board(api)
    wish("mia", "one")
    after = board(api)
    assert after["n"] > before["n"] and board(api) == after


def test_the_name_of_the_artist_is_left_out_if_nobody_knows_it(api, wish, found):
    found["bare"] = [{"video_id": "b", "title": "bare", "duration": 100}]
    wish("mia", "bare")
    row = board(api)["next"][0]
    assert row["artist"] == "" and row["cover"].startswith("https://i.ytimg.com/")


def test_the_loop_of_the_music_keeps_the_list_up_to_date(monkeypatch):
    """What changes without a word of the queue (Spotify goes on, a player is closed, a setting) is noticed there."""
    class Enough(BaseException):
        pass
    seen = []
    monkeypatch.setattr(music, "tick", lambda: 1.0)
    monkeypatch.setattr(songboard, "look", lambda: seen.append(1))

    def pause(_seconds):
        raise Enough
    monkeypatch.setattr(music.time, "sleep", pause)
    with pytest.raises(Enough):
        music._loop()
    assert seen == [1]


# ── Test buttons, options and settings ───────────────────────────────────────


def test_the_test_buttons_touch_no_song(api, sockets):
    reply, songs_page = sockets("songreply"), sockets("nextsongs")
    for what, count in (("added", 1), ("refused", 1), ("many", 8)):
        assert api.post("/api/songs/reply/test", {"what": what})["success"]
        told = replies(reply)
        assert len(told) == count and all(one["added"] == (what != "refused") for one in told), what
    assert not api.post("/api/songs/reply/test", {"what": "else"})["success"]
    assert api.post("/api/songs/board/test")["success"] and ("songs_sample", {}) in songs_page.events()
    assert board(api)["waiting"] == 0


STYLES = re.sub(r"/\*.*?\*/", "", (ROOT / "static/css/songlooks.css").read_text(encoding="utf-8"), flags=re.S)
DESIGNS = re.findall(r"^    ([a-z]+): \{$", (ROOT / "static/js/songlooks.js").read_text(encoding="utf-8").split("const LOOKS = {")[1].split("\n  };")[0], re.M)


def looks_to_choose(name):
    return re.findall(r'\("([\w-]+)", "([^"]+)"\)', re.search(rf"set {name} = \[(.*?)\] %\}}", (ROOT / "templates/dashboard/_songlooks.html").read_text(encoding="utf-8")).group(1))


def test_every_look_can_be_chosen_and_has_its_styles():
    assert len(DESIGNS) >= 15 and [look_ for look_, _label in looks_to_choose("designs")] == DESIGNS
    for look_, _label in looks_to_choose("simple"):
        assert f".theme-{look_} {{" in STYLES and look_ not in DESIGNS, look_
    for design in DESIGNS:
        assert f".theme-{design} {{" in STYLES and f".theme-{design} .songcard {{" in STYLES, design
    assert songs.LOOKS == tuple(look_ for look_, _label in looks_to_choose("designs") + looks_to_choose("simple")), "a phone may choose what stands in the lists, and nothing else"


@pytest.mark.parametrize("look_", ["dark", "minimal", "transparent", "neon", "modern-dark"])
def test_a_look_of_an_older_version_is_worn_as_it_is(api, look_):
    """The name is only passed on: whoever set it years ago keeps it, whether it is offered today or not."""
    api.post("/api/settings", {"theme": look_})
    assert board(api)["look"] == look_


def test_the_styles_move_nothing_that_costs_and_load_nothing():
    for name, steps in re.findall(r"@keyframes ([\w-]+) \{((?:[^{}]*\{[^{}]*\})*)", STYLES):
        assert set(re.findall(r"([a-z-]+)\s*:", steps)) <= {"transform", "opacity"}, name
    assert not re.search(r"@import|@font-face|url\(", STYLES), "no picture and no font of somebody else"
    assert not re.search(r":has\(|@container|color-mix\(|[\s;{](?:rotate|translate|scale):", STYLES), "OBS 30 and older do not know it"
    script = (ROOT / "static/js/songlooks.js").read_text(encoding="utf-8")
    assert not re.search("[\U0001F000-\U0001FAFF\u2600-\u27BF]", STYLES + script), "own drawings, no emoji"


@pytest.mark.parametrize("page", ["/widget", "/overlay/nextsongs", "/overlay/songreply"])
def test_every_page_loads_the_looks_before_it_draws(client, page):
    text = client.get(page).get_data(as_text=True)
    assert '<link rel="stylesheet" href="/static/css/songlooks.css">' in text
    assert "SONGLOOK" in text or "/static/js/songcard.js" in text
    assert text.index("/static/js/songlooks.js") < text.index("/static/js/songcard.js" if "songcard.js" in text else "SONGLOOK.wear")


def test_the_box_of_a_simple_look_is_as_wide_as_ever():
    """An empty card in it was one more thing in a row with gaps: every look of the published version grew by 15 pixels."""
    assert "#np-box:not(.dressed) > #np-card { display: none" in (ROOT / "templates/widget.html").read_text(encoding="utf-8")


def test_one_look_for_all_and_another_one_where_it_is_wanted(api, client, sockets, wish):
    page = sockets("songreply")
    api.post("/api/settings", {"theme": "vinyl"})
    wish("mia", "one")
    assert play(client)["look"] == board(api)["look"] == board(api)["look_answers"] == "vinyl" and "look" not in replies(page)[-1]
    config = api.post("/api/songs/config", {"look_next": "planet", "look_answers": "comic"})["config"]
    assert (config["look_next"], config["look_answers"]) == ("planet", "comic")
    wish("tom", "two")
    assert (play(client)["look"], board(api)["look"], board(api)["look_answers"]) == ("vinyl", "planet", "comic")
    api.post("/api/songs/config", {"look_next": "", "command": "!sr"})
    assert (board(api)["look"], board(api)["look_answers"]) == ("vinyl", "comic")
    api.post("/api/songs/config", {"look_answers": None, "look_next": "x" * 400})
    assert board(api)["look_answers"] == "vinyl" and len(board(api)["look"]) == 50


def test_the_list_that_is_open_takes_the_new_look_at_once(api, sockets):
    page = sockets("nextsongs")
    page.events()
    api.post("/api/songs/config", {"look_next": "jukebox"})
    with app.app_context():
        songboard.look()
    assert [data["look"] for name, data in page.events() if name == "songs_board"][-1] == "jukebox"


def test_the_look_of_the_player_is_told_to_every_window(api, client, sockets):
    """It stands among the settings of the app, and is set and told with those of the songs, so that a phone never needs the others."""
    page = sockets("dashboard")
    page.events()
    assert api.post("/api/songs/config", {"look": "jukebox"})["config"]["look"] == api.get("/api/settings")["theme"] == play(client)["look"] == api.get("/api/music")["settings"]["look"] == "jukebox"
    assert [data["look"] for name, data in page.events() if name == "music_settings"] == ["jukebox"]
    api.post("/api/songs/config", {"look": "", "volume": 30})
    assert api.get("/api/songs/config")["config"]["look"] == "jukebox", "there is always one"
    with app.app_context():
        assert "look" not in cfg_get("songs", {}), "it is kept in one place only"


def test_the_list_can_be_switched_off(api, sockets):
    page = sockets("nextsongs")
    look()
    assert lists(page)[-1]["shown"] is True, "on, as it has always been"
    assert api.post("/api/songs/config", {"show_next": False})["config"]["show_next"] is False
    look()
    assert lists(page)[-1]["shown"] is False and api.get("/api/songs/config")["config"]["show_answers"] is True


def test_the_answers_can_be_switched_off(api, sockets, wish):
    page = sockets("songreply")
    page.events()
    api.post("/api/songs/config", {"show_answers": False, "answer_added": True})
    assert ("song_replies_away", {}) in page.events()
    wish("mia", "one"); wish("mia", "one")
    told = page.events()
    assert not [name for name, _data in told if name == "song_reply"] and [data for name, data in told if name == "chatbot_message"], "the chatbot has a switch of its own"
    assert api.post("/api/songs/reply/test", {"what": "refused"})["success"] and len(replies(page)) == 1, "a test is seen, or nobody could put the overlay into its place"
    api.post("/api/songs/config", {"show_answers": True})
    assert "song_replies_away" not in [name for name, _data in page.events()]
    wish("tom", "two")
    assert len(replies(page)) == 1


def test_the_answers_hear_of_a_new_look_as_the_list_does(api, sockets):
    page = sockets("songreply")
    look()
    page.events()
    api.post("/api/songs/config", {"look_answers": "comic"})
    look()
    assert [data["look_answers"] for name, data in page.events() if name == "songs_board"] == ["comic"]


def test_the_list_changes_once_a_second_at_most(api, sockets, monkeypatch):
    """Two requests in turns made the cards of the stream change from light to dark thirty times in a second: a danger for people with epilepsy."""
    monkeypatch.setattr(songboard, "CALM", 0.9)
    page, now = sockets("nextsongs"), [100.0]
    monkeypatch.setattr(songboard.time, "monotonic", lambda: now[0])
    look()
    now[0] += 1.0
    page.events()
    seen = lambda: [(data["look"], data["shown"]) for name, data in page.events() if name == "songs_board"]      # noqa: E731
    for turn in range(30):
        api.post("/api/songs/config", {"look": ("vinyl", "comic")[turn % 2], "show_next": bool(turn % 2)})
        api.post("/api/action", {"action": "remove", "id": 999999})              # says that the queue has changed
    assert seen() == [("vinyl", False)]
    now[0] += 1.1
    look()
    assert seen() == [("comic", True)], "the last wish counts, a moment later"
    look()
    assert seen() == []


def test_nothing_a_phone_can_press_makes_the_list_flicker(api, sockets, wish, clock, monkeypatch):
    """Not only the look: the song that plays was "Paused" and "Now playing" 56 times in a second, and the first row swapped 49 times."""
    wish("mia", "one", "two", "three")
    monkeypatch.setattr(songboard, "CALM", 0.9)
    page, lists = sockets("nextsongs"), []
    clock.now += 5
    look()
    for turn in range(20):
        clock.now += 0.02
        api.post("/api/music/toggle")
        api.post("/api/songs/config", {"enabled": bool(turn % 2)})
        with app.app_context():
            last = Song.query.filter_by(is_played=False, is_playing=False).order_by(Song.id.desc()).first()
        api.post("/api/action", {"action": "first", "id": last.id})
        lists.append(board(api))
    assert len([name for name, _ in page.events() if name == "songs_board"]) <= 1, "all of it within half a second"
    assert all(told["n"] == lists[0]["n"] for told in lists), "a page that asks gets what the others have"
    clock.now += 1
    look()
    sent = [data for name, data in page.events() if name == "songs_board"]
    assert len(sent) == 1 and sent[0]["enabled"] is True and sent[0] == board(api)


def test_the_list_is_sent_although_the_music_fails(monkeypatch):
    class Enough(BaseException):
        pass
    seen, waits = [], []
    monkeypatch.setattr(music, "tick", lambda: 1 / 0)
    monkeypatch.setattr(songboard, "look", lambda: seen.append(1))
    def sleep(seconds):
        waits.append(seconds)
        raise Enough
    monkeypatch.setattr(music.time, "sleep", sleep)
    with pytest.raises(Enough):
        music._loop()
    assert seen == [1] and waits == [3.0]


def test_the_settings_do_not_wait_for_spotify(api):
    """Whoever talks to Spotify holds the lock of the music for seconds."""
    with songs.lock:
        saved = threading.Thread(target=lambda: app.test_client().post("/api/songs/config", json={"volume": 40}), daemon=True)
        saved.start()
        saved.join(10)
        assert not saved.is_alive()
    assert api.get("/api/songs/config")["config"]["volume"] == 40


def test_a_setup_file_brings_no_endless_name_of_a_look():
    assert backup._tidy("songs", {"look_next": "x" * 3000, "look_answers": "gold"}, songs.DEFAULTS) == {"look_next": "x" * 50, "look_answers": "gold"}


def test_the_new_switch_is_off_and_stays_as_it_is_set(api):
    assert api.get("/api/songs/config")["config"]["answer_added"] is False
    with app.app_context():
        cfg_update("songs", {"command": "!wish"}, songs.DEFAULTS)         # settings of an older version know nothing of it
    assert api.get("/api/songs/config")["config"]["answer_added"] is False
    api.post("/api/songs/config", {"answer_added": True})
    api.post("/api/songs/config", {"command": "!sr"})
    assert api.get("/api/songs/config")["config"]["answer_added"] is True


def test_the_pages_work_under_the_name_for_live_studio(client):
    named = {"Host": OVERLAY_HOST}
    for path in ("/overlay/nextsongs", "/overlay/songreply", "/api/songs/board", "/static/js/songcard.js", "/static/js/songlooks.js", "/static/css/songlooks.css", "/static/js/sfx.js"):
        assert client.get(path, headers=named).status_code == 200, path
    for path in ("/api/songs/board/test", "/api/songs/reply/test", "/api/songs/config"):
        assert client.post(path, json={}, headers=named).status_code == 403, path


def test_the_chatbot_module_is_only_used_if_it_may_speak(api, client, sockets, wish, monkeypatch):
    """Whoever switched the chatbot off reads no confirmation, but the overlay still answers."""
    api.post("/api/songs/config", {"answer_added": True})
    monkeypatch.setattr(chatbot, "heard", lambda: False)
    page, chat = sockets("songreply"), sockets("chat")
    wish("mia", "one")
    assert len(replies(page)) == 1 and not [1 for name, _data in chat.events() if name == "chatbot_message"]
