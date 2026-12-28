"""The levels of VacuumAdventure that are sold: what a code opens, what a membership opens for a while, and what is never handed out."""
import hashlib
import importlib.util
import io
import json
import re
import shutil
import subprocess
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
import requests
from datetime import date, timedelta

from tiknova import ed25519, home, levels, levels_cards
from tiknova import levels_info as info
from tiknova.core import app

ROOT = Path(__file__).resolve().parent.parent
CODE, SECOND = "ABCD-EFGH-JKLM-NPQR", "2222-3333-4444-5555"
NOW = 1_800_000_000
NEW = {"teapot": ["Teapot", "Inside the big pot", "Tea leaves everywhere, and the robot takes them up."], "harbour": ["Harbour", "Where the ships are", "Salt and rope lie on the quay."]}      # levels in the new form: name, line and description are on the website
GERMAN = {"teapot": ["Teekanne", "In der großen Kanne", "Überall Teeblätter, und der Roboter räumt sie weg."], "harbour": ["Hafen", "Wo die Schiffe sind", "Salz und Taue liegen am Kai."]}


class Answer:
    def __init__(self, status, content, kind="application/json"):
        self.status_code, self.content, self.headers = status, content, {"Content-Type": kind}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def iter_content(self, size):
        return (self.content[i:i + size] for i in range(0, len(self.content), size))


class Shop:
    """The project's server as the app sees it (psrpt_looks.php), with keys of its own, and the game's website with the words of the new levels."""

    def __init__(self):
        self.proof, self.supporter, self.maker = (hashlib.sha256(name).digest() for name in (b"proof", b"supporter", b"maker"))
        self.codes, self.asked, self.reachable, self.member_until, self.packs = {}, [], True, 0, {}
        self.needs, self.sold, self.cards, self.since, self.shots = {}, None, {}, {}, {}
        self.site, self.marks, self.free = {}, {}, 10 ** 12          # the words files as they came last, by language; what the list says about them; the free bytes of this computer
        for level in home.DECKS:
            self.pack(level, {f"js/home_{level}.js": f"HOME.PLACES.{level} = 1;".encode(), "look/marble/map.webp": b"stone"})

    def pack(self, level, files):
        held = io.BytesIO()
        with zipfile.ZipFile(held, "w") as file:
            for name, content in files.items():
                file.writestr(name, content)
        self.packs[level] = held.getvalue()

    def sign(self, seed, prefix, said):
        text = json.dumps(said, separators=(",", ":")).encode()
        return prefix + ed25519.b64(text) + "." + ed25519.b64(ed25519.sign(seed, text))

    def key(self, until):
        return self.sign(self.supporter, "psrpt-s1.", {"v": 1, "id": "0123456789abcdef", "exp": until})

    def name(self, level):
        return self.cards[level]["texts"][0] if level in self.cards else NEW[level][0] if level in NEW else level.capitalize()

    def words(self, language, number, levels, listed=True, **other):
        """The website gets a words file, and the list its mark, unless somebody forgot one of the two."""
        text = json.dumps({"v": 1, "n": number, "words": language, "levels": levels, **other}, ensure_ascii=False)
        file = {"list": text, "sig": ed25519.b64(ed25519.sign(self.maker, text.encode()))}
        self.site[language] = json.dumps(file).encode()
        if listed:
            self.marks[language] = file["sig"][:16]
        return self.site[language]

    def listed(self):
        text = json.dumps({"v": 1, "engine": info.ENGINE, **({"words": self.marks} if self.marks else {}), "levels": [{"id": level, "name": self.name(level), "sha256": hashlib.sha256(data).hexdigest(), "size": len(data), "needs": self.needs.get(level, 1), **({"card": self.cards[level]} if level in self.cards else {}), **({"since": self.since[level]} if level in self.since else {}), **({"shots": self.shots[level]} if level in self.shots else {})} for level, data in self.packs.items()], **({"shop": self.sold} if self.sold else {})})
        return {"list": text, "sig": ed25519.b64(ed25519.sign(self.maker, text.encode()))}

    def mine(self, owner):
        return [code for code in self.codes.values() if owner in code["owners"]]

    def proofs(self, data):
        return [self.sign(self.proof, "psrpt-o1.", {"v": 1, "inst": data["inst"], "item": "level:" + level, "iat": NOW, "exp": NOW + 365 * 86400}) for level in {level for code in self.mine(data["owner"]) for level in code["levels"]}]

    def told(self, code, data):
        member = {"member": "active", "key": self.key(self.member_until), "until": self.member_until} if code.get("member") and self.member_until > NOW else {"member": "ended"} if code.get("member") else {}
        return {"levels": code["levels"], "level_credits": code["credits"], "looks": [], **member, **({"proofs": self.proofs(data)} if "inst" in data else {})}

    def get(self, url, params=None, **_):
        if url.startswith(info.MEDIA):
            name = url[len(info.MEDIA):]
            self.asked.append(name)
            self.there()
            language = re.fullmatch(r"words/([\w-]+)\.json", name)[1]
            return Answer(200, self.site[language]) if language in self.site else Answer(404, b"<html>", "text/html")
        self.asked.append("list")
        self.there()
        return Answer(200, json.dumps({"ok": True, "levels": self.listed()}).encode())

    def there(self):
        if not self.reachable:
            raise requests.ConnectionError("no line")

    def post(self, _url, data=None, **_):
        self.asked.append(data["action"])
        self.there()
        status, said = self.answer(data)
        return Answer(status, said, "application/octet-stream") if isinstance(said, bytes) else Answer(status, json.dumps({"ok": status == 200, **said}).encode())

    def answer(self, data):
        action, code = data["action"], self.codes.get(data.get("code"))
        if action in ("peek", "redeem") and code is None:
            return 404, {"error": "this code is not known"}
        if action == "redeem":
            if data["owner"] not in code["owners"]:
                if len(code["owners"]) >= 6:
                    return 403, {"code": "full", "error": "full"}
                code["owners"].append(data["owner"])
        if action == "choose_level":
            code = next((code for code in self.mine(data["owner"]) if code["credits"]), None)
            if code is None:
                return 403, {"code": "none", "error": "none"}
            code["credits"] -= 1
            code["levels"].append(data["level"])
        if action in ("peek", "redeem"):
            return 200, self.told(code, data)
        if action in ("levels", "choose_level"):
            mine = self.mine(data["owner"])
            return 200, {"levels": sorted({level for code in mine for level in code["levels"]}), "level_credits": sum(code["credits"] for code in mine), "member": any(code.get("member") for code in mine), "proofs": self.proofs(data)}
        if action == "renew":
            return (200, {"key": self.key(self.member_until), "member": "active"}) if self.member_until > NOW else (200, {"member": "ended"})
        if action == "level":
            covered = levels.paid_until(data.get("key")) > NOW or any("all" in code["levels"] or data["id"] in code["levels"] for code in self.mine(data.get("owner")))
            return (200, self.packs[data["id"]]) if covered else (403, {"error": "nothing covers this level"})
        return 200, {}


@pytest.fixture
def shop(monkeypatch, tmp_path):
    shop = Shop()
    monkeypatch.setattr(levels, "WORKSHOP", tmp_path / "none")
    monkeypatch.setattr(levels, "PACKS", tmp_path / "levels" / "home")
    monkeypatch.setattr(levels, "LIST", tmp_path / "levels" / "list.json")
    monkeypatch.setattr(levels, "clock", lambda: NOW)
    monkeypatch.setitem(levels._seen, "looked", False)                                  # the app was just started
    for name, start in (("tried", frozenset()), ("failed", {}), ("asked", {}), ("listed", {}), ("wished", []), ("done", set())):
        monkeypatch.setitem(levels._seen, name, start)
    real = shutil.disk_usage
    monkeypatch.setattr(levels.shutil, "disk_usage", lambda path: real(path)._replace(free=shop.free))       # not that of the computer the test runs on
    monkeypatch.setattr(levels, "fetch_soon", lambda: levels.fetch_missing())           # in the same thread: a test can look at once
    monkeypatch.setattr(levels.requests, "post", shop.post)
    monkeypatch.setattr(levels.requests, "get", shop.get)
    for name, seed in (("PROOF_KEY", shop.proof), ("SUPPORTER_KEY", shop.supporter), ("PACK_KEY", shop.maker)):
        monkeypatch.setattr(info, name, ed25519.b64(ed25519.public(seed)))
    shop.codes = {CODE: {"levels": [], "credits": 0, "owners": []}, SECOND: {"levels": [], "credits": 0, "owners": []}}
    return shop


def states(api):
    return {level["id"]: level["state"] for level in api.get("/api/home/levels")["levels"]}


def open_ones(api):
    with app.app_context():
        return levels.playable()


def refused(client, action, **data):
    answer = client.post("/api/home/levels/" + action, json=data)
    assert answer.status_code == 400
    return answer.get_json()["error"]


def test_two_levels_are_free_and_nobody_is_asked(api, shop):
    seen = states(api)
    assert tuple(seen) == home.DECKS and {level for level, state in seen.items() if state == "free"} == {"living", "garden"} and set(seen.values()) == {"free", "locked"}
    api.post("/api/home/config", {"enabled": True, "deck": "japan"})                 # a level that is not open cannot be chosen
    for _ in range(3):
        assert api.post("/api/home/new")["state"]["deck"] in info.FREE
    assert api.get("/api/home")["config"]["deck"] == "tour" and shop.asked == []


def test_a_code_with_a_level_to_choose_opens_the_one_the_buyer_picks(api, client, shop):
    shop.codes[CODE]["credits"] = 1
    assert api.post("/api/home/levels/redeem", {"code": "abcd efghjklm-npqr"})["credits"] == 1
    assert open_ones(api) == info.FREE
    told = api.post("/api/home/levels/choose", {"level": "japan"})
    assert told["credits"] == 0 and states(api)["japan"] == "yours" and open_ones(api) == ("living", "garden", "japan")
    assert "no levels left" in refused(client, "choose", level="moon")
    assert "already" in refused(client, "choose", level="japan")
    api.post("/api/home/config", {"enabled": True, "deck": "japan"})
    assert api.post("/api/home/new")["state"]["deck"] == "japan"


def test_what_was_bought_stays_without_a_connection_and_after_its_proof_has_run_out(api, shop, monkeypatch):
    shop.codes[CODE]["levels"] = ["all"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    assert open_ones(api) == home.DECKS
    shop.reachable = False
    monkeypatch.setattr(levels, "clock", lambda: NOW + 3000 * 86400)
    assert open_ones(api) == home.DECKS


def test_a_membership_opens_everything_until_it_ends_and_what_was_bought_stays(api, shop, monkeypatch):
    shop.member_until = NOW + 31 * 86400
    shop.codes[CODE]["levels"], shop.codes[SECOND]["member"] = ["moon"], True
    api.post("/api/home/levels/redeem", {"code": CODE})
    api.post("/api/home/levels/redeem", {"code": SECOND})
    assert open_ones(api) == home.DECKS and states(api)["moon"] == "yours" and states(api)["japan"] == "member"
    monkeypatch.setattr(levels, "clock", lambda: NOW + 32 * 86400)
    assert open_ones(api) == ("living", "garden", "moon") and states(api)["japan"] == "locked"
    assert api.get("/api/home/levels")["ended"] == NOW + 31 * 86400
    assert api.post("/api/home/config", {"enabled": True})["success"]
    shop.member_until = NOW + 62 * 86400                                              # it is paid again: the next look finds the new key
    assert api.post("/api/home/levels/refresh")["member"] == NOW + 62 * 86400
    assert open_ones(api) == home.DECKS


def test_a_shop_without_levels_uses_no_code_up(api, client, shop, monkeypatch):
    """TikNova could be out before the shop has the levels: a membership's days must not begin then."""
    shop.member_until, shop.codes[CODE]["member"] = NOW + 30 * 86400, True
    later = "The shop does not have this yet. Try again later."
    monkeypatch.setattr(shop, "listed", lambda: None)                      # the server as it was before it knew any levels
    assert refused(client, "redeem", code=CODE) == later
    assert "redeem" not in shop.asked and shop.codes[CODE]["owners"] == []
    monkeypatch.undo()
    assert levels._words({"error": "unknown action"}, 400) == later


def test_a_round_in_a_level_that_was_closed_begins_somewhere_else(api, shop, monkeypatch):
    shop.member_until, shop.codes[CODE]["member"] = NOW + 86400, True
    api.post("/api/home/levels/redeem", {"code": CODE})
    api.post("/api/home/config", {"enabled": True, "deck": "moon"})
    assert api.post("/api/home/new")["state"]["deck"] == "moon"
    monkeypatch.setattr(levels, "clock", lambda: NOW + 2 * 86400)
    assert api.post("/api/home/seat", {"page": "later"})["state"]["deck"] in info.FREE


def test_the_files_of_a_level_are_only_given_out_while_it_is_open(api, client, shop, monkeypatch):
    assert client.get("/levels/home/japan/scripts").status_code == 404 and client.get("/levels/home/japan/js/home_japan.js").status_code == 404
    shop.codes[CODE]["levels"] = ["japan"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    assert api.get("/levels/home/japan/scripts")["scripts"] == ["js/home_japan.js"]
    assert client.get("/levels/home/japan/js/home_japan.js").data == b"HOME.PLACES.japan = 1;"
    assert client.get("/levels/home/japan/look/marble/map.webp").data == b"stone"
    assert client.get("/levels/home/japan/look/leaves/map.webp").status_code == 200      # one of the app's own
    for path in ("pack.json", "js/../pack.json", "js/home_nothing.js", "../../tiknova.db", "look/%2e%2e/pack.json"):
        assert client.get("/levels/home/japan/" + path).status_code == 404
    assert client.get("/levels/home/moon/scripts").status_code == 404


def test_a_code_for_something_else_is_left_alone(client, shop):
    assert "ControlTogether" in refused(client, "redeem", code=CODE)
    assert shop.asked == ["peek"] and shop.codes[CODE]["owners"] == []


def test_what_can_go_wrong_is_said_in_plain_words(api, client, shop):
    assert "16 letters" in refused(client, "redeem", code="hello")
    assert "not known" in refused(client, "redeem", code="9999-9999-9999-9999")
    shop.codes[CODE].update(levels=["japan"], owners=list("abcdef"))
    assert "six places" in refused(client, "redeem", code=CODE)
    assert "e-mail address" in refused(client, "lost", email="nobody")
    shop.reachable = False
    assert "cannot be reached" in refused(client, "redeem", code=CODE)


def test_nothing_the_project_did_not_sign_opens_a_level(api, client, shop):
    forger = Shop()
    forger.proof = forger.supporter = forger.maker = hashlib.sha256(b"somebody else").digest()
    with app.app_context():
        kept = levels._named()
        inst = levels._installation(kept["seed"])
        proof = {"v": 1, "inst": inst, "item": "level:all", "iat": NOW, "exp": NOW + 9}
        others = {**proof, "inst": levels._installation(ed25519.b64(bytes(32)))}
        levels._change(proofs=[forger.sign(forger.proof, "psrpt-o1.", proof), shop.sign(shop.proof, "psrpt-o1.", others), "psrpt-o1.x.y", None], key=forger.key(NOW + 86400))
        assert levels.playable() == info.FREE
        assert "none of the project's" in refused(client, "redeem", code=forger.key(NOW + 86400))
        levels._change(proofs=[shop.sign(shop.proof, "psrpt-o1.", proof)])
        assert levels.bought() == set(home.DECKS)


def test_a_pack_that_was_changed_on_its_way_is_not_unpacked(api, shop, monkeypatch):
    shop.codes[CODE]["levels"] = ["japan"]
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    api.post("/api/home/levels/redeem", {"code": CODE})
    good, listed = shop.packs["japan"], shop.listed()
    with app.app_context():
        monkeypatch.setattr(shop, "listed", lambda: listed)
        shop.pack("japan", {"js/home_japan.js": b"alert(1)"})
        with pytest.raises(levels.ShopError, match="whole"):
            levels.fetch_missing()
        monkeypatch.setattr(shop, "listed", lambda: {**listed, "list": listed["list"].replace("japan", "moon")})
        with pytest.raises(levels.ShopError, match="not signed"):
            levels.fetch_missing()
        monkeypatch.undo()
    assert good


@pytest.mark.parametrize("name", ["../japan.js", "js/home_x.js/../../../evil.js", "pack.json", "/etc/passwd", "js/other.js", "look/../../x"])
def test_a_pack_with_a_file_that_leads_out_of_it_is_refused(api, shop, name, tmp_path):
    shop.codes[CODE]["levels"] = ["japan"]
    shop.pack("japan", {name: b"x"})
    with app.app_context():
        kept = levels._named()
        shop.codes[CODE]["owners"].append(kept["owner"])
        levels._take(shop.answer({"action": "levels", "owner": kept["owner"], "inst": levels._installation(kept["seed"])})[1])
        with pytest.raises(levels.ShopError, match="does not belong"):
            levels.fetch_missing()
        assert levels.playable() == info.FREE
    assert list(levels.PACKS.iterdir()) == []


def test_a_newer_pack_replaces_the_old_one_and_the_same_one_is_not_fetched_again(api, client, shop):
    shop.codes[CODE]["levels"] = ["japan"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    api.post("/api/home/levels/refresh")
    assert shop.asked.count("level") == 1
    shop.pack("japan", {"js/home_japan.js": b"better"})
    api.post("/api/home/levels/refresh")
    assert shop.asked.count("level") == 2 and client.get("/levels/home/japan/js/home_japan.js").data == b"better"


def test_a_level_that_was_made_better_reaches_a_window_that_is_open(api, client, shop):
    """The window hears that a pack was replaced and loads itself anew (HOME.unlock); one that only came new changes nothing."""
    shop.codes[CODE]["levels"] = ["japan"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    before = api.get("/levels/home/japan/scripts")["replaced"]
    shop.pack("japan", {"js/home_japan.js": b"better"})
    api.post("/api/home/levels/refresh")
    assert api.get("/levels/home/japan/scripts")["replaced"] == before + 1


@pytest.fixture
def in_use(monkeypatch):
    """As on Windows: a folder is neither moved nor deleted while a file in it is open, only what lies beside that file goes. ``in_use`` holds
    the open files; every wait shortens the time they are open."""
    delete, move, files = levels.shutil.rmtree, levels.os.replace, {}

    def rmtree(path, ignore_errors=False):
        for one in list(Path(path).rglob("*")) if any(Path(path) in file.parents for file in files) else ():
            if one.is_file() and one not in files:
                one.unlink()
        if not any(Path(path) in file.parents for file in files):
            delete(path, ignore_errors=ignore_errors)

    def replace(old, new):
        if Path(new).is_dir() or any(Path(old) in file.parents for file in files):
            raise PermissionError(13, "in use", str(old))
        move(old, new)

    def wait(_seconds):
        for file in list(files):
            files[file] -= 1
            if files[file] <= 0:
                del files[file]
    monkeypatch.setattr(levels.shutil, "rmtree", rmtree)
    monkeypatch.setattr(levels.os, "replace", replace)
    monkeypatch.setattr(levels.time, "sleep", wait)
    return files


def test_a_level_is_replaced_although_a_page_is_reading_it(api, client, shop, in_use):
    shop.codes[CODE]["levels"] = ["japan"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    before = api.get("/levels/home/japan/scripts")["replaced"]
    shop.pack("japan", {"js/home_japan.js": b"better"})
    in_use[levels.PACKS / "japan" / "js" / "home_japan.js"] = 3
    api.post("/api/home/levels/refresh")
    assert client.get("/levels/home/japan/js/home_japan.js").data == b"better" and api.get("/levels/home/japan/scripts")["replaced"] == before + 1
    assert [path.name for path in levels.PACKS.iterdir()] == ["japan"]


def test_the_old_level_stays_whole_when_the_new_one_cannot_take_its_place(api, client, shop, in_use):
    shop.codes[CODE]["levels"] = ["japan"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    before = api.get("/levels/home/japan/scripts")["replaced"]
    shop.pack("japan", {"js/home_japan.js": b"better"})
    in_use[levels.PACKS / "japan" / "js" / "home_japan.js"] = 10 ** 6
    with app.app_context(), pytest.raises(levels.ShopError, match="unpacked"):
        levels.fetch_missing()
    assert "japan" in open_ones(api) and client.get("/levels/home/japan/js/home_japan.js").data == b"HOME.PLACES.japan = 1;"
    assert api.get("/levels/home/japan/scripts")["replaced"] == before, "no window has a reason to load itself anew"
    in_use.clear()
    api.post("/api/home/levels/refresh")
    assert client.get("/levels/home/japan/js/home_japan.js").data == b"better"


def test_a_pack_for_a_newer_game_waits_and_the_old_one_stays(api, client, shop, monkeypatch):
    shop.codes[CODE]["levels"] = ["japan", "moon"]
    shop.needs["moon"] = info.GAME + 1
    told = api.post("/api/home/levels/redeem", {"code": CODE})
    assert told["late"] == 1 and "japan" in open_ones(api) and "moon" not in open_ones(api)
    shop.pack("japan", {"js/home_japan.js": b"needs something new"})
    shop.needs["japan"] = info.GAME + 1
    api.post("/api/home/levels/refresh")
    assert client.get("/levels/home/japan/js/home_japan.js").data == b"HOME.PLACES.japan = 1;"
    monkeypatch.setattr(info, "GAME", info.GAME + 1)            # the app was updated
    assert api.post("/api/home/levels/refresh")["late"] == 0 and "moon" in open_ones(api)
    assert client.get("/levels/home/japan/js/home_japan.js").data == b"needs something new"


def test_levels_that_are_missing_after_an_update_come_at_once(api, shop, monkeypatch):
    shop.codes[CODE]["levels"] = ["all"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    with app.app_context():
        asked = len(shop.asked)
        assert levels.keep_up() is False and len(shop.asked) == asked              # nothing is due and nothing is missing: nobody is asked
        monkeypatch.setattr(levels, "order", (*home.DECKS, "brandnew"))
        assert levels.keep_up() is True and not levels.ready("brandnew")           # the app knows a level the shop does not have yet
        asked = len(shop.asked)
        assert levels.keep_up() is False and len(shop.asked) == asked              # and does not ask for it again and again
        monkeypatch.setattr(levels, "clock", lambda: NOW + levels.CHECK_EVERY)
        shop.pack("brandnew", {"js/home_brandnew.js": b"1"})
        assert levels.keep_up() is True and levels.ready("brandnew")


def test_a_launch_price_is_named_as_long_as_it_lasts_and_then_the_price_after_it(monkeypatch):
    offer = {"id": "all", "levels": 0, "price": "25 €", "kofi": "abc123def4"}

    def told(**more):
        shown = info.shop({"offers": [{**offer, **more}]})["offers"]
        assert len(shown) == 1 and all(shown[0][name] == offer[name] for name in ("id", "levels", "kofi")), "whatever is said of a launch price, the offer itself stays"
        return {name: shown[0][name] for name in ("until", "then") if name in shown[0]} or shown[0]["price"]

    today, yesterday = date.today().isoformat(), (date.today() - timedelta(days=1)).isoformat()
    assert told(until="2099-12-31", then="39 €") == {"until": "2099-12-31", "then": "39 €"} and told(until=today, then="39 €"), "its last day counts"
    assert told(until=yesterday, then="39 €") == "39 €", "the day after it costs what comes after it, also with a list from before"
    monkeypatch.setattr(info, "OFFERS", ({**offer, "until": yesterday, "then": "39 €"}, {**offer, "id": "more", "until": today, "then": "39 €"}))
    assert [(one["price"], one.get("until")) for one in info.shop({})["offers"]] == [("39 €", None), ("25 €", today)], "what stands in the app itself goes the same way"
    for more in ({}, {"until": "2099-02-30", "then": "39 €"}, {"until": [today], "then": "39 €"}, {"until": "2099-12-31"}, {"then": "39 €"}, {"until": "2099-13-41", "then": "39 €"}, {"until": "20991231", "then": "39 €"}, {"until": 5, "then": "39 €"}, {"until": "2099-12-31", "then": "soon"}, {"until": "2099-12-31", "then": 39}, {"until": None, "then": None}):
        assert told(**more) == "25 €", more


def test_prices_items_and_the_other_app_come_from_the_shop(api, shop, monkeypatch):
    told = api.get("/api/home/levels")
    assert [offer["price"] for offer in told["offers"]] == [offer["price"] for offer in info.shop({})["offers"]] and shop.asked == []
    shop.sold = {"member": "5 €", "standalone": "https://vacuumadventure.com/", "offers": [{"id": "ten", "levels": 10, "price": "15 €", "kofi": "abc123def4"}, {"id": "bad", "levels": 1, "price": "1 €", "kofi": "../else"}]}
    with app.app_context():
        levels._catalogue()
    told = api.get("/api/home/levels")
    assert told["offers"] == [{"id": "ten", "levels": 10, "price": "15 €", "kofi": "abc123def4", "url": "https://ko-fi.com/s/abc123def4"}]
    assert told["price"] == "5 €" and told["standalone"] == "https://vacuumadventure.com/"
    with app.app_context():
        assert levels.look_soon() is False                      # the list has just come
    for address in ("https://vacuumadventure.com.example.org/", "https://github.com/Crypto90/VacuumAdventureX", "javascript:alert(1)", None):
        assert info.shop({"standalone": address})["standalone"] == info.STANDALONE


def test_the_script_packs_what_the_app_takes_and_notices_a_forgotten_number(tmp_path, monkeypatch):
    if not (ROOT / "paid" / "home" / "levels.json").exists():
        pytest.skip("the levels that are sold are not on this computer")
    spec = importlib.util.spec_from_file_location("home_levels", ROOT / "scripts" / "home_levels.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    paid, folder, key = tmp_path / "paid", tmp_path / "packs", tmp_path / "key"
    (paid / "js").mkdir(parents=True)
    (paid / "js" / "home_japan.js").write_text("one")
    (paid / "shop.json").write_text(json.dumps({"member": "4 €", "standalone": "", "offers": [{"id": "one", "levels": 1, "price": "3 €", "kofi": "one1one1on", "until": "2099-12-31", "then": "5 €"}, {"id": "none", "levels": 15, "price": "20 €", "kofi": ""}, {"id": "old", "levels": 0, "price": "20 €", "kofi": "old0old0ol", "sold": False}]}), encoding="utf-8")
    seed = hashlib.sha256(b"maker").digest()
    key.write_text(ed25519.b64(seed))
    monkeypatch.setattr(script, "PAID", paid)
    monkeypatch.setattr(script, "write_list", lambda _game: {"japan": ["js/home_japan.js"]})
    monkeypatch.setattr(script, "game_mark", lambda: "first")
    monkeypatch.setattr(script, "shielded", lambda plain: {name: "hard to read: " + text for name, text in plain.items()})

    def listed():
        return script.last_list(folder)

    script.pack(folder, key)
    assert listed()["levels"][0]["needs"] == info.GAME and listed()["shop"]["offers"] == [{"id": "one", "levels": 1, "price": "3 €", "kofi": "one1one1on", "until": "2099-12-31", "then": "5 €"}], "without an item on Ko-fi nothing is offered"
    assert json.loads((folder / "offers.json").read_text())["offers"] == [{"kofi": "one1one1on", "levels": 1}, {"kofi": "old0old0ol", "all": True}]      # an order that comes late still gets its levels
    sold = json.loads((paid / "shop.json").read_text(encoding="utf-8"))
    for slip in ({"until": "2099-02-30"}, {"until": "2099-1-31"}, {"until": "2020-01-31"}, {"then": "soon"}, {"then": None}):
        (paid / "shop.json").write_text(json.dumps({**sold, "offers": [{**sold["offers"][0], **slip}]}), encoding="utf-8")
        with pytest.raises(SystemExit, match="launch price of one"):
            script.shop_anew(folder, key)
    (paid / "shop.json").write_text(json.dumps(sold), encoding="utf-8")
    with zipfile.ZipFile(folder / "japan.zip") as held:
        assert held.read("js/home_japan.js") == b"hard to read: one"      # the readable script stays at home
    first = listed()["levels"]
    monkeypatch.setattr(script, "game_mark", lambda: "second")
    script.pack(folder, key)                                    # the app's files changed, the level did not: nothing to say
    assert listed()["levels"] == first and listed()["game"]["sha256"] == "first"
    (paid / "js" / "home_japan.js").write_text("two")
    with pytest.raises(SystemExit, match="Raise GAME"):
        script.pack(folder, key)
    monkeypatch.setattr(script, "GAME", info.GAME + 1)
    script.pack(folder, key)
    assert listed()["levels"][0]["needs"] == info.GAME + 1
    (paid / "shop.json").write_text(json.dumps({"member": "5 €", "standalone": "", "offers": []}), encoding="utf-8")
    script.shop_anew(folder, key)
    assert listed()["shop"]["member"] == "5 €" and listed()["levels"][0]["needs"] == info.GAME + 1
    text = json.loads((folder / "levels.json").read_text())
    assert ed25519.verify(ed25519.public(seed), text["list"].encode(), ed25519.unb64(text["sig"]))


def test_nothing_is_packed_when_the_scripts_cannot_be_made_hard_to_read(tmp_path, monkeypatch):
    if not (ROOT / "paid" / "home" / "levels.json").exists():
        pytest.skip("the levels that are sold are not on this computer")
    spec = importlib.util.spec_from_file_location("home_levels", ROOT / "scripts" / "home_levels.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    monkeypatch.setenv("OBFUSCATOR", str(tmp_path / "missing"))
    with pytest.raises(SystemExit, match="nothing was packed"):
        script.shielded({"home_japan.js": "one"})
    done = subprocess.CompletedProcess([], 0, json.dumps({"home_japan.js": "one"}), "")
    monkeypatch.setattr(script.subprocess, "run", lambda *_args, **_more: done)
    with pytest.raises(SystemExit, match="nothing was packed"):          # it came back as it was
        script.shielded({"home_japan.js": "one"})


def test_a_computer_can_give_its_place_back(api, shop):
    shop.codes[CODE]["levels"] = ["japan"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    told = api.post("/api/home/levels/release")
    assert told["redeemed"] is False and open_ones(api) == info.FREE and "release" in shop.asked


def test_no_secret_leaves_the_app(api, shop):
    shop.codes[CODE]["levels"], shop.member_until = ["japan"], 0
    api.post("/api/home/levels/redeem", {"code": CODE})
    with app.app_context():
        kept = levels._kept()
    shown = json.dumps(api.get("/api/home/levels"))
    assert kept["owner"] and kept["seed"] and CODE not in shown and kept["owner"] not in shown and kept["seed"] not in shown
    api.post("/api/profiles", {"name": "Gaming"})
    for text in (json.dumps(api.get("/api/backup/export")), json.dumps(api.get("/api/profiles"))):
        assert not [secret for secret in (CODE, CODE.replace("-", ""), kept["owner"], kept["seed"], "psrpt-") if secret in text]


def test_a_setup_file_brings_the_game_along_but_no_level_that_was_not_bought(api, shop):
    shop.codes[CODE]["levels"], shop.member_until = ["japan"], 0
    api.post("/api/home/levels/redeem", {"code": CODE})
    api.post("/api/home/config", {"enabled": True, "deck": "japan", "gift_party": "Rosa", "coins": 7})
    setup = api.get("/api/backup/export")
    assert setup["settings"]["home"]["deck"] == "japan"
    with app.app_context():
        levels.cfg_set(levels.STORE, dict(levels.FRESH))                   # somebody else's computer, on which nothing was bought
    assert open_ones(api) == info.FREE
    assert api.post("/api/backup/import", {"data": setup, "mode": "replace"})["success"]
    config = api.get("/api/home")["config"]
    assert (config["gift_party"], config["coins"]) == ("Rosa", 7) and open_ones(api) == info.FREE
    assert api.post("/api/home/new")["state"]["deck"] in info.FREE         # a place that is open here is played instead


# ── A level that is newer than the app ──────────────────────────────────────
PICTURE = b"RIFF\x0c\0\0\0WEBPVP8 picture"
WRITTEN = {"name": "Pinball machine", "line": "Between bumpers and flippers", "told": "Steel balls race through the machine, and the robot cleans it.",
           "gifts": {"sock": ["Rubber ring in the brushes", "testring", "", "There is a rubber ring in the brushes"], "popcorn": ["Rain of sparks", "sparkle", "{0} makes the sparks fly"]},
           "drawings": {"testring": '<circle cx="32" cy="32" r="20"/>'},
           "words": {"de": {"Pinball machine": "Flipperautomat", "Between bumpers and flippers": "Zwischen Bumpern und Flippern", "Steel balls race through the machine, and the robot cleans it.": "Stahlkugeln jagen durch den Automaten, und der Roboter putzt ihn.",
                            "Rubber ring in the brushes": "Gummiring in den Bürsten",
                            "There is a rubber ring in the brushes": "In den Bürsten steckt ein Gummiring", "Rain of sparks": "Funkenregen", "{0} makes the sparks fly": "{0} lässt die Funken fliegen"}}}


def write_card(folder, level="pinball", **other):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{level}.json").write_text(json.dumps({**WRITTEN, **other}), encoding="utf-8")
    (folder / f"{level}.webp").write_bytes(PICTURE)
    return levels_cards.draw_up(folder, level)


@pytest.fixture
def newest(shop, tmp_path):
    """The shop has a level this app was not made with."""
    shop.cards["pinball"] = write_card(tmp_path / "cards")
    shop.pack("pinball", {"js/home_pinball.js": b"HOME.PLACES.pinball = 1;", "sounds/home-flip-1.mp3": b"sound"})
    return shop


def look(api):
    with app.app_context():
        levels._catalogue()
    return api.get("/api/home/levels")["levels"]


def test_a_level_that_is_newer_than_the_app_is_shown_bought_and_played(api, client, newest):
    assert "pinball" not in states(api) and client.get("/levels/home/pinball/picture").status_code == 404
    shown = look(api)
    assert [level["id"] for level in shown] == [*home.DECKS, "pinball"]
    assert {**shown[-1], "picture": ""} == {"id": "pinball", "state": "locked", "ready": False, "waits": False, "new": False, "shots": 0, "name": "Pinball machine", "line": "Between bumpers and flippers", "told": "Steel balls race through the machine, and the robot cleans it.", "picture": ""}
    assert not any("name" in level for level in shown[:-1])                     # the page has the words of the others itself
    seen = client.get(shown[-1]["picture"])
    assert seen.data == PICTURE and seen.mimetype == "image/webp"               # everybody may see what it looks like
    assert client.get("/levels/home/pinball/scripts").status_code == 404 and client.get("/levels/home/pinball/sounds/home-flip-1.mp3").status_code == 404
    newest.codes[CODE]["credits"] = 1
    api.post("/api/home/levels/redeem", {"code": CODE})
    api.post("/api/home/levels/choose", {"level": "pinball"})
    assert states(api)["pinball"] == "yours" and open_ones(api) == (*info.FREE, "pinball")
    brought = client.get("/levels/home/pinball/scripts").get_json()
    assert (brought["scripts"], brought["sounds"]) == (["js/home_pinball.js"], ["sounds/home-flip-1.mp3"])
    assert client.get("/levels/home/pinball/sounds/home-flip-1.mp3").data == b"sound"
    api.post("/api/home/config", {"enabled": True, "deck": "pinball"})
    api.post("/api/i18n", {"language": "en", "audience": "de"})
    state = api.post("/api/home/new")["state"]
    assert state["deck"] == "pinball" and state["card"]["name"] == "Flipperautomat"       # the page of the game speaks the language of the audience
    assert state["card"]["gifts"] == {"sock": ["Gummiring in den Bürsten", "testring", None, "In den Bürsten steckt ein Gummiring"], "popcorn": ["Funkenregen", "sparkle", "{0} lässt die Funken fliegen", None]}
    assert set(state["card"]["drawings"]) == {"testring"} and api.get("/api/home/levels")["levels"][-1]["name"] == "Pinball machine"
    api.post("/api/home/config", {"deck": "garden"})
    assert "card" not in api.post("/api/home/new")["state"]


def test_whoever_has_all_levels_gets_a_new_one_by_itself_and_keeps_it_without_a_connection(api, shop, tmp_path, monkeypatch):
    shop.codes[CODE]["levels"] = ["all"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    assert open_ones(api) == home.DECKS
    shop.cards["pinball"] = write_card(tmp_path / "cards")
    shop.pack("pinball", {"js/home_pinball.js": b"1"})
    monkeypatch.setattr(levels, "clock", lambda: NOW + levels.CHECK_EVERY)
    with app.app_context():
        assert levels.keep_up() is True                                         # the daily look brings the list, and with it the level, at once
    assert open_ones(api) == (*home.DECKS, "pinball")
    shop.reachable = False
    levels._read_signed.cache_clear()
    assert open_ones(api)[-1] == "pinball" and api.get("/api/home/levels")["levels"][-1]["name"] == "Pinball machine"
    api.post("/api/home/config", {"enabled": True})
    decks = {api.get("/api/home")["state"]["deck"], *(api.post("/api/home/new")["state"]["deck"] for _ in home.DECKS)}
    assert decks == {*home.DECKS, "pinball"}                                    # the tour goes there too


def test_a_new_level_that_was_chosen_on_another_computer_comes_although_the_list_here_is_older(api, shop, tmp_path, monkeypatch):
    shop.codes[CODE]["credits"] = 1
    look(api)                                                                   # the list of the day before the new level
    api.post("/api/home/levels/redeem", {"code": CODE})
    shop.cards["pinball"] = write_card(tmp_path / "cards")
    shop.pack("pinball", {"js/home_pinball.js": b"1"})
    shop.codes[CODE].update(credits=0, levels=["pinball"])
    api.post("/api/home/levels/refresh")
    with app.app_context():
        levels.fetch_missing()
    assert states(api)["pinball"] == "yours" and "pinball" in open_ones(api)


def test_the_shop_is_asked_when_no_list_was_kept_as_after_an_update_from_an_older_version(api, newest, monkeypatch):
    look(api)
    asked = []
    monkeypatch.setattr(levels.threading, "Thread", lambda **what: type("Later", (), {"start": lambda self: asked.append(what["name"])})())
    with app.app_context():
        assert levels.look_soon() is False and not asked                        # looked a moment ago
        levels.LIST.unlink()
        assert levels.look_soon() is True and asked == ["tiknova-levels-look"]


@pytest.fixture
def at_once(monkeypatch):
    """What the app does in a thread of its own is done when it was started."""
    monkeypatch.setattr(levels.threading, "Thread", lambda target, **what: type("Now", (), {"start": lambda self: target(), "join": lambda self, seconds: None})())


@pytest.fixture
def opened(at_once):
    """Somebody opens the levels: whether the shop was asked."""
    def opened():
        with app.app_context():
            return levels.look_soon()
    return opened


def test_new_levels_show_after_a_start_and_within_an_hour_not_only_the_next_day(api, shop, opened, tmp_path, monkeypatch):
    def later(seconds):
        monkeypatch.setattr(levels, "clock", lambda: NOW + seconds)

    look(api)
    shop.cards["pinball"] = write_card(tmp_path / "cards")
    shop.pack("pinball", {"js/home_pinball.js": b"1"})                          # it comes out a moment after somebody looked
    later(levels.LOOK_EVERY - 1)
    assert opened() is False and "pinball" not in states(api)                   # the shop is not asked with every click
    monkeypatch.setitem(levels._seen, "looked", False)                          # but the app was started anew
    assert opened() is True and states(api)["pinball"] == "locked"
    assert opened() is False
    shop.cards["zoo"] = write_card(tmp_path / "cards", "zoo")
    shop.pack("zoo", {"js/home_zoo.js": b"1"})
    later(2 * levels.LOOK_EVERY)                                                # and one that stays open looks again after an hour
    assert opened() is True and states(api)["zoo"] == "locked"
    assert levels.LOOK_EVERY <= 3600


def test_without_a_connection_the_next_look_asks_again(api, shop, opened, monkeypatch):
    look(api)
    monkeypatch.setitem(levels._seen, "looked", False)
    shop.reachable = False
    assert opened() is True and opened() is True and states(api)["japan"] == "locked"        # nothing came: it stays due, and the levels stay as they were
    shop.reachable = True
    assert opened() is True and opened() is False


def test_whoever_has_all_levels_gets_a_new_one_when_the_levels_are_opened(api, shop, opened, tmp_path, monkeypatch):
    shop.codes[CODE]["levels"] = ["all"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    shop.cards["pinball"] = write_card(tmp_path / "cards")
    shop.pack("pinball", {"js/home_pinball.js": b"1"})
    monkeypatch.setattr(levels, "clock", lambda: NOW + levels.LOOK_EVERY)
    assert opened() is True and open_ones(api) == (*home.DECKS, "pinball")      # not only with the daily look


def test_a_card_that_is_just_being_written_does_not_stop_the_owners_copy(api, tmp_path, monkeypatch):
    write_card(tmp_path / "home" / "cards")
    monkeypatch.setattr(levels, "WORKSHOP", tmp_path / "home")
    monkeypatch.setattr(levels, "_workshop_list", lambda: {"pinball": []})
    assert "pinball" in states(api)
    card = tmp_path / "home" / "cards" / "pinball.json"
    for written in ('{"name": "Pinball machine",', "[]", json.dumps({"name": "Pinball machine"}), json.dumps({**WRITTEN, "gifts": {"sock": ["Rubber ring"]}})):
        card.write_text(written, encoding="utf-8")
        levels._drawn_up.cache_clear()
        assert "pinball" not in states(api) and api.get("/api/home")["config"]


def test_a_new_level_that_needs_a_newer_app_says_so_and_cannot_be_chosen(api, newest, monkeypatch):
    newest.needs["pinball"], newest.codes[CODE]["credits"] = info.GAME + 1, 1
    api.post("/api/home/levels/redeem", {"code": CODE})
    assert look(api)[-1]["waits"] is True
    assert "newer version" in api.post("/api/home/levels/choose", {"level": "pinball"})["error"] and states(api)["pinball"] == "locked"
    monkeypatch.setattr(info, "GAME", info.GAME + 1)                            # the app was updated
    assert api.get("/api/home/levels")["levels"][-1]["waits"] is False
    api.post("/api/home/levels/choose", {"level": "pinball"})
    assert "pinball" in open_ones(api)


def test_a_level_is_marked_as_new_for_seven_days_after_it_came_out(api, newest, monkeypatch):
    day = lambda ago: time.strftime("%Y-%m-%d", time.gmtime(NOW - ago * 86400))
    newest.since.update(pinball=day(0), japan=day(6), moon=day(8), pool="", crypt="soon")           # and most say nothing at all
    assert {level["id"] for level in look(api) if level["new"]} == {"pinball", "japan"}
    monkeypatch.setattr(levels, "clock", lambda: NOW + 3 * 86400)
    assert {level["id"] for level in api.get("/api/home/levels")["levels"] if level["new"]} == {"pinball"}
    monkeypatch.setattr(levels, "clock", lambda: NOW + 8 * 86400)
    assert not any(level["new"] for level in api.get("/api/home/levels")["levels"])                 # without another look at the shop


def test_the_list_says_how_many_pictures_there_are_to_look_at_before_buying(api, newest):
    newest.shots.update(pinball=4, japan=3, moon=-1, pool=True, crypt="5", ice=5000)
    assert {level["id"]: level["shots"] for level in look(api) if level["shots"]} == {"pinball": 4, "japan": 3}
    assert api.get("/api/home/levels")["media"] == "https://vacuumadventure.com/media/"


def test_a_list_nobody_signed_brings_no_level(api, newest):
    """One that is not here, that is: what was bought and unpacked stays, see below."""
    look(api)
    kept = json.loads(levels.LIST.read_text(encoding="utf-8"))
    levels.LIST.write_text(json.dumps({**kept, "list": kept["list"].replace("Pinball machine", "Something else")}), encoding="utf-8")
    assert "pinball" not in states(api)
    levels.LIST.write_text("half of", encoding="utf-8")
    assert "pinball" not in states(api) and look(api)[-1]["id"] == "pinball"    # the next look brings it back


def test_a_place_that_is_gone_is_left_and_the_round_goes_on_elsewhere(api, newest):
    newest.codes[CODE]["levels"] = ["pinball"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    api.post("/api/home/config", {"enabled": True, "deck": "pinball"})
    assert api.post("/api/home/new")["state"]["deck"] == "pinball"
    api.post("/api/home/seat", {"page": "one"})
    api.post("/api/home/report", {"page": "one", "total": 1000, "dirt": 500, "elapsed": 60, "credits": []})
    api.post("/api/home/leave", {"page": "one"})
    api.post("/api/home/levels/release")
    state = api.post("/api/home/seat", {"page": "two"})["state"]
    assert state["deck"] in info.FREE and state["elapsed"] == 0                 # not the marks of one place on the floor of another


def test_a_level_that_became_part_of_the_app_is_named_by_the_app(api, newest, monkeypatch):
    look(api)
    monkeypatch.setattr(levels, "order", (*home.DECKS, "pinball"))
    with app.app_context():
        assert levels.every().count("pinball") == 1 and levels.about("pinball") == {}


@pytest.mark.parametrize("change", [{"texts": ["Only a name"]}, {"texts": ["x" * 400, "b"]}, {"words": {"de": ["one"]}}, {"words": {"../de": []}}, {"gifts": {"sock": [99, "sock", None, None]}}, {"gifts": {"sock": [True, "sock", None, None]}},
                                    {"gifts": {"sock": [0, "so<ck", None, None]}}, {"gifts": {"sock": "sock"}}, {"gifts": {"sock": [0, "sock", 1, None]}}, {"drawings": {"ring": 5}}, {"picture": "no picture"}, {"picture": "AAAA"}, {"picture": None}])
def test_a_card_that_is_not_right_takes_no_other_level_with_it(api, newest, change):
    newest.cards["other"], newest.cards["pinball"] = newest.cards["pinball"], {**newest.cards["pinball"], **change}
    newest.pack("other", {"js/home_other.js": b"1"})
    shown = look(api)
    assert [level["id"] for level in shown] == [*home.DECKS, "pinball", "other"]
    names = {"pinball": newest.name("pinball"), "other": "Pinball machine"}
    assert {level["id"]: (level["name"], level["line"]) for level in shown[-2:]} == {"pinball": (names["pinball"], ""), "other": ("Pinball machine", "Between bumpers and flippers")}


def test_the_script_packs_a_new_level_with_its_card_and_refuses_one_that_lacks_something(tmp_path, monkeypatch, api, shop):
    """From the files as their author writes them to the level in somebody's app, with nothing in the app that names it."""
    if not shutil.which("node"):
        pytest.skip("Node.js is not installed")
    spec = importlib.util.spec_from_file_location("home_levels", ROOT / "scripts" / "home_levels.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    paid, folder, key = tmp_path / "paid", tmp_path / "packs", tmp_path / "key"
    (paid / "js").mkdir(parents=True)
    (paid / "sounds").mkdir()
    source = """(function () { "use strict"; const HOME = window.HOME;
  HOME.TUNES.pinball = HOME.TUNES.living;%s
  HOME.PLACES.pinball = function* (site) { site.sound.hit("home-flip"); return { mode: "vacuum" }; };
})();"""
    file = paid / "js" / "home_pinball.js"
    file.write_text(source % "", encoding="utf-8")
    for name in ("home-flip-1", "home-flip-2", "home-other"):
        (paid / "sounds" / f"{name}.mp3").write_bytes(name.encode())
    (paid / "shop.json").write_text(json.dumps({"member": "4 €", "standalone": "", "offers": [{"id": "one", "levels": 1, "price": "3 €", "kofi": "one1one1on"}]}), encoding="utf-8")
    key.write_text(ed25519.b64(shop.maker))
    monkeypatch.setattr(script, "PAID", paid)
    monkeypatch.setattr(script, "shielded", lambda plain: {name: "/* hard to read */" + text for name, text in plain.items()})
    with pytest.raises(SystemExit, match=r"pinball: paid/home/cards/pinball\.json"):
        script.pack(folder, key)
    write_card(paid / "cards", gifts={**WRITTEN["gifts"], "dark": ["Tilt", "nosuchdrawing"]})
    with pytest.raises(SystemExit) as refused:
        script.pack(folder, key)
    said = str(refused.value)
    assert "a translation: de: Tilt" in said and "a translation: fr: Pinball machine" in said and "the drawing nosuchdrawing" in said and "HOME.FEEL.places.pinball in its script" in said and "TUNES" not in said
    assert not (folder / "levels.json").exists()
    file.write_text(source % " HOME.FEEL.places.pinball = {};", encoding="utf-8")
    write_card(paid / "cards", words={path.stem: WRITTEN["words"]["de"] for path in (ROOT / "static" / "i18n").glob("[a-z]*.json")})
    script.pack(folder, key)
    signed = json.loads((folder / "levels.json").read_text(encoding="utf-8"))
    entry, = json.loads(signed["list"])["levels"]
    assert (entry["id"], entry["name"], entry["needs"]) == ("pinball", "Pinball machine", info.GAME)
    assert entry["since"] == json.loads((paid / "since.json").read_text())["pinball"] and abs(time.mktime(time.strptime(entry["since"], "%Y-%m-%d")) - time.time()) < 3 * 86400
    (paid / "since.json").write_text('{"pinball": "2026-01-02"}')
    script.pack(folder, key)
    assert script.last_list(folder)["levels"][0]["since"] == "2026-01-02"        # the day it came out stays, however often it is packed again
    assert script.last_list(folder)["levels"][0]["shots"] == 0
    pictures = tmp_path / "website" / "site" / "media" / "shots"
    pictures.mkdir(parents=True)
    for n in (1, 2, 4):
        (pictures / f"pinball-{n}.webp").write_bytes(b"1")
    script.pack(folder, key)
    assert script.last_list(folder)["levels"][0]["shots"] == 2                   # without a gap: the fourth has no third before it
    signed = json.loads((folder / "levels.json").read_text(encoding="utf-8"))
    with zipfile.ZipFile(folder / "pinball.zip") as held:
        assert held.namelist() == ["js/home_pinball.js", "sounds/home-flip-1.mp3", "sounds/home-flip-2.mp3"] and all(levels._FILE.match(name) for name in held.namelist())
    shop.packs = {"pinball": (folder / "pinball.zip").read_bytes()}
    monkeypatch.setattr(shop, "listed", lambda: signed)
    shop.codes[CODE]["levels"] = ["pinball"]
    api.post("/api/home/levels/redeem", {"code": CODE})
    assert open_ones(api) == (*info.FREE, "pinball")


# ── A level is there because of the list or because of its pack, never because of its card ──
def buy(api, shop, *names):
    shop.codes[CODE]["levels"] = list(names)
    return api.post("/api/home/levels/redeem", {"code": CODE})


def kept_list(shop, **other):
    """The list as it lies on this computer, changed and signed again."""
    said = {**json.loads(shop.listed()["list"]), **other}
    text = json.dumps(said)
    levels.LIST.write_text(json.dumps({"list": text, "sig": ed25519.b64(ed25519.sign(shop.maker, text.encode()))}), encoding="utf-8")


@pytest.mark.parametrize("what", ["without its card", "with a card that cannot be read", "without the level", "not there at all", "damaged"])
def test_a_level_that_is_here_stays_whatever_becomes_of_the_list(api, client, newest, what):
    buy(api, newest, "pinball")
    entry = next(entry for entry in json.loads(newest.listed()["list"])["levels"] if entry["id"] == "pinball")
    if what == "not there at all":
        levels.LIST.unlink()
    elif what == "damaged":
        levels.LIST.write_text("half of", encoding="utf-8")
    else:
        kept_list(newest, levels={"without its card": [{**entry, "card": None}], "with a card that cannot be read": [{**entry, "card": {**entry["card"], "texts": []}}], "without the level": []}[what])
    assert open_ones(api) == (*info.FREE, "pinball") and states(api)["pinball"] == "yours"
    api.post("/api/home/config", {"enabled": True, "deck": "pinball"})
    state = api.post("/api/home/new")["state"]
    assert (state["deck"], state["card"]) == ("pinball", {"name": "Pinball machine", "line": "", "told": "", "gifts": {}, "drawings": {}})
    assert client.get("/levels/home/pinball/js/home_pinball.js").status_code == 200


def test_a_pack_from_before_its_name_was_kept_is_called_by_its_id(api, newest):
    buy(api, newest, "pinball")
    file = levels.PACKS / "pinball" / "pack.json"
    held = json.loads(file.read_text(encoding="utf-8"))
    assert held.pop("name") == "Pinball machine"
    file.write_text(json.dumps(held), encoding="utf-8")
    levels.LIST.unlink()
    levels._seen["packs"] = object()                                            # the app was started anew
    assert api.get("/api/home/levels")["levels"][-1]["name"] == "Pinball"


@pytest.fixture
def workshop(newest, tmp_path, monkeypatch):
    """The owner's own copy: paid/home with a list of its own."""
    folder, there = tmp_path / "home", {}
    monkeypatch.setattr(levels, "WORKSHOP", folder)
    monkeypatch.setattr(levels, "_workshop_list", lambda: there)

    def made(level, place="cards", **other):
        write_card(folder / place, level, **other)
        there[level] = []
    made.folder = folder
    return made


@pytest.mark.parametrize("place", ["cards", "cards/apart"])
def test_a_level_that_is_still_being_made_can_be_tried_in_the_owners_copy(api, workshop, place):
    workshop("newest", place, name="The next one")
    assert open_ones(api)[-1] == "newest" and states(api)["newest"] == "yours"
    api.post("/api/home/config", {"enabled": True, "deck": "newest"})
    state = api.post("/api/home/new")["state"]
    assert state["deck"] == "newest" and state["card"]["name"] == "The next one" and state["card"]["gifts"]["sock"][0] == "Rubber ring in the brushes"


def test_in_the_owners_copy_the_card_that_is_being_written_comes_before_the_one_in_the_list(api, client, workshop):
    assert look(api)[-1]["line"] == "Between bumpers and flippers"
    workshop("pinball", line="Under the glass", gifts={"sock": ["A spring", "testring"]})
    (workshop.folder / "cards" / "pinball.webp").write_bytes(PICTURE + b" of today")
    shown = api.get("/api/home/levels")["levels"][-1]
    assert shown["line"] == "Under the glass" and client.get(shown["picture"]).data == PICTURE + b" of today"
    with app.app_context():
        assert levels.about("pinball")["card"]["gifts"] == {"sock": ["A spring", "testring", None, None]} and levels.face("pinball")["picture"] == shown["picture"]


def test_many_cards_in_the_owners_copy_are_read_once(api, workshop, monkeypatch):
    for n in range(100):
        workshop(f"made{n}", name=f"Level {n}")
    assert {level["name"] for level in api.get("/api/home/levels")["levels"] if "name" in level} == {f"Level {n}" for n in range(100)}
    monkeypatch.setattr(levels.levels_cards, "draw_up", lambda *_: pytest.fail("read again"))
    assert len(api.get("/api/home/levels")["levels"]) == len(home.DECKS) + 100


# ── The new form: the list has the name alone, the website the words and the pack the card ──
def packed(shop, level="teapot", card=None, **files):
    """The pack of a level in the new form: with its card and its picture."""
    shop.pack(level, {f"js/home_{level}.js": b"1", "look/card.json": json.dumps(card or shop.whole).encode(), "look/card.webp": PICTURE, **files})


@pytest.fixture
def apart(shop, tmp_path, at_once):
    """The shop has two levels in the new form. The website has their words in German and in English."""
    said = {"name": NEW["teapot"][0], "line": NEW["teapot"][1], "told": NEW["teapot"][2], "gifts": {"sock": ["Sugar in the brushes", "sugar"]}, "drawings": {"sugar": "<path/>"},
            "words": {"de": dict(zip([*NEW["teapot"], "Sugar in the brushes"], [*GERMAN["teapot"], "Zucker in den Bürsten"])), "fr": dict(zip([*NEW["teapot"], "Sugar in the brushes"], ["Théière", "Dans la théière", "Du thé partout.", "Du sucre"]))}}
    folder = tmp_path / "cards"
    folder.mkdir()
    (folder / "teapot.json").write_text(json.dumps(said), encoding="utf-8")
    (folder / "teapot.webp").write_bytes(PICTURE)
    shop.whole = levels_cards.draw_up(folder, "teapot")
    packed(shop)
    packed(shop, "harbour")
    shop.words("en", 7, NEW)
    shop.words("de", 7, GERMAN)
    return shop


def speak(api, language, audience=""):
    api.post("/api/i18n", {"language": language, "audience": audience})


def shown(api, level="teapot"):
    said = next(one for one in api.get("/api/home/levels")["levels"] if one["id"] == level)
    return [said["name"], said["line"], said["told"]]


def test_the_rows_of_a_words_file_are_looked_at_one_by_one():
    good = {"v": 1, "n": 3, "words": "de", "levels": {"teapot": ["Teekanne", "Eine Zeile", "x" * 600], "harbour": ["Hafen", "Noch eine", "Und mehr"]}}
    assert levels_cards.read_words(good, "de") == good["levels"]
    for row in (["Teekanne", "Eine Zeile"], ["Teekanne", "Eine Zeile", "x" * 601], ["Teekanne", " ", "x"], ["Teekanne", None, "x"], "abc", {"0": "a"}, None):
        assert levels_cards.read_words({**good, "levels": {**good["levels"], "teapot": row}}, "de") == {"harbour": good["levels"]["harbour"]}
    assert levels_cards.read_words({**good, "levels": {"../teapot": good["levels"]["teapot"], "harbour": good["levels"]["harbour"]}}, "de") == {"harbour": good["levels"]["harbour"]}
    for wrong in ({**good, "levels": []}, {**good, "levels": None}, {**good, "words": {"de": "mark"}}, [], None, "de"):
        assert levels_cards.read_words(wrong, "de") == {}
    assert levels_cards.read_words(good, "fr") == {}


def test_a_level_in_the_new_form_is_shown_bought_and_played(api, client, apart, opened):
    speak(api, "de")
    assert opened() is True and shown(api) == GERMAN["teapot"] and shown(api, "harbour") == GERMAN["harbour"]
    level = api.get("/api/home/levels")["levels"][-2]
    assert (level["state"], level["ready"], level["picture"]) == ("locked", False, "https://vacuumadventure.com/media/levels/teapot.webp")
    assert client.get("/levels/home/teapot/picture").status_code == 404 and client.get("/levels/home/teapot/look/card.json").status_code == 404
    buy(api, apart, "teapot")
    apart.reachable = False                                                     # from here on without a connection
    level = api.get("/api/home/levels")["levels"][-2]
    assert level["ready"] and client.get(level["picture"]).data == PICTURE and client.get(level["picture"]).mimetype == "image/webp"
    speak(api, "de", "fr")
    api.post("/api/home/config", {"enabled": True, "deck": "teapot"})
    card = api.post("/api/home/new")["state"]["card"]
    assert card == {"name": "Théière", "line": "Dans la théière", "told": "Du thé partout.", "gifts": {"sock": ["Du sucre", "sugar", None, None]}, "drawings": {"sugar": "<path/>"}}
    brought = api.get("/levels/home/teapot/scripts")
    assert brought["card"] == card and brought["scripts"] == ["js/home_teapot.js"] and "card" not in api.get("/levels/home/garden/scripts")
    with app.app_context():
        assert levels.face("teapot") == {"picture": level["picture"], "name": "Théière"} and levels.face("teapot", "de")["name"] == "Teekanne"


def test_a_damaged_card_in_the_pack_takes_the_words_of_the_gifts_and_nothing_else(api, apart, opened):
    speak(api, "de")
    opened()
    buy(api, apart, "teapot")
    file = levels.PACKS / "teapot" / "look" / "card.json"
    file.write_bytes(file.read_bytes()[:200])
    api.post("/api/home/config", {"enabled": True, "deck": "teapot"})
    state = api.post("/api/home/new")["state"]
    assert state["deck"] == "teapot" and state["card"] == {**dict(zip(("name", "line", "told"), GERMAN["teapot"])), "gifts": {}, "drawings": {}}
    file.write_text("{}", encoding="utf-8")
    assert api.post("/api/home/new")["state"]["card"]["gifts"] == {}


def test_a_level_without_words_in_a_language_says_it_as_well_as_it_can(api, apart, opened):
    """The file of the language, else the card in the pack, which has all of them, else the English file, else the English name."""
    del apart.marks["de"], apart.site["de"]
    apart.site["en"] = b"not yet"
    speak(api, "de")
    opened()
    assert "words/en.json" in apart.asked and "words/de.json" not in apart.asked and shown(api) == ["Teapot", "", ""]
    apart.words("en", 7, NEW)
    levels._seen["asked"].clear()
    opened()
    assert shown(api) == NEW["teapot"] and shown(api, "harbour") == NEW["harbour"]
    buy(api, apart, "teapot")
    assert shown(api) == GERMAN["teapot"] and shown(api, "harbour") == NEW["harbour"]
    apart.words("de", 1, {"teapot": ["Teekännchen", *GERMAN["teapot"][1:]]})
    levels._seen["looked"] = False
    opened()
    assert shown(api)[0] == "Teekännchen"


def test_the_card_in_the_list_comes_before_the_words_of_the_website(api, newest, opened):
    """The first levels that came after the app keep their card in the list, for the apps that are out there."""
    newest.words("en", 1, {"pinball": ["Another name", "Another line", "Another text"]})
    opened()
    assert shown(api, "pinball")[:2] == ["Pinball machine", "Between bumpers and flippers"]


@pytest.mark.parametrize("damage", [b"\xff\xfe\x00\x80", b"\x89PNG\r\n", b"[]", b"7", b"null", b'"text"', b"[" * 200_000, b'{"list": 7, "sig": 7}', b'{"list": "[]", "sig": ""}', b"{}"])
def test_a_list_that_is_no_list_any_more_is_written_anew(api, newest, opened, damage):
    """A drive that was full or taken out leaves anything there, also what is no text."""
    opened()
    levels.LIST.write_bytes(damage)
    assert "pinball" not in states(api) and tuple(states(api)) == home.DECKS
    levels._seen["looked"] = False
    opened()
    assert "pinball" in states(api) and levels._checked(json.loads(levels.LIST.read_bytes()))


@pytest.mark.parametrize("said", [[], [1], "levels", 7, {"list": 7}, {"list": [], "sig": {}}, {"list": "[]", "sig": "x"}])
def test_a_shop_that_answers_nonsense_is_no_list_either(api, shop, monkeypatch, said):
    monkeypatch.setattr(shop, "listed", lambda: said)
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    with app.app_context():
        with pytest.raises(levels.ShopError):
            levels._catalogue()
        assert not levels.LIST.exists()


def test_two_levels_may_use_the_same_name_for_a_drawing_of_their_own():
    """The thing a gift brings is drawn by the level that runs, and the app's own drawings stay whatever a level calls its own."""
    if not shutil.which("node"):
        pytest.skip("Node.js is not installed")
    script = """
      const fs = require("fs"), window = {}, made = []; class Image { constructor() { made.push(this); } }
      new Function("window", "document", "Image", fs.readFileSync("static/js/art.js", "utf8"))(window, { addEventListener() {} }, Image);
      const ART = window.ART, many = ART.names.length, own = ART.svg("coin"), shows = (name) => /<(path|circle) d="(\\w+)"/.exec(ART.svg(name))?.[2], drawn = (name) => decodeURIComponent(ART.image(name).src).includes('d="' + shows(name) + '"');
      const out = [];
      ART.learn("madeup", '<path d="first"/>'); out.push(shows("madeup"), drawn("madeup"));
      ART.learn("madeup", '<path d="second"/>'); out.push(shows("madeup"), drawn("madeup"));
      const before = ART.image("madeup"); ART.learn("madeup", '<path d="second"/>'); out.push(ART.image("madeup") === before);
      ART.learn("coin", '<path d="mine"/>'); out.push(ART.svg("coin").replace(/tn\\w+/g, "") === own.replace(/tn\\w+/g, "") || !ART.svg("coin").includes("mine"), ART.names.length - many);
      console.log(JSON.stringify(out));
    """
    done = subprocess.run(["node", "-e", script], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    assert done.returncode == 0, done.stderr
    assert json.loads(done.stdout) == ["first", True, "second", True, True, True, 1]


# ── How the words come ──
def test_the_words_come_also_when_the_shop_does_not_answer(api, apart, opened, monkeypatch):
    """The website is another place than the shop: another language, or files that are gone, do not have to wait for it."""
    opened()
    real = apart.get
    monkeypatch.setattr(levels.requests, "get", lambda url, **more: real(url, **more) if url.startswith(info.MEDIA) else (_ for _ in ()).throw(requests.ConnectionError("no line")))
    levels._seen["looked"] = False
    speak(api, "de")
    opened()
    assert shown(api) == GERMAN["teapot"]


def test_todays_list_asks_the_website_for_nothing(api, newest, opened):
    opened()
    opened()
    assert newest.asked == ["list"]


def test_words_are_fetched_once_and_told_once(api, apart, opened, monkeypatch):
    told = []
    monkeypatch.setattr(levels, "tell", lambda: told.append(next([level["name"], level["line"], level["told"]] for level in levels.public()["levels"] if level["id"] == "teapot")))
    speak(api, "de")
    assert opened() is True
    assert apart.asked == ["list", "words/de.json"] and told == [["Teapot", "", ""], GERMAN["teapot"]]        # first the levels, then what they are called
    levels._seen["looked"] = False
    assert opened() is True and apart.asked[2:] == ["list"] and len(told) == 3                         # nothing new: only the list is told
    assert opened() is False and len(told) == 3
    apart.words("de", 6, {"teapot": NEW["teapot"]})                                                          # what comes is older, so it is not kept
    levels._seen["looked"] = False
    assert opened() is True and apart.asked[-2:] == ["list", "words/de.json"] and told[3:] == [GERMAN["teapot"]]


def test_another_language_only_needs_the_website(api, apart, opened):
    opened()
    assert shown(api) == NEW["teapot"]
    speak(api, "en", "de")
    apart.asked.clear()
    assert opened() is False and apart.asked == ["words/de.json"]
    with app.app_context():
        assert levels.face("teapot")["name"] == "Teekanne"
    assert shown(api) == NEW["teapot"]


@pytest.mark.parametrize("trouble", ["not reached", "not there", "of yesterday"])
def test_six_looks_are_one_fetch_when_the_words_do_not_come(api, apart, opened, monkeypatch, trouble):
    if trouble == "not there":
        apart.site.clear()
    elif trouble == "of yesterday":                                             # somebody uploaded the list and forgot the website
        apart.words("en", 6, {"harbour": NEW["harbour"]}, listed=False)
    real, broken = apart.get, [trouble == "not reached"]

    def get(url, **more):
        if url.startswith(info.MEDIA) and broken[0]:
            apart.asked.append(url[len(info.MEDIA):])
            raise requests.ConnectionError("no line")
        return real(url, **more)
    monkeypatch.setattr(levels.requests, "get", get)
    for _ in range(6):
        opened()
    assert apart.asked == ["list", "words/en.json"] and shown(api) == ["Teapot", "", ""]
    assert (shown(api, "harbour") == NEW["harbour"]) is (trouble == "of yesterday")                     # better than nothing
    broken[0] = False
    apart.words("en", 7, NEW)
    monkeypatch.setattr(levels, "clock", lambda: NOW + levels.LOOK_EVERY)
    for _ in range(6):
        opened()
    assert apart.asked == ["list", "words/en.json"] * 2 and shown(api) == NEW["teapot"]


def test_the_next_words_may_come_a_moment_after_the_last_ones(api, apart, opened):
    """The hour is only for a language whose words did not come."""
    opened()
    apart.words("en", 8, {"teapot": ["New pot", *NEW["teapot"][1:]]})
    levels._seen["looked"] = False
    opened()
    assert shown(api)[0] == "New pot"


@pytest.mark.parametrize("what", ["half of it", "forged", "of another language", "a list", "no table", "nothing", "a page", "too deep"])
def test_a_words_file_that_is_not_right_is_not_kept_and_the_old_one_stays(api, apart, opened, monkeypatch, what):
    opened()
    before = levels._words_file("en").read_bytes()
    fresh = apart.words("en", 8, {"teapot": ["Bad", "Bad", "Bad"]})
    forged = json.loads(fresh)
    apart.site["en"] = {"half of it": fresh[:len(fresh) // 2], "forged": json.dumps({**forged, "list": forged["list"].replace("Bad", "Evil")}).encode(), "of another language": apart.site["de"], "a list": json.dumps(apart.listed()).encode(), "nothing": b"", "a page": b"[1]", "too deep": b"[" * 200_000}.get(what, fresh)
    if what == "no table":
        apart.words("en", 8, [["teapot", "Bad", "Bad"]])
    levels._seen["looked"] = False
    opened()
    assert apart.asked.count("words/en.json") == 2 and shown(api) == NEW["teapot"] and levels._words_file("en").read_bytes() == before
    assert sorted(path.name for path in levels.LIST.parent.iterdir() if path.is_file()) == ["list.json", "words-en.json"]


def test_an_older_words_file_never_takes_the_place_of_a_newer_one(api, apart, opened):
    """Somebody uploads the website from an older copy: the file is signed, but a level would lose its name again."""
    opened()
    apart.words("en", 6, {"harbour": NEW["harbour"]})
    levels._seen["looked"] = False
    opened()
    assert apart.asked.count("words/en.json") == 2 and shown(api) == NEW["teapot"]
    apart.words("en", 7, {"teapot": ["Pot of today", *NEW["teapot"][1:]]})                                 # the same number: only an older one is refused
    levels._seen.update(looked=False, asked={})
    opened()
    assert shown(api)[0] == "Pot of today"


def test_words_that_are_newer_than_the_list_are_taken(api, apart, opened):
    apart.words("en", 8, {**NEW, "teapot": ["Pot of tomorrow", *NEW["teapot"][1:]]}, listed=False)          # the website goes online before the list
    opened()
    assert shown(api)[0] == "Pot of tomorrow"


@pytest.mark.parametrize("damage", [lambda data: data.replace(b"Inside", b"Beside"), lambda data: data[:-20], lambda data: b""])
def test_a_kept_words_file_that_was_damaged_comes_again(api, apart, opened, damage):
    """Also when its signature can still be read: only a file that is right as a whole counts."""
    opened()
    file = levels._words_file("en")
    file.write_bytes(damage(file.read_bytes()))
    assert shown(api) == ["Teapot", "", ""]
    assert opened() is False and shown(api) == NEW["teapot"] and apart.asked == ["list", "words/en.json", "words/en.json"]


def test_only_one_asks_the_website_at_a_time_and_the_other_does_not_wait(api, apart, opened, monkeypatch):
    real, meanwhile = apart.get, []

    def get(url, **more):
        if url.endswith("en.json"):
            before = [*apart.asked]
            meanwhile.append((opened(), levels._fetch_words(), apart.asked == before))                  # somebody looks at the levels while the first words are coming
        return real(url, **more)
    monkeypatch.setattr(levels.requests, "get", get)
    speak(api, "en", "de")
    assert opened() is True and meanwhile == [(False, False, True)]
    assert apart.asked == ["list", "words/en.json", "words/de.json"] and shown(api) == NEW["teapot"] and not levels._reading.locked()


def test_words_there_is_no_space_for_stop_nothing(api, apart, opened, monkeypatch):
    real = levels._store
    monkeypatch.setattr(levels, "_store", lambda file, data: real(file, data) if file == levels.LIST else (_ for _ in ()).throw(OSError(28, "No space left on device")))
    assert opened() is True and shown(api) == ["Teapot", "", ""] and levels._reading.acquire(blocking=False)
    levels._reading.release()


def test_words_come_although_a_pack_does_not(api, apart, monkeypatch):
    apart.packs["teapot"], listed = b"half of it", apart.listed()
    monkeypatch.setattr(apart, "listed", lambda: listed)
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    buy(api, apart, "teapot")
    apart.packs["teapot"] = b"another one"
    with app.app_context(), pytest.raises(levels.ShopError, match="whole"):
        levels.fetch_missing()
    assert shown(api) == NEW["teapot"]


@pytest.fixture
def slow_website(monkeypatch):
    """A website on this computer that sends one sign now and then and is never done. How long it may take: a second."""
    over = threading.Event()

    class Door(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            while not over.wait(.05):
                try:
                    self.wfile.write(b" ")
                    self.wfile.flush()
                except OSError:
                    return

        def log_message(self, *_):
            pass
    monkeypatch.setattr(levels.threading, "Thread", THREAD)                     # as in the app: beside each other
    server = ThreadingHTTPServer(("127.0.0.1", 0), Door)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(info, "MEDIA", f"http://127.0.0.1:{server.server_port}/")
    monkeypatch.setattr(levels, "WORDS_WITHIN", 1)
    yield
    over.set()
    server.shutdown()
    server.server_close()
    assert levels._reading.acquire(timeout=20), "whoever still reads is done now"
    levels._reading.release()


ASK, THREAD = requests.get, threading.Thread


def test_a_website_that_is_never_done_holds_no_level_back(api, apart, slow_website, monkeypatch):
    shop = apart.get
    monkeypatch.setattr(levels.requests, "get", lambda url, **more: ASK(url, **more) if url.startswith(info.MEDIA) else shop(url, **more))
    monkeypatch.setattr(levels, "WORDS_WITHIN", 30)
    buy(api, apart, "teapot")
    assert "teapot" in open_ones(api) and levels._reading.locked()                 # the words are still on their way
    apart.codes[CODE]["levels"].append("harbour")
    api.post("/api/home/levels/refresh")
    assert "harbour" in open_ones(api) and levels._reading.locked()


def test_a_website_has_so_much_time_and_no_more(apart, slow_website, monkeypatch):
    monkeypatch.setattr(levels.requests, "get", ASK)
    began = time.monotonic()
    assert levels._from_website("words/en.json") is None and time.monotonic() - began < 5


def test_a_website_that_sends_too_much_is_not_listened_to(apart, monkeypatch):
    size = len(apart.site["en"])
    monkeypatch.setattr(levels, "MOST_JSON", size)
    assert levels._from_website("words/en.json") == apart.site["en"]
    monkeypatch.setattr(levels, "MOST_JSON", size - 1)
    assert levels._from_website("words/en.json") is None and levels._from_website("words/xx.json") is None


# ── Very many levels ──
def test_the_packs_are_only_looked_through_when_something_changed(api, shop, monkeypatch):
    buy(api, shop, "all")
    for n in range(300):
        shop.pack(f"made{n}", {f"js/home_made{n}.js": b"1"})
    api.post("/api/home/levels/refresh")
    assert len(open_ones(api)) == len(home.DECKS) + 300
    read, real = [], Path.read_text
    monkeypatch.setattr(Path, "read_text", lambda self, **how: (read.append(self.parent.name) if self.name == "pack.json" else None) or real(self, **how))
    monkeypatch.setattr(levels, "_stamp", lambda *files, real=levels._stamp: (read.extend(file.parent.name for file in files if file.name == "pack.json")) or real(*files))
    assert len(open_ones(api)) == len(home.DECKS) + 300 and len(api.get("/api/home/levels")["levels"]) == len(home.DECKS) + 300 and read == []


@pytest.fixture
def coarse(monkeypatch):
    """A drive whose folders do not say when something in them was changed."""
    real = Path.stat

    def stat(self, **how):
        there = real(self, **how)
        return type("There", (), {"st_mtime_ns": 5, "st_size": there.st_size, "st_mode": there.st_mode, "st_mtime": 5.0})() if self == levels.PACKS else there
    monkeypatch.setattr(Path, "stat", stat)


def test_what_the_app_does_with_the_packs_is_seen_at_once_on_every_drive(api, client, shop, coarse):
    buy(api, shop, "japan")
    assert "japan" in open_ones(api)
    sum_of = lambda: levels._pack("japan")["sha256"]                            # noqa: E731
    before = sum_of()
    shop.pack("japan", {"js/home_japan.js": b"better"})
    api.post("/api/home/levels/refresh")
    assert sum_of() != before
    shop.codes[CODE]["levels"].append("moon")
    api.post("/api/home/levels/refresh")
    assert open_ones(api) == ("living", "garden", "japan", "moon")
    api.post("/api/home/levels/release")
    assert levels._packs() == {} and open_ones(api) == info.FREE


def test_levels_that_were_given_back_are_gone_although_a_page_reads_one(api, shop, in_use):
    """Windows leaves the folder there then, and nothing in it looks as if it had changed."""
    buy(api, shop, "japan")
    in_use[levels.PACKS / "japan" / "js" / "home_japan.js"] = 10 ** 6
    api.post("/api/home/levels/release")
    assert levels._packs() == {} and "japan" not in [level["id"] for level in api.get("/api/home/levels")["levels"] if level["ready"]]


def test_a_pack_that_cannot_be_read_for_a_moment_is_not_forgotten(api, shop, monkeypatch):
    """A virus scanner on Windows holds it: nothing in the folder changes afterwards, and the level must come back all the same."""
    buy(api, shop, "japan", "moon")
    real, held = levels._read_pack, [True]

    def read(file, *changed):
        if held[0] and "japan" in file:
            raise PermissionError(13, "in use", file)
        return real(file, *changed)
    monkeypatch.setattr(levels, "_read_pack", read)
    levels._seen["packs"] = object()
    assert open_ones(api) == ("living", "garden", "moon")
    held[0] = False
    assert open_ones(api) == ("living", "garden", "japan", "moon")


@pytest.mark.parametrize("written", ["", "[]", "5", '{"engine": 1', "null"])
def test_a_damaged_pack_takes_no_other_one_with_it(api, shop, written):
    buy(api, shop, "japan", "moon")
    (levels.PACKS / "japan" / "pack.json").write_text(written, encoding="utf-8")
    levels._seen["packs"] = object()
    assert open_ones(api) == ("living", "garden", "moon") and states(api)["japan"] == "yours"
    api.post("/api/home/levels/refresh")
    assert "japan" in open_ones(api)                                            # and it is fetched anew


def test_what_was_bought_is_worked_out_once_for_all_levels(api, shop, monkeypatch):
    buy(api, shop, "all")
    asked, real = [], levels.bought
    monkeypatch.setattr(levels, "bought", lambda: asked.append(1) or real())
    with app.app_context():
        assert len(levels._wanted()) == len(home.DECKS) - 2 and asked == [1]


def test_a_shop_that_gives_nothing_more_today_is_left_alone_until_tomorrow(api, shop, monkeypatch):
    real, calls = shop.answer, []

    def answer(data):
        calls.append(data["action"])
        return (429, {"code": "rate_limited", "error": "too much"}) if calls.count("level") > 2 and data["action"] == "level" else real(data)
    monkeypatch.setattr(shop, "answer", answer)
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    buy(api, shop, "all")
    with app.app_context():
        with pytest.raises(levels.ShopError, match="enough for today"):
            levels.fetch_missing()
        assert calls.count("level") == 3 and levels.public()["busy"]["error"].startswith("That was enough for today.")
        assert levels.keep_up() is False and calls.count("level") == 3
        calls.clear()
        monkeypatch.setattr(levels, "clock", lambda: NOW + levels.CHECK_EVERY)
        monkeypatch.setattr(shop, "answer", real)
        assert levels.keep_up() is True and levels.playable() == home.DECKS


def test_a_refusal_after_another_mistake_counts_as_well(api, shop, monkeypatch):
    listed, real, calls = shop.listed(), shop.answer, []
    monkeypatch.setattr(shop, "listed", lambda: listed)
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    monkeypatch.setattr(levels, "TRIES", 1)
    buy(api, shop, "all")

    def answer(data):
        calls.append(data["action"])
        return real(data) if data["action"] != "level" else (200, b"half of it") if calls.count("level") == 1 else (429, {"code": "rate_limited"})
    monkeypatch.setattr(shop, "answer", answer)
    with app.app_context():
        with pytest.raises(levels.ShopError, match="did not arrive whole"):
            levels.fetch_missing()
        assert calls.count("level") == 2 and levels.keep_up() is False


def test_a_shop_that_does_not_even_give_its_list_is_left_alone_too(api, shop, monkeypatch):
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    buy(api, shop, "all")
    monkeypatch.setattr(levels.requests, "get", lambda *_args, **_more: shop.asked.append("list") or Answer(429, b'{"ok": false, "code": "rate_limited"}'))
    with app.app_context():
        with pytest.raises(levels.ShopError, match="enough for today"):
            levels.keep_up()
        asked = len(shop.asked)
        assert levels.keep_up() is False and len(shop.asked) == asked


@pytest.mark.parametrize("many, most", [(5, 6), (50, 51), (51, 52), (200, 52), (999, 52)])
def test_the_pages_are_not_told_about_every_one_of_very_many_levels(api, shop, monkeypatch, many, most):
    shop.packs = {}
    for n in range(many):
        shop.pack(f"made{n}", {f"js/home_made{n}.js": b"1"})
    told, loaded = [], []
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    buy(api, shop, "all")
    monkeypatch.setattr(levels, "tell", lambda: told.append(dict(levels._busy)))
    monkeypatch.setattr(levels, "_download", lambda level, _entry: loaded.append(level))
    with app.app_context():
        assert levels.fetch_missing() == many
    assert len(loaded) == many and len(told) <= most and told[0]["of"] == many and told[-1]["level"] == ""
    if many <= 50:
        assert [one["level"] for one in told[:-1]] == loaded                    # each of them, as before


def test_a_level_somebody_bought_only_needs_its_own_space(api, shop):
    """Whoever has 1 GB left still gets what they have paid for, on a new installation too, where the folder of the packs is not there yet."""
    shop.free = 10 ** 9
    assert not levels.PACKS.exists()
    buy(api, shop, "japan")
    assert "japan" in open_ones(api)
    shop.pack("japan", {"js/home_japan.js": b"better"})
    before = levels._pack("japan")["sha256"]
    api.post("/api/home/levels/refresh")
    assert levels._pack("japan")["sha256"] != before


def test_every_level_there_is_today_still_comes_to_a_small_drive(api, shop):
    shop.free = 10 ** 9
    buy(api, shop, "all")
    assert open_ones(api) == home.DECKS


def test_a_download_without_space_asks_for_nothing_and_says_so(api, shop, monkeypatch):
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    buy(api, shop, "all")
    shop.free = 10 ** 6
    with app.app_context():
        with pytest.raises(levels.ShopError, match="enough space on this computer"):
            levels.fetch_missing()
        assert "level" not in shop.asked and levels.public()["busy"]["error"] == levels.NO_ROOM
        asked = len(shop.asked)
        assert levels.keep_up() is False and len(shop.asked) == asked           # the list is not fetched again every half hour
        shop.free = 10 ** 12
        monkeypatch.setattr(levels, "clock", lambda: NOW + levels.CHECK_EVERY)
        assert levels.keep_up() is True and levels.playable() == home.DECKS


def test_very_many_levels_do_not_fill_the_drive_but_what_was_bought_by_name_comes(api, shop, monkeypatch):
    for n in range(levels.MANY):
        shop.pack(f"made{n}", {f"js/home_made{n}.js": b"1"})
    shop.member_until, shop.codes[CODE]["member"] = NOW + 31 * 86400, True
    asked, real = [], shop.answer
    monkeypatch.setattr(shop, "answer", lambda data: asked.append(data.get("id")) or real(data))
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    buy(api, shop, "moon", "made7")
    api.post("/api/home/levels/refresh")
    asked.clear()
    levels._seen["failed"]["moon"] = 1                                          # what failed before comes last, and comes all the same
    shop.free = 10 ** 9
    with app.app_context():
        with pytest.raises(levels.ShopError, match="enough space"):
            levels.fetch_missing()
        assert [level for level in asked if level] == ["made7", "moon"] and levels.playable() == ("living", "garden", "moon", "made7")
        levels._download("japan", levels._catalogue()["japan"])                 # one of the membership that is here already
        shop.pack("japan", {"js/home_japan.js": b"better"})
        asked.clear()
        with pytest.raises(levels.ShopError, match="enough space"):
            levels.fetch_missing()
        assert [level for level in asked if level] == ["japan"]                 # gets better all the same
        shop.free = 10 ** 12
        asked.clear()
        levels.fetch_missing()
        assert len(asked) == len(home.DECKS) - 2 + levels.MANY - 3 and len(levels.playable()) == len(home.DECKS) + levels.MANY


def test_a_drive_that_does_not_say_how_much_is_free_is_tried(api, shop, monkeypatch):
    monkeypatch.setattr(levels.shutil, "disk_usage", lambda _path: (_ for _ in ()).throw(OSError("not supported")))
    buy(api, shop, "all")
    assert open_ones(api) == home.DECKS


# ── What happens while a long download runs ──
@pytest.fixture
def slow(api, shop, monkeypatch):
    """Forty levels that take their time: slow.during[n] is done while the shop gives the n-th one, and slow.click is a page that asks for something
    meanwhile. slow() loads, and slow.asked says which levels the shop was asked for."""
    shop.packs, names = {}, [f"made{n:02}" for n in range(40)]
    for name in names:
        shop.pack(name, {f"js/home_{name}.js": b"1"})
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    real = shop.answer

    def answer(data):
        if data["action"] == "level":
            run.asked.append(data["id"])
            if happens := run.during.pop(len(run.asked), None):                 # in a thread of its own, like everything that a page asks for
                with ThreadPoolExecutor(1) as click:
                    click.submit(happens).result()
        return real(data)
    monkeypatch.setattr(shop, "answer", answer)

    def run():
        with app.app_context():
            return levels.fetch_missing()
    run.asked, run.during, run.names, run.click = [], {}, names, lambda action, **data: app.test_client().post("/api/home/levels/" + action, json=data)
    return run


def test_what_is_given_back_during_a_download_is_not_asked_for_any_more(api, shop, slow):
    buy(api, shop, "all")
    slow.during[3] = lambda: (shop.codes[CODE]["owners"].clear(), slow.click("release"))
    slow()
    assert len(slow.asked) == 3 and open_ones(api) == info.FREE
    assert not levels.PACKS.exists() or list(levels.PACKS.iterdir()) == []                              # the one that was on its way has no place here any more
    assert api.get("/api/home/levels")["busy"]["error"] == ""


@pytest.mark.parametrize("how", ["the key has run out", "the shop knows of no membership any more"])
def test_a_membership_that_ends_during_a_download_ends_the_download(api, shop, slow, monkeypatch, how):
    shop.member_until, shop.codes[CODE]["member"] = NOW + 86400, True
    buy(api, shop, "made07", "made30")
    end = {"the key has run out": lambda: monkeypatch.setattr(levels, "clock", lambda: NOW + 2 * 86400), "the shop knows of no membership any more": lambda: shop.codes[CODE].update(member=False, levels=["made07"])}[how]
    slow.during[5] = lambda: (end(), monkeypatch.setattr(shop, "member_until", 0))
    if how == "the key has run out":
        slow()
        assert len(slow.asked) == 5 and api.get("/api/home/levels")["busy"]["error"] == ""
    else:                                                                                           # the key is still good, but the shop does not take it: the pages say so once
        monkeypatch.setattr(levels, "paid_until", lambda key: NOW + 86400 if key else 0)
        real = shop.answer
        monkeypatch.setattr(shop, "answer", lambda data: (slow.asked.append(data["id"]), (403, {"error": "this key is not valid here"}))[1] if data["action"] == "level" and len(slow.asked) >= 5 else real(data))
        with pytest.raises(levels.ShopError):
            slow()
        assert len(slow.asked) <= 9 and "not valid here" not in api.get("/api/home/levels")["busy"]["error"]
        with app.app_context():
            assert levels.keep_up() is False                                                         # and the next half hour asks for none of them
    assert {"made07", "made30"} <= set(levels._packs())                                              # what was bought by its name came first


def test_a_shop_that_refuses_what_it_calls_ours_is_not_asked_for_all_the_rest(api, shop, slow, monkeypatch):
    buy(api, shop, "all")
    real = shop.answer
    monkeypatch.setattr(shop, "answer", lambda data: (real(data), (403, {"code": "not_covered", "error": "nothing covers this level"}))[1] if data["action"] == "level" else real(data))
    with pytest.raises(levels.ShopError, match="does not have this yet"):
        slow()
    assert slow.asked == ["made00", "made00", "made01", "made02"] and shop.asked.count("levels") == 2  # once more after the shop was asked what this installation has
    with app.app_context():
        assert levels.keep_up() is False


def test_one_level_the_shop_refuses_by_mistake_does_not_keep_the_others_back(api, shop, slow, monkeypatch):
    buy(api, shop, "all", "made20")
    real = shop.answer
    monkeypatch.setattr(shop, "answer", lambda data: (real(data), (403, {"code": "not_covered", "error": "nothing covers this level"}))[1] if data["action"] == "level" and data["id"] == "made20" else real(data))
    with pytest.raises(levels.ShopError, match="does not have this yet"):
        slow()
    assert slow.asked[:2] == ["made20", "made20"] and len(slow.asked) == 41 and len(levels._packs()) == 39


def test_what_is_bought_during_a_download_comes_next(api, shop, slow):
    shop.member_until, shop.codes[CODE]["member"] = NOW + 86400, True
    api.post("/api/home/levels/redeem", {"code": CODE})
    shop.codes[SECOND]["levels"] = ["made33"]
    shop.pack("brandnew", {"js/home_brandnew.js": b"1"})
    new = shop.packs.pop("brandnew")

    def later():
        shop.packs["brandnew"] = new                                                                 # the shop has got it since the download began
        shop.codes[SECOND]["levels"].append("brandnew")
        slow.click("redeem", code=SECOND)
    slow.during[4] = later
    assert slow() == 41
    assert set(slow.asked[4:6]) == {"made33", "brandnew"} and len(slow.asked) == len(set(slow.asked)) == 41


def test_a_level_somebody_wants_now_comes_first(api, shop, slow):
    """The shop gives only so many a day: the one the player has clicked on is the next one, whatever it is."""
    buy(api, shop, "all")
    slow.during[2] = lambda: slow.click("refresh", level="made37")
    slow.during[6] = lambda: slow.click("refresh", level="made21")
    for nonsense in ({"level": "nosuchlevel"}, {"level": ["made01"]}, {"level": {}}, {}):
        api.post("/api/home/levels/refresh", nonsense)
    slow()
    assert slow.asked[2] == "made37" and slow.asked[6] == "made21" and len(slow.asked) == 40


def test_a_level_that_failed_is_tried_again_at_once_when_somebody_wants_it(api, shop, slow, monkeypatch):
    buy(api, shop, "all")
    real, half = shop.answer, []
    monkeypatch.setattr(shop, "answer", lambda data: (real(data), half.append(data["id"]), (200, b"half"))[2] if data["action"] == "level" and not half else real(data))
    slow.during[3] = lambda: slow.click("refresh", level=half[0])
    with pytest.raises(levels.ShopError, match="whole"):
        slow()
    assert slow.asked[3] == half[0] == slow.asked[0] and len(slow.asked) == 41 and half[0] in levels._packs()


def test_the_newest_levels_come_first(api, shop, slow):
    """A new installation with a thousand levels gets them in a week: what is new today must not be the last of them."""
    shop.since = {"made39": "2026-12-20", "made20": "2026-12-28", "made05": "2026-12-24"}
    buy(api, shop, "all", "made11")
    slow()
    assert slow.asked[:4] == ["made11", "made20", "made05", "made39"] and slow.asked[4:] == [name for name in slow.names if name not in slow.asked[:4]]


# ── The packing script and the two forms of a level ─────────────────────────
LANGUAGES = ("en", *sorted(path.stem for path in (ROOT / "static" / "i18n").glob("[a-z]*.json")))


@pytest.fixture
def bench(shop, tmp_path, monkeypatch):
    """The packing script over a private folder made up for the test: the app knows "attic", the list has the card of "lantern", and what is made later
    has its card in cards/apart. The key is the app's."""
    spec = importlib.util.spec_from_file_location("home_levels", ROOT / "scripts" / "home_levels.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    paid, folder, key, known = tmp_path / "paid" / "home", tmp_path / "packs", tmp_path / "key", tmp_path / "info.py"
    (paid / "js").mkdir(parents=True)
    (paid / "shop.json").write_text(json.dumps({"member": "4 €", "standalone": "", "offers": [{"id": "one", "levels": 1, "price": "3 €", "kofi": "one1one1on"}]}), encoding="utf-8")
    key.write_text(ed25519.b64(shop.maker))
    known.write_text(f'PACK_KEY = "{ed25519.b64(ed25519.public(shop.maker))}"')
    levels_here = {}

    class Bench:
        def pack(self, *add, key=key, folder=folder):
            script.pack(folder, key, add)
            return self.listed(folder)

        def refused(self, *add, **where):
            """What the script says when it does not pack. Nothing that counts may have changed then."""
            before = self.state()
            with pytest.raises(SystemExit) as told:
                script.pack(where.get("folder", folder), key, add)
            assert self.state() == before
            return str(told.value)

        def state(self):
            return {str(file): file.read_bytes() for file in sorted(tmp_path.rglob("*")) if file.is_file()}

        def listed(self, folder=folder):
            """(what the list says about each level, the marks of the words)"""
            said = script.last_list(folder)
            return {entry["id"]: entry for entry in said["levels"]}, said.get("words")

        def words(self, language, folder=folder):
            return json.loads(json.loads((folder / "words" / f"{language}.json").read_text(encoding="utf-8"))["list"])

        def level(self, level, apart=True, **other):
            (paid / "js" / f"home_{level}.js").write_text(f"HOME.TUNES.{level} = 1; HOME.FEEL.places.{level} = {{}};", encoding="utf-8")
            levels_here[level] = [f"js/home_{level}.js"]
            self.card(level, apart, **other)

        def card(self, level, apart=True, picture=True, **other):
            name = other.pop("name", level.capitalize())
            write_card(self.apart if apart else self.cards, level, **{"name": name, "words": {code: {**WRITTEN["words"]["de"], name: f"{name} {code}"} for code in LANGUAGES[1:]}, **other})
            if picture:
                (self.media / "levels").mkdir(parents=True, exist_ok=True)
                (self.media / "levels" / f"{level}.webp").write_bytes(PICTURE + b" of the website")

        def move(self, level, back=False):
            self.apart.mkdir(exist_ok=True)
            for kind in ("json", "webp"):
                shutil.move((self.apart if back else self.cards) / f"{level}.{kind}", (self.cards if back else self.apart) / f"{level}.{kind}")
    bench = Bench()
    bench.script, bench.paid, bench.folder, bench.media, bench.levels, bench.known = script, paid, folder, tmp_path / "paid" / "website" / "site" / "media", levels_here, known
    bench.cards, bench.apart, bench.ids = paid / "cards", paid / "cards" / "apart", paid / "apart.json"

    class Made:
        """The game as the script reads it, without Node: every level is one script."""
        kit = {}
        places = property(lambda self: {level: level for level in levels_here})

        def path(self, part):
            return paid / "js" / f"home_{part}.js"
    for name, other in {"PAID": paid, "INFO": known, "Game": Made, "levels_of": lambda _game: dict(levels_here), "write_list": lambda _game: dict(levels_here), "game_mark": lambda: "mark",
                        "names_known": lambda: {"attic": "Attic"}, "shielded": lambda plain: {name: "/* hard */" + text for name, text in plain.items()}}.items():
        monkeypatch.setattr(script, name, other)
    (paid / "js" / "home_attic.js").write_text("attic")
    levels_here["attic"] = ["js/home_attic.js"]
    (paid / "since.json").write_text('{"attic": "", "lantern": "2026-01-02"}')
    bench.level("lantern", apart=False)
    return bench


@pytest.mark.parametrize("named", [None, "[]"])
def test_without_a_level_in_the_new_form_the_packs_and_the_list_are_what_they_always_were(bench, named):
    """Written out here by hand, byte for byte: every app that is out there reads this list."""
    if named:
        bench.ids.write_text(named)
    website = {name: data for name, data in bench.state().items() if "website" in name}
    bench.pack()
    zips = {}
    for level, text in (("attic", "attic"), ("lantern", "HOME.TUNES.lantern = 1; HOME.FEEL.places.lantern = {};")):
        held = io.BytesIO()
        with zipfile.ZipFile(held, "w", zipfile.ZIP_DEFLATED) as file:
            entry = zipfile.ZipInfo(f"js/home_{level}.js", (2026, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            file.writestr(entry, "/* hard */" + text)
        zips[level] = held.getvalue()
    rows = [{"id": level, "name": name, "sha256": hashlib.sha256(zips[level]).hexdigest(), "size": len(zips[level]), "since": since, "needs": info.GAME, "shots": 0, **card}
            for level, name, since, card in (("attic", "Attic", "", {}), ("lantern", "Lantern", "2026-01-02", {"card": levels_cards.draw_up(bench.cards, "lantern")}))]
    text = json.dumps({"v": 1, "engine": info.ENGINE, "game": {"number": info.GAME, "sha256": "mark"}, "levels": rows,
                       "shop": {"member": "4 €", "standalone": "", "offers": [{"id": "one", "levels": 1, "price": "3 €", "kofi": "one1one1on"}]}}, separators=(",", ":"), ensure_ascii=False)
    signed = json.dumps({"list": text, "sig": ed25519.b64(ed25519.sign(hashlib.sha256(b"maker").digest(), text.encode()))}).encode()
    assert {file.name: file.read_bytes() for file in bench.folder.iterdir() if file.name != "offers.json"} == {"attic.zip": zips["attic"], "lantern.zip": zips["lantern"], "levels.json": signed}
    assert {name: data for name, data in bench.state().items() if "website" in name} == website and bench.ids.exists() == bool(named)


def test_a_level_in_the_new_form_from_its_files_to_somebodys_app(api, shop, bench, opened):
    bench.level("teapot", gifts={"sock": ["Rubber ring in the brushes", "testring"]}, drawings=WRITTEN["drawings"])
    assert "--apart teapot" in bench.refused()                                  # nothing goes out in the new form by mistake
    entries, marks = bench.pack("teapot")
    assert json.loads(bench.ids.read_text()) == ["teapot"] and "card" in entries["lantern"] and set(entries["teapot"]) == set(entries["attic"]) and entries["teapot"]["name"] == "Teapot"
    with zipfile.ZipFile(bench.folder / "teapot.zip") as held:
        assert held.namelist() == ["js/home_teapot.js", "look/card.json", "look/card.webp"] and all(levels._FILE.match(name) for name in held.namelist())
        assert json.loads(held.read("look/card.json")) == levels_cards.draw_up(bench.apart, "teapot") and held.read("look/card.webp") == PICTURE
    with zipfile.ZipFile(bench.folder / "lantern.zip") as held:
        assert held.namelist() == ["js/home_lantern.js"]                        # its card is in the list
    online = {file.stem: file.read_bytes() for file in (bench.media / "words").iterdir()}
    assert set(online) == set(marks) == set(LANGUAGES) and len(LANGUAGES) == 26 and online == {file.stem: file.read_bytes() for file in (bench.folder / "words").iterdir()}
    assert all(json.loads(data)["sig"][:16] == marks[language] for language, data in online.items())
    assert bench.words("de") == {"v": 1, "n": 1, "words": "de", "levels": {"teapot": ["Teapot de", "Zwischen Bumpern und Flippern", "Stahlkugeln jagen durch den Automaten, und der Roboter putzt ihn."]}}
    signed = json.loads((bench.folder / "levels.json").read_text(encoding="utf-8"))
    shop.listed, shop.site, shop.packs = lambda: signed, online, {level: (bench.folder / f"{level}.zip").read_bytes() for level in entries}
    speak(api, "de")
    opened()
    assert shown(api) == bench.words("de")["levels"]["teapot"] and states(api)["teapot"] == "locked" and shown(api, "lantern")[0] == "Lantern de"
    buy(api, shop, "teapot")
    api.post("/api/home/config", {"enabled": True, "deck": "teapot"})
    state = api.post("/api/home/new")["state"]
    assert state["deck"] == "teapot" and state["card"]["gifts"]["sock"][:2] == ["Gummiring in den Bürsten", "testring"] and state["card"]["drawings"] == WRITTEN["drawings"]


def test_the_number_of_the_words_goes_up_only_when_they_say_something_else(bench, tmp_path):
    bench.level("teapot")
    bench.pack("teapot")
    first = bench.state()
    bench.pack()
    assert bench.state() == first                                               # packed twice, not one byte is another one
    words = json.loads((bench.apart / "teapot.json").read_text(encoding="utf-8"))["words"]
    bench.card("teapot", words={**words, "fr": {**words["fr"], "Teapot": "Théière"}})
    marks = bench.listed()[1]
    bench.pack()
    assert {language: bench.words(language)["n"] for language in LANGUAGES} == {**dict.fromkeys(LANGUAGES, 1), "fr": 2} and bench.words("fr")["levels"]["teapot"][0] == "Théière"
    assert {language for language, mark in bench.listed()[1].items() if marks[language] != mark} == {"fr"}
    other = tmp_path / "elsewhere"                                              # an empty folder: the website knows the number
    bench.pack(folder=other)
    assert (other / "words" / "fr.json").read_bytes() == (bench.media / "words" / "fr.json").read_bytes() and bench.words("fr", other)["n"] == 2
    bench.level("harbour")
    bench.pack("harbour", folder=other)                                         # the first folder is behind now, and still nothing gets a number that is taken
    bench.card("harbour", line="Rain of sparks")
    bench.pack()
    assert {bench.words(language)["n"] for language in LANGUAGES} == {3, 4} and bench.words("fr")["n"] == 4 and set(bench.words("de")["levels"]) == {"harbour", "teapot"}


def test_two_checkouts_that_packed_side_by_side_do_not_share_the_number_of_their_words(bench, tmp_path):
    bench.level("teapot")
    bench.pack("teapot")
    first = {file: file.read_bytes() for file in (bench.media / "words").iterdir()}
    bench.card("teapot", line="Rain of sparks")
    bench.pack()
    for file, data in first.items():
        file.write_bytes(data)                                                  # the other checkout does not know of that yet
    bench.card("teapot", line="There is a rubber ring in the brushes")
    bench.pack(folder=tmp_path / "other")
    assert (bench.words("de")["n"], bench.words("de", tmp_path / "other")["n"]) == (2, 2)
    bench.card("teapot", line="Rain of sparks")
    bench.pack()
    assert bench.words("de")["n"] == 3 and bench.words("de")["levels"]["teapot"][1] == "Funkenregen"


@pytest.mark.parametrize("damage", ["half", "another key", "no number", "another language"])
def test_a_words_file_that_is_not_right_does_not_count(bench, damage):
    bench.level("teapot")
    bench.pack("teapot")
    file = bench.media / "words" / "de.json"
    right = file.read_bytes()
    said = {**bench.words("de"), "n": 9, "levels": {}, **({"n": "9"} if damage == "no number" else {"words": "fr"} if damage == "another language" else {})}
    seed, text = b"x" * 32 if damage == "another key" else hashlib.sha256(b"maker").digest(), json.dumps(said)
    data = json.dumps({"list": text, "sig": ed25519.b64(ed25519.sign(seed, text.encode()))}).encode()
    file.write_bytes(data[:-20] if damage == "half" else data)
    bench.pack()
    assert file.read_bytes() == right


@pytest.mark.parametrize("what", ["told to", "in the file", "without its script", "known by the app"])
def test_a_card_never_disappears_from_the_list(bench, monkeypatch, what):
    bench.level("teapot")
    bench.pack("teapot")
    if what in ("told to", "in the file"):
        bench.move("lantern")
    if what == "in the file":
        bench.ids.write_text('["teapot", "lantern"]')
    elif what == "without its script":
        bench.levels.pop("lantern")
    elif what == "known by the app":
        monkeypatch.setattr(bench.script, "names_known", lambda: {"attic": "Attic", "lantern": "Lantern"})
    assert "lantern: its card is in the list and has to stay there" in bench.refused(*(["lantern"] if what == "told to" else []))


@pytest.mark.parametrize("day", ["2026-01-02", ""])
def test_a_level_that_is_out_does_not_change_its_form_in_an_empty_folder_either(bench, tmp_path, day):
    (bench.paid / "since.json").write_text(json.dumps({"attic": "", "lantern": day}))
    bench.pack()
    bench.move("lantern")
    assert "lantern: paid/home/since.json has an earlier day" in bench.refused("lantern", folder=tmp_path / "empty")


@pytest.mark.parametrize("what, said", [("not named any more", "teapot: it went out in the new form, but paid/home/apart.json does not name it"), ("back", "teapot: it went out in the new form, but"),
                                        ("back but named", "teapot: its card in paid/home/cards/apart alone"), ("in both", "teapot: its card in paid/home/cards/apart alone"), ("gone", "teapot: it is to go out in the new form, but there is no such level")])
def test_a_card_never_comes_back_into_the_list(bench, what, said):
    bench.level("teapot")
    bench.pack("teapot")
    if what in ("not named any more", "back"):
        bench.ids.unlink()
    if what in ("back", "back but named"):
        bench.move("teapot", back=True)
    elif what == "in both":
        bench.card("teapot", apart=False)
    elif what == "gone":
        bench.levels.pop("teapot")
    assert said in bench.refused()


def test_who_may_go_out_in_the_new_form_and_who_in_the_old_one(bench):
    bench.level("teapot")
    for level in ("nosuch", "attic"):
        assert f"{level}: it is to go out in the new form, but there is no such level" in bench.refused("teapot", level)
    bench.level("candle", apart=False)
    assert "candle: its card in paid/home/cards/apart alone" in bench.refused("teapot", "candle")
    bench.pack("teapot")                                                        # what was ready before the switch still goes out as it was
    assert "card" in bench.listed()[0]["candle"]
    bench.level("harbour", apart=False)
    assert "harbour: the list in this folder does not have it" in bench.refused()
    bench.move("harbour")
    bench.pack("harbour")
    assert json.loads(bench.ids.read_text()) == ["teapot", "harbour"] and [level for level, entry in bench.listed()[0].items() if "card" in entry] == ["lantern", "candle"]
    bench.ids.write_text('{"teapot": 1}')
    assert "apart.json is not a list of levels" in bench.refused()


@pytest.mark.parametrize("damage", [b"", b'["teapot"', b"\xff\xfe", b"{}", b"[7]", b"null"])
def test_a_damaged_table_of_the_new_form_is_named_and_nothing_is_packed(bench, damage):
    """Somebody is just saving it, or a merge has left its marks there."""
    bench.level("teapot")
    bench.pack("teapot")
    (bench.paid / "apart.json").write_bytes(damage)
    assert "paid/home/apart.json is not a list of levels" in bench.refused()


@pytest.mark.parametrize("damage", [b"", b"{", b"\xff\xfe", b"[]", b"null", b"{}", b'{"list": 7}', b'{"list": "[]"}', b'{"list": "{}"}', b'{"list": "{\\"engine\\": 1, \\"levels\\": [1]}"}'])
def test_a_damaged_list_of_last_time_is_named_and_nothing_is_packed(bench, damage):
    """Without it every level would count as new, or the script would end in the middle of a line of Python."""
    bench.level("teapot")
    bench.pack("teapot")
    (bench.folder / "levels.json").write_bytes(damage)
    assert f"{bench.folder / 'levels.json'} is damaged" in bench.refused()
    before = bench.state()
    with pytest.raises(SystemExit, match="is damaged"):
        bench.script.shop_anew(bench.folder, bench.folder.with_name("key"))
    assert bench.state() == before


def test_a_trial_with_another_key_stays_in_its_folder(bench, tmp_path):
    bench.level("teapot")
    bench.pack("teapot")
    bench.level("harbour")
    other, trial = tmp_path / "other", tmp_path / "trial"
    other.write_text(ed25519.b64(b"t" * 32))
    (bench.paid / "since.json").write_text('{"attic": "", "lantern": "2026-01-02", "harbour": "2026-01-02"}')      # tried yesterday already
    kept = {name: data for name, data in bench.state().items() if "paid" in name and "since.json" not in name}
    entries, marks = bench.pack("harbour", key=other, folder=trial)
    assert {name: data for name, data in bench.state().items() if "paid" in name and "since.json" not in name} == kept       # neither the website nor apart.json
    assert set(bench.words("de", trial)["levels"]) == {"harbour", "teapot"} and bench.words("de", trial)["n"] == 1 and set(marks) == set(LANGUAGES) and "card" not in entries["harbour"]


def test_a_level_in_the_new_form_needs_its_picture_on_the_website_and_may_have_a_large_one_of_its_own(bench):
    bench.level("teapot", picture=False)
    assert "teapot: its picture on the website, paid/website/site/media/levels/teapot.webp" in bench.refused("teapot")
    large = PICTURE + b"x" * (bench.script.MOST_CARD + 1)
    bench.card("teapot")
    (bench.apart / "teapot.webp").write_bytes(large)                            # only the cards in the list share its room
    bench.pack("teapot")
    (bench.cards / "lantern.webp").write_bytes(large)
    assert "lantern: a smaller picture" in bench.refused()


def test_new_prices_leave_the_words_of_the_levels_alone(bench):
    bench.level("teapot")
    entries = bench.pack("teapot")
    words = {name: data for name, data in bench.state().items() if Path(name).parent.name == "words"}
    assert len(words) >= len(LANGUAGES)
    (bench.paid / "shop.json").write_text(json.dumps({"member": "5 €", "standalone": "", "offers": []}), encoding="utf-8")
    bench.script.shop_anew(bench.folder, bench.folder.with_name("key"))
    assert bench.listed() == entries and bench.script.last_list(bench.folder)["shop"]["member"] == "5 €" and {name: data for name, data in bench.state().items() if Path(name).parent.name == "words"} == words


def test_a_thousand_levels_fit_into_what_the_oldest_apps_read(bench):
    """35 cards of the size the real ones have stay in the list for good, and everything after them adds a line. For one more card there is no room."""
    bench.folder.mkdir()
    entries = [{"id": f"level{n}", "name": "A place with a long name", "sha256": "0" * 64, "size": 9_999_999, "since": "2027-01-01", "needs": 10, "shots": 4} for n in range(1000)]
    listed = {"v": 1, "engine": info.ENGINE, "game": {"number": 10, "sha256": "0" * 64}, "words": dict.fromkeys(LANGUAGES, "0" * 16), "levels": entries}
    for entry in entries[:35]:
        entry["card"] = "x" * 52_900
    bench.script.sign(bench.folder, hashlib.sha256(b"maker").digest(), listed)
    answer = {"v": 1, "ok": True, "levels": json.loads((bench.folder / "levels.json").read_text(encoding="utf-8"))}
    assert len(json.dumps(answer, ensure_ascii=False).encode()) < 2 * 1024 * 1024 and bench.script.MOST_LIST + 1000 < 2 * 1024 * 1024
    entries[35]["card"] = "x" * 52_900
    with pytest.raises(SystemExit, match="too long for the apps"):
        bench.script.sign(bench.folder, hashlib.sha256(b"maker").digest(), listed)


# ── What must never happen ──────────────────────────────────────────────────
def tracked(*args):
    done = subprocess.run(["git", "ls-files", *args], cwd=ROOT, capture_output=True, text=True)
    if done.returncode:
        pytest.skip("not a git checkout")
    return done.stdout.splitlines()


def test_no_level_that_is_sold_can_get_into_the_public_repository():
    """This repository is public. A level that is sold lies in paid/, which git ignores, and nowhere else."""
    assert not [name for name in tracked("--cached", "--others", "--exclude-standard") if name.startswith("paid/")]
    assert re.search(r"^/paid/$", (ROOT / ".gitignore").read_text(encoding="utf-8"), re.M)
    for file in (ROOT / "static" / "js" / "games").glob("home*.js"):
        built = set(re.findall(r"HOME\.PLACES\.(\w+) = ", file.read_text(encoding="utf-8")))
        assert built <= set(info.FREE), f"{file.name} holds a level that is sold: run scripts/home_levels.py sort"


def test_the_app_has_every_building_block_the_free_part_needs():
    """The game once stood still before its first picture, on every computer but the owner's: the weather that every round gets
    ready used a building block that had been moved away with the levels. Tables may name such blocks (a gift of a sold level)."""
    if not shutil.which("node"):
        pytest.skip("Node.js is not installed")
    files = sorted((ROOT / "static" / "js" / "games").glob("home*.js"))
    tables = [file for file in files if file.stem in ("home_gifts", "home_bits", "home_rides", "home_murk")]
    text = {file: file.read_text(encoding="utf-8") for file in files}
    there = {name for source in text.values() for name in re.findall(r"HOME\.(\w+) = ", source)}
    told = subprocess.run(["node", "--expose-internals", "tests/scopes_check.mjs", "--entries", *map(str, tables)], cwd=ROOT, capture_output=True, text=True, check=True)
    used = set(json.loads(told.stdout)[""]) | {name for file in files if file not in tables for name in re.findall(r"HOME\.(\w+)", re.sub(r"/\*.*?\*/|(?<!:)//[^\n]*", "", text[file], flags=re.S))}
    assert len(used) > 80 and not used - there - {"live", "debug", "probe"}, f"only sold levels bring these: {sorted(used - there)}"


def test_no_release_contains_the_levels_that_are_sold():
    for name in ("build.sh", "build.bat", ".github/workflows/build.yml"):
        assert "paid" not in (ROOT / name).read_text(encoding="utf-8")


def test_every_level_has_a_pack_with_everything_it_needs():
    """Only on the owner's computer: the list knows every level, and every file in it is there."""
    if not levels.WORKSHOP.is_dir():
        pytest.skip("the levels that are sold are not here")
    listed = json.loads((levels.WORKSHOP / "levels.json").read_text(encoding="utf-8"))
    cards = {path.stem for path in (levels.WORKSHOP / "cards").rglob("*.json")}                     # those that are newer than the app, in both forms
    assert listed["engine"] == info.ENGINE and set(listed["levels"]) == (set(home.DECKS) | cards) - set(info.FREE) and not cards & set(home.DECKS)
    for level, files in listed["levels"].items():
        assert files and all(levels._FILE.match(name) and (levels.WORKSHOP / name.replace(".kit.js", ".js")).is_file() for name in files), level


def test_the_signatures_are_the_standard_ones():
    """RFC 8032, test 3: the same signatures as the ones PHP's sodium makes on the server."""
    seed, key = bytes.fromhex("c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7"), bytes.fromhex("fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025")
    signature = bytes.fromhex("6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a")
    assert ed25519.public(seed) == key and ed25519.sign(seed, b"\xaf\x82") == signature and ed25519.verify(key, b"\xaf\x82", signature)
    assert not ed25519.verify(key, b"\xaf\x83", signature) and not ed25519.verify(key, b"\xaf\x82", signature[:-1] + b"\x00") and not ed25519.verify(key, b"\xaf\x82", b"")


def test_nothing_is_copied_before_a_sold_level_has_brought_its_own():
    """A sold level's files come after the game's own. A table copied while the game loads never hears of what they add: pieces of
    litter had no sound then, and the ones with a picture stopped the frame (23 Dec 2026)."""
    early = []
    for path in sorted((ROOT / "static" / "js" / "games").glob("home*.js")):
        lines = path.read_text(encoding="utf-8").splitlines()
        early += [f"{path.name}: {line.strip()[:90]}" for line in lines if re.match(r"  Object\.(keys|values|entries)\(HOME\.[A-Z]", line)]
    assert not early


def test_one_pack_that_does_not_arrive_does_not_keep_the_others_back(api, shop, monkeypatch):
    shop.codes[CODE]["levels"] = ["all"]
    good, sold = shop.packs, [level for level in home.DECKS if level not in info.FREE]
    shop.packs = {**good}
    listed = shop.listed()
    monkeypatch.setattr(shop, "listed", lambda: listed)
    shop.packs[sold[0]] = b"half of it"                                               # the shop's list names another one: somebody is just uploading
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    api.post("/api/home/levels/redeem", {"code": CODE})
    with app.app_context():
        for tries in range(levels.TRIES):                                             # half an hour later, and again
            with pytest.raises(levels.ShopError, match="did not arrive whole"):
                levels.keep_up()
            assert not levels.ready(sold[0]) and all(levels.ready(level) for level in sold[1:])
        assert levels.keep_up() is False                                              # enough for today
        shop.packs = good
        monkeypatch.setattr(levels, "clock", lambda: NOW + levels.CHECK_EVERY)
        assert levels.keep_up() is True and levels.ready(sold[0])


def test_a_lost_connection_ends_the_download_and_it_goes_on_later(api, shop, monkeypatch):
    shop.codes[CODE]["levels"], real, calls = ["all"], shop.answer, []

    def answer(data):
        calls.append(data["action"])
        if calls.count("level") == 3:
            raise requests.ConnectionError("no line")
        return real(data)
    monkeypatch.setattr(shop, "answer", answer)
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    api.post("/api/home/levels/redeem", {"code": CODE})
    with app.app_context():
        with pytest.raises(levels.Offline):
            levels.fetch_missing()
        assert calls.count("level") == 3                                              # nobody is asked 36 times without a line
        assert levels.keep_up() is True and levels.playable() == home.DECKS


def test_a_file_that_cannot_be_put_in_its_place_is_only_this_levels_trouble(api, shop, monkeypatch):
    shop.codes[CODE]["levels"], real, sold = ["all"], levels.os.replace, [level for level in home.DECKS if level not in info.FREE]
    monkeypatch.setattr(levels.os, "replace", lambda old, new: (_ for _ in ()).throw(PermissionError("in use")) if str(new).endswith(sold[2]) else real(old, new))
    monkeypatch.setattr(levels, "fetch_soon", lambda: None)
    api.post("/api/home/levels/redeem", {"code": CODE})
    with app.app_context():
        with pytest.raises(levels.ShopError, match="could not be unpacked"):
            levels.fetch_missing()
        assert [level for level in sold if not levels.ready(level)] == [sold[2]]


def test_a_shop_that_has_no_levels_yet_does_not_call_the_code_unknown(api, client, shop, monkeypatch):
    shop.codes[CODE]["credits"], real = 1, shop.answer
    api.post("/api/home/levels/redeem", {"code": CODE})
    monkeypatch.setattr(shop, "answer", lambda data: (404, {"error": "no such level"}) if data["action"] == "choose_level" else real(data))
    assert refused(client, "choose", level="japan") == "The shop does not have this yet. Try again later."
    assert "not known" in refused(client, "redeem", code="ZZZZ-ZZZZ-ZZZZ-ZZZZ")
    monkeypatch.setattr(levels.requests, "get", lambda *_args, **_more: Answer(404, b'{"ok": false, "error": "there are no levels for this version"}'))
    with app.app_context(), pytest.raises(levels.ShopError, match="does not have this yet"):
        levels._catalogue()


def test_a_clock_that_was_ahead_does_not_stop_the_daily_look(api, shop, monkeypatch):
    shop.member_until, shop.codes[CODE]["member"] = NOW + 31 * 86400, True
    api.post("/api/home/levels/redeem", {"code": CODE})
    with app.app_context():
        monkeypatch.setattr(levels, "clock", lambda: NOW + 20 * 86400)                 # a wrong month, for one look
        assert levels.keep_up() is True
        monkeypatch.setattr(levels, "clock", lambda: NOW + 3600)
        assert levels.keep_up() is True and levels._kept()["checked"] == NOW + 3600
        assert levels.keep_up() is False


def test_the_code_of_a_membership_that_has_ended_is_not_thanked_for(api, shop, monkeypatch):
    shop.member_until, shop.codes[CODE]["member"] = NOW - 86400, True
    told = api.post("/api/home/levels/redeem", {"code": CODE})
    assert told["got"]["but"].startswith("This membership has ended.") and states(api)["japan"] == "locked"
    shop.member_until = NOW + 31 * 86400                                              # it is paid again: the levels open by themselves
    monkeypatch.setattr(levels, "clock", lambda: NOW + levels.CHECK_EVERY)
    with app.app_context():
        assert levels.keep_up() is True and levels.playable() == home.DECKS
    shop.codes[SECOND]["levels"] = ["moon"]
    assert "but" not in api.post("/api/home/levels/redeem", {"code": SECOND})["got"]


def test_a_member_can_choose_a_level_that_was_bought(api, shop):
    """The page offers it on every tile that only the membership opens (static/js/dashboard/worlds.js)."""
    shop.member_until, shop.codes[CODE]["member"], shop.codes[SECOND]["credits"] = NOW + 31 * 86400, True, 1
    api.post("/api/home/levels/redeem", {"code": CODE})
    assert api.post("/api/home/levels/redeem", {"code": SECOND})["credits"] == 1 and states(api)["japan"] == "member"
    assert api.post("/api/home/levels/choose", {"level": "japan"})["credits"] == 0 and states(api)["japan"] == "yours"
