"""TikTok LIVE Studio takes no link to localhost, so the overlays also answer to a name that leads to this computer
(core.OVERLAY_HOST). Under it there is what an overlay shows and nothing else."""
import re
import socket
from pathlib import Path

import pytest
from werkzeug.exceptions import Forbidden

from tiknova import arcade, core, obs, pages
from tiknova.core import OVERLAY_HOST, app, cfg_get, socketio

ROOT = Path(__file__).resolve().parent.parent
NAMED = {"Host": OVERLAY_HOST + ":5000"}
SCRIPTS = [*(ROOT / "static/js").glob("*.js"), *(ROOT / "static/js/games").glob("*.js")]
PAGES = [*(ROOT / "templates/overlays").glob("*.html"), ROOT / "templates/widget.html"]


def let_in(path: str, method: str = "GET", sent=None, **headers) -> bool:
    """Whether the server would answer. Nothing is really done."""
    with app.test_request_context(path, method=method, json=sent, headers={**NAMED, **headers}):
        try:
            core._local_requests_only()
        except Forbidden:
            return False
    return True


def test_an_overlay_finds_everything_it_needs():
    asked = set()
    for file in [*PAGES, *SCRIPTS]:
        asked |= set(re.findall(r"[\"'`(](/(?:api|static|levels|overlay|user|tts|avatars)/[\w./-]*\w|/i18n\.js|/widget)", file.read_text(encoding="utf-8")))
    # These are POST; what begins with play is for the game's own window, which stays with 127.0.0.1: under the name a game opens no other windows (pictures.py).
    sent = {"/api/home/config", "/api/mark_played", "/api/play/fullscreen", "/api/play/picture", "/api/play/pictures"}
    assert sent <= asked and len(asked) > 40
    refused = {path for path in asked - sent if path.count("/") > 1 and not let_in(path)}
    assert refused <= {"/static/js", "/static/models", "/static/sounds/play", "/levels/home", "/api/lamp"}, refused      # beginnings of an address
    for game in arcade._GAMES:                                                # a game page asks for "/api/" + its name
        assert let_in("/api/" + game), game
    for path in ("/i18n.js?for=viewers", "/widget", "/overlay/alerts?screen=2", "/overlay/goals/3", "/tts/a.mp3", "/user/sounds/a b.mp3", "/user/media/x.gif", "/avatars/x.jpg", "/levels/home/japan/scripts"):
        assert let_in(path), path
    posts = set(re.findall(r"\b(?:post|send)\(\"([a-z]+)\"", "\n".join(file.read_text(encoding="utf-8") for file in [*PAGES, ROOT / "static/js/games/home.js", ROOT / "static/js/games/shine.js"])))
    assert {"seat", "report", "won", "begin", "pulse", "steer", "goto", "flare", "crack"} <= posts
    for what in posts - {"config"}:
        assert any(let_in(f"/api/{game}/{what}", "POST", Origin=f"http://{OVERLAY_HOST}:5000") for game in ("home", "lamp")), what
    assert let_in("/api/mark_played", "POST") and let_in("/api/shine/leave", "POST")
    assert all(let_in(f"/api/{game}/{what}", "POST") for game in ("home", "shine") for what in ("play", "then")) and let_in("/api/shine/places")      # the list of levels in the game's window
    for sent in ({"autopilot": True}, {"ambience": True, "music_volume": 60}, {"hud": False}, {"skin": "x", "paint": "y"}, {"light": "auto"}):
        assert let_in("/api/home/config", "POST", sent=sent), sent


def test_nothing_else_answers_under_the_name():
    """Every address of the app is tried. A new one stays closed until somebody adds it on purpose, here as well."""
    fill = {"overlay_id": "chat", "goal_id": 1, "filename": "a.mp3", "game": "poll", "level": "japan", "name": "a.js", "action": "x"}
    reads, sends = set(), set()
    for rule in app.url_map.iter_rules():
        path = re.sub(r"<(?:\w+:)?(\w+)>", lambda found: str(fill.get(found[1], 1)), rule.rule)
        reads |= {rule.rule} if let_in(path) else set()
        sends |= {rule.rule} if any(let_in(path, method, sent={}) for method in ("POST", "PUT", "DELETE", "PATCH", "OPTIONS")) else set()
    games = {"/api/" + game for game in arcade._GAMES}
    assert reads - games == {
        "/overlay/<overlay_id>", "/overlay/goals/<int:goal_id>", "/widget", "/static/<path:filename>", "/i18n.js", "/user/sounds/<path:filename>", "/user/media/<path:filename>",
        "/tts/<path:filename>", "/avatars/<path:filename>", "/levels/home/<level>/scripts", "/levels/home/<level>/picture", "/levels/home/<level>/<path:name>",
        "/api/games/<game>", "/api/game/current", "/api/gifts", "/api/giveaway", "/api/giveaway/pool", "/api/goals", "/api/i18n", "/api/interactions", "/api/lastx", "/api/leaderboard",
        "/api/overlays/coinjar", "/api/songs/board", "/api/spotify/cover", "/api/stats", "/api/timer", "/api/wheel", "/api/widget_sync", "/api/widgets/socials",
        "/api/home/places", "/api/shine/places"}
    assert sends == {"/api/home/config", "/api/shine/config", "/api/lamp/config", "/api/mark_played"}
    for game in ("home", "shine", "lamp"):                                    # the buttons of the dashboard, and settings no page shows
        assert not any(let_in(f"/api/{game}/{what}", "POST", sent={}) for what in ("try", "new", "night", "reset", "levels", "x"))
        assert not any(let_in(f"/api/{game}/config", "POST", sent=sent) for sent in ({"enabled": True}, {"autopilot": True, "coins": 1}, {"gift_party": "Rose"}, {"volume": 100}, ["autopilot"], None))
    for path in ("/", "/dock/chat", "/api/settings", "/api/stream/token/saved", "/api/stream/settings", "/api/remote", "/api/backup/export", "/api/logs", "/api/home/levels", "/events", "/remote/x/rule/1"):
        assert not let_in(path), path
    assert not let_in("/api/home/levels/redeem", "POST") and not let_in("/api/overlays/links", "POST")
    assert let_in("/api/gifts") and not any(let_in(path, method, sent={}) for path in ("/api/gifts/refresh", "/api/gifts/presets") for method in ("GET", "POST"))


def test_the_two_names_do_not_reach_each_other(client):
    ours, named = "http://127.0.0.1:5000", f"http://{OVERLAY_HOST}:5000"
    assert client.post("/api/simulate", json={"type": "follow"}, headers={"Origin": named}).status_code == 403
    assert client.post("/api/mark_played", json={}, headers={**NAMED, "Origin": ours}).status_code == 403
    assert client.post("/api/mark_played", json={}, headers={**NAMED, "Origin": "http://gamernova.net"}).status_code == 403
    assert client.post("/api/mark_played", json={}, headers={**NAMED, "Origin": named, "Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert client.post("/api/mark_played", json={}, headers={**NAMED, "Origin": named}).status_code != 403
    for host in ("gamernova.net", "x." + OVERLAY_HOST, OVERLAY_HOST + ".evil.example", "tiknova.gamernova.net."):
        assert client.get("/overlay/chat", headers={"Host": host}).status_code == 403, host
    assert client.get("/overlay/coinrain", headers=NAMED).headers["Location"].startswith("/overlay/")      # an old link leads on under the same name


def test_an_overlay_is_connected_and_never_as_the_dashboard(client):
    headers = {"Host": OVERLAY_HOST + ":5000", "Origin": f"http://{OVERLAY_HOST}:5000"}
    for role, accepted in (("chat", True), ("alerts-2", True), ("home", True), ("dashboard", False), ("dock", False), ("bar", False)):
        page = socketio.test_client(app, query_string="role=" + role, headers=headers, flask_test_client=client)
        assert page.is_connected() is accepted, role
        if accepted:
            page.disconnect()


@pytest.mark.parametrize("found, ready", [(["127.0.0.1"], True), (["188.68.32.83"], False), ([], False)])
def test_the_dashboard_gives_the_links_for_live_studio(api, client, monkeypatch, found, ready):
    def lookup(host, *_rest):
        assert host == OVERLAY_HOST
        if not found:
            raise socket.gaierror("not found")
        return [(socket.AF_INET, 0, 0, "", (address, 0)) for address in found]
    monkeypatch.setattr(pages.socket, "getaddrinfo", lookup)
    assert api.get("/api/overlays/links") == {"success": True, "studio": False, "ready": False}
    assert 'data-links=""' in client.get("/").get_data(as_text=True)
    assert api.post("/api/overlays/links", {"studio": True})["ready"] is ready
    assert f'data-links="{OVERLAY_HOST}"' in client.get("/").get_data(as_text=True)
    with app.app_context():
        assert cfg_get("overlay_links") == {"studio": True}


def test_an_overlay_hands_on_only_clips_of_this_app(client, sockets):
    """Until 2.3.4 an address like "/\\elsewhere/x.mp3" got through, which a browser reads as another computer."""
    first, second = sockets("alerts&v=1"), sockets("alerts&v=1")
    first.events(), second.events()
    for url in ("/\\evil.example/a.mp3", "/\t/evil.example/a.mp3", "//evil.example/a.mp3", "http://evil.example/a.mp3", "/static/x.mp3"):
        first.emit("pass_on", [["play_sound", {"url": url, "volume": 1}]])
    assert not [name for page in (first, second) for name, _data in page.events() if name == "play_sound"]
    first.emit("pass_on", [["play_sound", {"url": "/user/sounds/a%20b.mp3", "volume": 1}], ["play_tts", {"url": "/tts/x.mp3"}]])
    assert [name for page in (first, second) for name, _data in page.events()].count("play_sound") == 1


def test_an_overlay_does_not_learn_who_is_kept_out_of_the_giveaway(client):
    assert "blocked" in client.get("/api/giveaway").get_json()["config"]
    assert "blocked" not in client.get("/api/giveaway", headers=NAMED).get_json()["config"]


def test_a_song_that_waits_is_not_marked_as_played(api):
    from tiknova.core import Song, db
    with app.app_context():
        db.session.add_all([Song(video_id="a", title="A", requester="x", is_playing=True), Song(video_id="b", title="B", requester="x")])
        db.session.commit()
        playing, waits = [song.id for song in Song.query.order_by(Song.id)]
    for number in (waits, playing):
        api.post("/api/mark_played", {"id": number})
    with app.app_context():
        assert not db.session.get(Song, waits).is_played and db.session.get(Song, playing).is_played


def test_obs_may_have_the_same_link():
    assert obs._overlay_of(f"http://{OVERLAY_HOST}:5000/overlay/chat?x=1", 5000) == "chat"
    assert obs._overlay_of(f"http://{OVERLAY_HOST}:5001/overlay/chat", 5000) == ""
