"""The music of the 3D games: a band of recorded notes plays a theme of its own in every place (static/js/music.js, static/js/games/*_tunes.js).
The recordings and the player keep the same numbers, every theme is written correctly, and nobody is asked for a note nobody recorded."""
import ast
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from tiknova import home, shine

ROOT = Path(__file__).resolve().parents[1]
JS, SOUNDS = ROOT / "static" / "js", ROOT / "static" / "sounds" / "play"

PLAY = """
const fs = require("fs"), out = {};
global.window = {}; global.setInterval = function () { return 0; }; global.performance = { now: function () { return 0; } };
for (const file of ["music.js", "games/home_tunes.js", "games/shine_tunes.js"]) eval(fs.readFileSync(process.argv[1] + "/" + file, "utf8"));
const M = window.MUSIC;
out.recorded = M.RECORDED; out.themes = {};
for (const [game, all] of [["home", window.HOME.TUNES], ["shine", window.SHINE_TUNES]]) for (const name in all) {
  const t = all[name], beats = t.beats || 4;
  out.themes[game + "." + name] = { key: t.key, scale: t.scale, known: !!M.SCALES[t.scale], beats: beats, players: M.players(t),
    bars: t.tune.split("|").map(function (bar) { return bar.trim().split(/\\s+/).reduce(function (sum, word) { return sum + Number(word.split(":")[1]); }, 0); }),
    figures: [].concat(t.pluck[3], t.bass ? [t.bass[2]] : [], (t.beat || []).map(function (b) { return b[2]; })).map(function (f) { return f.length; }),
    notes: [[0, 0], [1, 0], [1, 1]].map(function (how) { return M.bars(t, 48, { share: how[0], power: how[1] }).map(function (n) { return [n.who, n.note, n.at, n.gain, n.long]; }); }) };
}
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def played():
    if not shutil.which("node"):
        pytest.skip("Node is not here")
    result = subprocess.run(["node", "-e", PLAY, str(JS)], capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr[-2000:]
    return json.loads(result.stdout)


def test_the_player_and_the_recordings_keep_the_same_numbers(played):
    script = (ROOT / "scripts" / "game_sounds.py").read_text(encoding="utf-8")
    table = ast.literal_eval(re.search(r"^BAND = (\{.*?^\})", script, re.S | re.M).group(1))
    assert {name: list(row[1:5]) for name, row in table.items()} == played["recorded"]
    for name in [*table, "drums"]:
        assert (SOUNDS / f"band-{name}.mp3").stat().st_size > 5000, name


def test_every_place_has_a_theme_of_its_own(played):
    themes = played["themes"]
    assert {name.split(".")[1] for name in themes if name.startswith("home.")} >= set(home.DECKS) & {name.split(".")[1] for name in themes}
    assert {name.split(".")[1] for name in themes if name.startswith("shine.")} == set(shine.DECKS)
    order = re.search(r"HOME\.ORDER = (\[.*?\]);", (JS / "games" / "home_site.js").read_text(encoding="utf-8")).group(1)
    assert set(json.loads(order)) <= {name.split(".")[1] for name in themes if name.startswith("home.")}, "a place that can be played has no music"


def test_the_themes_are_written_correctly_and_can_be_played(played):
    for name, theme in played["themes"].items():
        assert theme["known"], name
        assert all(bar == theme["beats"] for bar in theme["bars"]), f"{name}: a bar of the tune is too long or too short: {theme['bars']}"
        assert all(length == theme["beats"] * 2 for length in theme["figures"]), f"{name}: a figure does not fill its bar"
        calm, full, wild = theme["notes"]
        assert sum(n[3] for n in calm) < sum(n[3] for n in full) and len(full) < len(wild), f"{name}: it does not grow with the work and the gifts"
        for who, note, at, gain, long in full + wild:
            assert at > -0.2 and 0 < gain < 1.4 and long > 0, name
            if who != "drums":
                low, apart, many, _ = played["recorded"][who]
                assert low - 5 <= note <= low + apart * (many - 1) + 5, f"{name}: {who} plays {note}"
        for file in theme["players"]:
            assert (SOUNDS / f"{file}.mp3").exists(), file
