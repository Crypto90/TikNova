"""A made-up shop for the checks of VacuumAdventure as a game of its own: it answers like the project's server (psrpt_looks.php), with
keys and codes of its own, on this computer. Below /media/ it is the game's website, with the words of the new levels.

    shop = Shop(); shop.start()                      in a check: shop.codes, shop.asked and shop.packs can be read and changed
    python tests/made_up_shop.py <address> …         vacuumadventure.py with everything that follows, asking the shop at this address. What
                                                     it would show in the browser goes to shop.opened: no window opens on this computer

Never loads anything of ``tiknova`` that would settle which program this is."""
import hashlib
import io
import json
import runpy
import sys
import threading
import time
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tiknova import ed25519  # noqa: E402
from tiknova import levels_info as info  # noqa: E402

SEEDS = {name: hashlib.sha256(b"made up: " + name.encode()).digest() for name in ("PROOF_KEY", "SUPPORTER_KEY", "PACK_KEY")}
PLACES = 6


def as_shop(address: str) -> None:
    """Make the program ask this shop, and believe what it signs."""
    info.SHOP, info.MEDIA = address, address + "media/"
    for name, seed in SEEDS.items():
        setattr(info, name, ed25519.b64(ed25519.public(seed)))


class Shop:
    def __init__(self):
        self.codes, self.asked, self.agents, self.packs, self.more, self.lost, self.opened, self.slow = {}, [], set(), {}, {}, [], [], 0.0
        self.site, self.marks, self.read, self.endless, self.enough, self.refuses = {}, {}, [], False, 0, ()      # the words files by language, what the list says about them, and which were asked for; endless: the website sends one sign now and then and is never done; enough: so many packs it gives, and then no more today; refuses: the levels it does not give, whatever it said before
        self.told = {"member": "4 €", "standalone": "", "offers": [dict(offer) for offer in info.OFFERS]}
        for level in info.DECKS:
            if level not in info.FREE:
                self.pack(level, {f"js/home_{level}.js": f"HOME.PLACES.{level} = {{}};".encode()})

    def pack(self, level: str, files: dict) -> None:
        held = io.BytesIO()
        with zipfile.ZipFile(held, "w") as file:
            for name, content in files.items():
                file.writestr(name, content)
        self.packs[level] = held.getvalue()

    def words(self, language: str, number: int, levels: dict, listed: bool = True) -> None:
        """The website gets a words file, and the list its mark, unless somebody forgot one of the two."""
        text = json.dumps({"v": 1, "n": number, "words": language, "levels": levels}, ensure_ascii=False)
        file = {"list": text, "sig": ed25519.b64(ed25519.sign(SEEDS["PACK_KEY"], text.encode()))}
        self.site[language] = json.dumps(file).encode()
        if listed:
            self.marks[language] = file["sig"][:16]

    def code(self, code: str, levels=(), credits: int = 0, days: int = 0) -> str:
        """A code that was bought: for these levels ("all": every one), for some to choose, or for a membership of so many days."""
        self.codes[code.replace("-", "")] = {"levels": list(levels), "credits": credits, "until": int(time.time()) + days * 86400 if days else 0, "owners": []}
        return code

    # ── What it signs ──
    def sign(self, key: str, prefix: str, said: dict) -> str:
        text = json.dumps(said, separators=(",", ":")).encode()
        return prefix + ed25519.b64(text) + "." + ed25519.b64(ed25519.sign(SEEDS[key], text))

    def listed(self) -> dict:
        text = json.dumps({"v": 1, "engine": info.ENGINE, "shop": self.told, **({"words": self.marks} if self.marks else {}), "levels": [{"id": level, "name": level.capitalize(), "sha256": hashlib.sha256(data).hexdigest(), "size": len(data), "needs": 1, **self.more.get(level, {})} for level, data in self.packs.items()]})
        return {"list": text, "sig": ed25519.b64(ed25519.sign(SEEDS["PACK_KEY"], text.encode()))}

    def mine(self, owner) -> list:
        return [code for code in self.codes.values() if owner and owner in code["owners"]]

    def proofs(self, who: dict) -> list:
        now = int(time.time())
        return [self.sign("PROOF_KEY", "psrpt-o1.", {"v": 1, "inst": who["inst"], "item": "level:" + level, "iat": now, "exp": now + 365 * 86400}) for level in sorted({level for code in self.mine(who["owner"]) for level in code["levels"]})]

    def member(self, code: dict) -> dict:
        if not code["until"]:
            return {}
        return {"member": "active", "key": self.sign("SUPPORTER_KEY", "psrpt-s1.", {"v": 1, "id": "0123456789abcdef", "exp": code["until"]})} if code["until"] > time.time() else {"member": "ended"}

    # ── What it answers ──
    def answer(self, who: dict) -> tuple:
        action, code = who.get("action"), self.codes.get(who.get("code", "").replace("-", ""))
        mine = self.mine(who.get("owner"))
        if action in ("peek", "redeem"):
            if code is None:
                return 404, {"error": "this code is not known"}
            if action == "redeem" and who["owner"] not in code["owners"]:
                if len(code["owners"]) >= PLACES:
                    return 403, {"code": "full", "error": "full"}
                code["owners"].append(who["owner"])
            return 200, {"levels": code["levels"], "level_credits": code["credits"], "looks": [], **self.member(code)}
        if action == "choose_level":
            code = next((one for one in mine if one["credits"]), None)
            if code is None:
                return 403, {"code": "none", "error": "none"}
            code["credits"] -= 1
            code["levels"].append(who["level"])
        if action in ("levels", "choose_level"):
            return 200, {"levels": sorted({level for one in mine for level in one["levels"]}), "level_credits": sum(one["credits"] for one in mine), "member": any(one["until"] > time.time() for one in mine), "proofs": self.proofs(who)}
        if action == "renew":
            return 200, next((self.member(one) for one in mine if one["until"]), {"member": "ended"})
        if action == "level":
            covered = "key" in who or any("all" in one["levels"] or who["id"] in one["levels"] for one in mine)
            time.sleep(self.slow)
            if who["id"] in self.refuses:
                return 403, {"code": "not_covered", "error": "nothing covers this level"}
            if self.enough and self.asked.count("level") > self.enough:
                return 429, {"code": "rate_limited", "error": "enough"}
            return (200, self.packs[who["id"]]) if covered else (403, {"error": "nothing covers this level"})
        if action == "release":
            for one in mine:
                one["owners"].remove(who["owner"])
        elif action == "lost":
            self.lost.append(who["email"])
        else:
            return 400, {"error": "unknown action"}
        return 200, {}

    # ── Where it stands ──
    def start(self) -> str:
        shop = self

        class Door(BaseHTTPRequestHandler):
            def say(self, status, said):
                file = isinstance(said, bytes)
                words = said if file else json.dumps({"ok": status == 200, **said}).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/octet-stream" if file else "application/json")
                self.send_header("Content-Length", str(len(words)))
                self.end_headers()
                self.wfile.write(words)

            def website(self, name):
                shop.read.append(name)
                if not shop.endless:
                    return self.say(200, shop.site[name]) if name in shop.site else self.say(404, b"<html>")
                self.send_response(200)
                self.end_headers()
                try:
                    while shop.endless:
                        time.sleep(.05)
                        self.wfile.write(b" ")
                except OSError:                                    # nobody waits for it any more
                    pass

            def do_GET(self):
                address = urlsplit(self.path)
                if address.path.startswith("/media/words/"):
                    return self.website(address.path[len("/media/words/"):].removesuffix(".json"))
                asked = parse_qs(address.query)
                if "opened" in asked:
                    shop.opened += asked["opened"]
                else:
                    shop.asked.append("list")
                    shop.agents.add(self.headers.get("User-Agent"))
                self.say(200, {"levels": shop.listed()} if asked.get("levels") == [str(info.ENGINE)] else {})

            def do_POST(self):
                text = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                who = {name: values[0] for name, values in parse_qs(text.decode()).items()}      # requests sends data=… like a form
                shop.asked.append(who.get("action"))
                shop.agents.add(self.headers.get("User-Agent"))
                self.say(*shop.answer(who))

            def log_message(self, *_):
                pass
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Door)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.address = f"http://127.0.0.1:{self.server.server_port}/"
        return self.address

    def stop(self) -> None:
        self.endless = False
        self.server.shutdown()
        self.server.server_close()


if __name__ == "__main__":
    as_shop(sys.argv[1])
    webbrowser.open = lambda address, *_, **__: bool(urlopen(info.SHOP + "?" + urlencode({"opened": address}), timeout=10).read())
    sys.argv = [str(ROOT / "vacuumadventure.py"), *sys.argv[2:]]
    runpy.run_path(sys.argv[0], run_name="__main__")
