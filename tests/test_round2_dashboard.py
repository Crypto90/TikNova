"""The dashboard and the docks: what a streamer loses, misses or cannot reach."""
import re
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path

import pytest
from flask import render_template

from tiknova import pages
from tiknova.core import OVERLAY_HOST, VERSION, app

ROOT = Path(__file__).resolve().parent.parent


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_dashboard_as_a_streamer_uses_it(tmp_path):
    """Dialogs, answers, an app that is gone, growing lists, the docks: the real pages and scripts in Node (tests/dashboard_check.mjs)."""
    docks = {dock["id"]: dock for dock in pages.DOCKS}
    with app.test_request_context("/"):
        files = {"dashboard": render_template("dashboard.html", version=VERSION, links="", links_host=OVERLAY_HOST), **{name: render_template("dock.html", dock=docks[name]) for name in ("controls", "chat")}}
    for name, page in files.items():
        (tmp_path / f"{name}.html").write_text(page, encoding="utf-8")
    result = subprocess.run(["node", str(ROOT / "tests" / "dashboard_check.mjs"), *(str(tmp_path / f"{name}.html") for name in files)],
                            capture_output=True, text=True, encoding="utf-8", timeout=300)
    assert result.returncode == 0, "\n".join(line for line in result.stdout.splitlines() if not line.startswith("ok")) + result.stderr[-2000:]


def test_older_messages_are_older_than_the_first_one_shown(api):
    """Paging by number repeated as many messages as had been written since the list was opened."""
    for number in range(150):
        api.sim(type="chat", username="mia", message=f"message {number}")
    first = api.get("/api/chat?limit=60")
    for number in range(20):
        api.sim(type="chat", username="mia", message=f"later {number}")
    seen, page = [m["id"] for m in first["messages"]], first
    while page["more"]:
        page = api.get(f"/api/chat?limit=60&before={seen[-1]}")
        seen += [m["id"] for m in page["messages"]]
    assert len(seen) == 150 and len(set(seen)) == 150 and first["more"] is True
    assert api.get(f"/api/chat?limit=60&before={seen[-1]}")["messages"] == []
    assert "page=" not in read("static/js/dashboard/chat.js")


def test_the_dock_knows_which_arcade_game_runs(api, sockets):
    assert api.get("/api/arcade")["running"] is None
    dock = sockets("dock")
    api.post("/api/comet/config", {"enabled": True})
    assert api.get("/api/arcade")["running"] == {"key": "comet", "name": "Comet Run"}
    assert ("arcade_changed", {"game": "comet", "enabled": True}) in dock.events()
    api.post("/api/pond/config", {"enabled": True})
    assert api.get("/api/arcade")["running"]["key"] == "pond"
    api.post("/api/pond/config", {"enabled": False})
    assert api.get("/api/arcade")["running"] is None and ("arcade_changed", {"game": "pond", "enabled": False}) in dock.events()


def test_the_dock_has_the_streamers_own_rules_first():
    from tiknova import arcade
    dock = read("templates/dock.html")
    block = dock[dock.index("const ARCADE = {"):dock.index("const arcadeHead")]
    games = set(re.findall(r"^\s{4}(\w+): ", block, re.M)) | set(re.findall(r"(\w+): rounds", block))
    assert len(games) >= 12 and games <= set(arcade._GAMES), games - set(arcade._GAMES)
    assert dock.index('group("Your rules"') < dock.index('group("Wheel and songs"') < dock.index('group("Games"')


def test_open_game_pages_and_docks_follow_the_language(api, sockets, monkeypatch):
    monkeypatch.delenv("TIKNOVA_LANGUAGE", raising=False)
    api.post("/api/i18n", {"language": "en"})
    page = sockets("overlay")
    api.post("/api/i18n", {"language": "de"})
    api.post("/api/i18n", {"language": "de"})
    assert [data for name, data in page.events() if name == "language_changed"] == [{"language": "de", "audience": "de"}]
    # overlay.js listens for every page that loads the catalogue: docks, games, Titan Raid, the giveaway
    assert 'socket.on("language_changed"' in read("static/js/overlay.js")
    for name in ("templates/dock.html", "templates/overlays/_base.html"):
        assert "/static/js/overlay.js" in read(name)


def test_every_dialog_has_a_name_and_the_ones_with_typed_text_ask_first():
    pages = read("templates/dashboard/_modals.html") + read("templates/dashboard.html")
    dialogs = re.findall(r'<div id="([\w-]+-modal)"([^>]*)>', pages)
    assert len(dialogs) >= 12
    for name, attributes in dialogs:
        label = re.search(r'aria-labelledby="([\w-]+)"', attributes)
        assert label and f'id="{label.group(1)}"' in pages, name
    asking = {name for name, attributes in dialogs if "data-asks" in attributes}
    assert asking == {"rule-modal", "goal-modal", "command-modal", "reply-modal", "welcome-modal"}


def test_names_the_streamer_typed_are_not_translated_in_lists():
    """A giveaway preset called "Coins" was shown as "Münzen", and under that name it could be neither loaded nor taken away."""
    checked = 0
    for script in ("core", "wheel", "integrations", "actions", "giveaway"):
        for option in re.findall(r"<option[^`]*?</option>", read(f"static/js/dashboard/{script}.js")):
            if re.search(r">\$\{(?:rule\.name|r\.name|name|g\.name|v)\}<", option):
                checked += 1
                assert "data-notranslate" in option and "value=" in option, (script, option)
    assert checked >= 5


def test_small_grey_text_can_be_read():
    """gray-500 has less than 4.5:1 on the app's backgrounds: too little for text of 12 pixels and less."""
    small, dark = re.compile(r"text-xs|text-\[1[012]px\]"), re.compile(r"text-gray-[56]00")
    for path in [ROOT / "templates" / "dashboard.html", *sorted((ROOT / "templates" / "dashboard").glob("*.html")), *sorted((ROOT / "static" / "js" / "dashboard").glob("*.js"))]:
        for value in re.findall(r'class(?:Name)?(?:=| = )"([^"]*)"', path.read_text(encoding="utf-8")):
            assert not (small.search(value) and dark.search(value)), f"{path.name}: {value}"
    css = read("static/css/input.css")
    assert not [line for line in css.splitlines() if "@apply" in line and re.search(r"text-\[1\dpx\]", line) and dark.search(line)]
    assert re.search(r"@media \(prefers-reduced-motion: reduce\) \{\s*\*,", css)


def test_a_long_word_does_not_push_a_page_out_of_its_window():
    """A grid without a number of columns has one, as wide as its longest word, unless it is told to be as wide as its place."""
    css = read("static/css/input.css")
    assert re.search(r"^\s*\.grid \{ grid-template-columns: minmax\(0, 1fr\); \}", css, re.M)


def test_the_songs_tab_promises_nothing_the_preview_does_not_do():
    page, script = read("templates/dashboard/songs.html"), read("static/js/dashboard/songs.js")
    assert "preview on the right" not in page and "songs-note" in page and "TN.whyQuiet" in script


class Fields(HTMLParser):
    def __init__(self):
        super().__init__()
        self.labels, self.fields = set(), []

    def handle_starttag(self, tag, attrs):
        found = dict(attrs)
        if tag == "label" and "for" in found:
            self.labels.add(found["for"])
        if tag in ("input", "textarea", "select") and found.get("type") not in ("checkbox", "radio", "hidden", "file") and "id" in found:
            self.fields.append(found)


def test_every_text_field_has_a_label():
    for page in sorted((ROOT / "templates" / "dashboard").glob("*.html")):
        parser = Fields()
        parser.feed(re.sub(r"\{%.*?%\}|\{\{.*?\}\}|\{#.*?#\}", "", page.read_text(encoding="utf-8"), flags=re.S))
        for field in parser.fields:
            assert field["id"] in parser.labels or "aria-label" in field or "aria-labelledby" in field, f"{page.name}: {field['id']}"
