"""Keystrokes, game detection, OBS, Discord, file handling and upgrades."""
import io
import os
import sqlite3
import subprocess
import sys
import time

import pytest

from pretend_obs import PretendObs
from tiknova import gamedetect, integrations, keys, obs, obs_socket, paths
from tiknova.core import app


# ── Keystrokes ───────────────────────────────────────────────────────────────

def test_keystroke_text_is_parsed_into_steps():
    assert keys.parse("ctrl+shift+a, f9") == [[("mod", "ctrl"), ("mod", "shift"), ("char", "a")], [("special", "f9")]]
    assert keys.parse("Space") == [[("special", "space")]]
    assert keys.parse("+") == [[("char", "+")]]


@pytest.mark.parametrize("text", ["", "ctrl+", "ctrl+shift", "banana", "a,,", ",".join(["a"] * 21)])
def test_bad_keystrokes_are_refused(text):
    if text == "a,,":
        assert keys.parse(text) == [[("char", "a")]]   # empty steps are simply skipped
        return
    with pytest.raises(keys.KeyError_):
        keys.parse(text)


# ── Game detection ───────────────────────────────────────────────────────────

def test_steam_game_is_found_from_the_program_folder(tmp_path):
    steamapps = tmp_path / "SteamLibrary" / "steamapps"
    (steamapps / "common" / "ELDEN RING" / "Game").mkdir(parents=True)
    (steamapps / "appmanifest_1245620.acf").write_text('"AppState"\n{\n\t"appid"\t\t"1245620"\n\t"name"\t\t"ELDEN RING"\n\t"installdir"\t\t"ELDEN RING"\n}\n')
    exe = str(steamapps / "common" / "ELDEN RING" / "Game" / "eldenring.exe")
    game = gamedetect.steam_game_for(exe)
    assert game["name"] == "ELDEN RING" and game["source"] == "steam" and "/1245620/library_600x900.jpg" in game["image_url"]
    assert gamedetect.steam_game_for(exe.replace("/", "\\")) == game                     # Windows paths
    assert gamedetect.steam_game_for(str(steamapps / "common" / "Steamworks Common Redistributables" / "x.exe")) is None
    assert gamedetect.steam_game_for("/usr/bin/python3") is None


def test_epic_game_is_found_from_its_manifest(tmp_path):
    (tmp_path / "abc.item").write_text('{"DisplayName": "Fortnite", "InstallLocation": "C:\\\\Games\\\\Fortnite"}')
    games = gamedetect.epic_games(str(tmp_path))
    assert gamedetect.epic_game_for("C:\\Games\\Fortnite\\FortniteGame\\Binaries\\Win64\\Fortnite.exe", games)["name"] == "Fortnite"
    assert gamedetect.epic_game_for("C:\\Games\\Other\\game.exe", games) is None


def test_a_name_typed_by_hand_wins(api, sockets):
    overlay = sockets("game")
    data = api.post("/api/integrations/game", {"manual_name": "Tetris", "prefix": "Playing", "style": "text_only", "autohide": False})
    assert data["current"]["name"] == "Tetris" and data["current"]["source"] == "manual"
    assert data["config"] == {"style": "text_only", "prefix": "Playing", "autohide": False, "enabled": True, "manual_name": "Tetris", "manual_image": ""}
    assert ("game_changed", data["current"]) in overlay.events()


# ── OBS ──────────────────────────────────────────────────────────────────────

@pytest.fixture()
def pretend_obs(api):
    server = PretendObs()
    yield server
    obs.disconnect()
    server.stop()


def connect(api, server, password=""):
    return api.post("/api/integrations/obs", {"host": "127.0.0.1", "port": server.port, "password": password})


def test_obs_actions(api, pretend_obs, run_now):
    assert connect(api, pretend_obs)["status"] == {"connected": True, "version": "30.2.0"}
    assert api.get("/api/obs/scenes")["scenes"] == ["Gameplay", "Just Chatting"]
    assert api.get("/api/obs/sources")["sources"] == ["Camera", "Mic"]
    api.post("/api/actions", {"name": "s", "trigger_type": "follow", "trigger": {}, "action_type": "obs_scene", "action": {"scene": "Just Chatting"}})
    api.post("/api/actions", {"name": "c", "trigger_type": "share", "trigger": {}, "action_type": "obs_source", "action": {"source": "Camera", "mode": "toggle"}})
    api.sim(type="follow", username="anna")
    assert pretend_obs.program == "Just Chatting"
    api.sim(type="share", username="anna")
    assert pretend_obs.calls == [("Just Chatting", 7, True)]            # found in a scene that is not live, and switched on


def test_obs_that_is_not_running_gives_a_clear_message(api, pretend_obs):
    pretend_obs.stop()
    saved = connect(api, pretend_obs)
    assert saved["saved"] is True and "Start OBS" in saved["error"]
    result = api.get("/api/obs/scenes")
    assert result["success"] is False and "Start OBS" in result["error"]


def test_obs_password(api, pretend_obs):
    pretend_obs.password = "only 4 us: äöü"
    assert connect(api, pretend_obs, "only 4 us: äöü")["status"]["connected"] is True
    for wrong in ("something else", ""):
        assert connect(api, pretend_obs, wrong)["error"] == "OBS refused the password."


def test_obs_that_was_restarted_is_found_again(api, pretend_obs):
    connect(api, pretend_obs)
    pretend_obs.drop()
    assert api.get("/api/obs/scenes")["scenes"] == ["Gameplay", "Just Chatting"]
    assert pretend_obs.visits == 2


def test_obs_that_says_no_is_not_asked_again(api, pretend_obs):
    connect(api, pretend_obs)
    with app.app_context():
        with pytest.raises(obs.ObsError, match="No source was found"):
            obs.set_scene("Nowhere")
        with pytest.raises(obs.ObsError, match='Source "Lamp" was not found in any scene.'):
            obs.source_visibility("Lamp", "show")
    assert pretend_obs.visits == 1 and pretend_obs.asked.count("SetCurrentProgramScene") == 1


def test_a_source_is_shown_for_a_while_and_hidden_again(api, pretend_obs):
    connect(api, pretend_obs)
    with app.app_context():
        assert obs.source_visibility("Camera", "show_for", 0.5) is True
    until = time.monotonic() + 5
    while len(pretend_obs.calls) < 2 and time.monotonic() < until:
        time.sleep(0.02)
    assert pretend_obs.calls == [("Just Chatting", 7, True), ("Just Chatting", 7, False)]


@pytest.mark.parametrize("habit", ["in one go", "in pieces", "with pings", "with news"])
def test_obs_may_send_its_messages_in_any_way(pretend_obs, habit):
    pretend_obs.habit, pretend_obs.password = habit, "secret"
    client = obs_socket.ObsSocket("127.0.0.1", pretend_obs.port, "secret", timeout=2)
    assert client.request("GetVersion")["obsVersion"] == "30.2.0"
    assert [s["sceneName"] for s in client.request("GetSceneList")["scenes"]] == ["Just Chatting", "Gameplay"]
    client.close()


def test_an_obs_that_never_answers_is_not_waited_for_long(pretend_obs):
    pretend_obs.habit = "silent"
    start = time.monotonic()
    with pytest.raises(TimeoutError):
        obs_socket.ObsSocket("127.0.0.1", pretend_obs.port, timeout=0.3)
    assert time.monotonic() - start < 2


# ── Discord ──────────────────────────────────────────────────────────────────

def test_discord_only_accepts_real_webhook_links_and_sends(api, monkeypatch):
    assert api.post("/api/integrations/discord", {"webhook_url": "https://evil.example/api/webhooks/1/x"})["success"] is False
    assert api.post("/api/integrations/discord", {"webhook_url": "https://discord.com/api/webhooks/123/abc-DEF_1"})["success"] is True
    sent = []
    monkeypatch.setattr(integrations.requests, "post", lambda url, json=None, timeout=None: sent.append((url, json)) or type("R", (), {"status_code": 204})())
    assert api.post("/api/integrations/discord/test")["success"] is True
    assert sent[0][0].endswith("/123/abc-DEF_1") and sent[0][1]["allowed_mentions"] == {"parse": []}   # no @everyone through a rule


# ── Files ────────────────────────────────────────────────────────────────────

def test_uploads_keep_to_their_folder_and_type(client, api):
    def upload(url, name, data=b"ID3"):
        return client.post(url, data={"file": (io.BytesIO(data), name)}, content_type="multipart/form-data").get_json()
    assert upload("/api/sounds/upload", "../../evil.mp3")["filename"] == "evil.mp3"
    assert upload("/api/sounds/upload", "evil.mp3")["filename"] == "evil-2.mp3"          # never overwrites
    assert upload("/api/sounds/upload", "script.exe")["success"] is False
    assert sorted(s["filename"] for s in api.get("/api/sounds")["sounds"]) == ["evil-2.mp3", "evil.mp3"]
    assert api.post("/api/sounds/rename", {"old_name": "evil.mp3", "new_name": "ding"})["new_name"] == "ding.mp3"   # keeps the type
    assert api.post("/api/sounds/delete", {"filename": "../tiknova.db"})["success"] is False
    assert os.path.exists(paths.DB_FILE)
    assert upload("/api/media/upload", "cat.gif", b"GIF89a")["success"] is True
    assert client.get("/user/media/cat.gif").status_code == 200
    assert paths.safe_join(paths.SOUNDS_DIR, "../x.mp3").endswith(os.path.join("sounds", "x.mp3"))


# ── Upgrades ─────────────────────────────────────────────────────────────────

def test_a_version_1_installation_is_taken_over(tmp_path):
    """Old folder name, old database place, old tables: everything must come along."""
    base = tmp_path / "appdata"
    old = base / "LiveNova"
    (old / "sounds").mkdir(parents=True)
    (old / "sounds" / "keep.mp3").write_bytes(b"ID3")
    workdir = tmp_path / "started-from"
    (workdir / "instance").mkdir(parents=True)
    db = sqlite3.connect(workdir / "instance" / "tiktok_sr.db")
    db.executescript("""
        CREATE TABLE settings (id INTEGER PRIMARY KEY, tiktok_username VARCHAR(255), spotify_client_id VARCHAR(255), theme VARCHAR(50));
        INSERT INTO settings (id, tiktok_username, theme) VALUES (1, 'oldstreamer', 'gold');
        CREATE TABLE chat_command (id INTEGER PRIMARY KEY, command VARCHAR(50), response_template TEXT, cooldown_seconds INTEGER, enabled BOOLEAN, created_at DATETIME, coin_reward INTEGER);
        INSERT INTO chat_command (command, response_template, cooldown_seconds, enabled) VALUES ('discord', 'join us', 0, 1);
    """)
    db.commit(); db.close()
    script = ("from tiknova import server, paths\nfrom tiknova.core import app, get_settings, ChatCommand\nserver.init()\n"
              "with app.app_context():\n    print(get_settings().tiktok_username, get_settings().theme, [c.command for c in ChatCommand.query.all()], "
              "paths.DATA_DIR.endswith('TikNova'), sorted(__import__('os').listdir(paths.SOUNDS_DIR)))\n")
    env = {k: v for k, v in os.environ.items() if k != "TIKNOVA_DATA_DIR"}
    env.update(LOCALAPPDATA=str(base), XDG_DATA_HOME=str(base), HOME=str(tmp_path / "home"),
               PYTHONPATH=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    if sys.platform == "darwin":   # macOS has no variable for the app data folder, so place the old data where it looks
        target = tmp_path / "home" / "Library" / "Application Support"
        target.mkdir(parents=True)
        os.rename(old, target / "LiveNova")
    out = subprocess.run([sys.executable, "-c", script], cwd=workdir, env=env, capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr[-800:]
    assert out.stdout.strip().splitlines()[-1] == "oldstreamer gold ['discord'] True ['keep.mp3']"
