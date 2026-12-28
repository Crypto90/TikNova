"""VacuumAdventure as a game of its own: the program without TikNova (vacuumadventure.py, tiknova/alone.py), its page and its texts.

It runs in a process of its own here, as it does at home: which program this is has to be known before anything of ``tiknova`` is loaded."""
import ast
import base64
import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

import made_up_shop
from tiknova import levels_info, paths, ports, program

ROOT = Path(__file__).resolve().parent.parent
OWN = ROOT / "static" / "i18n" / "_alone"
needs_node = pytest.mark.skipif(not shutil.which("node"), reason="needs Node")


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


class Program:
    """The running game, and what a page of it says."""

    def __init__(self, folder: Path, *more: str, shop: str = ""):
        self.folder, self.port = folder, free_port()
        environment = {**os.environ, "TIKNOVA_LANGUAGE": "en", "HOME": str(folder / "home"), "TIKNOVA_DATA_DIR": str(folder / "tiknova"), "VACUUMADVENTURE_UPDATE_FEED": "http://127.0.0.1:9/nothing"}      # no test asks GitHub
        self.process = subprocess.Popen([sys.executable, *([str(ROOT / "tests" / "made_up_shop.py"), shop] if shop else [str(ROOT / "vacuumadventure.py")]), "--no-window", "--port", str(self.port), "--data-dir", str(folder / "game"), *more],
                                        env=environment, cwd=folder, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8")
        deadline = time.time() + 40
        while time.time() < deadline and self.process.poll() is None:
            try:
                self.get("/api/i18n")
                return
            except OSError:
                time.sleep(0.05)
        self.process.kill()
        raise AssertionError("the game did not start:\n" + self.process.communicate()[0][-3000:])

    def ask(self, address, data=None, **headers):
        request = urllib.request.Request(f"http://127.0.0.1:{self.port}{address}", None if data is None else json.dumps(data).encode(), {"Content-Type": "application/json", **headers})
        try:
            with urllib.request.urlopen(request, timeout=10) as answer:
                return answer.status, answer.read().decode(errors="replace"), answer
        except urllib.error.HTTPError as error:
            return error.code, error.read().decode(), error

    def get(self, address):
        return self.ask(address)[1]

    def post(self, what, **data):
        return json.loads(self.ask("/api/alone/" + what, data)[1])

    def trade(self, action, **data):
        """Something the shop is asked for: what the page gets as an answer."""
        return json.loads(self.ask("/api/home/levels/" + action, data)[1])

    def levels(self) -> dict:
        return self.post("levels")["levels"]

    def when(self, ready):
        """The levels, as soon as they are so. They are fetched beside everything else."""
        deadline = time.time() + 20
        while time.time() < deadline:
            now = self.levels()
            if ready(now):
                return now
            time.sleep(0.05)
        raise AssertionError("it did not come to that: " + json.dumps(now["shop"]["busy"]) + " " + str(now["open"]))

    def stop(self):
        if self.process.poll() is None:
            self.process.terminate()
        self.process.communicate(timeout=20)


@pytest.fixture(scope="module")
def game(tmp_path_factory):
    one = Program(tmp_path_factory.mktemp("alone"))
    yield one
    one.stop()


@pytest.fixture()
def seat(game):
    """The one page that plays. It goes when the test is over."""
    assert game.post("seat", page="one")["granted"]
    yield "one"
    game.post("leave", page="one")


# ── The program ──────────────────────────────────────────────────────────────


def test_it_opens_the_game_that_was_played_last(game):
    status, page, answer = game.ask("/")
    assert status == 200 and answer.url.endswith("/play/home") and "<title data-notranslate>VacuumAdventure</title>" in page and "/static/js/alone/menu.js" in page
    assert answer.headers["X-Frame-Options"] == "SAMEORIGIN"
    assert "/static/js/games/shine.js" in game.get("/play/shine") and game.ask("/")[2].url.endswith("/play/shine")
    assert game.ask("/play/dashboard")[2].url.endswith("/play/shine")
    game.get("/play/home")


def test_nothing_of_tiknova_is_in_it(game):
    """No dashboard, no chat, no settings of a stream: an address of TikNova that is not the game's does not exist here."""
    for address in ("/overlay/home", "/api/status", "/api/settings", "/api/home/state", "/api/shine/state", "/widget", "/api/companion", "/api/open_url"):
        assert game.ask(address)[0] == 404, address
    assert "TikNova" not in game.get("/play/home").split("<body", 1)[0]


def test_every_address_its_page_asks_is_there(game):
    source = "".join(path.read_text(encoding="utf-8") for path in [*(ROOT / "static/js/alone").glob("*.js"), ROOT / "static/js/play.js", ROOT / "static/js/pad.js"])
    asked = set(re.findall(r'fetch\("(/api/[\w/]+\w)"', source)) | {"/api/alone/" + name for name in ("seat", "here", "keep", "levels", "leave", "quit", "visit")}
    assert {"/api/i18n", "/api/controller/config", "/api/play/fullscreen"} <= asked and '"/api/home/levels/" + action' in source
    for address in asked:
        assert game.ask(address)[0] != 404, address
    for page in ("home", "shine"):
        for address in set(re.findall(r'(?:src|href)="(/[^"{?]+)', game.get("/play/" + page))):
            assert game.ask(address)[0] == 200, address


def test_a_copy_that_lacks_something_says_so(tmp_path):
    """--self-test: the updater asks the new version with it. A page that cannot be shown has to be noticed, and so has a file that a page asks for."""
    code = ("import sys, os; sys.argv = ['x']; import vacuumadventure as game, jinja2\nfrom tiknova import alone\n"
            "lost = sys.stdin.read()\n"
            "from flask import templating\nfind = templating.DispatchingJinjaLoader.get_source\n"
            "def get_source(self, environment, name):\n    if name == lost: raise jinja2.TemplateNotFound(name)\n    return find(self, environment, name)\n"
            "templating.DispatchingJinjaLoader.get_source = get_source\nsys.exit(game._self_test(os.environ['REPORT']))")
    for lost, good in (("", True), ("dashboard/_sound.html", False), ("alone/soon.html", False)):
        folder, report = tmp_path / (lost.replace("/", "_") or "all"), tmp_path / "report.txt"
        done = subprocess.run([sys.executable, "-c", code], cwd=ROOT, input=lost, env={**os.environ, "REPORT": str(report), "VACUUMADVENTURE_DATA_DIR": str(folder), "TIKNOVA_DATA_DIR": str(folder)}, capture_output=True, text=True, timeout=90)
        said = report.read_text(encoding="utf-8")
        assert ("ok server" in said) is good and (done.returncode == 0 or not good), said + done.stderr[-1500:]
        assert good or "cannot be shown (500)" in said and done.returncode != 0, said


def test_its_folder_is_its_own(game):
    names = {path.name for path in (game.folder / "game").iterdir()}
    assert "vacuumadventure.db" in names and not any(name.startswith("tiknova") for name in names)
    assert not {"sounds", "overlays"} & names, "the folders for a streamer's own sounds and pictures"
    assert not (game.folder / "tiknova").exists() and not list((game.folder / "home").glob("**/TikNova"))


def test_another_website_reaches_nothing(game, seat):
    assert game.ask("/api/alone/quit", {}, Origin="https://example.com")[0] == 403
    assert game.ask("/api/alone/seat", {"page": "two"}, Host="example.com")[0] == 403
    assert game.process.poll() is None


def test_only_the_sister_apps_can_be_opened(game):
    assert game.ask("/api/alone/visit", {"what": "https://example.com"})[0] == 404
    source = (ROOT / "templates/dashboard/worlds.html").read_text(encoding="utf-8")
    offered = dict(re.findall(r'^\s*"?(\w+)"?: "(https://[^"]+)"', (ROOT / "tiknova/program.py").read_text(encoding="utf-8").split("FAMILY = {", 1)[1].split("}", 1)[0].replace(", ", ",\n").replace('{"', '"'), re.M))
    assert set(offered) == {"tiknova", "controltogether", "cryptopad"} and all(link in source for name, link in offered.items() if name != "tiknova")


def test_a_window_that_is_not_there_says_so(game):
    assert game.ask("/api/play/fullscreen", {})[0] == 400


def test_quit_ends_the_program(tmp_path):
    one = Program(tmp_path)
    assert one.post("quit")["success"]
    assert one.process.wait(timeout=15) == 0
    log = (tmp_path / "game" / "vacuumadventure.log").read_text(encoding="utf-8")
    assert "shut down" in log and "[ERROR]" not in log, log      # a folder nobody has made yet once stopped a task at the very first start
    one.stop()


# ── The seat, and what is kept ───────────────────────────────────────────────


def test_one_window_plays(game, seat):
    assert game.post("seat", page="two") == {"success": True, "granted": False}
    assert game.post("here", page="two")["granted"] is False and game.post("here", page="one")["granted"]
    assert game.ask("/api/alone/keep", {"page": "two", "kept": {"home": {"round": 9}}})[0] == 409
    assert game.post("seat", page="two", before="one")["granted"], "the page before it in the same window has gone"
    assert game.post("here", page="one")["granted"] is False
    game.post("leave", page="one")
    assert game.post("here", page="two")["granted"], "a page that does not play cannot give the seat away"
    game.post("leave", page="two")
    assert game.post("seat", page="one")["granted"]


def test_what_is_kept_is_there_again(game, seat):
    kept = {"home": {"surprises": "often", "size": "small"}, "home_game": {"round": 4, "deck": "garden"}}
    assert game.post("keep", page=seat, kept=kept)["success"]
    game.post("leave", page=seat, kept={"shine": {"size": "large"}})
    told = game.post("seat", page=seat)
    assert told["kept"] == {**kept, "shine": {"size": "large"}}
    assert told["levels"]["open"] == ["living", "garden"] and set(told["levels"]["open"]) <= set(told["levels"]["known"])
    assert all(told["levels"]["faces"][level]["picture"] for level in told["levels"]["open"])


def test_only_the_game_s_own_things_are_kept(game, seat):
    for kept in ({"server": {"port": 80}}, {"home": "words"}, {"home": {"much": "x" * 2_100_000}}, [1]):
        assert game.ask("/api/alone/keep", {"page": seat, "kept": kept})[0] == 400, str(kept)[:60]
    assert "server" not in game.post("seat", page=seat)["kept"]


# ── The levels that are sold ─────────────────────────────────────────────────
# What codes, memberships and packs are is checked in test_home_levels.py: it is the same code. Here it is this program that asks.

ONE, MEMBER = "ABCD-EFGH-JKLM-NPQR", "6666-7777-8888-9999"


@pytest.fixture()
def shop():
    one = made_up_shop.Shop()
    one.start()
    yield one
    one.stop()


@pytest.fixture()
def bought(tmp_path, shop):
    one = Program(tmp_path, shop=shop.address)
    yield one
    one.stop()


def test_nobody_is_asked_before_somebody_looks(bought, shop):
    seat = bought.post("seat", page="one")["levels"]
    assert seat["open"] == ["living", "garden"] and seat["shop"]["offers"] and shop.asked == []
    assert {level["id"]: level["state"] for level in seat["shop"]["levels"]} == {level: "free" if level in levels_info.FREE else "locked" for level in levels_info.DECKS}
    bought.trade("look")
    bought.when(lambda _now: (bought.folder / "game" / "levels" / "list.json").is_file())
    time.sleep(0.3)
    bought.trade("look")
    time.sleep(0.3)
    assert shop.asked == ["list"], "once an hour at most"


def test_a_code_opens_levels_here(bought, shop):
    shop.code(ONE, credits=2)
    assert bought.trade("redeem", code="ABCD-EFGH-JKLM-NPQS") == {"success": False, "error": "This code is not known. Check it against the e-mail."}
    assert bought.trade("redeem", code=ONE.lower().replace("-", " "))["got"]["credits"] == 2
    assert bought.ask("/levels/home/pirate/scripts")[0] == 404
    assert bought.trade("choose", level="pirate")["success"]
    now = bought.when(lambda now: "pirate" in now["open"])
    assert now["shop"]["credits"] == 1 and now["open"] == ["living", "garden", "pirate"] and now["faces"]["pirate"]["picture"]
    assert json.loads(bought.get("/levels/home/pirate/scripts"))["scripts"] == ["js/home_pirate.js"] and "PLACES.pirate" in bought.get("/levels/home/pirate/js/home_pirate.js")
    assert bought.ask("/levels/home/moon/scripts")[0] == 404
    assert (bought.folder / "game" / "levels" / "home" / "pirate" / "pack.json").is_file() and not (bought.folder / "tiknova").exists(), "in its own folder"
    assert shop.agents == {f"VacuumAdventure/{program.VACUUMADVENTURE.version}"}

    shop.pack("pirate", {"js/home_pirate.js": b"HOME.PLACES.pirate = { better: true };"})      # a level has got better
    assert bought.trade("refresh")["success"]
    bought.when(lambda _now: "better" in bought.get("/levels/home/pirate/js/home_pirate.js"))
    assert json.loads(bought.get("/levels/home/pirate/scripts"))["replaced"] == 1

    assert bought.trade("release")["success"]
    assert shop.codes[ONE.replace("-", "")]["owners"] == [] and bought.levels()["open"] == ["living", "garden"] and not (bought.folder / "game" / "levels" / "home").exists()


def test_a_membership_and_a_level_that_is_newer(bought, shop):
    """Everything is open while it runs, and what came after this program says itself what it is called."""
    picture = next(path for path in (ROOT / "static/img/levels").glob("*.webp") if path.stat().st_size <= 40_000).read_bytes()
    for level in list(shop.packs):
        if level not in ("moon", "pirate"):
            del shop.packs[level]
    shop.pack("pinball", {"js/home_pinball.js": b"HOME.PLACES.pinball = {};"})
    shop.more["pinball"] = {"since": time.strftime("%Y-%m-%d", time.gmtime()), "shots": 3, "card": {"texts": ["Pinball machine", "Bumpers", "Between bumpers and flippers."], "words": {}, "gifts": {}, "drawings": {}, "picture": base64.b64encode(picture).decode()}}
    shop.code(MEMBER, days=30)
    assert bought.trade("redeem", code=MEMBER)["got"]["member"]
    now = bought.when(lambda now: {"moon", "pirate", "pinball"} <= set(now["open"]))
    new = next(level for level in now["shop"]["levels"] if level["id"] == "pinball")
    assert (new["name"], new["told"], new["new"], new["shots"], new["state"]) == ("Pinball machine", "Between bumpers and flippers.", True, 3, "member") and now["shop"]["member"] > time.time()
    assert now["known"][-1] == "pinball" and now["about"]["pinball"]["card"]["name"] == "Pinball machine" and bought.ask(now["faces"]["pinball"]["picture"])[0] == 200


def test_a_thousand_levels(bought, shop):
    """The page asks for all of them at once, again and again: it gets their names and pictures, but only the cards that stand in the list. That of
    any other is in its pack, and comes along when the level is played."""
    picture = next(path for path in (ROOT / "static/img/levels").glob("*.webp") if path.stat().st_size <= 40_000).read_bytes()
    card = {"texts": ["Teapot", "Inside the big pot", "Tea leaves everywhere.", "Sugar in the brushes"], "words": {}, "gifts": {"sock": [3, "sugar", None, None]}, "drawings": {"sugar": "<path/>"}, "picture": base64.b64encode(picture).decode()}
    shop.pack("pinball", {"js/home_pinball.js": b"HOME.PLACES.pinball = {};"})
    shop.more["pinball"] = {"card": {**card, "texts": ["Pinball machine", *card["texts"][1:]]}}
    shop.pack("teapot", {"js/home_teapot.js": b"HOME.PLACES.teapot = {};", "look/card.json": json.dumps(card).encode(), "look/card.webp": picture})
    many = [f"made{n}" for n in range(998 - len(shop.packs))]      # with the two that are free
    for level in many:
        shop.pack(level, {f"js/home_{level}.js": b"1"})
    shop.words("en", 1, {level: [f"Made-up level {level}", "A line that says what it is about in one go", "What it is like there, and what has to be cleaned. " * 5] for level in [*many, "teapot"]})
    shop.code(ONE, levels=["teapot", "pinball"])
    assert bought.trade("redeem", code=ONE)["success"]
    now = bought.when(lambda now: {"teapot", "pinball"} <= set(now["open"]) and now["faces"]["teapot"]["name"].startswith("Made-up"))
    assert len(now["known"]) == len(now["faces"]) == len(now["shop"]["levels"]) == 1000 and list(now["about"]) == ["pinball"] and now["about"]["pinball"]["card"]["gifts"]["sock"][0] == "Sugar in the brushes"
    status, text, _answer = bought.ask("/api/alone/levels", {})
    assert status == 200 and len(text.encode()) < 2_500_000
    brings = json.loads(bought.get("/levels/home/teapot/scripts"))
    assert brings["card"]["name"] == "Made-up level teapot" and brings["card"]["gifts"]["sock"][0] == "Sugar in the brushes" and brings["card"]["drawings"] == {"sugar": "<path/>"}
    assert "card" not in json.loads(bought.get("/levels/home/garden/scripts"))


def test_what_is_sold_opens_in_the_browser(bought, shop):
    for what in ("one", "all", "member", "tiknova"):
        assert bought.ask("/api/alone/visit", {"what": what})[0] == 200, what
    offers = {offer["id"]: "https://ko-fi.com/s/" + offer["kofi"] for offer in levels_info.OFFERS}
    assert shop.opened == [offers["one"], offers["all"], levels_info.KOFI_MEMBER, "https://github.com/Crypto90/TikNova"]


# ── Its own window ───────────────────────────────────────────────────────────


def opened(folder: Path, *steps) -> dict:
    """Start the program in a made-up window, do this with it, and say how the window was opened."""
    done = subprocess.run([sys.executable, str(ROOT / "tests" / "made_up_frame.py"), json.dumps(steps), "--data-dir", str(folder / "game")], cwd=ROOT, capture_output=True, text=True, timeout=60,
                          env={**os.environ, "TIKNOVA_DATA_DIR": str(folder / "tiknova"), "PYTHONDONTWRITEBYTECODE": "1"})
    assert done.returncode == (3 if ["crash"] in steps else 0), done.stderr
    return json.loads(next(line for line in done.stdout.splitlines() if line.startswith("{")))      # the log is written there too


def test_the_window_comes_back_as_it_was(tmp_path):
    """The same size at the same place, whoever moved it and however the program ended (the owner's rule: this is never lost). Every start
    shows whether the one before was kept."""
    was = {"width": 1280, "height": 720, "fullscreen": False}
    for turn, (steps, full) in enumerate([
        ([["close"]], False),
        ([["system"], ["close"]], True),                               # the green button of a Mac: the program does not hear of it
        ([["game"], ["quit"]], False),                                 # it came up filling the screen, and the button in the game leaves that
        ([["game"], ["close"]], True),
        ([["system"], ["game"], ["quit"]], True),
        ([["system"], ["game"], ["game"], ["close"]], False),
        ([["minimise"], ["close"]], False),
        ([["rest"], ["crash"]], False),
        ([["system"], ["rest"], ["crash"]], True),
        ([["quit"]], True),
    ]):
        place = {name: was[name] for name in ("x", "y", "width", "height") if name in was}
        if not was["fullscreen"]:                                      # a window that fills the screen is not moved
            place = {"x": 100 + turn, "y": 120 + turn, "width": 1000 + turn, "height": 700 + turn}
            steps = [["put", *place.values()], *steps]
        assert opened(tmp_path, *steps) == was, (turn, steps)
        was = {**place, "fullscreen": full}
    assert opened(tmp_path, ["close"]) == was


def through_windows(folder: Path, *steps, how="good") -> tuple:
    """The same as on Windows, where a program with the name of the game shows it: how the toolkit opened it (or nothing), and what the
    program was told."""
    notes = folder / "notes.txt"
    notes.unlink(missing_ok=True)
    done = subprocess.run([sys.executable, str(ROOT / "tests" / "made_up_frame.py"), json.dumps([["program", how, str(notes)], *steps]), "--data-dir", str(folder / "game")], cwd=ROOT, capture_output=True, text=True, timeout=60,
                          env={**os.environ, "TIKNOVA_DATA_DIR": str(folder / "tiknova"), "PYTHONDONTWRITEBYTECODE": "1"})
    assert done.returncode == (3 if ["crash"] in steps else 0), done.stdout + done.stderr
    toolkit = next((json.loads(line) for line in done.stdout.splitlines() if line.startswith("{")), None)
    return toolkit, [line for line in notes.read_text(encoding="utf-8").splitlines() if line != "TikNova has ended"]


def test_on_windows_it_comes_back_as_it_was_too(tmp_path):
    """There it is a window of VacuumAdventure.exe, as in TikNova, so a streaming program finds it by the same name. Every start shows
    whether the one before was kept."""
    place, full = "1280 720", False
    for turn, (steps, then) in enumerate([
        ([["close"]], False),
        ([["game"], ["close"]], True),
        ([["rest"], ["crash"]], True),                                 # it came up filling the screen, and nothing said that it no longer does
        ([["game"], ["quit"]], False),
        ([["game"], ["rest"], ["crash"]], True),
        ([["quit"]], True),
    ]):
        if not full:
            here = f"{100 + turn} {120 + turn} {1000 + turn} {700 + turn}"
            steps = [["put", *here.split()], *steps]
        toolkit, told = through_windows(tmp_path, *steps)
        assert toolkit is None and re.fullmatch(r"start http://127\.0\.0\.1:\d+/\?app=1 " + place, told[0]), (turn, told)
        assert told.count("fill") == full + steps.count(["game"]), (turn, told)
        if not full:
            place = " ".join(here.split()[2:] + here.split()[:2])
        full = then


@pytest.mark.parametrize("how", ["failed", "gone"])
def test_without_that_program_it_is_a_window_like_everywhere(tmp_path, how):
    toolkit, told = through_windows(tmp_path, ["close"], how=how)
    assert toolkit == {"width": 1280, "height": 720, "fullscreen": False} and told[0].startswith("start ")


def test_the_pictures_for_a_stream_come_back_where_they_were(tmp_path):
    """As large as the stream, whatever the screen is like, and for both games in the same place: it is the same window."""
    _toolkit, told = through_windows(tmp_path, ["picture", "tall"], ["drag", "tall", "50", "60", "1080", "1920"], ["picture", "wide"], ["close"])
    assert [line for line in told if line.startswith("picture")] == ["picture tall dots 1080 1920", "picture wide dots 1920 1080"]
    _toolkit, told = through_windows(tmp_path, ["picture", "tall"], ["picture", "wide"], ["crash"])
    assert [line for line in told if line.startswith("picture")] == ["picture tall dots 1080 1920 50 60", "picture wide dots 1920 1080 700 40"]


# ── The other pictures for a stream ──────────────────────────────────────────


def test_another_picture_has_no_start_screen(game):
    """It plays nothing and speaks of nobody who watches; which game is played next is not its business."""
    game.get("/play/shine")
    for world in ("home", "shine"):
        for kind in ("tall", "wide"):
            page = game.get(f"/play/{world}?view={kind}&app=1")
            assert "/static/js/pictures.js" in page and 'id="soon"' in page and "/static/css/alone.css" in page and "const CALM = true" in page, (world, kind)
            assert "/static/js/alone/" not in page and "/static/js/played.js" not in page and 'id="menu"' not in page, (world, kind)
    assert game.ask("/")[2].url.endswith("/play/shine") and 'id="menu"' in game.get("/play/shine?view=round")
    page = game.get("/play/home")
    assert "/static/js/alone/streams.js" in page and "const CALM = false" in page and page.index("alone/streams.js") < page.index("alone/menu.js") and page.count('id="soon"') == 1


def test_the_pictures_are_set_in_the_game(game):
    """The same settings as in TikNova. This copy has no window of its own, so its browser finds a place for them."""
    def asks(address, **data):
        return json.loads(game.ask(address, data or None)[1])
    told = asks("/api/play/pictures")
    assert not told["app"] and not told["pictures"]["tall"]["on"] and told["pictures"]["wide"]["shows"] == "plain"
    assert asks("/api/play/pictures", kind="wide", shape="21:9", cam="right", whole="no")["pictures"]["wide"]["shape"] == "21:9"
    now = asks("/api/play/pictures")["pictures"]["wide"]
    assert (now["shape"], now["cam"], now["whole"]) == ("21:9", "right", True)
    assert asks("/api/play/picture", game="home", kind="tall") == {"success": True, "window": "browser", "width": 540, "height": 960}
    assert asks("/api/play/picture", game="shine", kind="wide")["height"] == 405
    assert game.ask("/api/play/picture", {"game": "lamp", "kind": "wide"})[0] == 404
    asks("/api/play/pictures", kind="wide", shape="16:9", cam="none")


# ── Two programs from one source ─────────────────────────────────────────────


def test_they_share_nothing_that_would_be_in_the_way():
    one, two = program.TIKNOVA, program.VACUUMADVENTURE
    for name in ("key", "name", "files", "folder_variable", "lock"):
        assert getattr(one, name) != getattr(two, name), name
    ranges = [set(range(each.first_port, each.first_port + program.PORTS)) for each in (one, two)]
    assert not ranges[0] & ranges[1]


def test_the_tests_run_in_tiknova():
    assert program.THIS is program.TIKNOVA and ports.DEFAULT_PORT == 5000 and os.path.basename(paths.DB_FILE) == "tiknova.db"


def test_it_can_be_too_late_to_choose():
    with pytest.raises(SystemExit, match="too late"):
        program.choose("vacuumadventure")
    program.choose("tiknova")
    assert program.THIS is program.TIKNOVA


def test_a_port_that_is_taken_is_stepped_over(tmp_path):
    """Each program looks only in its own range, and stays where it was."""
    code = ("from tiknova import program; program.choose('vacuumadventure')\n"
            "from tiknova import ports, core\n"
            "with core.app.app_context(): core.ensure_schema()\n"
            "ports._is_free = lambda port: port not in (5300, 5301)\n"
            "print(ports.choose_port(), end=' ')\n"
            "ports._is_free = lambda port: True\n"
            "print(ports.choose_port())")
    environment = {**os.environ, "VACUUMADVENTURE_DATA_DIR": str(tmp_path)}
    environment.pop("VACUUMADVENTURE_PORT", None)
    result = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=environment, capture_output=True, text=True, timeout=60)
    assert result.stdout.split()[-2:] == ["5302", "5302"], result.stdout + result.stderr[-1500:]


# ── The page ─────────────────────────────────────────────────────────────────


@pytest.fixture(scope="module")
def pages(game, tmp_path_factory):
    """Both games as a computer gets them, and VacuumAdventure as a phone does (scripts/phone.py), made in a process of its own as well."""
    folder = tmp_path_factory.mktemp("pages")
    for name in ("home", "shine"):
        (folder / f"{name}.html").write_text(game.get("/play/" + name), encoding="utf-8")
    for view in ("tall", "wide"):
        (folder / f"{view}.html").write_text(game.get("/play/home?view=" + view), encoding="utf-8")
    code = ("import sys, pathlib; sys.path[:0] = ['.', 'scripts']; import phone; folder = pathlib.Path(sys.argv[1])\n"
            "(folder / 'phone.html').write_text(phone.pages()['home'], encoding='utf-8'); (folder / 'info.js').write_text(phone.info_js(phone.constants()), encoding='utf-8')")
    done = subprocess.run([sys.executable, "-c", code, str(folder)], cwd=ROOT, env={**os.environ, "TIKNOVA_DATA_DIR": str(folder / "data"), "VACUUMADVENTURE_DATA_DIR": str(folder / "data")}, capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stderr[-2000:]
    return folder


@needs_node
@pytest.mark.parametrize("part", ["start", "rounds", "settings", "alone", "shop", "films", "phone", "streams", "updates", "shine", "tiktok", "twitch", "versions", "presets", "bits"])
def test_the_menu(pages, part):
    """The start screen, its pages, the pause, the surprises and the winners' card: the real page in Node (tests/menu_check.mjs)."""
    result = subprocess.run(["node", str(ROOT / "tests" / "menu_check.mjs"), str(pages), part], capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert result.returncode == 0, "\n".join(line for line in result.stdout.splitlines() if not line.startswith("ok")) + result.stderr[-2000:]


@needs_node
def test_the_page_hears_what_a_newer_level_calls_its_gifts(pages):
    """The real page and rules in Node (tests/alone_check.mjs): the card of a level comes when it is played, once, and the round does not wait for it."""
    result = subprocess.run(["node", str(ROOT / "tests" / "alone_check.mjs"), "page", str(pages)], capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert result.returncode == 0, "\n".join(line for line in result.stdout.splitlines() if not line.startswith("ok")) + result.stderr[-2000:]


def test_tiknova_does_not_carry_the_menu(client):
    """The page is the same one. In TikNova it knows nothing of a menu, and gets no byte of it."""
    for world in ("home", "shine"):
        page = client.get(f"/overlay/{world}").get_data(as_text=True)
        assert "/js/alone/" not in page and "alone.css" not in page and "alone-words" not in page and 'id="menu"' not in page and "played.js" not in page


# ── The texts ────────────────────────────────────────────────────────────────


@pytest.fixture(scope="module")
def said():
    """Everything the menu says, collected as scripts/i18n_build.py collects the texts of TikNova."""
    spec = importlib.util.spec_from_file_location("i18n_build", ROOT / "scripts" / "i18n_build.py")
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    found = []
    for path in [*(ROOT / "static/js/alone").glob("*.js"), *(ROOT / "templates/alone").glob("*.html")]:
        found += build.from_calls(build.NOISE.sub("", path.read_text(encoding="utf-8")))
    spec = importlib.util.spec_from_file_location("phone_pages", ROOT / "scripts" / "phone.py")
    phone = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(phone)
    found += phone.FIRST.values()                                  # what the first page of a phone says
    tree = ast.parse((ROOT / "tiknova/audience.py").read_text(encoding="utf-8"))      # and what the program says about TikTok in words of its own
    found += [value.value for node in tree.body if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "WORDS" for value in node.value.values]
    return {text for text in found if build.has_words(text)}, build


def test_every_text_can_be_translated(said):
    """What TikNova says too is in its catalogue; the rest is in the game's own one, and nothing is in there that nobody says."""
    texts, build = said
    assert len(texts) > 80
    shared = json.loads((ROOT / "static/i18n/_texts.json").read_text(encoding="utf-8"))
    shared = set(shared if isinstance(shared, list) else shared.keys())
    for path in OWN.glob("*.json"):
        own = json.loads(path.read_text(encoding="utf-8"))
        assert sorted(texts - shared - set(own)) == [], path.name
        assert sorted(set(own) - texts) == [], f"{path.name}: nobody says this any more"
        assert [text for text, words in own.items() if build.marks_of(text) != build.marks_of(words) or not words.strip()] == [], path.name


def test_no_language_is_missing():
    """Every language of TikNova, and none of them half: what one of them says, all of them say (the test above looks at the words themselves)."""
    from tiknova import i18n
    offered = {language["code"] for language in i18n.available()} - {"en"}
    assert len(offered) == 25 and {path.stem for path in OWN.glob("*.json")} == offered
    german = set(json.loads((OWN / "de.json").read_text(encoding="utf-8")))
    for code in offered:
        own = json.loads((OWN / f"{code}.json").read_text(encoding="utf-8"))
        assert german <= set(own), code
        assert len([text for text, words in own.items() if words == text and len(text) > 25]) == 0, f"{code}: still in English"


def test_the_levels_come_in_the_order_of_tiknova():
    """Every level there is, sold ones too: it is the order of the shelf, and which of them can be played is asked elsewhere."""
    from tiknova import home
    assert home.DECKS == levels_info.DECKS and levels_info.DECKS[:2] == ("living", "garden")


def test_the_logos_are_drawings():
    for name in ("controltogether.svg", "cryptopad.svg"):
        assert "<script" not in (ROOT / "static/img/apps" / name).read_text(encoding="utf-8")
