"""Speech, song requests, integrations, stream key and translation: what the second round of the audit list put right."""
import base64
import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import threading
import time
import types

import pytest
from pretend_obs import PretendObs
from test_more import FakeMinecraft, coins, rule

from tiknova import gamedetect, integrations, media, moderation, music, obs, server, songs, stream, stream_manager, translate, tts
from tiknova.core import ChatMessage, Song, app, db
from tiknova.obs_socket import ObsPasswordError

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as handle:
        return handle.read()


def in_page(script, steps, lang="en", answers=None):
    """Run a script of the dashboard in Node with a made-up page. ``steps`` is JavaScript that ends with say(…)."""
    if not shutil.which("node"):
        pytest.skip("needs Node")
    page = """
const nodes = {}, posts = [], handlers = {}, tabs = {}, answers = %s;
function node(id) { return nodes[id] = nodes[id] || { id, value: "", textContent: "", hidden: false, listeners: {}, dataset: {}, checked: false, className: "",
  classList: { toggle(name, on) { if (name === "hidden") nodes[id].hidden = !!on; }, add(name) { if (name === "hidden") nodes[id].hidden = true; }, remove(name) { if (name === "hidden") nodes[id].hidden = false; } },
  addEventListener(name, fn) { nodes[id].listeners[name] = fn; }, removeAttribute() {}, contains() { return false; } }; }
const text = v => Array.isArray(v) ? v.map(text).join("") : v && v.value !== undefined ? v.value : v === false || v === null || v === undefined ? "" : String(v);
const answer = async (url, options) => { posts.push([url, options && options.body]); const key = Object.keys(answers).find(k => url.startsWith(k)); return Object.assign({ success: true }, key ? answers[key] : {}); };
global.document = { addEventListener() {}, activeElement: null };
global.TN = { lang: %s, $: node, $$: () => [], html: (s, ...v) => ({ value: s.map((p, i) => p + (i < v.length ? text(v[i]) : "")).join("") }), raw: v => ({ value: v }), fanField() {}, mark() {},
  setHTML(target, value) { (typeof target === "string" ? node(target) : target).html = value.value; }, api: answer, post: (url, body) => answer(url, { body }),
  t: (s, v) => s.replace(/\\{(\\d+)\\}/g, (_a, i) => (v || [])[i]), tab(id, d) { tabs[id] = d; }, on(name, fn) { handlers[name] = fn; }, handlers, debounce: fn => fn, toast() {},
  form: { read: () => ({}), fill() {} }, fmt: { date: v => v }, socket: { on() {} } };
const say = value => console.log(JSON.stringify(value));
require(%s);
(async () => { %s })().catch(error => { console.error(error); process.exit(1); });
""" % (json.dumps(answers or {}), json.dumps(lang), json.dumps(os.path.join(ROOT, "static", "js", "dashboard", script)), steps)
    result = subprocess.run(["node", "-e", page], capture_output=True, encoding="utf-8", timeout=30)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


# ── Minecraft ──────────────────────────────────────────────────────────────

@pytest.mark.parametrize("gap", ["\n", "\r\n", "\u2028", "\u2029", "\x85", "\x0b", "\x1e"])
def test_what_a_viewer_writes_stays_inside_its_minecraft_command(api, run_now, gap):
    server_ = FakeMinecraft("secret")
    server_.start()
    api.post("/api/integrations/minecraft", {"host": "127.0.0.1", "port": server_.port, "password": "secret", "player": "Steve"})
    api.post("/api/actions", rule("chat", trigger={"keyword": "hey", "match": "contains"}, action_type="minecraft",
                                  action={"command": 'title {player} title {"text":"{user}"}\nsay {message}'}))
    api.sim(type="chat", username="tom", nickname=f'Tom"s{gap}stop', message=f"hey{gap}op tom\\")
    server_.join(timeout=3)
    assert server_.commands == ['title Steve title {"text":"Tom”s stop"}', "say hey op tom"]


# ── Game detection ─────────────────────────────────────────────────────────

def test_tools_from_steam_are_no_games():
    for folder in ("OBS Studio", "VTube Studio", "Soundpad", "Steamworks Shared", "Proton 9.0", "Proton - Experimental", "Proton Hotfix", "SteamLinuxRuntime_sniper"):
        assert gamedetect.steam_game_for(f"/games/steamapps/common/{folder}/bin/x") is None, folder
    for folder in ("Protonwar", "Studio Sim", "Proton Pulse"):
        assert gamedetect.steam_game_for(f"/games/steamapps/common/{folder}/x")["name"] == folder


def test_on_linux_the_game_is_shown_and_not_proton(tmp_path):
    steamapps = tmp_path / "steamapps"
    (steamapps / "common" / "ELDEN RING").mkdir(parents=True)
    (steamapps / "appmanifest_1245620.acf").write_text('"appid" "1245620"\n"name" "ELDEN RING"\n"installdir" "ELDEN RING"\n')
    proton = str(steamapps / "common" / "Proton 9.0 (Beta)" / "files" / "bin" / "wine64-preloader")
    assert gamedetect.proton_game_for(proton, lambda: {"STEAM_COMPAT_INSTALL_PATH": str(steamapps / "common" / "ELDEN RING")})["name"] == "ELDEN RING"
    assert gamedetect.proton_game_for(proton, lambda: {"SteamAppId": "1245620"})["name"] == "ELDEN RING"
    assert gamedetect.proton_game_for(proton, dict) is None
    assert gamedetect.proton_game_for("/usr/bin/wine", dict) is None
    own = str(tmp_path / "compatibilitytools.d" / "GE-Proton9-20" / "files" / "bin" / "wine64-preloader")      # a Proton people put in themselves
    assert gamedetect.proton_game_for(own, lambda: {"STEAM_COMPAT_INSTALL_PATH": str(steamapps / "common" / "ELDEN RING")})["name"] == "ELDEN RING"
    assert gamedetect.proton_game_for(own, lambda: {"SteamAppId": "1245620"}) is None


def test_the_streamer_can_say_that_a_program_is_not_a_game(api, monkeypatch):
    started = {"Blender": 200, "Hades": 100}
    processes = [types.SimpleNamespace(info={"exe": f"/s/steamapps/common/{name}/run", "create_time": at}, environ=dict) for name, at in started.items()]
    monkeypatch.setitem(__import__("sys").modules, "psutil", types.SimpleNamespace(process_iter=lambda _fields: processes))
    api.post("/api/integrations/game", {"enabled": True})
    current = api.get("/api/integrations/game")["current"]
    assert current["name"] == "Blender"
    answer = api.post("/api/integrations/game", {"not_a_game": current["folder"]})
    assert answer["current"]["name"] == "Hades" and answer["not_games"] == ["Blender"]
    answer = api.post("/api/integrations/game", {"a_game": "Blender"})
    assert answer["current"]["name"] == "Blender" and answer["not_games"] == []


# ── Stream Key ─────────────────────────────────────────────────────────────

@pytest.fixture()
def streamlabs(monkeypatch):
    """Stands in for Streamlabs: ``answers`` holds what it says next, ``asked`` what it was asked."""
    fake = types.SimpleNamespace(answers={}, asked=[])

    def answer(url, **given):
        fake.asked.append((url, given))
        status, data = fake.answers["end" if url.endswith("/end") else "start" if url.endswith("/start") else "info"]
        if isinstance(data, Exception):
            raise data
        return types.SimpleNamespace(status_code=status, json=lambda: data)
    monkeypatch.setattr(stream_manager.requests, "post", answer)
    monkeypatch.setattr(stream_manager.requests, "get", answer)
    restart(monkeypatch)
    return fake


def restart(monkeypatch):
    monkeypatch.setattr(stream, "stream_mgr", stream_manager.StreamManager())


def test_a_stream_that_was_not_ended_stays_until_it_is(api, client, streamlabs, monkeypatch):
    streamlabs.answers.update(start=(200, {"id": "77", "rtmp": "rtmp://tiktok", "key": "live-key"}))
    assert api.post("/api/stream/generate", {"token": "abc", "title": "Hi"})["key"] == "live-key"
    streamlabs.answers.update(end=(200, {"success": False, "message": "Please log in again."}))
    refused = api.post("/api/stream/end")
    assert refused["success"] is False and refused["error"] == "Please log in again."
    assert api.get("/api/stream/status")["key"] == "live-key"
    restart(monkeypatch)
    status = api.get("/api/stream/status")
    assert (status["running"], status["url"], status["key"]) == (True, "rtmp://tiktok", "live-key")
    assert "live-key" not in client.get("/api/backup/export").get_data(as_text=True)
    streamlabs.answers.update(end=(200, stream_manager.requests.ConnectionError("[Errno 111] refused")))
    assert api.post("/api/stream/end")["error"] == stream_manager.NOT_REACHED
    streamlabs.answers.update(end=(200, {"success": True}))
    assert api.post("/api/stream/end")["success"]
    assert streamlabs.asked[-1][0].endswith("/stream/77/end") and streamlabs.asked[-1][1]["headers"]["authorization"] == "Bearer abc"
    restart(monkeypatch)
    assert api.get("/api/stream/status")["running"] is False


def test_a_stream_can_be_ended_with_a_new_login(api, streamlabs, monkeypatch):
    """The login it was started with has run out, and the streamer signed in again as the message says."""
    def end(url, **given):
        if url.endswith("/end"):
            login = given["headers"]["authorization"].removeprefix("Bearer ")
            status, data = {"new": (200, {"success": True}), "other": (404, {})}.get(login, (401, {"message": "Please log in again."}))
            return types.SimpleNamespace(status_code=status, json=lambda: data)
        return types.SimpleNamespace(status_code=200, json=lambda: {"id": "1", "key": "k"})
    monkeypatch.setattr(stream_manager.requests, "post", end)
    api.post("/api/stream/generate", {"token": "old"})
    assert api.post("/api/stream/end")["error"] == "Please log in again."
    api.post("/api/stream/token/saved", {"token": "other"})                                          # another account: it knows no such stream, which does not mean that it is over
    assert api.post("/api/stream/end")["success"] is False and api.get("/api/stream/status")["key"] == "k"
    api.post("/api/stream/token/saved", {"token": "new"})
    assert api.post("/api/stream/end")["success"] and not api.get("/api/stream/status")["running"]


@pytest.mark.parametrize("status, data", [(404, {}), (200, {"success": False, "message": "Stream not found."}), (400, {"error": True, "data": {"message": "The stream has already ended"}})])
def test_a_stream_that_is_over_leaves_the_page(api, streamlabs, status, data):
    streamlabs.answers.update(start=(200, {"id": "1", "key": "k"}), end=(status, data))
    api.post("/api/stream/generate", {"token": "abc"})
    assert api.post("/api/stream/end")["success"] and not api.get("/api/stream/status")["running"]


def test_a_stream_tiktok_refuses_to_end_can_be_taken_off_the_page_and_an_old_one_is_gone(api, streamlabs, monkeypatch):
    streamlabs.answers.update(start=(200, {"id": "1", "key": "k"}), end=(500, {}))
    api.post("/api/stream/generate", {"token": "abc"})
    assert api.post("/api/stream/end")["error"] == "Streamlabs answered with status 500."
    assert api.post("/api/stream/end", {"forget": True})["success"] and not api.get("/api/stream/status")["running"]
    api.post("/api/stream/generate", {"token": "abc"})
    restart(monkeypatch)
    later = time.time() + stream.KEPT_FOR + 60
    monkeypatch.setattr(stream.time, "time", lambda: later)
    assert not api.get("/api/stream/status")["running"]


@pytest.mark.parametrize("hours, start, badge", [(3, False, "Stream started"), (20, True, "Not ended")])
def test_a_stream_of_a_day_ago_can_be_ended_and_does_not_stop_a_new_one(hours, start, badge):
    """A subathon goes on for days. Somebody who never presses "End stream" wants to start a new one all the same."""
    shown = in_page("stream.js", """
      await tabs.stream.show(); say({ start: !node("#stream-go").disabled, end: !node("#stream-end").disabled, key: node("#stream-key").value, badge: node("#stream-state").textContent });""",
                    answers={"/api/stream/status": {"running": True, "key": "k", "url": "u", "since": time.time() - hours * 3600}, "/api/stream/token/saved": {"token": "t"},
                             "/api/stream/settings": {"title": "", "category": "", "category_id": "", "mature": False}, "/api/stream/info": {"username": "x", "status": "ok", "can_be_live": True}})
    assert shown == {"start": start, "end": True, "key": "k", "badge": badge}


def test_a_refused_start_says_why_in_words(api, streamlabs):
    streamlabs.answers.update(start=(200, {"success": False, "error": True, "message": "Stream could not be started.", "data": {"code": 4}}))
    assert api.post("/api/stream/generate", {"token": "abc"})["error"] == "TikTok did not start the stream: Stream could not be started."


def test_the_category_search_uses_the_saved_login_and_keeps_the_whole_name(api, streamlabs):
    streamlabs.answers.update(info=(200, {"categories": [{"full_name": "Dungeons & Dragons", "game_mask_id": "9"}]}))
    api.post("/api/stream/token/saved", {"token": "saved-token"})
    found = api.get("/api/stream/category/search?q=Dungeons+%26+Dragons")["categories"]
    assert [entry["game_mask_id"] for entry in found] == ["9", ""]
    url, given = streamlabs.asked[-1]
    assert "?" not in url and given["params"] == {"category": "Dungeons & Dragons"} and given["headers"]["authorization"] == "Bearer saved-token"
    script = read("static", "js", "dashboard", "stream.js")
    assert "token=" not in script                                   # no secret in an address: addresses are written down


def test_requests_with_a_key_in_the_address_are_not_printed(monkeypatch):
    import logging
    import werkzeug.serving
    monkeypatch.setattr(werkzeug.serving, "make_server", lambda *_a, **_k: types.SimpleNamespace(serve_forever=lambda: None))
    monkeypatch.setattr(obs, "refresh_at_start", lambda _port: None)
    monkeypatch.setattr(logging.getLogger("werkzeug"), "level", logging.NOTSET)
    server.serve(types.SimpleNamespace(getsockname=lambda: ("127.0.0.1", 5000), fileno=lambda: 0))
    assert not logging.getLogger("werkzeug").isEnabledFor(logging.INFO)


def test_typing_another_category_lets_go_of_the_one_picked_before():
    after = in_page("stream.js", """
      node("#stream-token").value = "t"; node("#stream-category").value = "Minecraft"; node("#stream-category-id").value = "11";
      node("#stream-category").value = "Valor"; handlers["stream.searchCategory"](node("#stream-category"));
      const typed = [node("#stream-category-id").value, node("#stream-category-open").hidden];
      await new Promise(r => setTimeout(r, 5));
      let stopped = false; nodes["#stream-categories"].listeners.mousedown({ preventDefault() { stopped = true; } });
      await handlers["stream.pickCategory"]({ dataset: { name: "Valorant", id: "22" } });
      const picked = [node("#stream-category-id").value, node("#stream-category-open").hidden];
      node("#stream-category").value = ""; handlers["stream.searchCategory"](node("#stream-category"));
      say({ typed, picked, stopped, saved: posts[posts.length - 1], emptied: [node("#stream-category-id").value, node("#stream-category-open").hidden] });""",
                    answers={"/api/stream/category": {"categories": [{"full_name": "Valorant", "game_mask_id": "22"}]}})
    assert after["typed"] == ["", False] and after["picked"] == ["22", True] and after["emptied"] == ["", True]
    assert after["stopped"] and after["saved"][0] == "/api/stream/settings" and after["saved"][1]["category_id"] == "22"
    assert 'id="stream-category" placeholder="Type to search…" autocomplete="off" data-input="stream.searchCategory" data-change="stream.saveDetails"' in read("templates", "dashboard", "stream.html")


def test_two_saves_at_once_on_a_new_installation(api):
    """Both found no row yet and both added one."""
    gate, failed = threading.Barrier(6), []

    def save(number):
        with app.app_context():
            gate.wait()
            try:
                stream._save({"last_category": str(number), "last_title": str(number)})
            except Exception as error:  # noqa: BLE001
                failed.append(error)
    threads = [threading.Thread(target=save, args=(n,)) for n in range(6)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert not failed


# ── OBS ────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("failure, words", [(ConnectionRefusedError("[Errno 61] refused"), "Start OBS"), (OSError("[Errno 113] No route to host"), "Start OBS"),
                                            (ObsPasswordError(), "refused the password")])
def test_save_and_connect_says_what_is_wrong(client, monkeypatch, failure, words):
    def refuse(_key):
        raise failure
    monkeypatch.setattr(obs, "_new_client", refuse)
    obs.disconnect()
    answer = client.post("/api/integrations/obs", json={"host": "localhost", "port": 4455, "password": "wrong"})
    assert answer.status_code == 200 and answer.get_json()["success"] is False and words in answer.get_json()["error"]
    assert client.get("/api/integrations/obs").get_json()["password"] == "wrong"                    # it is saved all the same


def test_an_address_that_does_not_exist_is_told_in_words():
    assert "not reachable" in obs._friendly(socket.gaierror(-2, "Name or service not known"))


def test_the_details_of_the_obs_connection_are_not_logged(api, pretend_obs, caplog):
    import logging
    pretend_obs.password = "secret"
    with caplog.at_level(logging.DEBUG):
        for password in ("secret", "a wrong secret"):
            api.post("/api/integrations/obs", {"host": "127.0.0.1", "port": pretend_obs.port, "password": password})
    assert "secret" not in caplog.text


@pytest.fixture()
def pretend_obs(api):
    """TikNova is connected to a pretend OBS."""
    server_ = PretendObs()
    api.post("/api/integrations/obs", {"host": "127.0.0.1", "port": server_.port, "password": ""})
    yield server_
    obs.disconnect()
    server_.stop()


@pytest.fixture()
def obs_on_the_wire():
    """Speaks the real protocol of OBS with somebody else's library: scene "Main" is on and has the group "Cam group" with the source "Webcam"."""
    serve = pytest.importorskip("websockets.sync.server").serve
    scenes = {"Main": [{"sourceName": "Cam group", "sceneItemId": 2, "isGroup": True}], "Break": [{"sourceName": "Webcam", "sceneItemId": 8, "isGroup": None}], "Cam group": [{"sourceName": "Webcam", "sceneItemId": 3}]}
    urls, done = {"Alerts": "http://127.0.0.1:5000/overlay/alerts", "Local file": None}, []

    def answer(kind, given):
        items = scenes.get(given.get("sceneName"), [])
        if kind == "GetSceneItemId":
            return next(({"sceneItemId": item["sceneItemId"]} for item in items if item["sourceName"] == given["sourceName"]), None)
        if kind in ("SetSceneItemEnabled", "PressInputPropertiesButton"):
            done.append(tuple(given.values()))
        return {"GetVersion": {"obsVersion": "31.0.1"}, "GetSceneList": {"currentProgramSceneName": "Main", "scenes": [{"sceneName": "Break"}, {"sceneName": "Main"}]},
                "GetSceneItemList": {"sceneItems": items}, "GetGroupSceneItemList": {"sceneItems": items},
                "GetInputList": {"inputs": [{"inputName": name, "inputKind": given.get("inputKind")} for name in urls]},
                "GetInputSettings": {"inputSettings": {"url": urls[given["inputName"]]} if urls.get(given.get("inputName")) else {}}}.get(kind, {})

    def talk(page):
        page.send(json.dumps({"op": 0, "d": {"rpcVersion": 1, "authentication": {"challenge": "c", "salt": "s"}}}))
        secret = base64.b64encode(hashlib.sha256(b"rights").digest())
        if json.loads(page.recv())["d"].get("authentication") != base64.b64encode(hashlib.sha256(secret + b"c").digest()).decode():
            page.close(4009, "Authentication failed.")
            return
        page.send(json.dumps({"op": 2, "d": {"negotiatedRpcVersion": 1}}))
        for message in page:
            asked = json.loads(message)["d"]
            data = answer(asked["requestType"], asked.get("requestData") or {})
            page.send(json.dumps({"op": 7, "d": {"requestType": asked["requestType"], "requestId": asked["requestId"], "responseData": data or {},
                                                 "requestStatus": {"result": data is not None, "code": 600 if data is None else 100}}}))
    with serve(talk, "127.0.0.1", 0, close_timeout=0.1) as server_:
        threading.Thread(target=server_.serve_forever, daemon=True).start()
        obs.disconnect()
        yield types.SimpleNamespace(port=server_.socket.getsockname()[1], done=done)
        obs.disconnect()
        server_.shutdown()


def test_the_way_obs_really_talks(api, obs_on_the_wire):
    def connect(password, host="127.0.0.1"):
        return api.post("/api/integrations/obs", {"host": host, "port": obs_on_the_wire.port, "password": password})
    assert connect("wrong")["error"] == connect("")["error"] == "OBS refused the password."
    assert connect("right")["status"] == {"connected": True, "version": "31.0.1"}
    with app.app_context():
        assert obs.source_visibility("Webcam", "hide") is False
        with pytest.raises(obs.ObsError, match="was not found"):
            obs.source_visibility("Gone", "show")
        assert obs.refresh_overlays(5000) == 1
    assert obs_on_the_wire.done == [("Cam group", 3, False), ("Alerts", "refreshnocache")]


def test_a_source_in_a_group_can_be_switched(api, pretend_obs):
    pretend_obs.items = {("Gameplay", "Text"): [1, True], ("Cam group", "Frame"): [9, True], ("Cam group", "Webcam"): [3, True]}
    pretend_obs.groups = {"Just Chatting": ["Cam group"]}
    with app.app_context():
        assert obs.source_visibility("Webcam", "hide") is False
        assert pretend_obs.calls == [("Cam group", 3, False)]
        with pytest.raises(obs.ObsError, match="was not found"):
            obs.source_visibility("Gone", "show")
        pretend_obs.program, pretend_obs.items = "Just Chatting", {("Cam group", "Webcam"): [3, True], ("Gameplay", "Webcam"): [5, True]}
        obs.source_visibility("Webcam", "hide")
        assert pretend_obs.calls[-1] == ("Cam group", 3, False)       # the scene that is on comes first, with its groups
    assert pretend_obs.visits == 1                                  # "not found" is an answer, no reason to connect again


def test_overlays_that_obs_opened_too_early_are_loaded_again(api, sockets, pretend_obs):
    pretend_obs.pages = {"Alerts": "http://127.0.0.1:5000/overlay/alerts?mode=full", "Chat": "http://localhost:5000/overlay/chat", "Goals": "http://127.0.0.1:5000/overlay/goals/3", "Player": "http://127.0.0.1:5000/widget",
                         "Old link": "http://127.0.0.1:5000/overlay/physics", "Other port": "http://127.0.0.1:5001/overlay/timer", "Website": "https://example.org/overlay/timer", "Chat 2": "http://127.0.0.1:5000/overlay/chat?max=3", "File": ""}
    sockets("chat")
    sockets("giftrain")                                               # an address from an older version leads here
    with app.app_context():
        assert obs.refresh_overlays(5000) == 3
    assert sorted(pretend_obs.calls) == [("Alerts", "refreshnocache"), ("Goals", "refreshnocache"), ("Player", "refreshnocache")]      # one chat works, so nothing flickers
    with app.app_context():
        assert obs.refresh_overlays(5000, by_hand=True) == 5                      # the streamer sees an empty one: then both chats are loaded again


def test_the_check_at_the_start_needs_obs_to_be_set_up(api, monkeypatch):
    asked, there = [], PretendObs()
    monkeypatch.setattr(obs.time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(obs, "refresh_overlays", lambda port: asked.append(port) or 0)
    obs.refresh_at_start(5000)
    assert not asked
    monkeypatch.setattr(obs, "_key", lambda: ("127.0.0.1", there.port, ""))
    obs.disconnect()
    with app.app_context():
        obs.set_scene("Gameplay")                                     # a rule that worked, without a password, set up long ago
    obs.refresh_at_start(5000)
    assert asked == [5000]
    obs.disconnect()
    there.stop()


# ── Song requests ──────────────────────────────────────────────────────────

@pytest.fixture()
def youtube(monkeypatch):
    """What a search finds: a list of results, or a function of the text."""
    found = types.SimpleNamespace(results=None, looked_up=[])

    def resolve(text):
        found.looked_up.append(text)
        if isinstance(found.results, Exception):
            raise found.results
        return found.results if found.results is not None else [{"video_id": "v-" + text, "title": text, "duration": 100}]
    monkeypatch.setattr(songs, "resolve", resolve)
    songs._answered.clear()
    return found


def titles(api):
    return [song["title"] for song in api.get("/api/queue")["queue"]]


def bot_lines(page):
    return [data["text"] for name, data in page.events() if name == "chatbot_message"]


def give(username, amount):
    with app.app_context():
        from tiknova import economy
        economy.earn(username, amount, "test")
        db.session.commit()


def play(client, api, **report):
    """A player in OBS asks; with a song it says how far it is."""
    query = "&".join(f"{key}={value}" for key, value in dict({"page": "obs"}, **report).items())
    return client.get("/api/widget_sync?" + query).get_json()


def test_a_live_stream_does_not_block_the_queue(api, client, sockets, run_now, youtube):
    assert songs._entry({"id": "a", "live_status": "is_live"})["live"] and songs._entry({"id": "a", "live_status": "is_upcoming"})["live"]
    assert not songs._entry({"id": "a", "live_status": "was_live"})["live"] and not songs._entry({"id": "a"})["live"]
    youtube.results = [{"video_id": "radio", "title": "lofi radio 24/7", "duration": 0, "live": True}, {"video_id": "lofi", "title": "lofi song", "duration": 180}]
    api.sim(type="chat", username="mia", message="!sr lofi radio")
    assert titles(api) == ["lofi song"]
    youtube.results = youtube.results[:1]
    overlay = sockets("chat")
    api.sim(type="chat", username="tom", message="!sr lofi radio")
    assert titles(api) == ["lofi song"] and bot_lines(overlay) == ["@tom: A live stream cannot be requested."]


def test_a_song_of_unknown_length_ends_at_the_limit(api, client, run_now, youtube):
    api.post("/api/songs/config", {"max_duration": 600, "cost": 5})
    give("mia", 5)
    youtube.results = [{"video_id": "x", "title": "no length known", "duration": 0}]
    api.sim(type="chat", username="mia", message="!sr something")
    song = play(client, api)["song"]
    assert coins(api, "mia")["coins"] == 0
    assert play(client, api, song=song["id"], position=2, duration=9000)["command"] == "stop"        # the player finds out: two and a half hours
    assert titles(api) == [] and coins(api, "mia")["coins"] == 5
    assert api.post("/api/add_manual", {"video_id": "y", "title": "of the streamer"})["success"]
    mine = play(client, api)["song"]
    assert play(client, api, song=mine["id"], position=2, duration=9000)["command"] == "play"         # the streamer may play what they like


def test_the_dashboard_knows_when_the_player_does_not_reach_youtube(api, client, sockets):
    page = sockets("dashboard")
    api.post("/api/add_manual", {"video_id": "y", "title": "waits"})
    client.get("/api/widget_sync?waiting=1&page=obs")
    assert ("music_stuck", {"stuck": True}) in page.events() and api.get("/api/music")["stuck"] is True
    assert api.get("/api/queue")["queue"][0]["is_playing"] is False                                   # it has not been given a song
    assert play(client, api)["command"] == "play"
    assert ("music_stuck", {"stuck": False}) in page.events() and api.get("/api/music")["stuck"] is False


def test_the_overlays_tab_knows_the_player_in_obs(api, client):
    assert "songs" not in api.get("/api/status")["clients"]
    play(client, api)
    client.get("/api/widget_sync?page=window&here=1")
    assert api.get("/api/status")["clients"]["songs"] == 1                                           # the unseen one in the dashboard is not in OBS
    with app.app_context():
        music.tick(music.clock() + 1000)
    assert "songs" not in api.get("/api/status")["clients"]


def test_a_paid_request_that_is_not_heard_costs_nothing(api, client, run_now, youtube):
    api.post("/api/songs/config", {"cost": 10, "max_per_user": 0})
    give("mia", 40)
    for text in ("one", "two", "three", "four"):
        api.sim(type="chat", username="mia", message="!sr " + text)
    assert coins(api, "mia")["coins"] == 0
    api.sim(type="chat", username="mia", message="!revoke")
    assert coins(api, "mia")["coins"] == 10 and titles(api) == ["one", "two", "three"]
    api.post("/api/action", {"action": "remove", "id": api.get("/api/queue")["queue"][2]["id"]})
    assert coins(api, "mia")["coins"] == 20
    song = play(client, api)["song"]
    play(client, api, song=song["id"], position=60, duration=100)
    api.post("/api/action", {"action": "clear"})
    assert coins(api, "mia")["coins"] == 30                                                          # "one" was heard for a minute, "two" never
    assert [row["title"] for row in api.get("/api/history")["history"]] == ["one"]


@pytest.mark.parametrize("how", ["!skip", "skip", "block", "play_now"])
def test_a_song_cut_off_at_its_start_is_given_back(api, client, run_now, youtube, how):
    api.post("/api/songs/config", {"cost": 10})
    give("mia", 10)
    api.sim(type="chat", username="mia", message="!sr one")
    song = play(client, api)["song"]
    play(client, api, song=song["id"], position=3, duration=100)
    if how == "!skip":
        api.sim(type="chat", username="mod", moderator=True, message="!skip")
    elif how == "play_now":
        other = api.post("/api/add_manual", {"video_id": "h", "title": "host"})["id"]
        api.post("/api/music/play_now", {"value": other})
    else:
        api.post("/api/songs/block" if how == "block" else "/api/action", {"action": "skip", "id": song["id"]})
    assert coins(api, "mia")["coins"] == 10 and "one" not in titles(api)


def test_a_video_youtube_does_not_let_play_is_given_back(api, client, sockets, run_now, youtube):
    api.post("/api/songs/config", {"cost": 10})
    give("mia", 20)
    api.sim(type="chat", username="mia", message="!sr one")
    api.sim(type="chat", username="mia", message="!sr two")
    song = play(client, api)["song"]
    dashboard, overlay = sockets("dashboard"), sockets("chat")
    api.post("/api/mark_played", {"id": song["id"], "failed": True})
    api.post("/api/mark_played", {"id": song["id"], "failed": True})                                 # a second scene has the player as well
    assert coins(api, "mia")["coins"] == 10 and titles(api) == ["two"] and api.get("/api/history")["history"] == []
    assert any(name == "toast" and "one" in data["message"] for name, data in dashboard.events())
    assert bot_lines(overlay) == ["@mia: Your song cannot be played here. Your coins are back."]
    song = play(client, api)["song"]
    play(client, api, song=song["id"], position=80, duration=100)
    api.post("/api/mark_played", {"id": song["id"], "failed": True})                                 # broken off near its end: that was the song
    assert coins(api, "mia")["coins"] == 10 and [row["title"] for row in api.get("/api/history")["history"]] == ["two"]
    page = read("templates", "widget.html")
    assert "onError: function () { finishCurrent(true); }" in page and "ENDED) finishCurrent(false)" in page and "failed: failed" in page


@pytest.mark.parametrize("results", [[], RuntimeError("look-up broke"), [{"video_id": "x", "title": "epic", "duration": 9000}]])
def test_a_refused_request_costs_nothing(api, youtube, monkeypatch, results):
    def job(fn, *args):
        with app.app_context():
            try:
                fn(*args)
            except RuntimeError:
                pass
    monkeypatch.setattr(songs, "run_async", job)
    api.post("/api/songs/config", {"cost": 10})
    give("mia", 10)
    youtube.results = results
    api.sim(type="chat", username="mia", message="!sr epic")
    assert coins(api, "mia")["coins"] == 10 and titles(api) == []


def test_quick_requests_are_each_paid(api, youtube, monkeypatch):
    """All three were checked against the same balance while the first was still being looked up."""
    jobs, all_looking = [], threading.Barrier(3)
    find = songs.resolve

    def slow(text):
        try:
            all_looking.wait(0.5)
        except threading.BrokenBarrierError:
            pass
        return find(text)

    def later(fn, *args):
        def job():
            with app.app_context():
                fn(*args)
        jobs.append(threading.Thread(target=job))
    monkeypatch.setattr(songs, "resolve", slow)
    monkeypatch.setattr(songs, "run_async", later)
    api.post("/api/songs/config", {"cost": 10})
    give("mia", 10)
    for text in ("one", "two", "three"):
        api.sim(type="chat", username="mia", message="!sr " + text)
    for job in jobs:
        job.start()
    for job in jobs:
        job.join()
    assert titles(api) == ["one"] and coins(api, "mia")["coins"] == 0


def test_songs_nobody_heard_are_in_no_chart(api, client, run_now, youtube):
    for text in ("heard", "taken back"):
        api.sim(type="chat", username="mia", message="!sr " + text)
    api.sim(type="chat", username="mia", message="!revoke")
    for name in ("spam 1", "spam 2", "spam 3"):
        api.sim(type="chat", username="troll", message="!sr " + name)
    song = play(client, api)["song"]
    api.post("/api/mark_played", {"id": song["id"]})
    api.post("/api/action", {"action": "remove", "id": api.get("/api/queue")["queue"][0]["id"]})
    api.post("/api/action", {"action": "clear"})
    charts = api.get("/api/charts")
    assert (charts["total_plays"], [row["name"] for row in charts["top_requesters"]]) == (1, ["mia"])
    api.post("/api/history/clear")
    assert api.get("/api/charts")["total_plays"] == 1                                                # deleted from the history, it was still played


def test_the_numbers_of_songs_are_never_used_twice(api, client, run_now, youtube):
    """The player and the "left from last time" mark know a song by its number."""
    api.sim(type="chat", username="mia", message="!sr one")
    first = api.get("/api/queue")["queue"][0]["id"]
    api.sim(type="chat", username="mia", message="!revoke")
    api.sim(type="chat", username="mia", message="!sr two")
    assert api.get("/api/queue")["queue"][0]["id"] > first


def test_a_database_from_before_gets_the_new_columns(api):
    with app.app_context():
        db.session.add(Song(title="old", video_id="old", requester="anna", is_played=True))
        db.session.commit()
        for column in ("paid", "cancelled"):
            db.session.execute(db.text(f"ALTER TABLE song DROP COLUMN {column}"))
        db.session.commit()
    server.init()
    assert api.get("/api/charts")["total_plays"] == 1
    assert api.post("/api/action", {"action": "clear"})["success"]


def test_a_block_list_keeps_songs_words_and_viewers_out(api, client, sockets, run_now, youtube):
    api.post("/api/tts/config", {"filter_words": ["hell"]})
    config = api.post("/api/songs/config", {"blocked_words": "nightcore\n\n", "blocked_viewers": "@Troll\n"})["config"]
    assert config["blocked_words"] == ["nightcore"] and config["blocked_viewers"] == ["troll"]
    api.sim(type="chat", username="Troll", message="!sr one")
    assert youtube.looked_up == []
    overlay = sockets("chat")
    api.sim(type="chat", username="mia", message="!sr Best NIGHTCORE mix")
    api.sim(type="chat", username="tom", message="!sr go to h e l l")
    api.sim(type="chat", username="eva", message="!sr Hello")                                         # only whole words count in titles
    assert titles(api) == ["Hello"] and bot_lines(overlay) == ["@mia: That song is not played here.", "@tom: That song is not played here."]
    api.post("/api/songs/config", {"speech_words": False})
    api.sim(type="chat", username="tom", message="!sr hell")
    assert titles(api) == ["Hello", "hell"]
    api.sim(type="chat", username="eva", message="!sr one")
    blocked = api.get("/api/queue")["queue"][2]
    assert api.post("/api/songs/block", {"id": blocked["id"]})["config"]["blocked_songs"] == [{"video_id": "v-one", "title": "one"}]
    api.sim(type="chat", username="eva", message="!sr one")
    assert titles(api) == ["Hello", "hell"]
    assert api.post("/api/add_manual", {"video_id": "v-one", "title": "one"})["success"]             # what the streamer adds is always played
    assert api.post("/api/songs/block", {"video_id": "v-one", "allow": True})["config"]["blocked_songs"] == []


def test_a_block_list_from_a_broken_setup_file_stops_no_request(api, run_now, youtube):
    api.post("/api/backup/import", {"data": {"format": "tiknova-backup", "settings": {"songs": {"blocked_songs": "x", "blocked_words": [3, None], "blocked_viewers": {"a": 1}}}}})
    api.sim(type="chat", username="mia", message="!sr one")
    assert titles(api) == ["one"] and api.get("/api/songs/config")["config"]["blocked_words"] == []


def test_a_viewer_hears_why_a_request_was_refused(api, sockets, run_now, youtube):
    overlay = sockets("chat")
    api.post("/api/songs/config", {"cost": 7, "who": "followers", "max_per_user": 1, "max_duration": 90})
    api.sim(type="chat", username="guest", message="!sr one")
    api.sim(type="chat", username="guest", message="!sr one")                                         # not answered every time
    api.sim(type="chat", username="poor", follower=True, message="!sr one")
    for name in ("mia", "tom"):
        give(name, 20)
    api.sim(type="chat", username="mia", follower=True, message="!sr epic")
    youtube.results = []
    api.sim(type="chat", username="tom", follower=True, message="!sr zzz")
    assert bot_lines(overlay) == ["@guest: Only followers can request songs.", "@poor: A song request costs 7 Coins.",
                                  "@mia: That song is too long. The most is 1.5 minutes.", "@tom: No song found."]


def test_a_crowd_that_may_not_request_songs_is_not_answered_one_by_one(api, sockets, run_now, youtube):
    overlay, dashboard = sockets("chat"), sockets("dashboard")
    api.post("/api/songs/config", {"who": "followers"})
    for number in range(40):
        api.sim(type="chat", username=f"guest{number}", message="!sr one")
    assert len(bot_lines(overlay)) == songs.ANSWERS
    assert not [data for name, data in dashboard.events() if name == "song_request_result"]           # and the streamer gets no 40 messages


@pytest.mark.parametrize("off", [("/api/songs/config", {"answer": False}), ("/api/chatbot/config", {"reply_on_overlay": False})])
def test_no_answer_when_the_bot_is_off(api, sockets, run_now, youtube, off):
    api.post(*off)
    overlay = sockets("chat")
    api.post("/api/songs/config", {"who": "moderators"})
    api.sim(type="chat", username="guest", message="!sr one")
    assert bot_lines(overlay) == []


# ── Speech ─────────────────────────────────────────────────────────────────

@pytest.fixture()
def speaks(monkeypatch):
    """What reaches the voice services, without asking them."""
    heard = []
    monkeypatch.setattr(tts, "synthesize", lambda text, voice, rate=0, pitch=0: heard.append((text, voice)) or "/tts/x.mp3")
    monkeypatch.setattr(tts, "_edge_voices", None)
    monkeypatch.setattr(tts, "edge_voices", lambda: [])
    tts._line.clear()
    return heard


def test_a_name_is_said_in_the_language_of_the_voice(api, run_now, speaks):
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0})
    for voice, words in (("en_us_001", "Luna says hi"), ("de_002", "Luna sagt hi"), ("edge:tr-TR-EmelNeural", "Luna diyor ki: hi"), ("jp_001", "Lunaさん、hi"), ("edge:cy-GB-NiaNeural", "Luna: hi")):
        api.post("/api/tts/config", {"voice": voice})
        api.sim(type="chat", username="luna", nickname="Luna", message="hi")
        assert speaks[-1] == (words, voice)
    api.sim(type="chat", username="x", nickname="{text} {0}", message="{name}")                      # what viewers write is never a pattern
    assert speaks[-1][0] == "{text} {0}: {name}"


def test_a_different_voice_each_time_speaks_the_language_of_the_chosen_one(api, run_now, speaks):
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "random_voice": True, "voice": "es_002"})
    for number in range(60):
        api.sim(type="chat", username="luna", message=f"hola {number}")
    used = {voice for _text, voice in speaks}
    assert {tts.language_of(voice) for voice in used} == {"es"} and len(used) >= 4
    english = {tts._any_voice("en_us_ghostface") for _ in range(200)}
    assert english <= {voice[0] for voice in tts.TIKTOK_VOICES[:8]}                                  # as before: no film characters, no unknown accents


def test_a_new_streamer_hears_and_reads_their_own_language(api, monkeypatch, run_now, speaks):
    assert api.get("/api/tts/config")["config"]["voice"] == "en_us_001" and api.get("/api/translate/config")["config"]["my_language"] == "en"
    api.post("/api/i18n", {"language": "de"})
    assert api.get("/api/tts/config")["config"]["voice"] == "de_001"
    mine = api.get("/api/translate/config")["config"]
    assert (mine["my_language"], mine["my_language_name"]) == ("de", "German")
    api.post("/api/tts/config", {"volume": 80})
    api.post("/api/translate/config", {"chat": True})
    api.post("/api/i18n", {"language": "zh-TW"})
    assert api.get("/api/tts/config")["config"]["voice"] == "edge:zh-TW-HsiaoChenNeural" and api.get("/api/translate/config")["config"]["my_language"] == "zh-TW"
    api.post("/api/tts/config", {"voice": "en_us_001"})                                              # what was chosen or stored before stays
    api.post("/api/translate/config", {"my_language": "en"})
    assert api.get("/api/tts/config")["config"]["voice"] == "en_us_001" and api.get("/api/translate/config")["config"]["my_language"] == "en"


def test_every_language_of_the_app_has_a_first_voice_and_a_sentence(monkeypatch):
    from tiknova import i18n
    monkeypatch.setattr(tts, "_edge_voices", None)
    monkeypatch.setitem(__import__("sys").modules, "edge_tts", None)                                  # no internet: the list in the app has them all the same
    listed = {voice["id"]: voice["locale"] for voice in tts.all_voices()}
    for code in i18n.NAMES:
        voice = tts._FIRST_VOICE[code]
        assert listed[voice].split("-")[0] == tts.language_of(voice)
        assert tts.language_of(voice) == {"tl": "fil"}.get(code, code.split("-")[0].lower())
        assert set(re.findall(r"\{\w+\}", tts._SAYS[tts.language_of(voice)])) == {"{name}", "{text}"}


VOICES = [{"id": "en_us_001", "label": "English (US) - Female 1", "group": "English", "locale": "en-US"},
          {"id": "de_001", "label": "German - Female", "group": "German", "locale": "de-DE"},
          {"id": "edge:de-DE-KatjaNeural", "label": "Katja - German (Germany)", "group": "Microsoft", "locale": "de-DE"},
          {"id": "edge:tr-TR-EmelNeural", "label": "Emel - Turkish (Türkiye)", "group": "Microsoft", "locale": "tr-TR"}]


@pytest.mark.parametrize("lang, typed, finds", [("de", "Deutsch", {"de_001", "edge:de-DE-KatjaNeural"}), ("de", "German", {"de_001", "edge:de-DE-KatjaNeural"}), ("de", "Türkisch", {"edge:tr-TR-EmelNeural"}),
                                                ("en", "Türkçe", {"edge:tr-TR-EmelNeural"}), ("ja", "ドイツ語", {"de_001", "edge:de-DE-KatjaNeural"}), ("fr", "TURC", {"edge:tr-TR-EmelNeural"})])
def test_a_voice_is_found_by_its_language_in_the_language_of_the_app(lang, typed, finds):
    shown = in_page("tts.js", f"""
      await tabs.tts.show(); node("#tts-voice-search").value = {json.dumps(typed)}; handlers["tts.filter"](); say(node("#tts-voice").html);""", lang=lang,
                    answers={"/api/tts/config": {"config": {"voice": "en_us_001", "rate": 0, "pitch": 0}}, "/api/tts/voices": {"voices": VOICES}, "/api/tts/users": {"users": []}, "/api/tts/log": {"log": []}})
    assert set(re.findall(r'value="([^"]+)"', shown)) == finds | {"en_us_001"}
    if lang == "de" and typed == "Deutsch":
        assert "Katja · Deutsch (Deutschland)" in shown


@pytest.mark.parametrize("text", ["you BADWORD", "b a d w o r d", "b.a.d.w.o.r.d", "baaaadword", "bbaaddwwoorrdd", "b\u200bad\u00adword", "bádwörd", "b4dw0rd", "bаdwоrd", "𝓫𝓪𝓭𝔀𝓸𝓻𝓭", "ｂａｄｗｏｒｄ", "ʙᴀᴅᴡᴏʀᴅ", "@badword!", "b@dword"])
def test_the_word_filter_sees_through_a_disguise(text):
    assert tts.has_word(text, ["badword"])


def test_the_word_filter_leaves_ordinary_sentences_alone():
    words = ["shit", "ass", "god", "fag", "88"]
    for text in ("i think this hit", "wash it off", "good morning", "as if", "i a m here", "455 coins", "fast 8 8 8", "ok", "", "123"):
        assert not tts.has_word(text, words) or text == "fast 8 8 8", text
    for text in ("goood god", "max88", "a55", "sh1t", "$hit", "SHIIT", "gооd".replace("o", "о") + " gоd"):
        assert tts.has_word(text, words), text
    assert tts.has_word("ばか", ["ばか"]) and not tts.has_word("はか", ["ばか"])                       # a mark that is part of the letter stays
    assert tts.has_word("ну ты дурааак", ["дурак"]) and tts.has_word("что за х у й", ["хуй"])
    assert not tts.has_word("Hello", ["hell"], whole=True) and tts.has_word("what the hell", ["hell"], whole=True) and tts.has_word("h e l l", ["hell"], whole=True)


@pytest.mark.parametrize("text, word", [("a b\u0338a\u0338d\u0338 word", "bad"), ("🅱🅰🅳", "bad"), ("go.die", "go die"), ("g o d i e", "go die"), ("كـــلمة", "كلمة"), ("كَلمة", "كلمة"),
                                        ("cabron", "cabrón"), ("CABRÓÓÓN", "cabrón"), ("scheisse", "Scheiße"), ("Hürensohn", "hurensohn")])
def test_the_word_filter_sees_through_more_disguises(text, word):
    assert tts.has_word(text, [word])


@pytest.mark.parametrize("app_language, voice, text, words", [
    ("vi", "", "các bạn ơi, áo này lớn quá", ["cặc", "cac", "lồn", "lon"]), ("en", "edge:vi-VN-HoaiMyNeural", "các bạn ơi", ["cặc", "cac"]), ("tr", "", "sık sık, sıkıntı yok", ["sik"]),
    ("sv", "", "jag kan inte höra dig", ["hora"]), ("es", "", "feliz año", ["ano"]), ("en", "", "la economía, un icono", ["coño"])])
def test_the_word_filter_knows_letters_that_make_another_word(api, run_now, speaks, app_language, voice, text, words):
    """Taking every accent away would silence the commonest words of some languages."""
    api.post("/api/i18n", {"language": app_language})
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "read_name": False, "filter_words": words, "voice": voice})
    api.sim(type="chat", username="luna", message=text)
    assert [said for said, _voice in speaks] == [text]
    for word in words:
        api.sim(type="chat", username="luna", message="x " + "  ".join(word) + " x")
        api.sim(type="chat", username="luna", message=word.upper() if word.isascii() and app_language != "tr" else word)
    assert len(speaks) == 1


def test_words_are_found_in_titles_that_are_written_without_gaps():
    for title, word in (("お前死ねよ", "死ね"), ("ไอ้เหี้ยเอ๊ย", "เหี้ย"), ("시발놈아", "시발")):
        assert tts.has_word(title, [word], whole=True), title


def test_nothing_with_a_filtered_word_is_spoken(api, run_now, speaks, monkeypatch):
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "filter_words": ["badword"]})
    api.sim(type="chat", username="luna", nickname="B a d w o r d", message="hello")
    api.sim(type="chat", username="badword1", nickname="badw0rd", message="hello")
    assert [text for text, _voice in speaks] == ["luna says hello", "hello"]                          # only the name is left out
    speaks.clear()
    api.post("/api/actions", rule("follow", action_type="tts", action={"text": "Welcome {user}"}))
    api.post("/api/actions", rule("share", action_type="tts", action={"text": "{username} badword"}))
    api.sim(type="follow", username="badword1", nickname="Badword")
    api.sim(type="share", username="luna")
    assert [text for text, _voice in speaks] == ["Welcome Someone"]
    speaks.clear()
    api.post("/api/chatbot/config", {"speak_replies": True})
    api.post("/api/commands", {"command": "hug", "response_template": "{user} hugs {args}"})
    api.sim(type="chat", username="luna", nickname="Luna", message="!hug badword")
    api.sim(type="chat", username="luna", nickname="Luna", message="!hug everyone")
    assert [text for text, _voice in speaks] == ["Luna hugs everyone"]
    speaks.clear()
    monkeypatch.setattr(translate, "translate", lambda text, target, source="auto": ("badword", "es"))
    api.post("/api/tts/config", {"read_translation": True})
    api.sim(type="chat", username="luna", message="palabrota")
    entry = api.get("/api/tts/log")["log"][0]
    assert speaks == [] and entry["read"] is False and entry["status"] == "blocked: contains a filtered word"


def test_links_are_not_read_with_or_without_http(api, run_now, speaks):
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "read_name": False, "coin_cost": 5})
    give("luna", 100)
    for text in ("look discord.gg/abc now", "look www.spam.example/x?y=1 now", "look spam-site.com now", "look t.me/spam now", "look https://a.b/c now"):
        api.sim(type="chat", username="luna", message=text)
        assert speaks.pop()[0] == "look now", text
    for text in ("ok.me too", "wait...what", "it costs 1.50", "and/or", "good.Come in"):
        api.sim(type="chat", username="luna", message=text)
        assert speaks.pop()[0] == text
    before = coins(api, "luna")["coins"]
    api.sim(type="chat", username="luna", message="discord.gg/abc")
    assert not speaks and coins(api, "luna")["coins"] == before and api.get("/api/tts/log")["log"][0]["status"] == "skipped: only a link"


def test_speech_that_failed_is_given_back_and_the_log_says_so(api, run_now, monkeypatch):
    def broken(*_args, **_more):
        raise tts.SpeechError("No voice service answered.")
    monkeypatch.setattr(tts, "synthesize", broken)
    tts._line.clear()
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "coin_cost": 10})
    give("luna", 10)
    api.sim(type="chat", username="luna", message="hello")
    entry = api.get("/api/tts/log")["log"][0]
    assert coins(api, "luna")["coins"] == 10 and entry["read"] is False and entry["status"] == "failed: no voice service answered (coins given back)"
    monkeypatch.setattr(tts, "synthesize", lambda *_a, **_k: "/tts/x.mp3")
    api.sim(type="chat", username="luna", message="hello")
    entry = api.get("/api/tts/log")["log"][0]
    assert coins(api, "luna")["coins"] == 0 and entry["read"] is True and entry["status"] == "read aloud"


# ── A message the streamer has read aloud ────────────────────────────────────

READERS = [{"id": "edge:es-ES-ElviraNeural", "label": "Elvira", "group": "Microsoft", "locale": "es-ES", "gender": "Female"}, {"id": "edge:de-DE-KatjaNeural", "label": "Katja", "group": "Microsoft", "locale": "de-DE", "gender": "Female"}]


@pytest.fixture()
def written(api, run_now, speaks, monkeypatch):
    """written("hola", "es") is the number of a chat message in the log; read(number) asks for it to be read aloud."""
    monkeypatch.setattr(tts, "all_voices", lambda: READERS)
    monkeypatch.setattr(translate, "translate", lambda text, target, source="auto": ("hello friends, I love your stream", "es") if "hola" in text else (text, target))
    api.post("/api/translate/config", {"my_language": "en"})
    api.post("/api/tts/config", {"voice": "en_us_001"})

    def write(message, language="", translated="", username="luna", nickname="Luna"):
        with app.app_context():
            row = ChatMessage(username=username, nickname=nickname, message=message, language=language or None, translated=translated or None)
            db.session.add(row)
            db.session.commit()
            return row.id
    return write


def test_the_streamer_has_a_message_read_aloud(api, written, speaks):
    """Speech for viewers is off, and the button works all the same: in the language of the message, or translated."""
    number = written("hola amigos, me encanta tu stream", "es", "hello friends, I love your stream")
    assert api.get("/api/tts/config")["config"]["enabled"] is False
    assert api.post("/api/tts/message", {"id": number})["success"]
    assert speaks.pop() == ("Luna dice hola amigos, me encanta tu stream", "edge:es-ES-ElviraNeural")      # a Spanish voice, not an English one with an accent
    assert api.get("/api/tts/log")["log"][0]["status"] == "read aloud"
    api.post("/api/tts/message", {"id": number, "translated": True})
    assert speaks.pop() == ("Luna says hello friends, I love your stream", "en_us_001")
    assert api.get("/api/tts/log")["log"][0]["status"] == "read aloud in your language"
    api.post("/api/tts/config", {"read_translation": True, "read_name": False})                              # the button in the dashboard goes by the settings
    api.post("/api/tts/message", {"id": number})
    assert speaks.pop() == ("hello friends, I love your stream", "en_us_001")
    api.post("/api/tts/message", {"id": number, "translated": False})
    assert speaks.pop() == ("hola amigos, me encanta tu stream", "edge:es-ES-ElviraNeural")


def test_the_voice_fits_though_chat_is_not_translated(api, written, speaks, monkeypatch):
    """The log knows no language then. The service is asked for it once; if it does not answer, the usual voice reads."""
    api.post("/api/tts/message", {"id": written("hola amigos")})
    assert speaks.pop() == ("Luna dice hola amigos", "edge:es-ES-ElviraNeural")

    def down(text, target, source="auto"):
        raise translate.TranslationError("No translation service answered. Is this computer online?")
    monkeypatch.setattr(translate, "translate", down)
    assert api.post("/api/tts/message", {"id": written("hola a todos")})["success"]
    assert speaks.pop() == ("Luna says hola a todos", "en_us_001")


def test_a_message_that_is_read_aloud_costs_nothing_and_waits_for_nobody(api, written, speaks):
    """The rules for viewers are not asked: who may speak, how often, for how many coins, and who has a ban from speech."""
    api.post("/api/tts/config", {"enabled": True, "prefix": "!tts", "permissions": "moderators", "user_cooldown": 600, "coin_cost": 50, "skip_mentions": True, "latin_only": True})
    api.post("/api/tts/users", {"username": "luna", "blocked": True})
    for text in ("hello @nova", "!tts hello there", "\u041f\u0440\u0438\u0432\u0435\u0442"):
        assert api.post("/api/tts/message", {"id": written(text)})["success"], text
    assert [text for text, _voice in speaks] == ["Luna says hello @nova", "Luna says hello there", "Luna says \u041f\u0440\u0438\u0432\u0435\u0442"]
    api.post("/api/tts/users", {"username": "luna", "voice": "en_us_006"})
    api.post("/api/tts/message", {"id": written("mine", "es")})
    assert speaks[-1] == ("Luna says mine", "en_us_006")                                                    # the voice the streamer gave to this viewer


def test_what_must_not_be_heard_is_not_read_for_the_streamer_either(api, written, speaks, monkeypatch):
    api.post("/api/tts/config", {"filter_words": ["badword"]})

    def refused(number, **more):
        answer = api.post("/api/tts/message", {"id": number, **more})
        return "" if answer["success"] else answer["error"]
    assert "filtered word" in refused(written("what a b.a.d.w.o.r.d"))
    monkeypatch.setattr(translate, "translate", lambda text, target, source="auto": ("such a badword", "es"))
    assert "filtered word" in refused(written("palabrota", "es"), translated=True)
    assert "nothing to read" in refused(written("https://spam.example/x discord.gg/abc"))
    assert "not in the chat log" in refused(987654) and "not in the chat log" in refused(0)
    gone = written("take this off")
    api.post("/api/chat/remove", {"id": gone})
    assert "taken off the stream" in refused(gone)
    troll = written("let me speak", username="troll", nickname="Troll")
    api.post("/api/ignored", {"username": "troll"})
    assert "taken off the stream" in refused(troll)
    assert speaks == []
    api.post("/api/tts/message", {"id": written("fine", "en", username="b.a.d.w.o.r.d", nickname="badword")})
    assert speaks == [("fine", "en_us_001")]                                                               # a name with such a word is left out


def test_what_tiktok_took_from_a_viewer_is_not_read_later(api, written, speaks):
    """A moderator there removed everything the viewer wrote. What they write from then on may be heard again."""
    old, other = written("horrible insult", "en", username="troll", nickname="Troll"), written("fine", "en")
    with app.app_context():
        moderation.wrote(111, 222, old, "troll")
        moderation.deleted_on_tiktok([], [222])
    assert "taken off the stream" in api.post("/api/tts/message", {"id": old})["error"] and speaks == []
    assert api.post("/api/tts/message", {"id": other})["success"]
    assert api.post("/api/tts/message", {"id": written("sorry about that", "en", username="troll", nickname="Troll")})["success"]
    assert [text for text, _voice in speaks] == ["Luna says fine", "Troll says sorry about that"]


def test_the_numbers_of_deleted_lines_are_given_out_again(api, written, speaks):
    """The chat log is emptied, or its newest lines are: a new message must not count as one of those that were removed."""
    kept = written("kept", "en", username="troll")
    for _ in range(3):
        written("horrible insult", "en", username="troll")
    with app.app_context():
        moderation.take_off(usernames=["troll"])
        moderation.forget(after=kept)
        assert not moderation.may_speak({"id": kept, "username": "troll", **moderation.moment()})
        assert moderation.may_speak({"id": kept + 1, "username": "troll", **moderation.moment()})
        moderation.forget()
        assert moderation.may_speak({"id": kept, "username": "troll", **moderation.moment()})


def test_speech_that_is_stopped_while_it_is_translated_is_not_heard(api, written, speaks, sockets, monkeypatch):
    page, number = sockets("alerts"), written("hola amigos", "es")

    def from_elsewhere():
        other = threading.Thread(target=lambda: app.test_client().post("/api/audio/clear"))
        other.start()
        other.join()
    def meanwhile(stop):
        def translated(text, target, source="auto"):
            stop()
            return "hello friends", "es"
        monkeypatch.setattr(translate, "translate", translated)
        page.events()
        assert api.post("/api/tts/message", {"id": number, "translated": True})["success"]
        return [name for name, _data in page.events()]
    assert "play_tts" in meanwhile(lambda: None)
    assert "play_tts" not in meanwhile(from_elsewhere)
    assert api.get("/api/tts/log")["log"][0]["read"] is False
    assert "play_tts" not in meanwhile(lambda: moderation.take_off(usernames=["luna"]))


def test_a_sentence_tells_its_own_language(api, written, speaks, monkeypatch):
    """What the viewer wrote in before is the answer for a "lol" only, and for when no service answers."""
    written("hola amigos, me encanta tu stream", "es")
    asked = []
    monkeypatch.setattr(translate, "translate", lambda text, target, source="auto": asked.append(text) or (text, "en"))
    api.post("/api/tts/message", {"id": written("hello everybody, I am back from work now"), "translated": False})
    assert speaks.pop() == ("Luna says hello everybody, I am back from work now", "en_us_001") and len(asked) == 1
    api.post("/api/tts/message", {"id": written("lol"), "translated": False})
    assert speaks.pop()[1] == "edge:es-ES-ElviraNeural" and len(asked) == 1

    def down(text, target, source="auto"):
        raise translate.TranslationError("No translation service answered. Is this computer online?")
    monkeypatch.setattr(translate, "translate", down)
    api.post("/api/tts/message", {"id": written("otra vez aqui con ustedes"), "translated": False})
    assert speaks.pop()[1] == "edge:es-ES-ElviraNeural"


def test_only_names_of_voices_are_voices(api, speaks, sockets):
    page = sockets("alerts")
    api.post("/api/tts/config", {"voice": "de_001", "volume": 20})
    known = [voice[0] for voice in tts.TIKTOK_VOICES] + list(tts._FIRST_VOICE.values()) + ["edge:" + name for pair in tts._EDGE_BY_LOCALE.values() for name in pair]
    known += ["edge:zh-CN-liaoning-XiaobeiNeural", "edge:iu-Cans-CA-SiqiniqNeural", "edge:en-US-AndrewMultilingualNeural", "edge:fil-PH-BlessicaNeural"]
    assert [voice for voice in known if not tts.is_voice(voice)] == []
    for wrong in ("edge:zz", "zz", "edge:", "", None, 5, ["de_001"], "edge:de-DE-Killian", "edge:../../x"):
        assert not tts.is_voice(wrong), wrong
        api.post("/api/tts/config", {"voice": wrong})
        api.post("/api/translate/voice", {"language": "es", "voice": wrong})
        api.post("/api/tts/speak", {"text": "hi", "voice": wrong, "on_stream": True})
        assert speaks.pop() == ("hi", "de_001"), wrong                                                      # the usual one reads instead
    assert api.get("/api/tts/config")["config"]["voice"] == "de_001" and "es" not in api.get("/api/translate/config")["config"]["voices"]
    assert {data["volume"] for name, data in page.events() if name == "play_tts"} == {0.2}, "as loud as speech is set, unless somebody says how loud"


def test_no_translation_is_said_and_not_replaced_by_something_else(api, written, speaks, monkeypatch):
    def down(text, target, source="auto"):
        raise translate.TranslationError("No translation service answered. Is this computer online?")
    number = written("hola a todos", "es")
    monkeypatch.setattr(translate, "translate", down)
    assert "No translation service" in api.post("/api/tts/message", {"id": number, "translated": True})["error"] and speaks == []
    monkeypatch.setattr(translate, "translate", lambda text, target, source="auto": (text, "en"))
    api.post("/api/tts/message", {"id": written("already mine"), "translated": True})
    assert speaks == [("Luna says already mine", "en_us_001")]


def test_the_log_waits_for_a_speech_that_is_being_made(api, monkeypatch):
    gate = threading.Event()

    def slow(*_args, **_more):
        gate.wait(5)
        raise tts.SpeechError("No voice service answered.")
    monkeypatch.setattr(tts, "synthesize", slow)
    tts._line.clear()
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "coin_cost": 10})
    give("luna", 10)
    api.sim(type="chat", username="luna", message="hello")
    assert api.get("/api/tts/log")["log"][0]["read"] is None and coins(api, "luna")["coins"] == 0
    gate.set()
    for _ in range(200):
        if api.get("/api/tts/log")["log"][0]["read"] is not None:
            break
        time.sleep(0.02)
    assert api.get("/api/tts/log")["log"][0]["read"] is False and coins(api, "luna")["coins"] == 10


@pytest.fixture()
def spoken_in_turn(api, sockets, monkeypatch):
    """Speech whose making is held up until a test lets it go: ``go[text].set()``."""
    pool, go = concurrent.futures.ThreadPoolExecutor(8), {name: threading.Event() for name in ("one", "two", "three")}

    def later(fn, *args):
        def job():
            with app.app_context():
                return fn(*args)
        return pool.submit(job)

    def make(text, *_args, **_more):
        assert go[text].wait(10)
        return "/tts/" + text
    monkeypatch.setattr(tts, "run_async", later)
    monkeypatch.setattr(tts, "synthesize", make)
    monkeypatch.setattr(tts, "_alarm", None)
    tts._line.clear()
    page = sockets("alerts")
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "user_cooldown": 0, "read_name": False})

    def heard(count):
        for _ in range(300):
            urls.extend(data["url"] for name, data in page.events() if name == "play_tts")
            if len(urls) >= count:
                break
            time.sleep(0.01)
        return [url.removeprefix("/tts/") for url in urls]
    urls = []
    yield types.SimpleNamespace(go=go, heard=heard)
    for event in go.values():
        event.set()
    pool.shutdown()


def test_messages_are_read_in_the_order_they_were_written(api, spoken_in_turn, monkeypatch):
    monkeypatch.setattr(tts, "PATIENCE", 60)
    for text in ("one", "two", "three"):
        api.sim(type="chat", username="luna", message=text)
    spoken_in_turn.go["three"].set()
    spoken_in_turn.go["two"].set()
    time.sleep(0.1)
    assert spoken_in_turn.heard(0) == []
    spoken_in_turn.go["one"].set()
    assert spoken_in_turn.heard(3) == ["one", "two", "three"]


def test_one_speech_that_hangs_does_not_silence_the_rest(api, spoken_in_turn, monkeypatch):
    monkeypatch.setattr(tts, "PATIENCE", 0.3)
    for text in ("one", "two", "three"):
        api.sim(type="chat", username="luna", message=text)
    spoken_in_turn.go["two"].set()
    assert spoken_in_turn.heard(1) == ["two"]
    spoken_in_turn.go["one"].set()
    assert spoken_in_turn.heard(2) == ["two", "one"]                                                  # late, but not lost


def test_a_translated_message_keeps_its_place(api, spoken_in_turn, monkeypatch):
    monkeypatch.setattr(tts, "PATIENCE", 60)
    slow = threading.Event()
    api.post("/api/tts/config", {"read_translation": True})
    for event in spoken_in_turn.go.values():
        event.set()
    monkeypatch.setattr(translate, "translate", lambda text, target, source="auto": ((slow.wait(10), text)[1] if text == "one" else text, "en"))
    api.sim(type="chat", username="luna", message="one")
    api.sim(type="chat", username="luna", message="two")
    time.sleep(0.1)
    assert spoken_in_turn.heard(0) == []
    slow.set()
    assert spoken_in_turn.heard(2) == ["one", "two"]


def test_the_same_text_can_be_made_twice_at_once(monkeypatch):
    gate, problems = threading.Barrier(5), []
    text = f"thank you {time.time()}"
    replace = os.replace

    def together(source, target):
        gate.wait(10)
        replace(source, target)
    monkeypatch.setattr(tts, "_tiktok_synthesize", lambda text, voice: b"audio")
    monkeypatch.setattr(tts.os, "replace", together)

    def make():
        try:
            tts.synthesize(text, "en_us_001")
        except Exception as error:  # noqa: BLE001
            problems.append(error)
    threads = [threading.Thread(target=make) for _ in range(5)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert not problems


def test_a_text_that_is_being_played_can_be_made_again(monkeypatch):
    """Windows refuses to replace a file that another page is reading."""
    def refuses(_source, target):
        with open(target, "wb") as handle:                                                           # the other one was a moment faster
            handle.write(b"audio")
        raise PermissionError(13, "in use")
    monkeypatch.setattr(tts, "_tiktok_synthesize", lambda text, voice: b"audio")
    monkeypatch.setattr(tts.os, "replace", refuses)
    url = tts.synthesize(f"thank you again {time.time()}", "en_us_001")
    folder = tts.paths.TTS_CACHE_DIR
    assert os.path.exists(os.path.join(folder, url.removeprefix("/tts/"))) and not [name for name in os.listdir(folder) if name.endswith(".part")]


def test_waveforms_stored_at_the_same_moment_are_all_kept(api, monkeypatch):
    reading = media._peaks

    def slowly():
        known = reading()
        time.sleep(0.01)
        return known
    monkeypatch.setattr(media, "_peaks", slowly)

    def store(number):
        with app.test_client() as page:
            page.post("/api/sounds/peaks", json={"filename": f"s{number}.mp3", "peaks": [0.5], "duration": 1})
    threads = [threading.Thread(target=store, args=(n,)) for n in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert {f"s{n}.mp3" for n in range(8)} <= set(reading())


# ── Discord ────────────────────────────────────────────────────────────────

@pytest.fixture()
def discord(api, monkeypatch):
    api.post("/api/integrations/discord", {"webhook_url": "https://discord.com/api/webhooks/1/abc", "live_alert": True})
    fake = types.SimpleNamespace(answers=[], posts=[], waited=[], hold=None)

    def post(url, json=None, timeout=None):
        if fake.hold:
            fake.hold.wait(10)
        fake.posts.append(json["content"])
        status, headers = fake.answers.pop(0) if fake.answers else (204, {})
        return types.SimpleNamespace(status_code=status, headers=headers)
    monkeypatch.setattr(integrations.requests, "post", post)
    monkeypatch.setattr(integrations, "time", types.SimpleNamespace(time=time.time, sleep=fake.waited.append))

    def done():
        for _ in range(500):
            with integrations._discord_lock:
                if integrations._discord_worker is None:
                    return
            time.sleep(0.01)
        raise AssertionError("the worker never finished")
    fake.done = done
    return fake


def test_a_gift_rain_reaches_discord_whole(api, run_now, discord):
    api.post("/api/actions", rule("gift", action_type="discord", action={"message": "Thanks {user}"}))
    discord.hold = threading.Event()
    discord.answers = [(429, {"Retry-After": "1.5"})]
    for number in range(30):
        api.sim(type="gift", gift="Rose", diamonds=1, username=f"v{number}", nickname=f"V{number}")
    discord.hold.set()
    discord.done()
    assert discord.waited == [1.5]
    assert "\n".join(discord.posts[1:]).split("\n") == [f"Thanks V{number}" for number in range(30)]     # nothing lost, nothing twice, in order
    assert len(discord.posts) <= 4


def test_the_live_alert_does_not_hold_up_the_connection_and_its_failure_is_told(api, sockets, discord):
    dashboard = sockets("dashboard")
    discord.hold, discord.answers = threading.Event(), [(404, {})]
    with app.app_context():
        before = time.monotonic()
        integrations.announce_live("nova")
        assert time.monotonic() - before < 1
    discord.hold.set()
    discord.done()
    assert discord.posts == ["nova is now live on TikTok! https://www.tiktok.com/@nova/live"]
    assert any(name == "toast" and data["level"] == "error" and "Discord" in data["message"] for name, data in dashboard.events())
    last = api.get("/api/integrations/discord")["last"]
    assert last["ok"] is False and "does not know this webhook" in last["message"]
    assert api.post("/api/integrations/discord", {"webhook_url": "https://discord.com/api/webhooks/2/new"})["last"]["ok"] is None


def test_a_dead_webhook_in_a_gift_rain_is_told_once(api, sockets, run_now, discord, monkeypatch):
    dashboard, clock = sockets("dashboard"), types.SimpleNamespace(now=1000.0)
    monkeypatch.setattr(integrations.time, "time", lambda: clock.now)
    monkeypatch.setitem(integrations._discord_told, "at", 0.0)

    def gift():
        discord.answers = [(404, {})]
        with app.app_context():
            integrations.discord_later("Thanks")
        discord.done()
    for _ in range(4):
        gift()
    clock.now += 61
    gift()
    assert len(discord.posts) == 5 and len([name for name, _data in dashboard.events() if name == "toast"]) == 2


def test_a_rule_without_a_webhook_still_fails_at_once(api, run_now):
    number = api.post("/api/actions", rule("follow", action_type="discord", action={"message": "x"}))["rule"]["id"]
    assert "No Discord webhook" in api.post(f"/api/actions/{number}/test")["error"]


# ── Translation ────────────────────────────────────────────────────────────

def test_a_short_lol_does_not_change_the_language_of_a_viewer(api, monkeypatch):
    says = {"lol": "nl", "Ich finde deinen Stream super": "de", "haha": "fi", "J'adore ton stream, vraiment": "fr", "これはすごい": "ja"}
    monkeypatch.setattr(translate, "translate", lambda text, target, source="auto": ("something", says[text]))
    api.post("/api/translate/config", {"chat": True, "my_language": "en"})

    def write(text):
        api.sim(type="chat", username="mia", message=text)
        with app.app_context():
            translate.process_pending()
        row = api.get("/api/chat")["messages"][0]
        return api.get(f"/api/translate/language?username=mia&id={row['id']}")["language"]
    assert write("lol") == "nl"                                                                       # better than nothing
    assert write("Ich finde deinen Stream super") == "de"
    assert write("haha") == "de"
    translate._languages.clear()                                                                      # after a restart the chat log knows it
    assert api.get("/api/translate/language?username=mia")["language"] == "de"
    assert write("J'adore ton stream, vraiment") == "fr" and write("これはすごい") == "ja"
    first = next(row for row in api.get("/api/chat")["messages"] if row["message"].startswith("Ich"))
    assert api.get(f"/api/translate/language?username=mia&id={first['id']}")["language"] == "de"      # an answer to that sentence
    assert "languageFor(row, " in read("static", "js", "dashboard", "translator.js")


# ── Keys on the screen, and the event feed ─────────────────────────────────

def test_addresses_with_a_secret_key_are_hidden_until_asked_for():
    page = read("templates", "dashboard", "integrations.html")
    for field in ("remote-url", "events-page"):
        assert re.search(rf'<input id="{field}" type="password" readonly', page), field
        assert f'data-action="stream.reveal" data-target="#{field}"' in page and f'data-action="app.copy" data-source="#{field}"' in page


def test_a_page_of_ones_own_can_read_the_event_feed_with_the_key(api, client):
    key = api.get("/api/remote")["key"]
    allowed = client.get(f"/events?key={key}")
    assert allowed.status_code == 200 and allowed.headers["Access-Control-Allow-Origin"] == "*"
    allowed.close()
    for address in ("/events?key=wrong", "/events?key="):
        assert client.get(address).status_code == 403
    plain = client.get("/events")
    assert plain.status_code == 200 and "Access-Control-Allow-Origin" not in plain.headers           # programs need no key, a foreign website gets nothing
    plain.close()
    assert "/events?key=" in read("docs", "event-api.md")
