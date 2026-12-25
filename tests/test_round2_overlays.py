"""The overlays on an ordinary evening: own texts, sounds that wait their turn, scenes that come and go, a chat line that has to
go. What a page does is played through in Node (round2_overlays_check.js), what the server does is tested here."""
import re
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

from tiknova import core, engine, pages, tiktok, tts
from tiknova.core import app, cfg_get
from tiknova.state import lastx_all, session

ROOT = Path(__file__).resolve().parent.parent
CHECK = ROOT / "tests" / "round2_overlays_check.js"
NODE = shutil.which("node")
CASES = re.findall(r"^  (?:async )?([a-z]\w+)\(\) \{$", CHECK.read_text(encoding="utf-8"), re.M)
NEW = "&v=1"                                         # a page of this version says so when it connects


def read(*parts):
    return ROOT.joinpath(*parts).read_text(encoding="utf-8")


def names(page):
    return [name for name, _data in page.events()]


def last(page, event):
    return [data for name, data in page.events() if name == event][-1]


@pytest.mark.skipif(not NODE, reason="needs Node")
@pytest.mark.parametrize("case", CASES)
def test_page(case):
    result = subprocess.run([NODE, str(CHECK), case], capture_output=True, encoding="utf-8", timeout=120)
    assert result.returncode == 0, result.stderr


def test_every_case_was_found():
    assert len(CASES) >= 30


def test_pages_do_not_ask_the_browser_alone_whether_they_are_seen():
    """OBS lets a source that is not shown run on, often without calling the page hidden: TN.hidden() knows both."""
    for page in [*ROOT.joinpath("templates", "overlays").glob("*.html"), ROOT / "static" / "js" / "fx.js"]:
        source = page.read_text(encoding="utf-8")
        assert "document.hidden" not in source and "visibilitychange" not in source, page.name


# ── Alerts ───────────────────────────────────────────────────────────────────


def test_an_alert_carries_the_text_as_it_was_written(api, sockets, run_now):
    api.post("/api/actions", {"name": "Danke", "trigger_type": "gift", "trigger": {}, "action_type": "overlay",
                              "action": {"text": "Danke {user} für {count}x {gift}!", "duration": 8, "volume": 40}})
    page = sockets("alerts" + NEW)
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=5)
    alert = last(page, "show_alert")
    assert alert["template"] == "Danke {user} für {count}x {gift}!" and alert["text"] == "Danke Mia für 5x Rose!"      # the text for a page of an earlier version
    assert alert["volume"] == 0.4 and alert["duration_ms"] == 8000


def heard(*open_pages):
    core.emit_audio("play_sound", {"url": "/user/sounds/a.mp3"})
    return ["play_sound" in names(page) for page in open_pages]


def test_two_copies_of_the_alerts_overlay_play_a_sound_once(sockets):
    dashboard, first, second = sockets("dashboard"), sockets("alerts" + NEW), sockets("alerts" + NEW)
    assert last(first, "speaker") == {"on": True} and last(second, "speaker") == {"on": False}
    assert heard(first, second, dashboard) == [True, False, False]
    first.emit("stage", 1)                           # its scene went away, the other one is on stream
    assert last(second, "speaker") == {"on": True} and last(first, "speaker") == {"on": False}
    assert heard(first, second, dashboard) == [False, True, False]
    first.emit("stage", 3)                           # both can be seen: it stays where it is
    assert heard(first, second, dashboard) == [False, True, False]
    second.disconnect()
    assert heard(first, dashboard) == [True, False]
    first.emit("stage", 1)                           # the only one left still plays: a hidden source can be heard on the computer
    assert heard(first, dashboard) == [True, False]
    first.disconnect()
    assert heard(dashboard) == [True]


def test_the_overlay_in_obs_goes_before_a_window_of_the_browser(sockets):
    """The link of the overlay, opened in a browser to look at it, must not take the sounds away from the stream."""
    dashboard, window, obs = sockets("dashboard"), sockets("alerts" + NEW), sockets("alerts" + NEW)
    window.emit("stage", 3)
    obs.emit("stage", 6)
    assert heard(window, obs, dashboard) == [False, True, False]
    obs.emit("stage", 4)                             # its scene is away
    assert heard(window, obs, dashboard) == [False, True, False]
    obs.disconnect()
    assert heard(window, dashboard) == [True, False]
    window.emit("stage", 0)                          # its browser refuses to play: the dashboard does it
    assert heard(window, dashboard) == [False, True]
    window.emit("stage", 3)
    assert heard(window, dashboard) == [True, False]


def test_a_second_alert_screen_is_not_taken_for_the_player(sockets):
    dashboard, screen = sockets("dashboard"), sockets("alerts-2" + NEW)
    assert heard(dashboard, screen) == [True, False]


def test_a_page_that_was_open_before_the_update_still_plays(sockets):
    """It does not say its version, and it cannot know who else is open. A new page beside it takes over."""
    old, old_second, dashboard = sockets("alerts"), sockets("alerts"), sockets("dashboard")
    assert heard(old, old_second, dashboard) == [True, True, False]
    new = sockets("alerts" + NEW)
    assert heard(old, new, dashboard) == [False, True, False]


def test_speech_can_be_stopped(api, sockets):
    overlay, dashboard = sockets("alerts" + NEW), sockets("dashboard")
    for what in ("skip", "clear"):
        assert api.post("/api/audio/" + what)["success"]
        assert last(overlay, "audio_control") == last(dashboard, "audio_control") == {"do": what}
    assert not api.post("/api/audio/louder")["success"]
    assert "window.makeSpeaker()" in read("static", "js", "dashboard", "core.js") and "/static/js/speaker.js" in read("templates", "dashboard.html")
    assert read("templates", "dashboard", "tts.html").count('data-action="moderation.audio"') == 2
    assert '"/api/audio/skip"' in read("templates", "dock.html") and '"/api/audio/clear"' in read("templates", "dock.html")


# ── After an update ──────────────────────────────────────────────────────────


def test_every_page_learns_the_version_it_should_be(client, api, sockets):
    assert last(sockets("chat" + NEW), "app_version") == {"version": core.VERSION}
    api.post("/api/i18n", {"language": "de"})
    for path in ("/overlay/chat", "/overlay/titan", "/dock/chat", "/dock/controls"):
        assert f'data-version="{core.VERSION}"' in client.get(path).get_data(as_text=True), path
    api.post("/api/i18n", {"language": "en"})
    assert f'madeBy = "{core.VERSION}"' in client.get("/widget").get_data(as_text=True)
    assert api.get("/api/widget_sync?page=x")["version"] == core.VERSION
    assert 'data-plays="1"' in client.get("/overlay/shine").get_data(as_text=True)      # it holds the round it plays
    assert "data-plays" not in client.get("/overlay/lamp").get_data(as_text=True)


# ── Off the stream ───────────────────────────────────────────────────────────


def chat(api, username, message, **more):
    api.sim(type="chat", username=username, nickname=username.title(), message=message, **more)
    return next(row["id"] for row in api.get("/api/chat?limit=5")["messages"] if row["username"] == username)      # the chatbot may have answered already


def test_a_chat_line_is_taken_off_the_stream(api, sockets):
    first, second = chat(api, "mia", "hello"), chat(api, "troll", "something rude")
    page, dock = sockets("chat" + NEW), sockets("dock" + NEW)
    with app.app_context():
        assert lastx_all()["commenter"]["detail"] == "something rude"
    assert api.post("/api/chat/remove", {"id": second})["success"]
    assert last(page, "chat_removed") == last(dock, "chat_removed") == {"ids": [second], "usernames": [], "all": False}
    with app.app_context():
        assert lastx_all()["commenter"] == {"slot": "commenter", "username": "troll", "nickname": "Troll", "detail": ""}      # the "last comment" label shows it too
    assert len(api.get("/api/chat")["messages"]) == 2                    # the log keeps it
    api.post("/api/chat/remove", {"id": first})                          # not the last comment: nothing to change there
    assert "last_x_update" not in names(page)
    api.post("/api/chat/remove", {"all": True})
    assert last(page, "chat_removed")["all"] is True
    assert not api.post("/api/chat/remove", {})["success"]


def test_what_a_moderator_deletes_on_tiktok_leaves_the_stream(api, sockets):
    person = SimpleNamespace(id=77, unique_id="troll", nickname="Troll")
    message = SimpleNamespace(common=SimpleNamespace(msg_id=7001), user=person)
    for number in (7001, 7002):
        message.common.msg_id = number
        engine.dispatch(engine.make_event("chat", "troll", "Troll", message="rude " + str(number), **tiktok.chat_numbers(message)))
    ours = [entry["id"] for entry in api.get("/api/chat")["messages"]]     # the newest first
    page = sockets("chat" + NEW)
    engine.dispatch(tiktok.deletion(SimpleNamespace(delete_msg_ids=[7001, 5], delete_user_ids=[])))
    assert last(page, "chat_removed") == {"ids": [ours[1]], "usernames": [], "all": False}
    engine.dispatch(tiktok.deletion(SimpleNamespace(delete_msg_ids=[], delete_user_ids=[77])))
    assert last(page, "chat_removed") == {"ids": [], "usernames": ["troll"], "all": False}
    engine.dispatch(tiktok.deletion(SimpleNamespace(delete_msg_ids=[1], delete_user_ids=[2])))      # nothing we have seen
    assert "chat_removed" not in names(page)
    api.post("/api/chat/clear")                                          # the log is empty and its numbers begin again
    message.common.msg_id = 7003
    engine.dispatch(engine.make_event("chat", "mia", message="nice", **tiktok.chat_numbers(message)))
    page.events()
    engine.dispatch(tiktok.deletion(SimpleNamespace(delete_msg_ids=[7001], delete_user_ids=[])))
    assert not page.events()                                             # an old message is not mistaken for the new one with its number
    engine.dispatch(engine.make_event("chat", "mia", message="hi", **tiktok.chat_numbers(SimpleNamespace(user=None))))
    assert "tiktok_id" not in last(page, "chat_message")


def test_an_ignored_viewer_reaches_nothing(api, sockets, run_now):
    api.post("/api/actions", {"name": "Alert", "trigger_type": "gift", "trigger": {}, "action_type": "overlay", "action": {"text": "Hi {user}"}})
    chat(api, "Troll_1", "rude")
    api.sim(type="follow", username="Troll_1")
    page = sockets("overlay" + NEW)
    before = session.snapshot()["messages"]
    listed = api.post("/api/ignored", {"username": "@Troll_1", "nickname": "Troll"})["viewers"]
    assert listed == [{"username": "troll_1", "nickname": "Troll"}]
    events = page.events()
    assert ("chat_removed", {"ids": [], "usernames": ["Troll_1", "troll_1"], "all": False}) in events
    with app.app_context():
        assert not lastx_all()["follower"]["nickname"] and not lastx_all()["commenter"]["nickname"]      # their name is not left on a label
    for kind in ("chat", "gift", "follow", "like", "share", "join", "subscribe"):
        api.sim(type=kind, username="Troll_1", message="!coins", gift="Rose")
    assert not page.events() and session.snapshot()["messages"] == before and session.gifts == 0
    api.sim(type="gift", username="mia", gift="Rose")
    assert "show_alert" in names(page)                                   # everybody else as before
    assert api.post("/api/ignored", {"username": "Troll_1", "remove": True})["viewers"] == []
    chat(api, "Troll_1", "sorry")
    assert "chat_message" in names(page)
    assert not api.post("/api/ignored", {"username": " "})["success"]


def test_an_ignored_viewer_is_not_named_any_more(api, sockets):
    """In the rankings, as the top gift and among those who can win: their name leaves the stream too."""
    for name, count in (("Troll", 9), ("mia", 5), ("max", 1)):
        api.sim(type="gift", username=name, nickname=name, gift="Rose", diamonds=1, count=count)
        api.sim(type="like", username=name, count=count)
    api.post("/api/giveaway/config", {"word": "!win", "price": 0})
    api.post("/api/giveaway/open")
    for name in ("Troll", "mia"):
        api.sim(type="chat", username=name, message="!win")
    page = sockets("leaderboard" + NEW)
    api.post("/api/ignored", {"username": "@tROLL"})                     # typed by hand, spelled differently
    assert last(page, "chat_removed")["usernames"] == ["Troll", "tROLL", "troll"]
    api.post("/api/ignored", {"username": "nobody"})
    assert "leaderboard_changed" in names(page)

    def ranked(kind, count=2):
        return [row["username"] for row in api.get(f"/api/leaderboard?kind={kind}&count={count}")["rows"]]
    for kind in ("gifters", "likers", "coins", "alltime_gifters", "level"):
        assert ranked(kind) == ["mia", "max"], kind
    assert api.get("/api/stats")["gifts"]["top_gift"] is None            # the next gift takes its place
    assert [row["username"] for row in api.get("/api/giveaway/entrants")["entrants"]] == ["mia"]
    assert session.diamonds == 15                                        # the numbers of the stream stay
    api.post("/api/ignored", {"username": "troll", "remove": True})
    assert ranked("gifters") == ["Troll", "mia"]


def test_speech_is_not_heard_any_more_once_it_was_stopped(api, sockets, run_now, monkeypatch):
    """It takes a moment to make. What was stopped, taken off or ignored meanwhile must not be read after all."""
    waiting = []
    monkeypatch.setattr(tts, "run_async", lambda job, *args: waiting.append((job, args)))      # only the speech takes its time
    monkeypatch.setattr(tts, "synthesize", lambda text, *_more: "/tts/x.mp3")
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "read_name": False, "user_cooldown": 0})
    page = sockets("alerts" + NEW)

    def read():
        page.events()
        with app.app_context():
            while waiting:
                job, args = waiting.pop(0)
                job(*args)
        return [(data["text"], data["username"]) for name, data in page.events() if name == "play_tts"]
    number = chat(api, "mia", "hello")
    page.events()
    with app.app_context():
        waiting[0][0](*waiting.pop(0)[1])
    assert last(page, "play_tts")["id"] == number                        # so the overlay can find it when the message goes
    chat(api, "mia", "before")
    api.post("/api/audio/clear")
    chat(api, "mia", "after")
    assert read() == [("after", "mia")]
    chat(api, "mia", "fine")
    api.post("/api/chat/remove", {"id": chat(api, "max", "rude")})
    assert read() == [("fine", "mia")]
    chat(api, "troll", "ruder")
    api.post("/api/ignored", {"username": "troll"})
    assert read() == []
    api.post("/api/actions", {"name": "Say it", "trigger_type": "chat", "trigger": {"keyword": "rule"}, "action_type": "tts", "action": {"text": "{user} says {message}"}})
    api.post("/api/tts/config", {"enabled": False})
    chat(api, "max", "good, from a rule")
    api.post("/api/chat/remove", {"id": chat(api, "max", "bad, from a rule")})
    assert read() == [("Max says good, from a rule", "max")]
    api.post("/api/commands", {"command": "say", "response_template": "{user} wants to say: {args}", "speak": True})
    api.post("/api/chat/remove", {"id": chat(api, "max", "!say something rude")})      # the answer of the chatbot repeats it
    assert read() == []
    chat(api, "max", "!say something nice")
    assert read() == [("Max wants to say: something nice", "max")]


def test_a_setup_from_before_does_not_bring_an_ignored_viewer_back(api):
    api.post("/api/ignored", {"username": "old"})
    api.post("/api/profiles", {"name": "Evening"})
    api.post("/api/ignored", {"username": "troll"})
    assert api.post("/api/profiles/load", {"name": "Evening"})["success"]
    assert [viewer["username"] for viewer in api.get("/api/ignored")["viewers"]] == ["old", "troll"]
    api.post("/api/ignored", {"username": "old", "remove": True})        # and one who was forgiven is not ignored again by it
    api.post("/api/profiles/load", {"name": "Evening"})
    assert [viewer["username"] for viewer in api.get("/api/ignored")["viewers"]] == ["troll"]
    kept = app.test_client().get("/api/backup/export").get_json()
    assert kept["settings"]["ignored"] == {"troll": ""}                  # a backup for another computer has the list


def test_the_chat_lists_offer_both():
    for script in ("live.js", "chat.js"):
        assert "TN.moderation.tools()" in read("static", "js", "dashboard", script)
        assert 'dir="auto" data-chat-text' in read("static", "js", "dashboard", script)      # Arabic and Hebrew run from the right here too
    tools = read("static", "js", "dashboard", "moderation.js")
    assert 'data-action="moderation.hide"' in tools and 'data-action="moderation.ignore"' in tools and 'data-action="tts.readMessage"' in tools
    dock = read("templates", "dock.html")
    assert '"/api/chat/remove"' in dock and '"/api/ignored"' in dock and 'TN.on("chat_removed"' in dock


# ── The Overlays tab ─────────────────────────────────────────────────────────


def test_the_options_of_an_overlay_are_remembered(api):
    def chosen(overlay):
        return next(one for one in api.get("/api/overlays")["overlays"] if one["id"] == overlay)["chosen"]
    assert chosen("chat") == {}
    answer = api.post("/api/overlays/chat/options", {"options": {"theme": "compact", "max": 12, "bot": False, "hide_after": 0, "made_up": 1}})
    assert answer["chosen"] == chosen("chat") == {"theme": "compact", "max": 12, "bot": False}      # only what differs from the default
    api.post("/api/overlays/chat/options", {"options": {"theme": "no such look", "max": 9999}})
    assert chosen("chat") == {"max": 30}
    api.post("/api/overlays/ticker/options", {"options": {"text": "Hello <b> | {likes}"}})
    assert chosen("ticker") == {"text": "Hello <b> | {likes}"} and chosen("chat") == {"max": 30}
    api.post("/api/overlays/chat/options", {"options": {}})
    assert chosen("chat") == {}
    with app.app_context():
        assert list(cfg_get("overlay_options")) == ["ticker"]
    assert not api.post("/api/overlays/nothing/options", {"options": {}})["success"]
    script = read("static", "js", "dashboard", "overlays.js")
    assert "overlay.chosen[option.key]" in script and 'TN.on("overlays.defaults"' in script and 'TN.on("overlays.paste"' in script
    assert "await gallery" in script                                     # the previews of the first visit
    assert 'addEventListener("paste"' in script                          # a pasted link counts at once, not only when the field is left
    assert "if (seen) await look();" in script                           # a loaded profile is seen at the next visit of the tab


def test_a_link_without_options_does_what_the_card_shows():
    """The card leaves out what equals the default, so the page has to start from the same value. The Gift Counter showed "Rose"
    and counted every gift."""
    compared = 0
    for overlay in pages.OVERLAYS:
        source = "" if overlay.get("path") else read("templates", "overlays", overlay["id"] + ".html")
        for option in overlay["options"]:
            found = re.search(r'TN\.(?:param|num|flag)\("%s", ("[^"]*"|[\w.-]+)[,)]' % option["key"], source)
            if not found:
                continue
            inside, default = found.group(1), option["default"]
            shown = '"' + default + '"' if isinstance(default, str) else str(default).lower()
            compared += 1
            assert inside == shown, f"{overlay['id']}: {option['key']} is {inside} in the page and {shown} on the card"
    assert compared > 60


def test_emptying_the_coin_jar_touches_only_the_jar(api, sockets):
    api.sim(type="gift", username="mia", gift="Rose", diamonds=2, count=5)
    page = sockets("coinjar" + NEW)
    assert api.get("/api/overlays/coinjar")["coins"] == 10
    assert api.post("/api/overlays/coinjar/empty")["success"]
    data = last(page, "jar_emptied")
    assert data["emptied"]["diamonds"] == 10 and data["emptied"]["gifts"] == 5 and data["stats"]["diamonds"] == 10
    stats = api.get("/api/stats")
    assert stats["stats"]["diamonds"] == 10 and stats["gifts"]["top_gift"]                      # the counters of the stream stay
    api.sim(type="gift", username="mia", gift="Rose", diamonds=1, count=3)
    assert api.get("/api/overlays/coinjar")["coins"] == 3
    api.post("/api/stats/reset")                                                                # another stream: the jar starts with it
    api.sim(type="gift", username="mia", gift="Rose", diamonds=1, count=4)
    assert api.get("/api/overlays/coinjar") == {"success": True, "emptied": {}, "coins": 4}


def test_no_test_button_throws_away_something_unasked():
    """"Empty the jar" cleared every counter of the running stream with one click."""
    posts = {test["post"] for overlay in pages.OVERLAYS for test in overlay["tests"] if "post" in test}
    assert "/api/stats/reset" not in posts
    asked = re.search(r"const LOSES = \{(.*?)\n  \};", read("static", "js", "dashboard", "overlays.js"), re.S).group(1)
    for post in sorted(posts):
        if post.endswith(("/reset", "/empty")):
            assert f'"{post}"' in asked, post
    # What the Arcade tab asks about, the test buttons ask about too: "New treasure" gives up the field viewers are digging in.
    assert "TN.arcadeQuestion(test.post)" in read("static", "js", "dashboard", "overlays.js")
    arcade = read("static", "js", "dashboard", "arcade.js")
    assert "TN.arcadeQuestion = async function (path)" in arcade and "/api/treasure/new" in posts and re.search(r'^      new: \{ title: "Bury a new treasure\?"', arcade, re.M)


# ── Tips for viewers ─────────────────────────────────────────────────────────


def test_what_is_running_comes_first_among_the_tips(api):
    assert not [item for item in api.get("/api/interactions")["interactions"] if item.get("now")]
    api.post("/api/giveaway/config", {"word": "!win", "prize": "A mug"})
    api.post("/api/giveaway/open")
    api.post("/api/games/poll/start")
    api.post("/api/games/pointsdrop/start")
    items = api.get("/api/interactions")["interactions"]
    assert [item["title"] for item in items if item.get("now")] == ["Type !win", "Type !get", "Type a number, 1 to 2"] == [item["title"] for item in items[:3]]
    assert items[0]["detail"] == "Enter the giveaway: A mug"
    art = set(re.findall(r"^  A\.([a-z0-9_]+) = ", read("static", "js", "art.js"), re.M))
    assert set(re.findall(r'"art": "([a-z0-9]+)"', read("tiknova", "widgets.py"))) <= art


def test_a_changed_rule_is_told_at_once(api, sockets):
    page = sockets("interactions" + NEW)
    page.events()

    def told():
        return "interactions_updated" in names(page)
    rule = api.post("/api/actions", {"name": "Hype", "trigger_type": "chat", "trigger": {"keyword": "!hype"}, "action_type": "coins", "action": {"amount": 1}})["rule"]
    assert told()
    api.get("/api/actions")
    api.post(f"/api/actions/{rule['id']}/test")
    assert not told()                                                    # a test changes nothing
    app.test_client().put(f"/api/actions/{rule['id']}", json={"enabled": False})
    assert told()
    api.post("/api/commands", {"command": "hug", "response_template": "hugs"})
    assert told()
    api.post("/api/songs/config", {"enabled": True})
    assert told()
    api.post("/api/tts/config", {"enabled": True})
    assert told()


# ── What a stylesheet must not lose ──────────────────────────────────────────


def test_older_obs_versions_get_the_look_without_mixed_colours():
    """OBS 30 and older do not know color-mix(). A value with it is dropped there as a whole."""
    for style, parts in ((read("static", "css", "overlay.css"), (".tn-glass",)), (read("templates", "overlays", "alerts.html"), (".s-vignette", ".s-rays", ".s-speed", "#halo", "#stamp"))):
        plain = style.split("@supports not (color: color-mix(in srgb, red, blue)) {", 1)[1].split("\n}", 1)[0]
        assert "color-mix" not in plain
        for part in parts:
            assert part + " {" in plain, part
    for name, part in (("lastx", ".theme-neon .banner"), ("events", ".theme-neon .item"), ("sprint", ".lamp:not(.on)")):
        found = re.search(r"^@supports not \(color: color-mix\(in srgb, red, blue\)\) \{ (.*?) \{ ([^}]*)\}", read("templates", "overlays", name + ".html"), re.M)
        assert found.group(1) == part and "color-mix" not in found.group(2), name


def test_the_steady_costs_stay_down():
    frame = read("templates", "overlays", "frame.html")
    assert "@property" not in frame and "steps(" in frame                # the colours turn as a picture, they are not painted anew sixty times a second
    away = re.search(r"#stage\.away \{([^}]*)\}", read("templates", "overlays", "wheel.html")).group(1)
    assert "visibility: hidden" in away


def test_every_gift_picture_has_a_stand_in():
    for name in ("giftfeed", "fireworks", "penalty", "buddies", "interactions", "titan"):
        source = read("templates", "overlays", name + ".html")
        assert "TN.picture(" in source and 'createElement("img")' not in source, name
    for name in ("topgift", "giftcounter"):
        assert 'TN.standIn(document.getElementById("gift"))' in read("templates", "overlays", name + ".html"), name
