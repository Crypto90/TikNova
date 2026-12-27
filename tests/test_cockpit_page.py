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


def rules_of(source: str, selector: str) -> str:
    """Everything a sheet says about exactly this selector."""
    return " ".join(said for names, said in re.findall(r"([^{};]+)\{([^{}]*)\}", re.sub(r"/\*.*?\*/", "", source, flags=re.DOTALL)) if selector in [" ".join(name.split()) for name in names.split(",")])


def test_the_chat_stays_readable_in_a_small_panel():
    """A match, a wide picture and a small screen together left the chat two lines. Now the page scrolls before the list gets lower than five."""
    style = (ROOT / "static" / "css" / "input.css").read_text(encoding="utf-8")
    chat, feed = re.search(r"body\.cockpit :is\(#live-chat, #live-found\) \{ flex: 1 1 (\d+)px", style), re.search(r"body\.cockpit #live-feed \{ flex: 1 1 (\d+)px", style)
    assert chat and feed and int(chat[1]) >= 150 and int(feed[1]) >= 96, "how high the lists want to be at least"
    rows = re.findall(r"body\.cockpit \.lv-main[^{}]*\{[^{}]*grid-template-rows: ([^;]+);", style)
    assert len(rows) >= 8 and all(re.sub(r"minmax\(min-content, [\d.]+fr\)", "", row).split() == ["auto"] * len(re.sub(r"minmax\(min-content, [\d.]+fr\)", "", row).split()) for row in rows), rows      # a row that may be lower than what is in it takes it away from the chat
    assert "min-height: 0" in rules_of(style, "body.cockpit .pv-pic.wide.says"), "a picture place with words in it hangs out of its card"


def test_the_list_of_sounds_lies_over_the_cards_below_it():
    """Every card is a layer of its own, and a later one covers an earlier one: the card with the buttons comes first for the keyboard, so it needs a place above."""
    style, page = ((ROOT / path).read_text(encoding="utf-8") for path in ("static/css/input.css", "templates/dashboard/live.html"))
    assert page.index('id="ck-quick"') < page.index("lv-list lv-act") < page.index("lv-list lv-chat")
    assert "z-index: 1;" in rules_of(style, "body.cockpit .lv-main > .ck-quick") and "max-height: var(--room" in rules_of(style, ".ck-sounds")


def test_what_lies_under_the_bar_makes_room_for_it():
    """In a tall game the plates of the bar lie over the switches of the game and right above its own words."""
    world, lamp, bar = ((ROOT / "templates" / path).read_text(encoding="utf-8") for path in ("overlays/_world.html", "overlays/lamp.html", "streambar.html"))
    for page in (world, lamp):
        tall = page[page.index("@media (orientation: portrait)"):]
        assert re.search(r"body\.sb-low #switches \{ top: calc\(100% ", tall)
    with_match = rules_of(bar, "#match.on ~ #gift")
    assert re.search(r"background: rgb\(\d+, \d+, \d+\)", with_match), "nothing may be read through the plate of a gift under a match"


def test_the_bar_and_the_panel_speak_like_the_rest_of_the_app():
    """The same thing has the same name everywhere: a match, the way to other levels, the panel (which is no controller), a computer, and TikNova itself."""
    here = "\n".join((ROOT / path).read_text(encoding="utf-8") for path in ("templates/streambar.html", "templates/dashboard/_cockpit.html", "templates/dashboard/live.html", "static/js/dashboard/cockpit.js", "tiknova/cockpit.py"))
    words = {path.stem: json.loads(path.read_text(encoding="utf-8")) for path in sorted((ROOT / "static" / "i18n").glob("*.json")) if path.stem != "_texts"}
    said = {code: {text: told for text, told in catalogue.items() if text in here and re.search(r"control panel|\bbar\b|\bstream\b|F8|TikNova|level|Automatic", text)} for code, catalogue in words.items()}
    card = next(text for text in words["de"] if text.startswith("Only you see it."))
    for code, catalogue in words.items():
        assert catalogue["Match"].lower()[:4] in catalogue[card].lower(), (code, catalogue["Match"])
        assert not catalogue["Control panel"].lower().startswith(catalogue["Controller"].lower()), code
        assert catalogue["Control panel (F8)"].startswith(catalogue["Control panel"]), code
    strange = {"es": "ordenador|match|stream|en directo", "it": r"\bstream\b|match", "pt": r"\bstream\b|match", "id": r"\bmatch\b", "ms": r"\bmatch\b", "tl": r"\bmatch\b", "el": r"\bmatch\b|χειριστήρι", "ja": "パソコン", "th": "แชต",
               "pl": r"\b(ty|ci|twój|twoi\w*|twoj\w*)\b", "cs": r"level|automatika", "hu": "[Pp]ályavált", "ru": r"TikNova( снова её)? \w*(л|лся|ыт)\b", "uk": r"TikNova( знову її)? \w*(в|вся)\b"}
    for code, pattern in strange.items():
        assert len(said[code]) > 12 and not {text[:40]: told for text, told in said[code].items() if re.search(pattern, told)}, code


def test_no_page_presses_anything_in_the_streaming_program():
    """The promise of the panel: TikNova only changes windows. The scripts know no other way to LIVE Studio than the switch of the preview."""
    code = "".join((ROOT / path).read_text(encoding="utf-8") for path in ("static/js/dashboard/cockpit.js", "static/js/drive.js", "templates/streambar.html"))
    assert set(re.findall(r'"(/api/[a-z/]+)"', code)) <= {"/api/cockpit", "/api/cockpit/place", "/api/cockpit/bar", "/api/stats", "/api/wheel/spin", "/api/timer/add", "/api/sounds", "/api/sounds/play"}
    assert "innerHTML" not in code and "localStorage" not in code
