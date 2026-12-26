"""The pages of the Companion and its page in the dashboard, as a streamer uses them, and whether the second door lets through
whatever they ask for (tiknova/companion.py)."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from flask import render_template

from tiknova import companion, i18n, play
from tiknova.core import OVERLAY_HOST, VERSION, app

ROOT = Path(__file__).resolve().parent.parent


def _pages() -> dict:
    with app.test_request_context("/"):
        return {"companion": render_template("companion.html", version=VERSION, playable=play.PLAYABLE), "door": render_template("companion_door.html", version=VERSION, playable=play.PLAYABLE),
                "dashboard": render_template("dashboard.html", version=VERSION, links="", links_host=OVERLAY_HOST)}


@pytest.fixture(scope="module")
def walk(tmp_path_factory):
    """One walk through all pages in Node. Returns what it said."""
    if not shutil.which("node"):
        pytest.skip("needs Node")
    folder = tmp_path_factory.mktemp("pages")
    for name, page in _pages().items():
        (folder / f"{name}.html").write_text(page, encoding="utf-8")
    result = subprocess.run(["node", str(ROOT / "tests" / "companion_check.mjs"), *(str(folder / f"{name}.html") for name in ("companion", "door", "dashboard"))],
                            capture_output=True, text=True, encoding="utf-8", timeout=900)       # a few seconds of work, but a busy computer takes its time
    return result.returncode, result.stdout, result.stderr


def _said(walk, what: str):
    return json.loads(next(line for line in walk[1].splitlines() if line.startswith(what + " ")).split(" ", 1)[1])


def test_the_companion_as_a_streamer_uses_it(walk):
    code, out, errors = walk
    assert code == 0, "\n".join(line for line in out.splitlines() if not line.startswith(("ok", "CALLS", "EVENTS"))) + errors[-2000:]


def test_the_door_lets_through_what_the_pages_ask_for(walk):
    """A button whose request is refused, or whose field is dropped on the way, would look as if it worked."""
    own = {("GET", "/companion/me"), ("POST", "/companion/pair"), ("POST", "/companion/leave")}
    refused, dropped = [], []
    for method, path, fields in _said(walk, "CALLS"):
        if (method, path) in own or path.startswith("/api/companion"):
            continue
        way = companion.way_of(method, path)
        if way is None:
            refused.append(f"{method} {path}")
        elif wrong := {name: value for name, value in fields.items() if name not in way.takes or not companion.fits(value, way.takes[name])}:
            dropped.append(f"{method} {path} {wrong}")
    assert not refused and not dropped, (refused, dropped)


def test_the_door_passes_on_every_event_the_page_waits_for(walk):
    assert not set(_said(walk, "EVENTS")) - set(companion.EVENTS) - {"connect", "disconnect", "connect_error", "app_version"}      # that one the door says itself


def test_nothing_in_the_pages_is_refused_by_their_own_rules():
    """The pages may only run scripts that are files (Content-Security-Policy), and each of those has to come through the door."""
    pages = _pages()
    for name in ("companion", "door"):
        page = pages[name]
        assert not re.search(r"<script(?![^>]* src=)", page) and not re.search(r"\son\w+=", page), name
        for file in re.findall(r'(?:src|href)="([^"#]+)"', page):
            assert companion.FILES.fullmatch(file) or companion.way_of("GET", file), (name, file)
            assert file == "/i18n.js" or (ROOT / file.lstrip("/")).is_file(), (name, file)
    for script in (ROOT / "static/js/companion").glob("*.js"):
        text = script.read_text(encoding="utf-8")
        assert "/static/js/companion/" + script.name in pages["companion"] + pages["door"], script.name
        for file in re.findall(r'"(/static/[^"]+\.\w+)"', text):
            assert companion.FILES.fullmatch(file), (script.name, file)


def test_the_page_is_there_before_a_device_is_known_and_tells_nothing():
    """The page that asks for the code is read by whoever is in the Wi-Fi."""
    door = _pages()["door"]
    assert "data-playable" not in door and "socket.io" not in door and "/api/" not in (ROOT / "static/js/companion/door.js").read_text(encoding="utf-8")


def test_levels_have_the_names_of_the_dashboard():
    """They are taken from templates/dashboard/worlds.html, each as a text of its own: joined, no translation would fit."""
    page = _pages()["companion"]
    names = dict(re.findall(r'data-deck="(\w+)"><p>([^<]+)</p>', page))
    assert names["living"] == "Living room" and names["garden"] == "Garden" and len(names) > 40
    known = i18n.catalogue("de")
    assert "Garden" in known and known["Garden"] in i18n.localize_html(page, "de")
