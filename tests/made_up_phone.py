"""A phone for VacuumAdventure, made up: the folder from scripts/phone.py in any browser, with a small server that does what the shells in mobile/ do.

    python scripts/phone.py <folder>
    python tests/made_up_phone.py <folder> [--port 5140] [--kind phone|tablet|tv] [--tag de-DE] [--memory 4000] [--fell] [--shop]

--shop: with the made-up shop of tests/made_up_shop.py; its codes are said at the start. Without it nobody can be reached.
What it keeps is gone when it ends."""
import argparse
import hashlib
import io
import json
import re
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

KINDS = {"html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "json": "application/json", "webp": "image/webp", "png": "image/png", "svg": "image/svg+xml", "mp3": "audio/mpeg", "glb": "model/gltf-binary", "woff2": "font/woff2"}

POLICY = re.search(r'POLICY = "([^"]+)"', (Path(__file__).resolve().parent.parent / "mobile/android/src/com/vacuumadventure/game/MainActivity.java").read_text(encoding="utf-8"))[1]      # what the page may load, as on a phone


class Phone:
    """What the shell of a phone does. The page says everything in one string; what is a question gets an answer."""

    def __init__(self, folder: Path, kind: str = "phone", tag: str = "en", memory: int = 0, fell: bool = False, info: dict | None = None):
        self.folder, self.start, self.info = folder, {"kind": kind, "system": "android", "tag": tag, "memory": memory, "fell": fell}, info or {}
        self.kept: dict[str, str] = {}
        self.packs: dict[str, str] = {}
        self.files: dict[str, bytes] = {}
        self.said: list[dict] = []
        self.aside = b""
        self.lock = threading.RLock()

    def say(self, said: dict):
        what = said["what"]
        with self.lock:
            if what != "feel":
                self.said.append(said)
            if what == "keep":
                self.kept[said["name"]] = said["text"]
            elif what == "begun":
                self.start["fell"] = False
            elif what == "visit":
                return {"fine": self.start["kind"] != "tv"}
            elif what == "names":
                with zipfile.ZipFile(io.BytesIO(self.aside)) as pack:
                    return {"names": [[one.filename, one.file_size] for one in pack.infolist()]}
            elif what == "unpack":
                before = said["level"] in self.packs
                with zipfile.ZipFile(io.BytesIO(self.aside)) as pack:
                    self.files = {name: raw for name, raw in self.files.items() if not name.startswith(said["level"] + "/")} | {said["level"] + "/" + name: pack.read(name) for name in pack.namelist()}
                self.packs[said["level"]] = said["text"]
                return {"before": before}
            elif what == "drop":
                self.packs, self.files = {}, {}
                return {}
        if what in ("http", "pull"):
            return self.reach(said)
        return None

    def reach(self, said: dict):
        fields = urllib.parse.urlencode(said["fields"])
        get = said.get("method") == "GET"
        try:
            with urllib.request.urlopen(urllib.request.Request(said["url"] + ("?" + fields if get else ""), None if get else fields.encode(), {"User-Agent": "VacuumAdventure/phone"}), timeout=20) as answer:
                status, kind, raw = answer.status, answer.headers.get("Content-Type") or "", answer.read()
        except urllib.error.HTTPError as error:
            status, kind, raw = error.code, error.headers.get("Content-Type") or "", error.read()
        except OSError:
            return {"error": "no connection"}
        if said["what"] == "http" or status != 200 or "json" in kind:
            return {"status": status, "type": kind, "text": raw.decode("utf-8", "replace")}
        self.aside = raw[: said["most"] + 1]
        return {"status": status, "type": kind, "size": len(self.aside), "sha256": hashlib.sha256(self.aside).hexdigest()}

    def file(self, path: str) -> bytes | None:
        if path == "/shell.js":
            with self.lock:
                return ("window.SHELL_START = " + json.dumps(self.start | {"kept": self.kept, "packs": self.packs}) + """;
window.SHELL_SEND = function (text) {
  fetch("/shell/say", { method: "POST", body: text, keepalive: text.length < 60000 }).then(function (answer) { return answer.json(); }).then(function (it) { const id = JSON.parse(text).id; if (id) SHELL.answer(id, it); });
};
""").encode()
        level = re.fullmatch(r"/levels/home/(.+)", path)
        if level:
            return self.files.get(level[1])
        where = (self.folder / (path.lstrip("/") or "index.html")).resolve()
        if ".." in path or not where.is_file():
            return None
        raw = where.read_bytes()
        return raw if path != "/info.js" or not self.info else raw + ("Object.assign(window.PHONE_INFO, " + json.dumps(self.info) + ");\n").encode()

    def serve(self, port: int = 0) -> ThreadingHTTPServer:
        phone = self

        class Answers(BaseHTTPRequestHandler):
            def answer(self, status: int, kind: str, raw: bytes):
                self.send_response(status)
                self.send_header("Content-Type", kind)
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Security-Policy", POLICY)
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self):
                path = urllib.parse.unquote(self.path.split("?")[0])
                raw = phone.file(path)
                self.answer(404 if raw is None else 200, KINDS.get(path.rsplit(".", 1)[-1], "text/html; charset=utf-8" if path == "/" else "application/octet-stream"), raw or b"")

            def do_POST(self):
                said = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                self.answer(200, "application/json", json.dumps(phone.say(said)).encode())

            def log_message(self, *_):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", port), Answers)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        return server


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--port", type=int, default=5140)
    parser.add_argument("--kind", default="phone", choices=("phone", "tablet", "tv"))
    parser.add_argument("--tag", default="en")
    parser.add_argument("--memory", type=int, default=0)
    parser.add_argument("--fell", action="store_true")
    parser.add_argument("--shop", action="store_true")
    asked = parser.parse_args()
    info = {"shop": "http://127.0.0.1:9/"}
    if asked.shop:
        sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent)]
        import made_up_shop
        from tiknova import ed25519
        shop = made_up_shop.Shop()
        shop.code("ABCD-EFGH-JKLM-NPQR", credits=2)
        shop.code("6666-7777-8888-9999", days=30)
        shop.start()
        info = {"shop": shop.address} | {name: ed25519.b64(ed25519.public(made_up_shop.SEEDS[key])) for name, key in (("proofKey", "PROOF_KEY"), ("supporterKey", "SUPPORTER_KEY"), ("packKey", "PACK_KEY"))}
        print("codes: ABCD-EFGH-JKLM-NPQR (two levels to choose), 6666-7777-8888-9999 (a membership)")
    Phone(asked.folder.resolve(), asked.kind, asked.tag, asked.memory, asked.fell, info).serve(asked.port)
    print(f"http://127.0.0.1:{asked.port}/", flush=True)
    threading.Event().wait()


if __name__ == "__main__":
    main()
