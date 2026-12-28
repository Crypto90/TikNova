"""VacuumAdventure without Python: what a phone does in its page (static/js/alone/phone.js, levels.js, ed25519.js) is what the program does
on a computer. Both redeem the same codes in the same made-up shop, and after every step both have to say the same."""
import base64
import copy
import getpass
import hashlib
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

import made_up_shop
from test_alone import Program
from tiknova import ed25519, i18n, levels_info, program

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import android_key_to_github as handover  # noqa: E402
import build_apk  # noqa: E402
import phone  # noqa: E402

pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
CHECK = str(ROOT / "tests" / "phone_check.mjs")
SHELL = ROOT / "mobile" / "android"
ONE, SOME, ALL, MEMBER, OTHER = "ABCD-EFGH-JKLM-NPQR", "3333-4444-5555-6666", "2222-3333-4444-5555", "6666-7777-8888-9999", "7777-8888-9999-AAAA"
FEW = ("living", "garden", "pirate", "moon", "japan")
PICTURE = next(path for path in sorted((ROOT / "static/img/levels").glob("*.webp")) if path.stat().st_size <= 40_000).read_bytes()
# Two levels in the new form: the list has only their name, the website the name, the line and the description in each language, and their pack the whole card.
NEW = {"teapot": ["Teapot", "Inside the big pot", "Tea leaves everywhere, and the robot takes them up."], "harbour": ["Harbour", "Where the ships are", "Salt and rope lie on the quay."]}
GERMAN = {"teapot": ["Teekanne", "In der großen Kanne", "Überall Teeblätter, und der Roboter räumt sie weg."], "harbour": ["Hafen", "Wo die Schiffe sind", "Salz und Taue liegen am Kai."]}


def test_both_keep_the_same_things():
    """What the program writes down for the game, the phone writes down too, or a player loses it there."""
    phone_, program = ((ROOT / file).read_text(encoding="utf-8").split(start, 1)[1] for file, start in (("static/js/alone/phone.js", "const GAME = ["), ("tiknova/alone.py", "\nKEPT = (")))
    assert phone_[:phone_.index("]")] == program[:program.index(")")] and '"gift_presets"' in program


def test_both_check_signatures_the_same_way():
    """The ones of RFC 8032, some of our own, and everything that can be wrong with one."""
    known = [("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60", ""), ("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb", "72"), ("c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7", "af82")]
    known += [(hashlib.sha256(bytes([n])).hexdigest(), hashlib.sha512(bytes([n])).hexdigest() * n) for n in range(4)]
    cases = []
    for seed, text in known:
        seed, text = bytes.fromhex(seed), bytes.fromhex(text)
        key, signature = ed25519.public(seed), ed25519.sign(seed, text)
        late = signature[:32] + (int.from_bytes(signature[32:], "little") + ed25519.Q).to_bytes(32, "little")      # the same signature written in another way
        cases += [(key, text, signature), (key, text + b"!", signature), (key, text, signature[:-1]), (key, text, bytes([signature[0] ^ 1]) + signature[1:]), (key, text, signature[:40] + bytes([signature[40] ^ 8]) + signature[41:]),
                  (key[::-1], text, signature), (b"\xff" * 32, text, signature), (key[:31], text, signature), (key, text, late), (key, text, b"\xff" * 32 + signature[32:]), (seed, b"", None)]
    said = subprocess.run(["node", CHECK, "signatures"], input=json.dumps([[part if part is None else part.hex() for part in case] for case in cases]), capture_output=True, text=True, cwd=ROOT, timeout=60)
    assert said.returncode == 0, said.stderr
    wanted = [ed25519.b64(ed25519.public(key)) if signature is None else ed25519.verify(key, text, signature) for key, text, signature in cases]
    assert [json.loads(line) for line in said.stdout.splitlines()] == wanted and wanted.count(True) == len(known)


class Both:
    """The program on a computer and the page of a phone, each with a shop of its own that has the same to sell."""

    def __init__(self, folder: Path):
        self.shops, self.again = (made_up_shop.Shop(), made_up_shop.Shop()), False
        for shop in self.shops:
            for level in list(shop.packs):
                if level not in FEW:
                    del shop.packs[level]
            shop.start()
        self.computer = Program(folder, shop=self.shops[0].address)
        info = phone.constants() | {"shop": self.shops[1].address, "media": self.shops[1].address + "media/"} | {name: ed25519.b64(ed25519.public(made_up_shop.SEEDS[key])) for name, key in (("proofKey", "PROOF_KEY"), ("supporterKey", "SUPPORTER_KEY"), ("packKey", "PACK_KEY"))}
        self.phone = subprocess.Popen(["node", CHECK, "trade", json.dumps(info)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8", cwd=ROOT)

    def sell(self, change) -> None:
        """Something is different in the shop: in both of them."""
        change(self.shops[0])
        change(self.shops[1])
        for ours, theirs in zip(self.shops[0].codes.values(), self.shops[1].codes.values(), strict=True):
            theirs["until"] = ours["until"]                          # the second hand may have moved between the two

    def say(self, **step) -> dict:
        self.again = self.again or step["do"] == "again"
        self.phone.stdin.write(json.dumps(step) + "\n")
        self.phone.stdin.flush()
        return json.loads(self.phone.stdout.readline())

    def act(self, action: str, **data) -> dict:
        """The same on both. What they answer, and how it stands afterwards, has to be the same."""
        there = self.computer.trade(action, **data)
        here = self.say(do="act", action=action, data=data)
        answer = {name: there[name] for name in ("success", "error", "got") if name in there}
        assert here["answer"] == answer, (action, data)
        self.same(here, (action, data))
        return answer

    def speak(self, language: str) -> dict:
        """The player reads another language now."""
        self.computer.ask("/api/i18n", {"language": language})
        return self.same(self.say(do="language", code=language), language)

    def same(self, here: dict, what) -> dict:
        names = ("scripts", "sounds", "card") if self.again else ("scripts", "sounds", "card", "replaced")      # how often a pack was replaced is counted from the start on, and only the phone was started again

        def brings(level):
            status, text, _ = self.computer.ask(f"/levels/home/{level}/scripts")
            return {name: json.loads(text).get(name) for name in names} if status == 200 else None
        deadline = time.time() + 15
        while True:                                                  # the computer fetches in a thread of its own: before it has begun it is not busy either, and a better pack is not to be seen in what it says about the levels
            there = self.computer.levels()
            known = there["shop"]["busy"]["level"] == "" and _plain(there) == _plain(here["known"]) and self.shops[0].read == self.shops[1].read      # and the website was asked for the same
            apart = [level for level in there["known"] if brings(level) != (here["scripts"][level] and {name: here["scripts"][level].get(name) for name in names})] if known else []
            if known and not apart:
                break
            assert time.time() < deadline, (what, _apart(_plain(there), _plain(here["known"])), {level: (brings(level), here["scripts"][level]) for level in apart})
            time.sleep(0.05)
        return there

    def stop(self) -> None:
        self.shops[0].endless = self.shops[1].endless = False
        self.computer.stop()
        self.phone.stdin.close()
        self.phone.wait(10)
        for shop in self.shops:
            shop.stop()


def _plain(known: dict) -> dict:
    """Without what has to be different: a computer gives a picture an address, a phone brings the one of a card along. And each has a website of its own here."""
    known = copy.deepcopy(known)
    media = known["shop"].pop("media")
    for level in known["shop"]["levels"]:
        known["faces"][level["id"]].setdefault("picture", level.get("picture"))
    for picture in [level for level in known["shop"]["levels"] if "picture" in level] + list(known["faces"].values()):
        picture["picture"] = picture["picture"].replace(media, "website: ") if picture["picture"].startswith((media, "/static/")) else "its own"
    return known


def _apart(there, here, at="") -> list:
    if isinstance(there, dict) and isinstance(here, dict):
        return [line for name in sorted({*there, *here}) for line in _apart(there.get(name), here.get(name), f"{at}.{name}")]
    if isinstance(there, list) and isinstance(here, list) and len(there) == len(here):
        return [line for n, pair in enumerate(zip(there, here)) for line in _apart(*pair, f"{at}[{n}]")]
    return [] if there == here else [f"{at}: computer {there!r}, phone {here!r}"]


@pytest.fixture()
def both(tmp_path):
    one = Both(tmp_path)
    yield one
    one.stop()


def test_codes_open_the_same_levels(both):
    both.sell(lambda shop: (shop.code(ONE, credits=2), shop.code(SOME, levels=["moon"]), shop.code(OTHER), shop.pack("japan", {"js/home_japan.js": b"A", "js/home_japan2.kit.js": b"B", "sounds/home-gong.mp3": b"C", "look/japan/wood.webp": b"D"})))
    both.same(both.say(do="nothing"), "the start")
    for text in ("", "ABCD", "ABCD-EFGH-JKLM-NPQ1", "ABCD-EFGH-JKLM-NPQS", "psrpt-s1.no.key", OTHER):
        assert not both.act("redeem", code=text)["success"], text
    for level in ("pirate", "living", "nowhere", ""):
        assert not both.act("choose", level=level)["success"], level
    assert both.act("redeem", code=" abcd efgh-jklm npqr ")["got"] == {"levels": [], "credits": 2, "member": False}
    assert both.act("choose", level="japan")["success"] and not both.act("choose", level="japan")["success"]
    assert both.act("redeem", code=SOME)["got"]["levels"] == ["moon"]
    assert both.act("choose", level="pirate")["success"] and "no levels left" in both.act("choose", level="market")["error"]
    assert both.computer.levels()["open"] == ["living", "garden", "japan", "moon", "pirate"]
    assert both.say(do="file", level="japan", name="js/home_japan2.kit.js")["answer"] == "B"
    assert not both.act("lost", email="nobody")["success"] and both.act("lost", email=" a@b.de ")["success"] and both.shops[0].lost == both.shops[1].lost == ["a@b.de"]
    assert [action for action in both.shops[0].asked if action != "list"] == [action for action in both.shops[1].asked if action != "list"], "and the shop was asked for the same things"

    both.sell(lambda shop: shop.pack("moon", {"js/home_moon.js": b"better"}))
    both.act("refresh")
    assert both.say(do="file", level="moon", name="js/home_moon.js")["answer"] == "better"
    both.same(both.say(do="again"), "the next start")               # everything is still there without asking anybody
    both.say(do="off", on=True)
    assert both.say(do="act", action="refresh", data={})["answer"] == {"success": False, "error": "The shop cannot be reached. Check the connection and try again."}
    both.say(do="off", on=False)
    both.act("release")
    assert both.computer.levels()["open"] == ["living", "garden"] and both.shops[1].codes[ONE.replace("-", "")]["owners"] == []


def test_a_membership_opens_everything_and_ends(both):
    both.sell(lambda shop: (shop.code(MEMBER, days=30), shop.code(ALL, levels=["all"])))
    assert both.act("redeem", code=MEMBER)["got"]["member"]
    assert both.computer.levels()["open"] == ["living", "garden", "japan", "moon", "pirate"] or both.computer.when(lambda now: len(now["open"]) == 5)
    later = both.say(do="ahead", seconds=31 * 86400)["known"]
    assert later["open"] == ["living", "garden"] and later["shop"]["member"] == 0 and later["shop"]["ended"] > time.time() and {level["state"] for level in later["shop"]["levels"]} == {"free", "locked"}
    both.say(do="ahead", seconds=0)
    both.act("redeem", code=ALL)
    assert {level["state"] for level in both.computer.levels()["shop"]["levels"]} == {"free", "yours"}
    assert len(both.say(do="ahead", seconds=400 * 86400)["known"]["open"]) == 5, "what was bought stays"
    key = both.say(do="kept", name="home_levels")["answer"]["key"]
    both.say(do="ahead", seconds=0)
    both.act("release")
    assert both.act("redeem", code="  " + key + "\n")["got"] == {"levels": [], "credits": 0, "member": True}, "and the key alone does it, too"


def test_a_level_that_is_newer_than_the_game_comes_with_its_card(both):
    card = {"texts": ["Pinball machine", "Bumpers", "Between bumpers and flippers.", "{0} hands out rings"], "words": {"de": ["Flipperautomat", "Bumper", "Zwischen Bumpern und Hebeln.", "{0} verteilt Ringe"]}, "gifts": {"sock": [1, "ring", 3, None]}, "drawings": {"ring": "<circle/>"}, "picture": base64.b64encode(PICTURE).decode()}
    day = time.strftime("%Y-%m-%d", time.gmtime())

    def change(shop):
        shop.told = {"member": "5 €", "standalone": "https://vacuumadventure.com/#download", "offers": [{"id": "one", "levels": 1, "price": "4 €", "kofi": "abcdef"}, {"id": "bad", "levels": 1, "price": "no price", "kofi": "abcdef"},
                                                                                                                          {"id": "all", "levels": 0, "price": "25 €", "kofi": "ghijkl", "until": "2099-12-31", "then": "39 €"}, {"id": "over", "levels": 15, "price": "20 €", "kofi": "mnopqr", "until": "2020-01-31", "then": "39 €"},
                                                                                                                          {"id": "odd", "levels": 5, "price": "10 €", "kofi": "stuvwx", "until": "2099-02-30", "then": "39 €"}]}
        for level in ("pinball", "later", "broken"):
            shop.pack(level, {f"js/home_{level}.js": b"HOME.PLACES." + level.encode() + b" = {};"})
        shop.more = {"pinball": {"since": day, "shots": 3, "card": card}, "later": {"needs": 99, "shots": 40, "since": "2020-01-01", "card": card}, "broken": {"card": {**card, "gifts": {"sock": [9, "ring", None, None]}}}, "moon": {"since": day, "shots": 2}}
        shop.code(ALL, levels=["all"])
        shop.code(ONE, credits=1)
    both.sell(change)
    both.act("look")
    now = both.computer.levels()
    assert now["known"][-3:] == ["pinball", "later", "broken"] and set(now["about"]) == {"pinball", "later"} and now["faces"]["broken"]["name"] == "Broken", "without a card that can be read it has its plain name"
    assert now["shop"]["price"] == "5 €" and [(offer["id"], offer["price"], offer.get("until"), offer.get("then")) for offer in now["shop"]["offers"]] == [("one", "4 €", None, None), ("all", "25 €", "2099-12-31", "39 €"), ("over", "39 €", None, None), ("odd", "10 €", None, None)] and now["about"]["pinball"]["card"]["gifts"]["sock"] == ["Bumpers", "ring", "{0} hands out rings", None]
    both.act("redeem", code=ONE)
    assert "newer version" in both.act("choose", level="later")["error"]
    both.act("redeem", code=ALL)
    assert both.computer.when(lambda now: "pinball" in now["open"])["shop"]["late"] == 1
    german = both.say(do="language", code="de")["known"]
    assert german["faces"]["pinball"]["name"] == "Flipperautomat" and german["about"]["pinball"]["card"]["told"] == "Zwischen Bumpern und Hebeln."
    assert level_of(german, "pinball")["picture"].startswith("data:image/webp;base64,") and "picture" not in german["faces"]["pinball"], "a picture of the list is told once, not twice (whole in host.js)"
    assert both.say(do="offer", what="one")["answer"] == "https://ko-fi.com/s/abcdef" and both.say(do="offer", what="member")["answer"] == levels_info.KOFI_MEMBER and both.say(do="offer", what="five")["answer"] == ""


def tea(words: dict, **other) -> dict:
    """The card in the pack of the teapot, in English and German."""
    return {"texts": [*words["en"], "Sugar in the brushes"], "words": {"de": [*words["de"], "Zucker in den Bürsten"]}, "gifts": {"sock": [3, "sugar", None, None]}, "drawings": {"sugar": "<path/>"}, "picture": base64.b64encode(PICTURE).decode(), **other}


def pot(shop, card=None) -> None:
    shop.pack("teapot", {"js/home_teapot.js": b"HOME.PLACES.teapot = {};", "look/card.json": json.dumps(card or tea({"en": NEW["teapot"], "de": GERMAN["teapot"]})).encode(), "look/card.webp": PICTURE})


@pytest.fixture()
def apart(both):
    """The shop has a level with its card in the list, as the first newer ones have it, and two without one."""
    def change(shop):
        shop.pack("pinball", {"js/home_pinball.js": b"HOME.PLACES.pinball = {};"})
        pot(shop)
        shop.pack("harbour", {"js/home_harbour.js": b"HOME.PLACES.harbour = {};"})
        shop.more = {"pinball": {"card": tea({"en": ["Pinball machine", "Bumpers", "Between bumpers."], "de": ["Flipperautomat", "Bumper", "Zwischen Bumpern."]})}, "teapot": {"since": time.strftime("%Y-%m-%d", time.gmtime()), "shots": 4}}
        shop.words("en", 7, NEW)
        shop.words("de", 7, GERMAN)
        shop.code(ONE, levels=["teapot"])
        shop.code(SOME, levels=["harbour", "pinball"])
    both.sell(change)
    return both


def level_of(known: dict, name: str) -> dict:
    return next(level for level in known["shop"]["levels"] if level["id"] == name)


def said_of(known: dict, name: str) -> list:
    level = level_of(known, name)
    return [level["name"], level["line"], level["told"]]


def test_a_level_whose_card_is_in_its_pack(apart):
    """The list names it, the website says what it is, and its pack brings the rest: from the shelf to the round, on both."""
    apart.act("look")
    now = apart.same(apart.say(do="nothing"), "looked")
    assert now["known"][-3:] == ["pinball", "teapot", "harbour"] and list(now["about"]) == ["pinball"] and said_of(now, "teapot") == NEW["teapot"] and level_of(now, "teapot")["shots"] == 4
    assert now["faces"]["teapot"] == {"name": "Teapot", "picture": apart.shops[0].address + "media/levels/teapot.webp"}, "until it is here its picture is that of the website"
    assert apart.act("redeem", code=ONE)["got"]["levels"] == ["teapot"]
    here = apart.say(do="nothing")
    now = apart.same(here, "bought")
    assert "teapot" in now["open"] and here["known"]["faces"]["teapot"]["picture"].startswith("/levels/home/teapot/look/card.webp?") and here["known"]["about"].keys() == {"pinball"}
    assert here["scripts"]["teapot"]["card"] == {"name": "Teapot", "line": NEW["teapot"][1], "told": NEW["teapot"][2], "gifts": {"sock": ["Sugar in the brushes", "sugar", None, None]}, "drawings": {"sugar": "<path/>"}}
    assert apart.computer.ask(now["faces"]["teapot"]["picture"])[0] == 200 and "card" not in here["scripts"]["garden"]

    assert said_of(apart.speak("de"), "harbour") == NEW["harbour"], "the words of the other language are not here yet, but English ones are"
    apart.act("look")                                              # the shop is not asked again within the hour, only the website
    now = apart.same(apart.say(do="nothing"), "in German")
    assert said_of(now, "teapot") == GERMAN["teapot"] and said_of(now, "harbour") == GERMAN["harbour"] and said_of(now, "pinball")[0] == "Flipperautomat" and apart.shops[1].read == ["en", "de"]
    apart.speak("en")
    apart.act("look")
    apart.same(apart.say(do="nothing"), "both languages are kept")
    assert apart.shops[1].read == ["en", "de"] and apart.shops[0].asked.count("list") == apart.shops[1].asked.count("list")

    apart.act("redeem", code=SOME)
    apart.say(do="off", on=True)
    for name, text in (("levels_list", None), ("levels_words", None)):      # and now without a connection, without the list and without the words
        apart.say(do="lose", name=name)
    for file in (apart.computer.folder / "game" / "levels").glob("*.json"):
        file.unlink()
    here = apart.say(do="again")
    there = apart.computer.levels()
    assert set(there["open"]) == set(here["known"]["open"]) == {"living", "garden", "pinball", "teapot", "harbour"}, "what was bought and unpacked can be played"
    names = {"pinball": ["Pinball", "", ""], "teapot": NEW["teapot"], "harbour": ["Harbour", "", ""]}
    assert {level: said_of(there, level) for level in names} == {level: said_of(here["known"], level) for level in names} == names and here["scripts"]["teapot"]["card"]["gifts"]
    assert said_of(here["answer"], "teapot") == NEW["teapot"] and here["answer"]["leafed"] == 1, "a phone reads the card in a pack only if it has no other words for the level"


def test_a_phone_says_in_every_language_what_is_unpacked_on_it(apart):
    """Another language without a connection: the packs know it. The website is asked for the rest once the phone looks after what was bought, not only when somebody opens the shelf."""
    apart.act("look")
    apart.act("redeem", code=ONE)
    apart.say(do="off", on=True)
    assert apart.say(do="again")["answer"]["leafed"] == 0, "in the language whose words are kept no pack is looked into"
    apart.say(do="language", code="de")
    here = apart.say(do="again")["answer"]
    assert here["leafed"] == here["told"] == 1 and said_of(here, "teapot") == GERMAN["teapot"] and here["faces"]["teapot"]["name"] == "Teekanne" and said_of(here, "harbour") == NEW["harbour"]
    apart.say(do="off", on=False)
    read = len(apart.shops[1].read)
    assert apart.say(do="keepUp")["answer"] is False, "the shop is not asked for that"
    assert said_of(apart.say(do="act", action="look", data={})["known"], "harbour") == GERMAN["harbour"] and apart.shops[1].read[read:] == ["de"]


def test_the_words_come_to_a_phone_although_the_shop_does_not_answer(apart):
    apart.act("look")
    apart.say(do="off", on="shop")
    apart.say(do="language", code="de")
    apart.say(do="again")
    assert said_of(apart.say(do="act", action="look", data={})["known"], "harbour") == GERMAN["harbour"]


def test_the_words_of_the_last_two_languages_stay_on_a_phone(apart):
    apart.sell(lambda shop: shop.words("fr", 7, {"teapot": ["Théière", "Dans la théière", "Du thé partout."], "harbour": ["Le port", "Là où sont les bateaux", "Du sel et des cordages."]}))

    def kept():
        return [one["language"] for one in apart.say(do="kept", name="levels_words")["answer"]]
    apart.act("look")
    for language, has in (("de", ["de", "en"]), ("fr", ["fr", "de"])):
        apart.speak(language)
        apart.act("look")
        assert kept() == has
    apart.say(do="off", on=True)
    apart.say(do="language", code="de")
    known = apart.say(do="again")["known"]
    assert said_of(known, "harbour") == GERMAN["harbour"] and kept() == ["de", "fr"], "without a connection, and it is the one that was read last now"


def test_words_that_do_not_come(apart):
    """The levels are there with their plain name, the website is asked once an hour and not at every look, and what is wrong never takes the place of what is right."""
    good = [dict(shop.site) for shop in apart.shops]
    apart.sell(lambda shop: shop.site.clear())
    for _ in range(6):
        apart.act("look")
    assert said_of(apart.computer.levels(), "teapot") == ["Teapot", "", ""] and apart.shops[1].read == ["en"]
    for shop, site in zip(apart.shops, good, strict=True):
        shop.site = site
    apart.say(do="ahead", seconds=3601)
    here = apart.say(do="act", action="look", data={})["known"]
    assert said_of(here, "teapot") == NEW["teapot"] and apart.shops[1].read == ["en", "en"]

    def again():
        """Another look, an hour later; the words the phone has then, and whether it asked for them."""
        again.hours += 1
        apart.say(do="ahead", seconds=3601 * again.hours)
        asked = len(apart.shops[1].read)
        return said_of(apart.say(do="act", action="look", data={})["known"], "teapot"), len(apart.shops[1].read) - asked
    again.hours = 1
    shop, bad = apart.shops[1], {"teapot": ["Bad", "Bad", "Bad"]}
    assert again() == (NEW["teapot"], 0), "the right ones are here"
    shop.words("en", 8, bad)
    fresh = shop.site["en"]
    forged = json.loads(fresh)
    for wrong in (fresh[:-30], json.dumps({**forged, "list": forged["list"].replace("Bad", "Evil")}).encode(), shop.site["de"], json.dumps(shop.listed()).encode(), b"", b"[1]", b"null", b"[" * 100_000):
        shop.site["en"] = wrong
        assert again() == (NEW["teapot"], 1), wrong[:60]
    shop.words("en", 6, bad)
    assert again() == (NEW["teapot"], 1), "an older file never takes the place of a newer one"
    shop.words("en", 8, {"teapot": ["Pot of today", *NEW["teapot"][1:]], "harbour": ["Only a name"], "../out": NEW["teapot"]})
    assert again()[0][0] == "Pot of today" and said_of(apart.say(do="nothing")["known"], "harbour") == ["Harbour", "", ""]
    kept = apart.say(do="kept", name="levels_words")["answer"]
    for damage in (json.dumps([{**kept[0], "list": kept[0]["list"].replace("Pot of", "Pan of")}]), "{ broken", '{"en": 1}', "[null, 5]"):
        apart.say(do="forge", name="levels_words", text=damage)
        assert said_of(apart.say(do="again")["known"], "teapot") == ["Teapot", "", ""]
        assert again() == (["Pot of today", *NEW["teapot"][1:]], 1), "what was damaged comes again"


def test_a_website_that_is_never_done_holds_no_level_back(apart):
    apart.sell(lambda shop: setattr(shop, "endless", True))
    there = apart.computer.trade("redeem", code=ONE)
    here = apart.say(do="act", action="redeem", data={"code": ONE}, leaves=True)
    assert there["success"] and here["answer"]["success"] and "teapot" in here["known"]["open"]
    apart.computer.when(lambda now: "teapot" in now["open"])
    assert "harbour" in apart.say(do="act", action="redeem", data={"code": SOME}, leaves=True)["known"]["open"], "and neither does the next one wait"
    assert apart.computer.trade("redeem", code=SOME)["success"] and apart.computer.when(lambda now: "harbour" in now["open"])
    assert apart.shops[0].read == apart.shops[1].read == ["en"], "one question at a time"


def test_a_damaged_card_in_a_pack_takes_the_names_of_the_gifts_and_nothing_else(apart):
    apart.act("redeem", code=ONE)
    file = apart.computer.folder / "game" / "levels" / "home" / "teapot" / "look" / "card.json"
    whole = file.read_text(encoding="utf-8")
    for text in (whole[:200], "{}", ""):
        file.write_text(text, encoding="utf-8")
        apart.say(do="spoil", level="teapot", name="look/card.json", text=text)
        here = apart.say(do="again")
        apart.same(here, text)
        assert here["scripts"]["teapot"]["card"] == {"name": "Teapot", "line": NEW["teapot"][1], "told": NEW["teapot"][2], "gifts": {}, "drawings": {}}
    apart.say(do="spoil", level="teapot", name="look/card.json", text=whole)
    assert apart.say(do="nothing")["scripts"]["teapot"]["card"]["gifts"], "a card that could not be read once is not given up"


def test_a_level_that_was_made_better_brings_its_new_card(apart):
    apart.act("redeem", code=ONE)
    apart.sell(lambda shop: pot(shop, tea({"en": NEW["teapot"], "de": GERMAN["teapot"]}, texts=[*NEW["teapot"], "Honey in the brushes"])))
    apart.act("refresh")
    here = apart.say(do="nothing")
    apart.same(here, "better")
    assert here["scripts"]["teapot"]["card"]["gifts"]["sock"][0] == "Honey in the brushes" and here["scripts"]["teapot"]["replaced"] == 1


def test_the_shop_has_had_enough(both):
    """It refuses after two packs: nobody goes on asking, and the rest waits for the daily look."""
    both.sell(lambda shop: (shop.code(ALL, levels=["all"]), setattr(shop, "enough", 2)))
    assert both.act("redeem", code=ALL)["success"]
    assert "enough for today" in both.computer.levels()["shop"]["busy"]["error"] and [shop.asked.count("level") for shop in both.shops] == [3, 3]
    many = len(both.shops[1].asked)
    assert both.say(do="keepUp")["answer"] is False and len(both.shops[1].asked) == many
    both.shops[1].enough = 0
    both.say(do="ahead", seconds=86401)
    assert both.say(do="keepUp")["answer"] is True and len(both.say(do="nothing")["known"]["open"]) == 5


@pytest.fixture()
def many(both):
    """Forty levels for a phone. load(): it gets what it may have, and which levels it asked for, one after the other."""
    def change(shop):
        shop.packs = {}
        for n in range(40):
            shop.pack(f"made{n:02}", {f"js/home_made{n:02}.js": b"1"})
        shop.code(ALL, levels=["all"])
        shop.code(SOME, levels=["made33"])
        shop.code(MEMBER, days=30)
    both.sell(change)

    def load(code=ALL, during=(), **data):
        for pack, action, more in during:
            both.say(do="during", pack=pack, action=action, data=more)
        load.last = both.say(do="act", action="redeem" if code else "refresh", data={"code": code} if code else data)
        both.say(do="nothing")
        return both.say(do="pulled")["answer"]
    load.shop, load.say = both.shops[1], both.say
    return load


def test_a_phone_does_not_ask_for_what_was_given_back_meanwhile(many):
    assert len(many(during=[(3, "release", {})])) == 3
    here = many.say(do="again")["known"]
    assert here["open"] == ["living", "garden"] and here["shop"]["busy"]["error"] == "", "and the one that was on its way was not unpacked"


def test_what_is_bought_while_a_phone_loads_comes_next(many):
    order = many(MEMBER, during=[(4, "redeem", {"code": SOME}), (9, "refresh", {"level": "made37"}), (12, "refresh", {"level": ["made36"]})])
    assert order[4] == "made33" and order[9] == "made37" and len(order) == len(set(order)) == 40


def test_the_newest_levels_come_first_on_a_phone_too(many):
    many.shop.more = {"made39": {"since": "2026-12-20"}, "made20": {"since": "2026-12-28"}, "made05": {"since": "2026-12-24"}}
    order = many()
    assert order[:3] == ["made20", "made05", "made39"] and order[3:] == [name for name in many.shop.packs if name not in order[:3]]


def test_a_shop_that_refuses_a_phone_is_not_asked_for_all_the_rest(many):
    many.shop.refuses = ["made00"]
    assert len(many()) == 41 and len(many.last["known"]["open"]) == 41, "one that is refused by mistake does not keep the others back"
    many.say(do="act", action="release", data={})
    many.shop.refuses = many.shop.packs
    assert many() == ["made00", "made00", "made01", "made02"], "once more after it was asked what this phone has"
    assert many.last["known"]["shop"]["busy"]["error"] == "The shop does not have this yet. Try again later."
    assert many.say(do="keepUp")["answer"] is False


def test_a_code_that_was_taken_away_ends_the_download_quietly(many):
    """The phone still has the proofs of yesterday. The first refusal is enough: it asks once what it has now, and that is nothing."""
    many()
    many.shop.codes[ALL.replace("-", "")]["owners"].clear()
    for n in range(40, 60):
        many.shop.pack(f"made{n}", {f"js/home_made{n}.js": b"1"})
    many.say(do="ahead", seconds=3601)
    known = many.say(do="act", action="look", data={})["known"]
    assert len(many.say(do="pulled")["answer"]) == 1 and known["shop"]["busy"]["error"] == "" and known["open"] == ["living", "garden"]


@pytest.mark.parametrize("full", ["at once", "when it is unpacked"])
def test_a_phone_without_space_loads_one_level_and_not_all_of_them(many, full):
    many.say(do="full", on=full)
    assert len(many()) == 1 and "enough space" in many.last["known"]["shop"]["busy"]["error"]
    assert many.say(do="keepUp")["answer"] is False, "nor again in half an hour"
    many.say(do="full", on=False)
    assert many(None, level="made30")[0] == "made30" and len(many.last["known"]["open"]) == 42


def test_many_levels_are_told_now_and_then(both):
    """A page that is told of each of two hundred levels makes itself anew two hundred times."""
    both.sell(lambda shop: shop.code(ALL, levels=["all"]))
    both.say(do="told")
    for many, times in ((3, 6 + 2), (200, 50 + 2)):                 # three more are there from the start; and once when all is done, and once for the answer
        for n in range(many):
            both.shops[1].pack(f"made{many}x{n}", {f"js/home_made{n}.js": b"1"})
        assert both.say(do="act", action="redeem" if many == 3 else "refresh", data={"code": ALL})["answer"]["success"]
        assert both.say(do="told")["answer"] == times, many
    assert len(both.say(do="nothing")["known"]["open"]) == 208


def test_what_nobody_signed_opens_nothing(both):
    """The files of a phone can be written to by somebody who wants to: that alone opens no level."""
    both.sell(lambda shop: (shop.code(ALL, levels=["all"]), shop.pack("pirate", {"js/home_pirate.js": b"fine"})))
    both.act("redeem", code=ALL)
    kept = both.say(do="kept", name="home_levels")["answer"]
    foreign = [proof for proof in both.shops[0].proofs({"owner": next(iter(both.shops[0].codes.values()))["owners"][0], "inst": "A" * 43})]
    for proofs in ([kept["proofs"][0][:-4] + "AAAA"], foreign, ["", 5, None, "psrpt-o1.x.y"]):
        both.say(do="forge", name="home_levels", text=json.dumps({**kept, "proofs": proofs, "key": "psrpt-s1." + kept["proofs"][0][9:]}))
        assert both.say(do="again")["known"]["open"] == ["living", "garden"], proofs
    both.say(do="forge", name="home_levels", text="{ broken")
    assert both.say(do="again")["known"]["open"] == ["living", "garden"]
    both.say(do="forge", name="home_levels", text=json.dumps(kept))
    listed = both.say(do="kept", name="levels_list")["answer"]
    both.say(do="forge", name="levels_list", text=json.dumps({**listed, "list": listed["list"].replace("moon", "noon")}))
    assert both.say(do="again")["known"]["open"] == ["living", "garden", "japan", "moon", "pirate"], "without the list the game knows its own levels"
    for name in ("../out.js", "js/other.js", "look/a/b/c.webp"):
        both.sell(lambda shop, name=name: shop.pack("pirate", {name: b"bad"}))
        both.act("refresh")
        assert "does not belong there" in both.computer.levels()["shop"]["busy"]["error"]
        assert both.say(do="file", level="pirate", name="js/home_pirate.js")["answer"] == "fine", "the one that was there stays"


# ── What the phone gets ──────────────────────────────────────────────────────


@pytest.fixture(scope="module")
def folder(tmp_path_factory):
    place = tmp_path_factory.mktemp("phone") / "www"
    done = subprocess.run([sys.executable, str(ROOT / "scripts" / "phone.py"), str(place)], capture_output=True, text=True, timeout=300)      # in a process of its own, as it is really started: here TikNova may have answered something already
    assert done.returncode == 0, done.stderr[-2000:]
    return place


def test_everything_is_in_the_folder_and_nothing_that_is_sold(folder):
    files = {path.relative_to(folder).as_posix() for path in folder.rglob("*") if path.is_file()}
    codes = [one["code"] for one in i18n.available()]
    assert {f"{code}/{name}" for code in codes for name in ("home.html", "shine.html", "words.js")} | {"index.html", "info.js", "NOTICE.md", "LICENSE"} <= files and len(codes) == 26
    for page in ("index.html", "de/home.html", "de/shine.html"):
        text = (folder / page).read_text(encoding="utf-8")
        asked = set(re.findall(r'(?:src|href)="(/?[^"#:]+)"', text))
        for address in asked - {"/shell.js", ""}:
            assert (address.lstrip("/") if address.startswith("/") else f"de/{address}") in files, (page, address)
        assert "socket.io" not in text and "/i18n.js" not in text
    ours = set(subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.splitlines())
    made = {f"{code}/{name}" for code in codes for name in ("home.html", "shine.html", "words.js")} | {"index.html", "info.js"}
    assert files - made <= ours and not any("paid" in name for name in files)
    sold = set(levels_info.DECKS) - set(levels_info.FREE)
    for name in files:
        if name.startswith("static/js/games/"):
            assert not any(f"home_{level}" in name for level in sold), name


def test_every_language_has_its_words(folder):
    german = json.loads((folder / "de/words.js").read_text(encoding="utf-8").split("window.TN_I18N = ", 1)[1].split(";\n", 1)[0])
    assert german["Start playing"] and german["Living room"] == "Wohnzimmer" and "This device needs an update first" not in german.values()
    assert 100 < len(german) < 2500, "only what can be read here, and not the whole of TikNova"
    assert '<html lang="de"' in (folder / "de/home.html").read_text(encoding="utf-8")


def test_the_first_page(folder, monkeypatch):
    """The language is the one the program would choose on a computer, and a device that cannot play is told why."""
    tags = ["de-DE", "de-AT", "pt-BR", "zh-Hant-HK", "zh-CN", "zh_TW", "zh", "fil-PH", "en-GB", "sw-KE", "", "id-ID"]
    said = _first(folder, [{"start": {"tag": tag}} for tag in tags])
    for tag, answer in zip(tags, said, strict=True):
        monkeypatch.setenv("TIKNOVA_LANGUAGE", tag or "xx")
        assert answer == {"to": f"/{i18n._system_language()}/home.html", "said": None}, tag
    old, flat, small, fell, chosen, broken = _first(folder, [
        {"start": {"tag": "de-DE"}, "old": True}, {"start": {"tag": "de-DE"}, "flat": True}, {"start": {"tag": "en", "memory": 1400}}, {"start": {"tag": "de", "fell": True}},
        {"start": {"tag": "de-DE", "kept": {"ui": '{"language": "fr"}', "start": '{"world": "shine"}'}}}, {"start": {"tag": "de-DE", "kept": {"ui": "{ broken", "start": "null"}}}])
    assert old["to"] == flat["to"] == "" and "WebView" in old["said"]["text"] and old["said"]["title"] == "Dieses Gerät braucht erst ein Update" and flat["said"]["title"] != old["said"]["title"]
    assert small["said"]["on"] and small["to"] == "/en/home.html" and fell["said"]["on"] and fell["to"] == "/de/home.html"
    assert chosen == {"to": "/fr/shine.html", "said": None} and broken["to"] == "/de/home.html"


def _first(folder: Path, cases: list) -> list:
    done = subprocess.run(["node", CHECK, "first", str(folder)], input=json.dumps(cases), capture_output=True, text=True, encoding="utf-8", cwd=ROOT, timeout=60)
    assert done.returncode == 0, done.stderr
    return [json.loads(line) for line in done.stdout.splitlines()]


# ── The shell for Android ────────────────────────────────────────────────────


def test_the_shell_understands_every_word():
    """What the page can say, the shell and the made-up phone have to know, and the other way round."""
    page = "".join((ROOT / "static/js/alone" / name).read_text(encoding="utf-8") for name in ("phone.js", "menu.js"))
    words = set(re.findall(r'\b(?:send|ask)\("(keep|begun|quit|aside|feel|http|pull|names|unpack|drop|visit|update)"', page)) | set(re.findall(r'\{ what: "([a-z]+)"', page)) | {"names", "unpack", "drop"}
    java = (SHELL / "src/com/vacuumadventure/game/MainActivity.java").read_text(encoding="utf-8")
    assert words == {"keep", "begun", "quit", "aside", "feel", "http", "pull", "names", "unpack", "drop", "visit", "update"}
    assert set(re.findall(r'case "([a-z]+)":', java)) == words
    updates = (SHELL / "src/com/vacuumadventure/game/Updates.java").read_text(encoding="utf-8")
    heard = set(re.findall(r'hear\("([a-z_]+)"', java + updates + (SHELL / "src/com/vacuumadventure/game/Pads.java").read_text(encoding="utf-8")))
    assert heard == set(re.findall(r'SHELL\.hear\("([a-z]+)"', page)) | {"version_part", "version_ended"} == {"pads", "now", "back", "edges", "rest", "version_part", "version_ended"}
    assert heard - {"pads", "now", "back", "edges", "rest"} <= set(re.findall(r'name === "([a-z_]+)"', page))
    assert f'"https://github.com/{program.VACUUMADVENTURE.repository}/releases/download/"' in updates, "a package comes from nowhere else"
    ended = set(re.findall(r"^    full|\b(declined|other|full|failed): \"", (ROOT / "static/js/alone/versions.js").read_text(encoding="utf-8"), re.M)) | {"full"}
    assert set(re.findall(r'"(declined|other|full|failed)"', updates)) <= ended - {""}


def test_the_shell_is_ready_for_every_device():
    """No permission nobody expects, a place on the start screen of a TV, and the codes do not wander to another device with a backup."""
    manifest = (SHELL / "AndroidManifest.xml").read_text(encoding="utf-8")
    assert set(re.findall(r'uses-permission android:name="android\.permission\.([A-Z_]+)"', manifest)) == {"INTERNET", "VIBRATE", "REQUEST_INSTALL_PACKAGES"}
    assert "LEANBACK_LAUNCHER" in manifest and 'touchscreen" android:required="false"' in manifest and 'usesCleartextTraffic="false"' in manifest
    for name in ("backup.xml", "backup_rules.xml"):
        rules = (SHELL / "res/xml" / name).read_text(encoding="utf-8")
        assert rules.count("<include") == rules.count('<exclude domain="file" path="kept/home_levels.json"') > 0
    java = "".join(path.read_text(encoding="utf-8") for path in sorted((SHELL / "src").rglob("*.java")))
    assert not re.search(r"setAllow(File|Content)Access\(true|onReceivedSslError|http://", java)
    assert "setCacheMode(WebSettings.LOAD_DEFAULT)" in java and 'more.put("Cache-Control", "no-store")' in java, "the pictures of the website are kept, the files of the game are always those of this version"


@pytest.mark.skipif(sys.platform == "win32", reason="a phone puts a file in the place of another by renaming it, Windows does not")
@pytest.mark.skipif(not shutil.which("javac"), reason="needs a JDK")
def test_the_shell_keeps_things_safely(tmp_path):
    """The Java that writes to the phone's memory needs nothing of Android, so it can be tried here (tests/StoreCheck.java)."""
    done = subprocess.run(["javac", "-encoding", "UTF-8", "-d", str(tmp_path / "classes"), str(SHELL / "src/com/vacuumadventure/game/Store.java"), str(ROOT / "tests/StoreCheck.java")], capture_output=True, text=True, timeout=120)
    if "Unable to locate a Java Runtime" in done.stderr:
        pytest.skip("needs a JDK")
    assert done.returncode == 0, done.stderr
    done = subprocess.run(["java", "-Dfile.encoding=UTF-8", "-Dsun.jnu.encoding=UTF-8", "-cp", str(tmp_path / "classes"), "com.vacuumadventure.game.StoreCheck", str(tmp_path)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert done.returncode == 0, "\n".join(line for line in done.stdout.splitlines() if not line.startswith("ok")) + done.stderr[-1500:]


@pytest.mark.skipif(sys.platform == "win32", reason="the APK is made on a Mac or on Linux")
def test_the_shell_can_be_built(tmp_path):
    """Its Java without a warning, its pictures and its manifest: as in the APK, only without the pages."""
    try:
        places = build_apk.tool_places()
    except SystemExit:
        pytest.skip("needs a JDK and the Android SDK")
    build_apk.shell(tmp_path, "1.2.3", places)
    assert (tmp_path / "classes.dex").stat().st_size > 10_000 and (tmp_path / "bare.apk").stat().st_size > 50_000
    assert build_apk.numbers("0.9.12") < build_apk.numbers("1.0.0") < build_apk.numbers("1.2.3") < build_apk.numbers("1.10.0")


@pytest.mark.skipif(sys.platform == "win32", reason="the owner does this on a Mac")
def test_only_the_right_key_goes_to_github_and_nobody_sees_it(tmp_path, monkeypatch, capfd):
    try:
        keytool = str(build_apk.tool_places()[0] / "bin" / "keytool")
    except SystemExit:
        pytest.skip("needs a JDK and the Android SDK")
    key, word, sent = tmp_path / "made-up.jks", "made up for this test", {}
    subprocess.run([keytool, "-genkeypair", "-keystore", str(key), "-storepass", word, "-alias", "one", "-keyalg", "RSA", "-keysize", "2048", "-validity", "30", "-dname", "CN=Nobody"], check=True, capture_output=True)
    monkeypatch.setattr(handover, "store", lambda name, value, trial: sent.update({name: value}))
    monkeypatch.setattr(sys, "argv", ["it", "--key", str(key)])

    def run(typed: str) -> str:
        monkeypatch.setattr(getpass, "getpass", lambda _question: typed)
        try:
            handover.main()
        except SystemExit as end:
            return str(end)
        return ""
    assert "does not open the key" in run("wrong") and "another key" in run(word) and not sent, "nothing leaves before both are right"
    monkeypatch.setattr(handover, "SIGNED_BY", tmp_path / "signed-by.txt")
    handover.SIGNED_BY.write_text(handover.look(key, word) + "\n", encoding="utf-8")
    assert run(word) == "" and base64.b64decode(sent["ANDROID_KEY"]) == key.read_bytes() and sent["ANDROID_KEY_PASS"] == word.encode()
    seen = "".join(capfd.readouterr())
    assert word not in seen and sent["ANDROID_KEY"].decode()[:40] not in seen

    def visible(_question):
        getpass.warnings.warn("Can not control echo on the terminal.", getpass.GetPassWarning, stacklevel=2)
    sent.clear()
    monkeypatch.setattr(getpass, "getpass", visible)
    with pytest.raises(SystemExit, match="would be visible"):
        handover.main()
    assert not sent
