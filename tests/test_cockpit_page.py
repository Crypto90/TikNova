"""The stream bar, the control panel and the lent automatic mode as a streamer meets them: the real pages and scripts in Node. The part of the server is in test_cockpit.py."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from flask import render_template

from tiknova import home, shine
from tiknova.core import OVERLAY_HOST, VERSION, app

ROOT = Path(__file__).resolve().parent.parent
needs_node = pytest.mark.skipif(not shutil.which("node"), reason="needs Node")


def looked_at(check: str, *given) -> None:
    result = subprocess.run(["node", str(ROOT / "tests" / check), *map(str, given)], capture_output=True, text=True, encoding="utf-8", timeout=300)
    assert result.returncode == 0, "\n".join(line for line in result.stdout.splitlines() if not line.startswith("ok")) + result.stderr[-2000:]


@needs_node
def test_the_bar_over_the_game(tmp_path):
    """Every state of the strip, a match, large gifts, notes and the chat, one line in every language, and names that are only text (tests/streambar_check.mjs)."""
    with app.test_request_context("/"):
        (tmp_path / "streambar.html").write_text(render_template("streambar.html", version=VERSION), encoding="utf-8")
    looked_at("streambar_check.mjs", tmp_path / "streambar.html", ROOT / "static" / "i18n")


@needs_node
def test_the_panel_and_the_card_with_its_switches(tmp_path):
    """Opening and closing, F8, where the picture of the game goes and when not, lists drawn in the page, no titles, the tab from before, the quick buttons (tests/cockpit_check.mjs)."""
    with app.test_request_context("/"):
        (tmp_path / "dashboard.html").write_text(render_template("dashboard.html", version=VERSION, links="", links_host=OVERLAY_HOST), encoding="utf-8")
    looked_at("cockpit_check.mjs", tmp_path / "dashboard.html")


@needs_node
def test_the_wheel_is_lent_and_given_back(api, client, tmp_path, monkeypatch):
    """Station Shine and VacuumAdventure with the panel beside them, also while a place is built, with the list of levels or the workshop open (tests/world_check.mjs)."""
    now, states = [1_800_000_000.0], {}
    for name, game in (("home", home.game), ("shine", shine.game)):
        monkeypatch.setattr(game, "clock", lambda: now[0])
        api.post(f"/api/{name}/config", {"enabled": True, "coins": 40})
        api.post(f"/api/{name}/reset")
        assert api.post(f"/api/{name}/seat", {"page": "one"})["granted"]
        states[name] = api.get(f"/api/{name}")["state"]
        (tmp_path / (name + ".html")).write_text(client.get("/overlay/" + name).get_data(as_text=True), encoding="utf-8")
    api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=5, count=1)
    api.post("/api/shine/report", {"page": "one", "total": 1000, "dirt": 10, "elapsed": 89, "credits": {"mia": [400, 0]}})
    won = api.post("/api/shine/won", {"page": "one", "seconds": 90, "credits": {"mia": [500, 0]}})["state"]
    api.sim(type="chat", username="mia", nickname="Mia", message="2")
    with app.app_context():
        for _ in range(shine.game.VOTE_SECONDS + 1):
            now[0] += 1
            shine.game.seat["at"] = now[0]
            shine.game.tick()
    after = api.post("/api/shine/begin", {"page": "one"})["state"]
    assert won["last"]["winners"] and after["phase"] == "play" and states["home"]["phase"] == "play"
    (tmp_path / "states.json").write_text(json.dumps({"won": won, "next": after}), encoding="utf-8")
    (tmp_path / "home.json").write_text(json.dumps(states["home"]), encoding="utf-8")
    looked_at("world_check.mjs", tmp_path / "shine.html", tmp_path / "states.json", tmp_path / "home.html", tmp_path / "home.json")


def test_what_belongs_to_the_panel_stands_behind_its_class():
    """Closed, the dashboard must look exactly as before: every rule that moves something of it needs the class only the open panel sets."""
    style = re.sub(r"/\*.*?\*/", "", (ROOT / "static" / "css" / "input.css").read_text(encoding="utf-8"), flags=re.DOTALL)
    rules = [" ".join(rule.split()) for rule in re.findall(r"([^{}]+)\{", style) if re.search(r"\.cockpit|[.#]ck-", rule)]
    parts = [part.strip() for rule in rules for part in re.split(r",(?![^()]*\))", rule)]      # a comma inside :is(…) or :not(…) parts nothing
    assert len(parts) > 40 and not [part for part in parts if not re.search(r"\.cockpit|[.#]ck-", part)]


def test_no_page_presses_anything_in_the_streaming_program():
    """The promise of the panel: TikNova only changes windows. The scripts know no other way to LIVE Studio than the switch of the preview."""
    code = "".join((ROOT / path).read_text(encoding="utf-8") for path in ("static/js/dashboard/cockpit.js", "static/js/drive.js", "templates/streambar.html"))
    assert set(re.findall(r'"(/api/[a-z/]+)"', code)) <= {"/api/cockpit", "/api/cockpit/place", "/api/cockpit/bar", "/api/stats", "/api/wheel/spin", "/api/timer/add", "/api/sounds", "/api/sounds/play"}
    assert "innerHTML" not in code and "localStorage" not in code
