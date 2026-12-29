"""TikTok viewers who play along with VacuumAdventure as a game of its own (tiknova/audience.py): the running program with the real library, against
a TikTok that exists only here (made_up_live.py). What the viewers do in the game is checked in Node (menu_check.mjs)."""
import ast
import contextlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import time

import pytest
import socketio
from test_alone import ROOT, Program, free_port

from tiknova import program


class Live(Program):
    """The running game with a LIVE beside it, and a page that listens."""

    def __init__(self, folder):
        self.folder, self.port, self.heard = folder, free_port(), []
        environment = {**os.environ, "TIKNOVA_LANGUAGE": "en", "HOME": str(folder / "home"), "TIKNOVA_DATA_DIR": str(folder / "tiknova"), "VACUUMADVENTURE_UPDATE_FEED": "http://127.0.0.1:9/nothing"}
        self.log = open(folder / "said.txt", "a+", encoding="utf-8")  # noqa: SIM115 - open as long as the program runs
        self.process = subprocess.Popen([sys.executable, str(ROOT / "tests" / "made_up_live.py"), "-", "--no-window", "--port", str(self.port), "--data-dir", str(folder / "game")],
                                        env=environment, cwd=folder, stdin=subprocess.PIPE, stdout=self.log, stderr=subprocess.STDOUT, text=True, encoding="utf-8")
        self.until(lambda: self.process.poll() is not None or self.answers(), 40)
        assert self.process.poll() is None, (folder / "said.txt").read_text(encoding="utf-8")[-3000:]
        self.page = socketio.Client()
        for name in ("audience_status", "stream_event", "stream_forget", "gift_catalog"):
            self.page.on(name, lambda data, name=name: self.heard.append((name, data)))
        self.page.connect(f"http://127.0.0.1:{self.port}")

    def answers(self):
        try:
            return self.ask("/api/i18n")[0] == 200
        except OSError:
            return False

    @staticmethod
    def until(ready, seconds=15.0):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            found = ready()
            if found:
                return found
            time.sleep(0.03)
        return ready()

    def happens(self, *what):
        self.process.stdin.write(json.dumps(what) + "\n")
        self.process.stdin.flush()

    def set(self, **what):
        return json.loads(self.ask("/api/audience/tiktok", what)[1])

    def now(self):
        return json.loads(self.get("/api/audience/tiktok"))["tiktok"]

    def event(self, kind, **like):
        """The first event of this kind that looks like this."""
        return self.until(lambda: next((data for name, data in list(self.heard) if name == "stream_event" and data["type"] == kind and like.items() <= data.items()), None), 8)

    def stop(self):
        self.page.disconnect()
        if self.process.poll() is None:
            self.process.terminate()
        self.process.wait(20)
        self.process.stdin.close()
        self.log.close()


@pytest.fixture(scope="module")
def live(tmp_path_factory):
    one = Live(tmp_path_factory.mktemp("audience"))
    yield one
    one.stop()


@pytest.fixture()
def connected(live):
    """Live, and the game hears it."""
    live.happens("live", True)
    assert live.set(name="nova", on=True)["success"]
    assert live.until(lambda: live.now()["there"]), (live.now(), (live.folder / "said.txt").read_text(encoding="utf-8")[-2000:])
    live.heard.clear()
    return live


def test_nobody_is_asked_before_the_player_wants_it(live):
    assert live.now() == {"on": False, "name": "", "state": "idle", "error": "", "there": False, "guest_gifts": True}
    assert live.set(on=True) == {"success": False, "error": "Enter your TikTok username first."}
    assert live.set(name="my name", on=True)["error"] == "A TikTok username has no spaces." and not live.now()["on"]
    assert live.post("seat", page="first")["tiktok"]["on"] is False
    live.post("leave", page="first")


def test_the_name_may_be_a_link_and_the_game_waits_until_the_player_is_live(live):
    live.happens("live", False)
    answer = live.set(name="https://www.tiktok.com/@nova/live", on=True)
    assert answer["success"] and answer["tiktok"]["name"] == "nova" and answer["tiktok"]["on"]
    assert live.until(lambda: live.now()["state"] == "offline") and not live.now()["there"]
    live.happens("live", True)
    live.set(again=True)
    assert live.until(lambda: live.now()["there"]) and live.now()["state"] == "connected"
    assert live.until(lambda: any(name == "audience_status" and data["there"] for name, data in live.heard)), "the page hears it by itself"


def test_what_viewers_do_reaches_the_page(connected):
    connected.happens("chat", "mia", "Hello")
    chat = connected.event("chat")
    assert chat["username"] == "mia" and chat["nickname"] == "Mia" and chat["message"] == "Hello"
    connected.happens("like", "max", 15)
    assert connected.event("like", username="max")["count"] == 15
    connected.happens("share", "max")
    assert connected.event("share", username="max")
    for _again in range(2):
        connected.happens("follow", "zoe")
    connected.happens("join", "ben")
    connected.happens("chat", "mia", "the end")
    assert connected.event("chat", message="the end")
    told = [data["type"] for name, data in connected.heard if name == "stream_event"]
    assert told.count("follow") == 1, "somebody can press that button as often as they like"
    assert "join" not in told, "the rules have no use for it"


def test_a_gift_is_kept_until_the_page_has_it(connected):
    seat = connected.post("seat", page="one")
    known = seat["known"]
    connected.happens("gift", "max", "Rose", 5, 1)
    rose = connected.event("gift", gift="Rose")
    assert rose["count"] == 5 and rose["diamonds_total"] == 5 and rose["number"] == known + 1
    connected.happens("gift", "zoe", "Galaxy", 1, 1000)
    assert connected.event("gift", gift="Galaxy")["number"] == known + 2
    assert [gift["gift"] for gift in connected.post("here", page="one", known=known)["gifts"]] == ["Rose", "Galaxy"], "this page has not said that it knows them"
    assert [gift["gift"] for gift in connected.post("here", page="one", known=known + 1)["gifts"]] == ["Galaxy"]
    connected.post("leave", page="one", known=known + 1)
    again = connected.post("seat", page="two")
    assert [gift["gift"] for gift in again["gifts"]] == ["Galaxy"] and again["known"] == known + 1, "the page that comes next gets what the last one did not know"
    connected.post("here", page="two", known=known + 2)
    connected.post("leave", page="two", known=known + 2)
    assert {"Rose", "Galaxy"} <= {gift["name"] for gift in json.loads(connected.get("/api/gifts"))["gifts"]}, "what has been given can be chosen"


def test_tiktoks_list_of_gifts_reaches_the_page(tmp_path):
    """Without a name and without a LIVE: whoever chooses gifts sees all of them, with the picture and what they cost."""
    one = Live(tmp_path)
    try:
        assert not [name for name, _ in one.heard if name == "gift_catalog"]
        one.happens("list", [["Rose", 1], *([f"Gift {n}", n + 1] for n in range(400))])
        time.sleep(0.3)
        assert one.ask("/api/gifts/refresh", {})[0] == 200
        assert one.until(lambda: [data for name, data in one.heard if name == "gift_catalog"]), "nobody told the page that the list is there"
        known = {gift["name"]: gift for gift in json.loads(one.get("/api/gifts"))["gifts"]}
        assert len(known) == 401 and known["Gift 399"]["coins"] == 400 and known["Rose"]["image_url"] == "https://example.test/Rose.png"
    finally:
        one.stop()


def test_gifts_for_guests_count_if_the_player_wants_it(connected):
    connected.happens("gift", "max", "Heart", 1, 5, "guest")
    assert connected.event("gift", gift="Heart")
    assert connected.set(guest_gifts=False)["tiktok"]["guest_gifts"] is False
    connected.happens("gift", "max", "Swan", 1, 5, "guest")
    connected.happens("gift", "max", "Lion", 1, 5)
    assert connected.event("gift", gift="Lion")
    assert not [data for name, data in connected.heard if data.get("gift") == "Swan"]
    connected.set(guest_gifts=True)


def test_the_connection_breaks_and_comes_back(connected):
    connected.happens("drops")
    assert connected.until(lambda: any(name == "audience_status" and not data["there"] for name, data in connected.heard))
    assert connected.until(lambda: connected.now()["there"], 20)
    sayings = {data["error"] for name, data in connected.heard if name == "audience_status"}
    assert not [text for text in sayings if "TikNova" in text], sayings
    connected.heard.clear()
    connected.happens("chat", "mia", "Back again")
    assert connected.event("chat", message="Back again")


def test_nobody_is_asked_for_a_key(connected):
    answer = connected.set(sign_api_key="euler_secret")
    assert "key" not in answer["tiktok"] and "euler_secret" not in json.dumps(answer) + connected.get("/play/home") + json.dumps(connected.now())
    assert not re.search("sign_api_key|EulerStream API|SECRET", (ROOT / "static/js/alone/crowd.js").read_text(encoding="utf-8"))


def test_switched_off_it_hears_nothing(connected):
    assert connected.set(on=False)["tiktok"]["on"] is False
    assert connected.until(lambda: not connected.now()["there"])
    connected.happens("chat", "mia", "Is anybody there?")
    time.sleep(0.4)
    assert not [data for name, data in connected.heard if name == "stream_event"] and connected.now()["name"] == "nova", "the name stays, for the next time"


def test_viewers_can_be_forgotten(connected):
    connected.happens("gift", "max", "Rose", 1, 1)
    assert connected.event("gift", gift="Rose")
    pictures = connected.folder / "game" / "avatars"
    (pictures / "0123.jpg").write_bytes(b"x")
    assert json.loads(connected.ask("/api/audience/forget", {})[1])["success"]
    assert connected.post("seat", page="new")["gifts"] == [] and not list(pictures.glob("*.jpg"))
    connected.post("leave", page="new")


def test_the_next_start_knows_the_name(tmp_path):
    one = Live(tmp_path)
    one.happens("live", True)
    one.set(name="nova", on=True)
    assert one.until(lambda: one.now()["there"])
    one.stop()
    two = Live(tmp_path)
    assert two.now()["on"] and two.now()["name"] == "nova"
    two.happens("live", True)
    two.set(again=True)
    assert two.until(lambda: two.now()["there"])
    two.stop()


def test_a_key_of_an_older_version_is_not_in_the_file_any_more(tmp_path):
    """Up to 1.0.3 a player could enter one. SQLite leaves the old text of a row in its file until something else takes the place."""
    one = Live(tmp_path)
    one.stop()
    file = tmp_path / "game" / "vacuumadventure.db"
    with contextlib.closing(sqlite3.connect(file)) as stored:
        stored.execute("PRAGMA secure_delete = OFF")
        for guests in (True, False):                       # the switch beside the field stores it once more
            stored.execute("INSERT OR REPLACE INTO key_value (key, value) VALUES ('tiktok', ?)", (json.dumps({"sign_api_key": "typed-long-ago " * 4, "guest_gifts": guests}),))
            stored.commit()
        stored.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    # not in "-shm": page numbers alone, and on Windows nobody else may read it while the game runs
    kept = lambda: [path.name for path in file.parent.glob(file.name + "*") if not path.name.endswith("-shm") and b"typed-long-ago" in path.read_bytes()]      # noqa: E731
    assert kept()
    two = Live(tmp_path)
    assert two.until(lambda: kept() == [])                 # it tidies up right after it has begun to answer
    assert two.now()["guest_gifts"] is False, "everything else stays"
    two.stop()
    assert kept() == []


def test_no_sentence_speaks_of_tiknova():
    """The listener is TikNova's. Each of its sentences that names TikNova or one of its pages has another one here."""
    tree = ast.parse((ROOT / "tiknova/tiktok.py").read_text(encoding="utf-8"))
    tree.body = [part for part in tree.body if not (isinstance(part, ast.ClassDef) and part.name == "_TikNova")]
    notes = {id(node.body[0].value) for node in ast.walk(tree) if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body and isinstance(node.body[0], ast.Expr)}
    notes |= {id(part) for node in ast.walk(tree) if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and getattr(node.func.value, "id", "") == "logger" for part in ast.walk(node)}
    said = {node.value for node in ast.walk(tree) if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in notes}
    speaks = {text for text in said if re.search(r"TikNova|Settings|App Logs", text)}
    source = ast.parse((ROOT / "tiknova/audience.py").read_text(encoding="utf-8"))
    table = next(node.value for node in source.body if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "WORDS")
    names = {node.targets[0].id: node.value.value for node in tree.body if isinstance(node, ast.Assign) and isinstance(node.value, ast.Constant) and isinstance(node.targets[0], ast.Name)}
    known = {key.value if isinstance(key, ast.Constant) else names[key.attr] for key in table.keys}
    assert speaks and speaks <= known, speaks - known
    assert not [value.value for value in table.values if re.search(r"TikNova|Settings|App Logs", value.value)]
    assert not [value.value for key, value in zip(table.keys, table.values) if ("{0}" in value.value) != (isinstance(key, ast.Constant) and "{0}" in key.value)], "the minutes have a gap in both"
    assert program.VACUUMADVENTURE.name == "VacuumAdventure"
