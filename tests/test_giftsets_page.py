"""The card "Gifts" of the games the streamer plays, and the picker in which a gift is chosen: the real page and scripts in Node."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from flask import render_template

from tiknova import home, lamp, shine
from tiknova.core import OVERLAY_HOST, VERSION, app

ROOT = Path(__file__).resolve().parent.parent
GAMES = {"home": home, "shine": shine, "lamp": lamp}


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_card_and_the_picker_as_a_streamer_uses_them(api, tmp_path):
    """Presets, the picker, gifts that change places, all games at once, presets of one's own, and a gift as a setting elsewhere (tests/giftsets_check.mjs)."""
    with app.test_request_context("/"):
        (tmp_path / "dashboard.html").write_text(render_template("dashboard.html", version=VERSION, links="", links_host=OVERLAY_HOST), encoding="utf-8")
    games = {name: {**api.get(f"/api/{name}"), "effects": game.HELP + game.TROUBLE} for name, game in GAMES.items()}
    (tmp_path / "games.json").write_text(json.dumps({"games": games, "levels": api.get("/api/home/levels"), "pictures": api.get("/api/play/pictures"), "known": api.get("/api/gifts")["known"],
                                                      "fields": {path: api.get(path) for path in ("/api/timer", "/api/games", "/api/overlays", "/api/widgets/socials", "/api/docks")}}), encoding="utf-8")
    result = subprocess.run(["node", str(ROOT / "tests" / "giftsets_check.mjs"), str(tmp_path / "dashboard.html"), str(tmp_path / "games.json")],
                            capture_output=True, text=True, encoding="utf-8", timeout=300)
    assert result.returncode == 0, "\n".join(line for line in result.stdout.splitlines() if not line.startswith("ok")) + result.stderr[-2000:]


def test_the_shared_script_knows_nothing_of_the_dashboard():
    """A game on its own uses it as well: no page, no server, nothing that only TikNova has."""
    code = re.sub(r"/\*.*?\*/|(?<!:)//.*", "", (ROOT / "static" / "js" / "gift_sets.js").read_text(encoding="utf-8"), flags=re.DOTALL)
    assert not re.search(r"\bTN\b|\bdocument\b|\bfetch\b|\bsocket\b|localStorage", code)
    page = (ROOT / "templates" / "dashboard.html").read_text(encoding="utf-8")
    assert page.index("js/gift_sets.js") < page.index("js/dashboard/core.js") < page.index("js/dashboard/giftsets.js")


def test_the_picker_lies_on_top_of_every_other_dialog():
    """It is opened from the editor of a rule, too, and of two dialogs the later one in the file is in front."""
    dialogs = re.findall(r'<div id="([\w-]+)" class="tn-modal\b', (ROOT / "templates" / "dashboard" / "_modals.html").read_text(encoding="utf-8"))
    assert dialogs[-1] == "gift-modal" and "rule-modal" in dialogs


def test_nobody_has_to_type_the_name_of_a_gift():
    """Every field for a gift is a hidden one with the button that opens the picker right behind it, and it says what it is for."""
    fields = 0
    for path in [*(ROOT / "templates").rglob("*.html"), *(ROOT / "static" / "js" / "dashboard").glob("*.js")]:
        text = path.read_text(encoding="utf-8")
        assert "gift-names" not in text, path.name
        for field, behind in re.findall(r"(<input [^>]*\bdata-gift-field\b[^>]*>)(.{0,80})", text, re.DOTALL):
            if "…" in field:
                continue                                         # the description in gifts.js
            fields += 1
            assert 'type="hidden"' in field and "aria-label=" in field, (path.name, field)
            assert behind.startswith('<button type="button" class="gp-gift" data-action="gifts.choose"></button>'), (path.name, field)
    assert fields == 6                                           # a rule, the timer, both teams of the Gift Battle, the test events, the Gift Counter
