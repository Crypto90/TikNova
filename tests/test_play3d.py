"""The 3D games' tool box (static/js/play3d.js) is plain JavaScript, so its checks are too: tests/play3d_check.mjs drives
a pod into furniture, sweeps and throws dust, and measures what happens; tests/shine_decks_check.mjs puts every deck of Station
Shine together and looks whether it can be played, tests/home_parts_check.mjs looks at single parts of VacuumAdventure, tests/still_check.mjs at its shadows, tests/home_round_check.mjs at what must not leap after hours or stay behind from the last round, tests/film_check.mjs at the films in the list of levels, tests/tunes_check.mjs at the music, tests/litter_check.mjs at loose dirt before the robot, and tests/home_places_check.mjs at every place of it, tests/home_away_check.mjs looks
whether leaving a place gives back what it had put on the graphics card, and tests/camera_check.mjs whether the camera flies through anything. Node runs them where it and the packages are there."""
import os
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from tiknova import home, levels_info

ROOT = Path(__file__).resolve().parent.parent
needs_node = pytest.mark.skipif(not shutil.which("node") or not (ROOT / "node_modules" / "three").is_dir(), reason="needs Node and npm install")


def run(script, *words):
    try:
        result = subprocess.run(["node", str(ROOT / "tests" / script), *words], capture_output=True, text=True, timeout=1800)       # a busy computer takes its time, and that is no fault of the game
    except subprocess.TimeoutExpired:
        return " ".join((script, *words)) + ": not done after half an hour"
    return "" if result.returncode == 0 else " ".join((script, *words)) + "\n" + result.stdout[-3000:] + result.stderr[-2000:]


@needs_node
@pytest.mark.parametrize("script", ["play3d_check.mjs", "shine_decks_check.mjs", "home_parts_check.mjs", "still_check.mjs", "home_round_check.mjs", "litter_check.mjs", "film_check.mjs", "tunes_check.mjs"])
def test_nothing_is_driven_through_no_dust_is_lost_and_every_deck_can_be_played(script):
    assert not run(script)


@needs_node
def test_a_place_that_is_left_gives_back_what_it_had_drawn():
    assert not run("home_away_check.mjs")


@needs_node
def test_the_camera_flies_through_nothing():
    """A camera that passes through a wall or a tree makes people sick (the owner, 26 Dec 2026). This is a small part, in less than a minute: a made-up room, one place in the wide
    picture and one deck, driven by the game and by hand. All places take most of an hour: node tests/camera_check.mjs, for a new level or after a change of the camera."""
    assert not run("camera_check.mjs", "room", "living", "shine:cargo", "auto", "hand", "wide", "-s20")


@needs_node
def test_every_place_can_be_played_with_exactly_its_own_files():
    """Several at once, each on its own: a place that is sold then only gets the files of its pack (paid/home, where it is there).
    One amount of dirt is enough for every day; TIKNOVA_EVERY_SIZE=1 takes all three, which is for a new place and before a release."""
    workshop = ROOT / "paid" / "home"      # with the levels that are newer than the app: those say with a card what they are called
    places = [*home.DECKS, *sorted(card.stem for card in (workshop / "cards").rglob("*.json"))] if (workshop / "levels.json").exists() else levels_info.FREE
    sizes = ("small", "medium", "large") if os.environ.get("TIKNOVA_EVERY_SIZE") else ("medium",)
    jobs = [(place, size) for size in sizes for place in places]
    with ThreadPoolExecutor(max(1, (os.cpu_count() or 2) - 2)) as pool:
        wrong = [said for said in pool.map(lambda job: run("home_places_check.mjs", *job), jobs) if said]
    assert not wrong, "\n\n".join(wrong)
