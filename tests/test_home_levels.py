"""The levels of VacuumAdventure that are sold: what a code opens, what a membership opens for a while, and what is never handed out."""
import hashlib
import importlib.util
import io
import json
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest
import requests

from tiknova import ed25519, home, levels
from tiknova import levels_info as info
from tiknova.core import app

ROOT = Path(__file__).resolve().parent.parent
CODE, SECOND = "ABCD-EFGH-JKLM-NPQR", "2222-3333-4444-5555"
NOW = 1_800_000_000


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
    """The project's server as the app sees it (psrpt_looks.php), with keys of its own."""

    def __init__(self):
        self.proof, self.supporter, self.maker = (hashlib.sha256(name).digest() for name in (b"proof", b"supporter", b"maker"))
        self.codes, self.asked, self.reachable, self.member_until, self.packs = {}, [], True, 0, {}
        self.needs, self.sold = {}, None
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

    def listed(self):
        text = json.dumps({"v": 1, "engine": info.ENGINE, "levels": [{"id": level, "sha256": hashlib.sha256(data).hexdigest(), "size": len(data), "needs": self.needs.get(level, 1)} for level, data in self.packs.items()], **({"shop": self.sold} if self.sold else {})})
        return {"list": text, "sig": ed25519.b64(ed25519.sign(self.maker, text.encode()))}

    def mine(self, owner):
        return [code for code in self.codes.values() if owner in code["owners"]]

    def proofs(self, data):
        return [self.sign(self.proof, "psrpt-o1.", {"v": 1, "inst": data["inst"], "item": "level:" + level, "iat": NOW, "exp": NOW + 365 * 86400}) for level in {level for code in self.mine(data["owner"]) for level in code["levels"]}]

    def told(self, code, data):
        member = {"member": "active", "key": self.key(self.member_until), "until": self.member_until} if code.get("member") and self.member_until > NOW else {"member": "ended"} if code.get("member") else {}
        return {"levels": code["levels"], "level_credits": code["credits"], "looks": [], **member, **({"proofs": self.proofs(data)} if "inst" in data else {})}

    def get(self, _url, params=None, **_):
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
    monkeypatch.setattr(levels, "PACKS", tmp_path / "levels")
    monkeypatch.setattr(levels, "clock", lambda: NOW)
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
    assert [path.name for path in (tmp_path / "levels").iterdir()] == []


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


def test_prices_items_and_the_other_app_come_from_the_shop(api, shop, monkeypatch):
    told = api.get("/api/home/levels")
    assert [offer["price"] for offer in told["offers"]] == [offer["price"] for offer in info.OFFERS] and shop.asked == []
    shop.sold = {"member": "5 €", "standalone": "https://vacuumadventure.com/", "offers": [{"id": "ten", "levels": 10, "price": "15 €", "kofi": "abc123def4"}, {"id": "bad", "levels": 1, "price": "1 €", "kofi": "../else"}]}
    with app.app_context():
        levels._catalogue()
    told = api.get("/api/home/levels")
    assert told["offers"] == [{"id": "ten", "levels": 10, "price": "15 €", "kofi": "abc123def4", "url": "https://ko-fi.com/s/abc123def4"}]
    assert told["price"] == "5 €" and told["standalone"] == "https://vacuumadventure.com/"
    with app.app_context():
        assert levels.look_soon() is False                      # once a day is enough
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
    (paid / "shop.json").write_text(json.dumps({"member": "4 €", "standalone": "", "offers": [{"id": "one", "levels": 1, "price": "3 €", "kofi": "one1one1on"}, {"id": "old", "levels": 0, "price": "20 €", "kofi": "old0old0ol", "sold": False}]}), encoding="utf-8")
    seed = hashlib.sha256(b"maker").digest()
    key.write_text(ed25519.b64(seed))
    monkeypatch.setattr(script, "PAID", paid)
    monkeypatch.setattr(script, "write_list", lambda _game: {"japan": ["js/home_japan.js"]})
    monkeypatch.setattr(script, "game_mark", lambda: "first")
    monkeypatch.setattr(script, "shielded", lambda plain: {name: "hard to read: " + text for name, text in plain.items()})

    def listed():
        return script.last_list(folder)

    script.pack(folder, key)
    assert listed()["levels"][0]["needs"] == info.GAME and [offer["id"] for offer in listed()["shop"]["offers"]] == ["one"]
    assert json.loads((folder / "offers.json").read_text())["offers"] == [{"kofi": "one1one1on", "levels": 1}, {"kofi": "old0old0ol", "all": True}]      # an order that comes late still gets its levels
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
    assert listed["engine"] == info.ENGINE and set(listed["levels"]) == set(home.DECKS) - set(info.FREE)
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
