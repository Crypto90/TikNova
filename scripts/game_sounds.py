"""Builds the recorded sounds of the games the streamer plays (static/sounds/play/*.mp3).

    python3 scripts/game_sounds.py            # every sound
    python3 scripts/game_sounds.py wave win   # only these

The sounds are made from real recordings: instruments played by a sampler and a few effect recordings, all
public domain (CC0 1.0), from the shared library in ~/ControlTogether-sounds (its README says how it works,
its LICENCES.md where every recording comes from). The library is not part of this repository; only what this
script renders from it is. It needs numpy and ffmpeg, so it runs with the system's Python, not the app's.
Low and warm, never shrill: nothing here is synthesised, and no bell above the middle octaves is hit hard.
A sound that is added here gets its name into the game's page; tests/test_wiring.py checks that every sound a
game asks for exists. The streamer's ears decide, so listen before a release (the files play in any player).
"""
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np

sys.path.insert(0, os.path.expanduser("~/ControlTogether-sounds/tools"))
from sampler import SR, effect, inst, kit  # noqa: E402

LAP = 1.0                                 # seconds of a running sound that are laid over its beginning
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "sounds", "play")


def mix(seconds: float, *parts) -> np.ndarray:
    """Recordings laid over each other: (when it starts in seconds, the recording, how loud)."""
    out = np.zeros(int(seconds * SR))
    for start, sound, gain in parts:
        at = int(start * SR)
        piece = sound[:max(0, len(out) - at)]
        out[at:at + len(piece)] += piece * gain
    return out


def run(name: str, notes, step: float, vel: float, dur: float = 1.2, gain: float = 1.0, start: float = 0.0, swell: float = 0.0):
    """Notes of one instrument one after the other (a run on the harp, an arpeggio); swell makes each a little louder."""
    return [(start + index * step, inst(name).note(note, vel=min(1.0, vel + index * swell), dur=dur), gain) for index, note in enumerate(notes)]


def faded(sound: np.ndarray, rise: float = 0.0, fall: float = 0.2) -> np.ndarray:
    sound = sound.copy()
    if rise:
        count = min(len(sound), int(rise * SR))
        sound[:count] *= np.linspace(0, 1, count) ** 2
    count = min(len(sound), int(fall * SR))
    sound[-count:] *= np.linspace(1, 0, count) ** 2
    return sound


def warm(sound: np.ndarray, cutoff: float) -> np.ndarray:
    """Take the edge off a recording: a gentle low-pass (one pole, run forwards and backwards)."""
    alpha = 1 - np.exp(-2 * np.pi * cutoff / SR)
    for _ in range(2):
        smooth, value = np.empty_like(sound), 0.0
        for index in range(len(sound)):
            value += (sound[index] - value) * alpha
            smooth[index] = value
        sound = smooth[::-1].copy()
    return sound


def even(sound: np.ndarray, window: float = 0.4) -> np.ndarray:
    """A recording that swells and fades made steady: every moment as loud as the recording is on average."""
    count = int(window * SR)
    loud = np.sqrt(np.convolve(sound ** 2, np.ones(count) / count, mode="same")) + 1e-6
    return sound / loud * float(np.mean(loud))


def above(sound: np.ndarray, cutoff: float) -> np.ndarray:
    """Only what lies above a pitch: the rush of air without the rumble."""
    return sound - warm(sound, cutoff)


def turning(sound: np.ndarray, times_a_second: float, depth: float) -> np.ndarray:
    """A light flutter, as of bristles that turn: the recording a little louder and softer, so many times a second."""
    return sound * (1 - depth / 2 + depth / 2 * np.sin(2 * np.pi * times_a_second * np.arange(len(sound)) / SR))


SOUNDS = {
    # five soft notes for a star that is lit or dust that is swept up; the game plays them in turn
    **{f"tick-{index + 1}": (lambda note=note: mix(0.9, (0, inst("kalimba").note(note, vel=0.32, dur=0.55), 1.0)))
       for index, note in enumerate(["C4", "D4", "E4", "G4", "A4"])},
    "helper": lambda: mix(1.8, *run("marimba", ["G3", "C4", "E4", "G4"], 0.085, 0.45, 0.9), (0.36, inst("chimes").note("C5", vel=0.3, dur=1.0), 0.6)),
    "turbo": lambda: mix(2.2, *run("harp", ["C3", "G3", "C4", "D4", "E4", "G4", "A4", "C5"], 0.055, 0.4, 1.4, swell=0.04), (0.42, kit("mark-tree").hit(vel=0.25, dur=1.6), 0.45)),
    "crew": lambda: mix(2.2, *run("marimba", ["C4", "E4", "G4", "C5", "G4", "C5"], 0.075, 0.42, 0.8), *run("flute-stac", ["G5", "C6"], 0.15, 0.3, 0.5, gain=0.5, start=0.3),
                        (0.0, kit("shaker").hit(vel=0.3), 0.5), (0.15, kit("shaker").hit(vel=0.3), 0.5), (0.3, kit("shaker").hit(vel=0.35), 0.5)),
    "wave": lambda: mix(4.2, (0, inst("tubular").note("C3", vel=0.7, dur=3.4), 0.9), (0.02, kit("timpani").hit(vel=0.5, dur=2.4), 0.55),
                        *run("harp", ["C3", "E3", "G3", "C4", "E4", "G4", "C5", "E5", "G5"], 0.06, 0.45, 2.2, gain=0.8, start=0.05, swell=0.03), (0.6, kit("mark-tree").hit(vel=0.35, dur=2.6), 0.5)),
    "pulse": lambda: mix(2.6, *run("vibes", ["C4", "G4", "E5"], 0.05, 0.5, 1.9), (0, kit("frame-drum").hit(vel=0.4, dur=0.9), 0.6)),
    "charged": lambda: mix(1.8, *run("harp", ["G4", "C5"], 0.11, 0.4, 1.2), (0.11, inst("vibes").note("E5", vel=0.3, dur=1.2), 0.6)),
    "dust": lambda: mix(2.4, (0, faded(warm(effect("726317-wind", start=1.0, dur=2.3), 1800), rise=0.5, fall=1.0), 0.9), (0.1, kit("shaker").hit(vel=0.25), 0.35), (0.3, inst("celli-pizz").note("D2", vel=0.4, dur=0.8), 0.6)),
    "slime": lambda: mix(1.7, *run("tuba", ["A#1", "F1"], 0.19, 0.55, 0.42), (0.34, faded(effect("319418-small-water-spill", start=0.0, dur=0.9), fall=0.4), 0.7)),
    "jam": lambda: mix(2.0, (0, kit("woodblock").hit(vel=0.6), 0.8), (0.09, kit("woodblock").hit(vel=0.5), 0.7), (0.2, kit("woodblock").hit(vel=0.65), 0.8),
                       (0.25, faded(warm(effect("611669-chain-rattle", start=0.4, dur=1.1), 2600), fall=0.6), 0.55), (0.25, inst("celli-pizz").note("C2", vel=0.6, dur=0.9), 0.8)),
    **{f"crank-{index + 1}": (lambda index=index: mix(0.5, (0, kit("woodblock").hit(vel=0.55, pick=index * 3), 0.9), (0, kit("cajon").hit(vel=0.3, pick=index), 0.5))) for index in range(3)},
    "free": lambda: mix(2.0, *run("chimes", ["E5", "G5", "C6"], 0.09, 0.35, 1.3), (0.2, kit("mark-tree").hit(vel=0.25, dur=1.4), 0.4)),
    "dark": lambda: mix(3.2, (0, kit("timpani").hit(vel=0.6, dur=2.4), 0.8), (0.0, faded(inst("celli-trem").note("D2", vel=0.5, dur=2.4), rise=0.3, fall=1.0), 0.75),
                        (0.05, faded(inst("celli-trem").note("G#2", vel=0.4, dur=2.2), rise=0.4, fall=1.0), 0.5)),
    "storm": lambda: mix(4.4, (0, faded(warm(effect("726317-wind", start=0.4, dur=4.2), 2200), rise=0.9, fall=1.6), 1.0), (0.2, faded(kit("timpani-roll").hit(vel=0.45, dur=3.0), rise=0.8, fall=1.4), 0.7)),
    "blast": lambda: mix(4.0, (0, kit("timpani").hit(vel=0.8, dur=3.0), 0.9), (0, inst("tuba").note("C1", vel=0.7, dur=1.4), 0.7), (0.05, faded(warm(effect("726317-wind", start=2.0, dur=3.2), 1500), rise=0.15, fall=2.0), 1.0),
                         (0.1, kit("frame-drum").hit(vel=0.7, dur=1.2), 0.6)),
    "frost": lambda: mix(2.6, (0, kit("wine-glass").hit(vel=0.5, dur=2.2), 0.7), (0.12, kit("wine-glass").hit(vel=0.35, dur=2.0), 0.5), (0, kit("shaker").hit(vel=0.2), 0.3), (0.05, inst("vibes").note("A4", vel=0.3, dur=1.6), 0.5)),
    "shower": lambda: mix(3.0, *run("harp", ["E5", "C5", "A4", "G4", "E4", "D4", "C4", "G3"], 0.07, 0.42, 1.8), (0.0, kit("mark-tree").hit(vel=0.3, dur=2.4), 0.45)),
    "badge": lambda: mix(1.6, (0, inst("chimes").note("A4", vel=0.35, dur=1.2), 0.9)),
    "found": lambda: mix(2.2, *run("vibes", ["E4", "A4", "C#5"], 0.1, 0.45, 1.5), (0.28, inst("chimes").note("E5", vel=0.3, dur=1.4), 0.55)),
    "splat": lambda: mix(1.6, (0, faded(effect("470164-splash", start=0.0, dur=1.2), fall=0.6), 0.9), (0, inst("tuba").note("D1", vel=0.5, dur=0.3), 0.6)),
    **{f"bump-{index + 1}": (lambda index=index: mix(0.6, (0, kit("cajon").hit(vel=0.5, pick=index * 5), 0.9), (0, kit("frame-drum").hit(vel=0.35, pick=index), 0.5))) for index in range(2)},
    "win": lambda: mix(5.5, *run("horn", ["C3", "E3", "G3", "C4"], 0.2, 0.6, 0.55, gain=0.75), (0.8, inst("horn").note("C4", vel=0.7, dur=2.0), 0.8), (0.8, inst("horn").note("G3", vel=0.6, dur=2.0), 0.6), (0.8, inst("horn").note("E3", vel=0.6, dur=2.0), 0.6),
                       (0.8, inst("tubular").note("C3", vel=0.6, dur=3.4), 0.7), (0.8, kit("timpani").hit(vel=0.6, dur=2.6), 0.6), *run("harp", ["C4", "E4", "G4", "C5", "E5", "G5"], 0.07, 0.4, 2.2, gain=0.6, start=0.85), (1.3, kit("mark-tree").hit(vel=0.3, dur=2.8), 0.4)),
    # a part of the place is clean: eight notes that climb, one for each part, so a round plays a little tune towards its end
    **{f"chord-{index + 1}": (lambda note=note, over=over: mix(2.6, (0, inst("vibes").note(note, vel=0.4, dur=1.8), 0.9), (0.06, inst("chimes").note(over, vel=0.22, dur=1.4), 0.4), (0, inst("harp").note(note, vel=0.3, dur=1.6), 0.5)))
       for index, (note, over) in enumerate((("C4", "G5"), ("D4", "A5"), ("E4", "C6"), ("G4", "D6"), ("A4", "E6"), ("C5", "G5"), ("D5", "A5"), ("E5", "C6")))},
    # loose things that are knocked sound like what they are made of: a glass ball rings, a wooden pin clacks (a crate thuds: bump-1 and -2)
    **{f"glass-{index + 1}": (lambda index=index: mix(1.3, (0, kit("wine-glass").hit(vel=0.4, pick=index * 5 + 1, dur=1.1), 0.9))) for index in range(3)},
    **{f"pin-{index + 1}": (lambda index=index: mix(0.5, (0, kit("claves").hit(vel=0.5, pick=index * 4), 0.8), (0.004, kit("woodblock").hit(vel=0.35, pick=index * 3 + 1), 0.5))) for index in range(3)},
    # two sounds that run on while the streamer works: brushes on the floor, and the quiet motor of what they drive
    # a machine at work, not a hand with a brush (the owner's ear, 15 Dec 2026): a vacuum's brush roll on a carpet, made steady, with the
    # rush of air of a running vacuum; fifteen flutters a second fit ninety times into the six seconds, so the turn-round has no seam
    "brush": lambda: 0.7 * turning(warm(above(even(effect("850556-vacuum-carpet", start=3.0, dur=6.0 + LAP, fade=0)), 500), 4200), 15, 0.25)
    + 0.5 * warm(above(effect("482753-vacuum-running", start=6.0, dur=6.0 + LAP, fade=0), 900), 3600),
    "hum": lambda: warm(effect("482753-vacuum-running", start=4.0, dur=6.0 + LAP, fade=0), 420) + 0.22 * warm(effect("482753-vacuum-running", start=4.0, dur=6.0 + LAP, fade=0), 1300),
    **{f"pop-{index + 1}": (lambda at=at: mix(0.45, (0, faded(effect("168861-bubble-pops", start=at - 0.03, dur=0.4, fade=0.005), fall=0.2), 1.0))) for index, at in enumerate((1.38, 4.12, 7.28))},
    "shift": lambda: mix(4.0, (0, faded(effect("353233-ship-bell-single", start=0.0, dur=3.8), fall=1.6), 0.9)),
    # the pod's tank is full: what is in it flies up to the heart of the station, and the heart takes it with one soft beat
    "load": lambda: mix(1.8, *run("harp", ["C4", "E4", "G4", "C5"], 0.07, 0.3, 1.2, gain=0.8), (0, faded(warm(effect("726317-wind", start=1.4, dur=1.2), 1400), rise=0.4, fall=0.6), 0.35)),
    "heart": lambda: mix(2.6, (0, kit("frame-drum").hit(vel=0.4, dur=0.9), 0.6), (0.02, inst("tubular").note("C3", vel=0.35, dur=2.0), 0.55), (0.05, inst("vibes").note("G4", vel=0.3, dur=1.8), 0.5), (0.12, inst("vibes").note("E4", vel=0.25, dur=1.8), 0.4)),
    # gift power is full: everything lifts off the floor (a slow breath upwards), hangs there, and comes down again with one deep blow
    "zero": lambda: mix(5.0, (0, faded(inst("celli-trem").note("C2", vel=0.4, dur=4.2, release=0.8), rise=1.2, fall=1.6), 0.55), (0.1, faded(inst("vibes-bowed").note("C4", vel=0.35, dur=4.0, release=1.0), rise=0.9, fall=1.5), 0.6),
                        (0.7, faded(inst("vibes-bowed").note("G4", vel=0.35, dur=3.6, release=1.0), rise=0.9, fall=1.5), 0.55), *run("harp", ["C3", "G3", "C4", "D4", "E4", "G4", "A4", "C5", "D5", "E5"], 0.13, 0.35, 2.2, gain=0.7, start=0.15, swell=0.02), (1.2, kit("mark-tree").hit(vel=0.3, dur=3.2), 0.45)),
    "slam": lambda: mix(4.0, (0, kit("timpani").hit(vel=0.9, dur=3.2), 1.0), (0, inst("tuba").note("C1", vel=0.7, dur=1.0), 0.6), (0, kit("cajon").hit(vel=0.8, pick=1), 0.8), (0.03, kit("frame-drum").hit(vel=0.7, dur=1.4), 0.7),
                        (0.08, inst("tubular").note("C3", vel=0.5, dur=3.4), 0.5), *run("harp", ["C4", "G4", "C5", "E5"], 0.06, 0.4, 2.2, gain=0.55, start=0.12), (0.2, kit("mark-tree").hit(vel=0.3, dur=2.6), 0.4)),
    # it runs on under the game while the gifts drive the station up: a hundred beats a minute, ten of them in its six seconds, drums and plucked strings
    "surge": lambda: mix(6.0 + LAP, *[(beat * 0.6, kit("frame-drum").hit(vel=0.6 if beat % 2 == 0 else 0.35, pick=beat % 3, dur=0.5), 0.8) for beat in range(12)], *[(beat * 0.6 + 0.3, kit("shaker").hit(vel=0.3), 0.35) for beat in range(12)],
                         *[(beat * 0.6, inst("celli-pizz").note(["C2", "C2", "G2", "C2", "A2", "C2", "C2", "G2", "D2", "E2"][beat % 10], vel=0.5, dur=0.5), 0.9) for beat in range(12)],
                         *[(beat * 0.3, inst("marimba").note(["C3", "G3", "C4", "G3", "D3", "A3", "D4", "A3", "E3", "G3", "C4", "E4", "C3", "G3", "D4", "C4", "G3", "E3", "D3", "G3"][beat % 20], vel=0.35, dur=0.4), 0.5) for beat in range(24)]),
    # a quiet bed under the game: bowed vibraphone and low strings, made to be played over itself so it never ends
    "bed": lambda: mix(16.0, *[(start, faded(inst("vibes-bowed").note(note, vel=0.3, dur=6.0, release=2.0), rise=1.6, fall=2.6), gain) for start, note, gain in
                               ((0.0, "A3", 0.6), (2.5, "E4", 0.45), (5.5, "C4", 0.5), (8.0, "G4", 0.4), (10.0, "D4", 0.45))],
                       (0.0, faded(inst("celli-trem").note("A2", vel=0.25, dur=14.0, release=1.5), rise=3.0, fall=4.0), 0.28)),
}
# ── The house robot: a garden and a house full of real things. Everything that is heard there was once recorded somewhere ──
def bits(name: str, times, dur: float = 0.25, cutoff: float = 3800):
    """Short pieces out of one recording: one crumb, one kernel, one knock at a time."""
    return [warm(faded(effect(name, start=max(0.0, at - 0.012), dur=dur, fade=0.004), fall=dur * 0.6), cutoff) for at in times]


def loudest(name: str, count: int, apart: float = 0.35) -> list:
    """The moments at which something happens in a recording: its loudest ones, a little apart from each other."""
    sound = effect(name, fade=0)
    step = int(0.01 * SR)
    loud = np.array([np.sqrt(np.mean(sound[at:at + step] ** 2)) for at in range(0, len(sound) - step, step)])
    rise = np.maximum(0, np.diff(loud, prepend=loud[0]))
    found = []
    for at in np.argsort(-rise):
        if all(abs(at - other) * 0.01 > apart for other in found) and at * 0.01 < len(sound) / SR - 0.2:
            found.append(int(at))
        if len(found) == count:
            break
    return [at * 0.01 for at in sorted(found)]


def soft(sound: np.ndarray, much: float) -> np.ndarray:
    """What sticks out of a recording is held back, so that the rest of it can be heard as well."""
    loud = float(np.sqrt(np.mean(sound ** 2))) + 1e-9
    return np.tanh(sound / loud / much) * much * loud


def level(sound: np.ndarray, peak: float = 1.0) -> np.ndarray:
    return sound / (float(np.max(np.abs(sound))) or 1.0) * peak


def slower(sound: np.ndarray, rate: float) -> np.ndarray:
    """A recording played at another speed: below 1 it is deeper and lasts longer."""
    return np.interp(np.arange(0, len(sound) - 1, rate), np.arange(len(sound)), sound)


def lasting(sound: np.ndarray, seconds: float, rates=(1.0,), lap: float = 0.35) -> np.ndarray:
    """A short recording made to last: it follows itself, each time at another speed, one fading into the next."""
    out, at, turn, over = np.zeros(int(seconds * SR)), 0, 0, int(lap * SR)
    while at < len(out):
        piece = slower(sound, rates[turn % len(rates)])
        piece[:over] *= np.sqrt(np.linspace(0, 1, over))
        piece[-over:] *= np.sqrt(np.linspace(1, 0, over))
        piece = piece[:len(out) - at]
        out[at:at + len(piece)] += piece
        at, turn = at + max(over, len(piece) - over), turn + 1
    return out


SOUNDS.update({
    # the mower: a quiet electric motor with a blade that turns, and the grass that falls (louder the more is cut)
    "home-mow": lambda: level(warm(effect("482753-vacuum-running", start=4.0, dur=6.0 + LAP, fade=0), 260)) + 0.30 * level(turning(warm(above(effect("482753-vacuum-running", start=9.0, dur=6.0 + LAP, fade=0), 500), 1900), 12, 0.5)),
    "home-cut": lambda: turning(warm(above(soft(even(effect("405136-autumn-leaves-falling", start=1.0, dur=6.0 + LAP, fade=0), 0.1), 6), 300), 2300), 9, 0.35),
    # inside: the same motor under a lid, on a hard floor with more air, on a rug duller and softer
    "home-floor": lambda: level(warm(effect("482753-vacuum-running", start=5.0, dur=6.0 + LAP, fade=0), 380)) + 0.30 * level(warm(above(effect("482753-vacuum-running", start=12.0, dur=6.0 + LAP, fade=0), 900), 3000)),
    "home-rug": lambda: level(warm(effect("482753-vacuum-running", start=5.0, dur=6.0 + LAP, fade=0), 300)) + 0.45 * level(turning(warm(above(even(effect("850556-vacuum-carpet", start=3.0, dur=6.0 + LAP, fade=0)), 300), 1700), 12, 0.35)),
    # what is around: birds by day, crickets and an owl by night, a wood fire, rain at the window, an old clock
    "home-birds": lambda: mix(24.0 + LAP, (0, warm(effect("birds-isaiah658", start=2.0, dur=24.0 + LAP, fade=0), 5200), 1.0), (6.5, warm(effect("822614-sd-garden-warbler"), 4600), 0.35)),
    "home-night": lambda: mix(24.0 + LAP, (0, level(warm(effect("746365-crickets-evening", start=1.0, dur=24.0 + LAP, fade=0), 3400)), 0.55), (7.0, level(warm(effect("owl-hoot-tascam", dur=4.0), 1600)), 0.5), (17.5, level(warm(effect("owl-hoot-tascam", dur=4.0), 1100)), 0.25)),
    "home-fire": lambda: warm(effect("fire.flac", start=1.0, dur=20.0 + LAP, fade=0), 4200),
    "home-rain": lambda: soft(warm(effect("669621-rain-window", start=3.0, dur=20.0 + LAP, fade=0), 1900), 3),
    "home-clock": lambda: soft(warm(effect("856170-grandfather-clock", dur=6.0 + LAP, fade=0), 1700), 3),
    # single things: a flower, a dandelion, a bale of grass, an apple, a ball
    "home-petal": lambda: mix(1.0, (0, inst("kalimba").note("E4", vel=0.25, dur=0.6), 0.9)),
    "home-seeds": lambda: mix(2.8, (0, faded(warm(effect("blow-soft", dur=1.2), 1800), rise=0.1, fall=0.6), 0.6), (0.08, warm(kit("mark-tree").hit(vel=0.18, dur=2.4), 4200), 0.55), *run("harp", ["G4", "C5", "E5"], 0.09, 0.22, 1.6, gain=0.5, start=0.1)),
    "home-bale": lambda: mix(1.4, (0, warm(effect("454064-dd-dry-straw", dur=1.0), 2600), 0.8), (0.05, kit("cajon").hit(vel=0.45, pick=1), 0.8), (0.05, inst("celli-pizz").note("C2", vel=0.35, dur=0.6), 0.5)),
    **{f"home-apple-{index + 1}": (lambda index=index: mix(0.4, (0, warm(kit("cajon").hit(vel=0.35, pick=index * 4 + 2), 1500), 0.9), (0, warm(kit("woodblock").hit(vel=0.2, pick=index), 1200), 0.35))) for index in range(2)},
    "home-ball": lambda: mix(0.7, (0, warm(kit("frame-drum").hit(vel=0.35, pick=0, dur=0.6), 900), 1.0)),
    # what goes up the pipe: popcorn, crumbs, toy bricks, something sticky; and what is only knocked
    **{f"home-corn-{index + 1}": (lambda index=index: mix(0.35, (0, level(bits("764604-popcorn-pot", [loudest("764604-popcorn-pot", 5)[index]], 0.2, 3000)[0]), 0.9), (0.02, level(faded(warm(effect("726317-wind", start=1.0, dur=0.3), 1200), rise=0.05, fall=0.2)), 0.2))) for index in range(5)},
    **{f"home-crumb-{index + 1}": (lambda index=index: mix(0.3, (0, level(bits("coffee-bean-pour", [loudest("coffee-bean-pour", 4, 0.2)[index]], 0.16, 2100)[0]), 0.8))) for index in range(4)},
    **{f"home-crunch-{index + 1}": (lambda index=index: mix(0.45, (0, level(bits("594381-dd-dry-leaves", [loudest("594381-dd-dry-leaves", 3)[index]], 0.35, 2800)[0]), 0.9))) for index in range(3)},
    **{f"home-brick-{index + 1}": (lambda index=index: mix(0.35, (0, level(bits("candies-in-dish", [loudest("candies-in-dish", 3, 0.2)[index]], 0.2, 2200)[0]), 0.9))) for index in range(3)},
    # liquid (the owner's ear, 22 Dec 2026: driving over it has to sound wet): a small step into a puddle; what the robot drinks, low and
    # gurgling; what the wheels roll through; the wheels that stick and come loose again; and the last sip, when the puddle is empty
    **{f"home-splash-{index + 1}": (lambda index=index, name=name, start=start: mix(0.9, (0, level(faded(warm(slower(effect(name, start=start, dur=0.75, fade=0.006), 0.82), 1700), fall=0.45)), 0.8), (0.02, level(warm(slower(effect("bubble_01" if index % 2 else "bubble_02"), 0.8), 1000)), 0.4)))
       for index, (name, start) in enumerate((("506526-jump-into-puddle", 0.12), ("563021-rc-puddle-splash", 0.55), ("506526-jump-into-puddle", 1.3)))},
    "home-slurp": lambda: 0.60 * level(soft(warm(lasting(effect("344593-straw-slurp", start=0.3, dur=1.6, fade=0), 6.0 + LAP, (0.78, 0.86, 0.72, 0.82)), 1300), 2.2)) + 0.75 * level(soft(warm(slower(effect("loop_bubbles_02", fade=0), 0.95)[:int((6.0 + LAP) * SR)], 1100), 2.5)),
    "home-wade": lambda: turning(level(soft(warm(above(effect("loop_water_02", dur=6.0 + LAP, fade=0), 180), 1300), 2.2)), 2, 0.35),
    **{f"home-peel-{index + 1}": (lambda index=index: mix(0.45, (0, level(faded(warm(slower(effect(("slime_06", "slime_13", "slime_16", "578792-squish-1")[index], dur=0.4, fade=0.006), 0.85), 1500), fall=0.2)), 0.8))) for index in range(4)},
    "home-sip": lambda: mix(1.7, (0, level(soft(faded(warm(slower(effect("344593-straw-slurp", start=0.9, dur=1.2, fade=0.05), 0.85), 1600), fall=0.7), 2.5)), 0.7), (0.15, level(warm(slower(effect("loop_bubbles_1", start=2.2, dur=0.9), 0.85), 1100)), 0.6), (1.05, level(warm(slower(effect("bubble_02"), 0.75), 1000)), 0.55)),
    **{f"home-can-{index + 1}": (lambda index=index: mix(0.8, (0, level(warm(effect(("metal-cup-ding", "steel-clatter")[index], dur=0.7), 1900)), 0.8))) for index in range(2)},
    "home-cup": lambda: mix(0.8, (0, level(warm(effect("cup-set-down", dur=0.7), 2200)), 0.9)),
    "home-sofa": lambda: mix(1.4, (0, level(warm(effect("sitting-on-sofa", dur=1.3), 1800)), 0.9)),
})
# ── The other places of the house robot. What a kind of dirt sounds like while the brush takes it is what one listens to here: grains that rattle, snow that creaks, petals that
#    hardly make a sound. Every one is a recording of something close to it, made to last, with its peaks held back ──
FULL = 6.0 + LAP


def bed(name: str, rates=(1.0,), start: float = 0.0, dur=None, cutoff: float = 2400, low: float = 0, much: float = 3.0, lap: float = 0.35, steady: float = 0.4, seconds: float = FULL) -> np.ndarray:
    """A recording as something that runs on: steady, without peaks, as long as it is needed."""
    sound = even(effect(name, start=start, dur=dur, fade=0), steady)
    sound = lasting(sound, seconds, rates, lap)
    return level(soft(warm(above(sound, low) if low else sound, cutoff), much))


def bits_slow(name: str, at: float, dur: float, rate: float, cutoff: float) -> np.ndarray:
    """One moment of a recording, played slower: what it was is as large as a robot now."""
    return slower(bits(name, [at], dur, cutoff)[0], rate)


def takes(name: str, count: int, make) -> dict:
    """Several recordings of the same thing: name-1, name-2 …"""
    return {f"{name}-{index + 1}": (lambda index=index: make(index)) for index in range(count)}


def picked(name: str, count: int, dur: float, cutoff: float, apart: float = 0.2, rate: float = 1.0):
    """The moments of a recording at which something happens, one take each."""
    return lambda index: mix(dur + 0.1, (0, level(slower(bits(name, [loudest(name, count, apart)[index]], dur, cutoff)[0], rate)), 0.85))


SOUNDS.update({
    # what the brush takes: threading beads, rice, cereal and coffee beans, sand, gravel, snow, scraped ice, dry leaves, straw, paper, thick chocolate
    "home-beads": lambda: 0.8 * bed("399006-mg-glass-beads", (0.92, 1.05), cutoff=2900, much=2.4) + 0.4 * bed("534701-gumball-machine", (0.9, 1.0), start=1.5, dur=4.5, cutoff=1800, much=2.2),
    "home-rice": lambda: 0.9 * bed("489037-coffee-bean-pour", (1.4, 1.5), cutoff=2100, low=500, much=2.2) + 0.3 * bed("467301-sand-slide", (1.2,), cutoff=3000, much=2.4),
    "home-crunch": lambda: 0.8 * bed("489037-coffee-bean-pour", (0.86, 0.95), cutoff=2300, much=2.6) + 0.45 * bed("594381-dd-dry-leaves", (0.8, 0.9), cutoff=2000, much=2.4),
    "home-sand": lambda: turning(0.9 * bed("467301-sand-slide", (0.85, 0.95), cutoff=2300, much=2.4) + 0.3 * bed("182868-dd-sandy-breeze", (1.0,), cutoff=2600, low=500), 5, 0.2),
    "home-grit": lambda: 0.8 * bed("703248-pa-fall-debris", (0.8, 0.9), cutoff=1900, much=2.0) + 0.5 * bed("467301-sand-slide", (0.75,), cutoff=1700),
    "home-snow": lambda: 0.9 * bed("384424-snow-step", (0.85, 0.95, 0.8, 1.0), cutoff=2500, much=2.6, lap=0.22, steady=0.15) + 0.5 * bed("778565-steps-fine-snow", (0.9, 1.05, 0.97), cutoff=2800, much=2.6, lap=0.2, steady=0.15),
    "home-ice": lambda: 0.9 * bed("141462-roller-skates", (0.9,), cutoff=1900, much=2.2) + 0.25 * bed("454716-scratch-drag", (0.7, 0.8), cutoff=2600, low=600, lap=0.2, steady=0.2),
    "home-leaves": lambda: 0.9 * bed("405136-autumn-leaves-falling", (0.88,), cutoff=1700, low=200, much=2.6) + 0.35 * bed("594381-dd-dry-leaves", (0.9, 1.0), cutoff=2400, much=2.0),
    "home-rake": lambda: 0.9 * bed("454064-dd-dry-straw", (0.8, 0.9, 0.85), cutoff=2300, much=2.4) + 0.35 * bed("792565-scrubbing-brush", (0.8,), start=2.0, dur=7.0, cutoff=1700),
    "home-rustle": lambda: 0.9 * bed("332112-nr-newspaper-open", (0.85, 0.95), cutoff=2500, much=2.2) + 0.4 * bed("716928-paper-bag-crinkle", (0.8, 0.9), cutoff=2200, much=2.0),
    "home-syrup": lambda: 0.8 * bed("859767-moka-pour", (0.6,), start=3.0, dur=6.0, cutoff=900, much=2.2) + 0.6 * bed("loop_bubbles_1", (0.62, 0.7), cutoff=800, much=2.0),
    # water: a brook, a jet, what a boat pushes aside, below the surface, a cauldron
    "home-stream": lambda: 0.9 * bed("loop_water_03", (0.95, 1.0), cutoff=2300, much=2.6) + 0.4 * bed("loop_water_01", (0.8,), cutoff=1300),
    "home-hose": lambda: 0.8 * bed("loop_rain", (1.0, 1.1), cutoff=3600, low=350, much=2.4) + 0.4 * bed("loop_water_03", (1.2,), cutoff=2600),
    "home-water": lambda: 0.9 * bed("554579-lapping-waves", (0.95,), cutoff=1700, much=2.6, steady=1.2) + 0.35 * bed("loop_water_01", (0.8, 0.86), cutoff=1200),
    "home-under": lambda: 0.9 * bed("739835-ds-submerged", (0.72, 0.8), cutoff=480, much=2.6) + 0.22 * bed("539822-ds-bubbles", (0.7,), cutoff=900, much=2.0),
    "home-bubbles": lambda: 0.9 * bed("127539-bubbling-two", (0.85,), cutoff=1300, much=2.4) + 0.4 * bed("loop_bubbles_02", (0.8, 0.9), cutoff=900),
    "home-bubble": lambda: mix(0.7, (0, level(warm(slower(effect("bubble_03"), 0.7), 1300)), 0.9)),
    # air
    "home-wind": lambda: level(soft(warm(even(effect("113175-wind-howling", start=0.3, dur=FULL, fade=0), 1.6), 900), 2.8)),
    "home-breeze": lambda: 0.8 * bed("726317-wind", (0.85,), cutoff=1000, much=2.6, steady=1.2) + 0.4 * bed("182868-dd-sandy-breeze", (0.9,), cutoff=1900, low=300, steady=1.2),
    # what it drives and what else runs: a blower, a boat, a bulldozer, a sweeper, a rotor, a computer on the moon, tubes of light, a cold counter, a little train
    "home-blower": lambda: 0.9 * level(warm(effect("482753-vacuum-running", start=14.0, dur=FULL, fade=0), 520)) + 0.45 * level(turning(warm(above(effect("482753-vacuum-running", start=12.0, dur=FULL, fade=0), 700), 2300), 9, 0.25)),
    "home-boat": lambda: 0.8 * bed("369054-car-idle", (0.72, 0.76), start=0.4, dur=3.6, cutoff=300) + 0.45 * bed("loop_water_01", (0.9,), cutoff=1300),
    "home-dozer": lambda: turning(bed("369054-car-idle", (0.56, 0.6), start=0.4, dur=3.6, cutoff=330, much=2.2), 7, 0.2) + 0.14 * bed("559470-sb-rusty-mechanism", (0.8,), cutoff=1200, much=2.0),
    "home-sweeper": lambda: 0.7 * bed("369054-car-idle", (0.88, 0.94), start=0.4, dur=3.6, cutoff=360) + 0.5 * level(turning(warm(above(even(effect("850556-vacuum-carpet", start=3.0, dur=FULL, fade=0)), 350), 1900), 5, 0.4)),
    "home-rotor": lambda: turning(0.8 * bed("726317-wind", (0.9,), cutoff=1000) + 0.6 * level(warm(effect("482753-vacuum-running", start=8.0, dur=FULL, fade=0), 420)), 11, 0.55),
    "home-hum": lambda: bed("146950-tm-computer-hum", (0.8, 0.82), cutoff=360) + 0.12 * bed("146950-tm-computer-hum", (1.0,), cutoff=1400, low=500),
    "home-lamps": lambda: bed("543056-rc-light-hum", (1.0,), cutoff=1000),
    "home-cooler": lambda: bed("146950-tm-computer-hum", (0.62, 0.64), cutoff=280) + 0.10 * bed("543056-rc-light-hum", (0.8,), cutoff=700),
    "home-train": lambda: 0.8 * bed("594215-sb-steam-engine-loop", (1.2, 1.2), cutoff=2000, low=250, much=2.2, steady=1.5, lap=0.12),
    # once: what rolls up the pipe, and what is only pushed aside
    **takes("home-bead", 4, picked("399006-mg-glass-beads", 4, 0.16, 3000)),
    **takes("home-pearl", 3, picked("154480-salt-shaker", 3, 0.14, 1500)),
    **takes("home-balls", 3, lambda index: mix(0.4, (0, level(warm(slower(effect("201809-chips-clack", dur=0.2), 0.72 + 0.1 * index), 1500)), 0.7), (0, kit("cajon").hit(vel=0.25, pick=index * 2, dur=0.3), 0.6))),
    # a table for billiards, as large as a street: ball on ball, a ball that drops into its pocket, the net that takes it, and how it rolls through the inside of the table
    **takes("home-ivory", 4, lambda index: mix(0.42, (0, level(bits_slow(("245397-billiard-hits", "443067-pool-ball-hit", "204187-pool-break", "245397-billiard-hits")[index], (1.70, 5.07, 0.82, 36.65)[index], 0.26, 0.62 + 0.03 * index, 2500)), 0.85), (0.004, level(bits_slow("443066-pool-ball-sink", 3.77, 0.16, 0.8, 700)), 0.35))),
    **takes("home-pot", 4, lambda index: mix(0.95, (0, level(bits_slow(("443066-pool-ball-sink", "365525-snooker-potting", "365525-snooker-potting", "365525-snooker-potting")[index], (4.28, 0.57, 1.44, 5.61)[index], (0.62, 0.30, 0.30, 0.32)[index], 0.72, 1500)), 0.9))),
    **takes("home-net", 3, lambda index: mix(0.55, (0, level(bits_slow(("443066-pool-ball-sink", "443067-pool-ball-hit", "443067-pool-ball-hit")[index], (6.84, 5.25, 4.86)[index], 0.30, 0.70, 900)), 0.85))),
    **takes("home-channel", 4, lambda index: mix(1.75, (0, level(faded(bits_slow("443057-pool-inside-table", (4.76, 8.06, 11.01, 15.13)[index], 1.15, 0.72, 1100), fall=0.5)), 0.9))),
    # Real coins only: 350869-coin-single, which was the first one up to 2.5.0, is two notes of an old video game
    "home-coin-1": lambda: mix(0.9, (0, level(warm(slower(effect("323809-coin-to-jar", dur=0.8), 0.88), 3000)), 0.8)),
    **{f"home-coin-{index + 2}": (lambda index=index: mix(0.7, (0, level(warm(effect(("coin2.flac", "coin3.flac")[index], dur=0.6), 3200)), 0.8))) for index in range(2)},
    **takes("home-paper", 4, picked("625305-dd-paper-impacts", 4, 0.38, 2600, 0.6)),
    **takes("home-leaf", 3, picked("405136-autumn-leaves-falling", 3, 0.24, 2600)),
    **takes("home-tock", 3, lambda index: mix(0.35, (0, kit("woodblock").hit(vel=0.35, pick=index * 3, dur=0.25), 0.7), (0, warm(kit("claves").hit(vel=0.25, pick=index * 2, dur=0.2), 1800), 0.4))),
    **takes("home-box", 2, lambda index: mix(0.6, (0, level(warm(slower(effect("121187-dd-cardboard-hit", dur=0.6), 0.85 + 0.15 * index), 1500)), 0.85))),
    **takes("home-glass", 3, lambda index: mix(0.8, (0, warm(kit("wine-glass").hit(vel=0.25, pick=index * 4 + 2, dur=0.7), 3000), 0.8), (0, level(warm(effect("667275-glass-tap", dur=0.3), 2800)), 0.3))),
    **takes("home-creak", 2, lambda index: mix(1.7, (0, level(warm(slower(effect(("506664-wood-creak-single", "590157-creaking-wood-nine")[index], dur=1.4), 0.85), 1500)), 0.85))),
    **takes("home-thunder", 2, lambda index: level(faded(warm(slower(effect(("693877-thunder-roll", "486274-thunder-clap")[index], dur=5.0), 0.85), 700), rise=0.02, fall=2.4))),
    # a projector: its claw and its fan, and the crackle of an old sound track
    "home-film": lambda: 0.75 * bed("414260-sb-winding-clock", (1.55, 1.7), cutoff=1900, much=2.2, lap=0.3, steady=0.5) + 0.45 * bed("559470-sb-rusty-mechanism", (0.8, 0.9), cutoff=1100, much=2.4, lap=0.4, steady=0.6) + 0.22 * bed("556722-needle-drop-crackle", (1.0,), cutoff=3200, much=2.0, lap=0.4, steady=0.4),
    # a full ground: the murmur of many people, and what they do when a ball flies into the net
    "home-crowd": lambda: 0.8 * bed("823831-cafe-ambience", (0.82, 0.9), start=2.0, dur=24.0, cutoff=1300, much=2.2, lap=1.5, steady=1.6, seconds=20.0 + LAP) + 0.40 * bed("267246-crowd-cheer", (0.66, 0.74, 0.7), start=1.4, dur=4.6, cutoff=1000, much=2.4, lap=1.4, steady=1.6, seconds=20.0 + LAP),
    **takes("home-cheer", 2, lambda index: level(faded(mix(5.4, (0, level(warm(slower(effect(("752709-crowd-applause-cheer", "267246-crowd-cheer")[index], dur=5.0), 0.92), 2300)), 0.8), (0.25, level(warm(slower(effect("267246-crowd-cheer", start=0.6 + index, dur=5.0), 0.8), 1500)), 0.55), (1.2, level(warm(effect("858309-nr-small-applause", dur=4.0), 2600)), 0.28)), rise=0.12, fall=2.6))),
    # spaghetti: soft, wet, many at once; and one bunch that falls
    "home-noodles": lambda: 0.75 * bed("803193-ds-wet-slaps", (0.62, 0.74, 0.68), start=0.3, dur=8.6, cutoff=1150, low=90, much=2.4, lap=0.3, steady=0.18) + 0.45 * bed("433832-slime-21", (0.7, 0.8, 0.62), cutoff=1300, much=2.2, lap=0.25, steady=0.2) + 0.22 * bed("859767-moka-pour", (0.7,), start=3.0, dur=6.0, cutoff=1000, much=2.0),
    **takes("home-noodle", 3, lambda index: mix(0.5, (0, level(warm(slower(bits("803193-ds-wet-slaps", [loudest("803193-ds-wet-slaps", 3, 0.6)[index]], 0.34, 1700)[0], 0.82), 1300)), 0.8))),
    # curls of thin wood that are pushed together: dry, light, a little like straw; and a clock with a bird, whose voice are two small pipes
    "home-shavings": lambda: 0.75 * bed("454064-dd-dry-straw", (0.62, 0.7, 0.56), cutoff=1300, low=180, much=2.4, lap=0.3, steady=0.25) + 0.40 * bed("594381-dd-dry-leaves", (0.60, 0.68), cutoff=1100, low=120, much=2.2, lap=0.3, steady=0.3),
    "home-goo": lambda: 0.75 * bed("803193-ds-wet-slaps", (0.50, 0.62, 0.71), cutoff=1500, low=90, much=2.6) + 0.45 * bed("859767-moka-pour", (0.48,), start=3.0, dur=6.0, cutoff=700, much=2.0) + 0.45 * bed("loop_bubbles_1", (0.55, 0.64), cutoff=900, much=2.0),
    **takes("home-splat", 3, lambda index: mix(0.9, (0, level(warm(slower(effect(("442772-slime-squish", "495117-ds-wet-splat", "578792-squish-1")[index]), (0.72, 0.62, 0.66)[index]), 1500)), 1.0))),
    "home-plop": lambda: mix(2.2, (0, level(warm(slower(effect("442772-slime-squish"), 0.36), 700)), 0.9), (0.02, level(warm(slower(effect("191697-pa-muffled-boom", dur=1.6), 0.8), 260)), 1.0), (0.10, level(warm(slower(effect("495117-ds-wet-splat"), 0.42), 900)), 0.7)),
    "home-gate": lambda: mix(4.4, (0, level(faded(warm(slower(effect("667283-stone-scrape-two"), 0.36), 900), rise=0.2, fall=1.2)), 1.0), (0.1, level(faded(warm(slower(effect("693877-thunder-roll", dur=3.4), 0.8), 170), rise=0.4, fall=1.4)), 0.55)),
    "home-chains": lambda: mix(3.0, (0, level(warm(slower(effect("611669-chain-rattle"), 0.70), 1700)), 0.9)),
    "home-wake": lambda: mix(4.2, *run("harp", ["D3", "A3", "D4", "F4", "A4", "D5"], 0.13, 0.34, dur=2.4, gain=0.55), (0.0, inst("vibes").note("D4", vel=0.26, dur=3.0), 0.5), (0.75, inst("vibes").note("A4", vel=0.24, dur=2.8), 0.45)),
    "home-rush": lambda: 0.85 * bed("454064-dd-dry-straw", (0.72, 0.82, 0.77), cutoff=2100, low=170, much=2.4) + 0.30 * bed("405136-autumn-leaves-falling", (0.70,), cutoff=1300, low=120, much=2.4),
    "home-roar": lambda: mix(4.8, (0.0, level(faded(warm(slower(effect("188041-dd-vulture", dur=0.42), 0.17), 1500), rise=0.25, fall=1.1)), 0.85), (0.15, level(faded(warm(slower(effect("188041-dd-vulture", start=0.78, dur=0.40), 0.12), 800), rise=0.35, fall=1.4)), 0.8), (0.1, level(faded(warm(slower(effect("799266-bullfrogs", start=8.3, dur=1.1), 0.36), 700), rise=0.1, fall=1.0)), 0.7), (0.3, level(faded(warm(slower(effect("693877-thunder-roll", dur=3.4), 0.8), 260), rise=0.4, fall=2.0)), 0.55)),
    "home-moss": lambda: 0.75 * bed("405136-autumn-leaves-falling", (0.55, 0.66), cutoff=1100, low=90, much=2.6) + 0.35 * bed("433829-slime-5", (0.44,), cutoff=700, low=70, much=2.4, lap=0.4, steady=0.3),
    "home-swarm": lambda: 0.6 * bed("440422-fly-buzz", (1.55, 1.92, 1.72), cutoff=5200, low=260, much=1.6, lap=0.5, steady=0.6),
    "home-stone": lambda: mix(4.2, (0, level(warm(slower(effect("667283-stone-scrape-two", 0.0, 1.5, 0.2), 0.5), 1500)), 1.0), (1.3, level(warm(slower(effect("667283-stone-scrape-two", 0.0, 1.5, 0.3), 0.44), 1200)), 0.8), (2.2, level(warm(slower(effect("700537-stone-slab-three", 0.0, 1.8, 0.4), 0.7), 1600)), 0.9)),
    **takes("home-frog", 2, lambda n: effect("643666-frog-ribbits", 0.3 + n * 2.6, 1.6, 0.3)),
    "home-weed": lambda: 0.62 * bed("433829-slime-5", (0.62, 0.74, 0.55), cutoff=1500, low=90, much=2.2, lap=0.4, steady=0.35) + 0.42 * bed("667184-jammed-seashells", (0.70, 0.82), cutoff=2600, low=220, much=2.2, lap=0.4, steady=0.35),
    "home-ship": lambda: 0.75 * bed("675785-boat-creak-roll", (0.80, 0.92), start=0.4, cutoff=1500, low=70, much=1.8, lap=0.6, steady=0.15) + 0.35 * bed("664929-rope-creak", (0.72, 0.85), cutoff=1300, low=120, much=1.6, lap=0.5, steady=0.15),
    "home-sea": lambda: 0.85 * bed("554579-lapping-waves", (0.80, 0.92), cutoff=1900, low=60, much=2.2, lap=0.6, steady=0.35) + 0.35 * bed("587107-waves-breaking-beach", (0.75,), cutoff=1200, low=50, much=2.0, lap=0.6, steady=0.35),
    "home-coins": lambda: 0.80 * bed("363089-coins-poured", (0.60, 0.70, 0.54), cutoff=2700, low=200, much=2.6, lap=0.4, steady=0.35) + 0.40 * bed("336580-rc-coins-in-cloth-b", (0.66, 0.78), cutoff=2200, low=200, much=2.4, lap=0.4, steady=0.3),
    **takes("home-gull", 2, lambda index: level(faded(warm(effect(("683400-seagull", "861350-gull-call")[index], dur=1.9), 2600), rise=0.03, fall=0.5))),
    "home-cannon": lambda: mix(2.6, (0, level(faded(warm(slower(effect("191697-pa-muffled-boom", dur=2.6), 0.80), 900), rise=0.004, fall=1.8)), 1.0), (0.02, level(faded(warm(slower(effect("486274-thunder-clap", dur=2.4), 0.7), 500), rise=0.02, fall=1.6)), 0.6)),
    "home-shipbell": lambda: mix(3.0, (0, level(warm(effect("353233-ship-bell-single", dur=2.8), 3000)), 0.8)),
    "home-cuckoo": lambda: mix(1.3, (0, warm(faded(inst("recorder").note("G5", vel=0.5, dur=0.26), rise=0.02, fall=0.10), 3200), 0.7), (0.40, warm(faded(inst("recorder").note("E5", vel=0.5, dur=0.44), rise=0.02, fall=0.22), 2800), 0.75)),
    "home-lump": lambda: mix(0.5, (0, level(warm(effect("651292-wet-sand-dig"), 1500)), 0.8), (0.03, level(bits("467301-sand-slide", [0.6], 0.3, 1700)[0]), 0.35)),
    "home-wood": lambda: mix(0.7, (0, level(warm(effect("725660-wood-knock-3", dur=0.6), 1500)), 0.85)),
    "home-pan": lambda: mix(0.9, (0, level(warm(effect("metalPot1", dur=0.8), 2300)), 0.85)),
    "home-trolley": lambda: mix(0.9, (0, level(warm(effect("569286-steel-clatter", dur=0.8), 1900)), 0.6), (0, level(warm(effect("820060-baking-tray", dur=0.8), 1500)), 0.5)),
    "home-clang": lambda: mix(3.0, (0, level(faded(warm(slower(effect("235440-metal-clang", dur=2.8), 0.9), 1500), fall=1.6)), 0.85)),
    # small bells for doors, a deep one for a tower, a little sleigh, one bar of a xylophone and one string of an old piano (the game plays both higher and lower)
    "home-bell": lambda: mix(2.6, (0, level(warm(effect("448506-handbell-e", dur=2.4), 2600)), 0.8)),
    "home-toll": lambda: mix(5.2, (0, level(faded(warm(slower(effect("578543-church-bell-one"), 0.75), 1300), fall=2.4)), 0.85)),
    "home-jingle": lambda: mix(2.0, (0, level(warm(effect("369506-sleigh-bells-hit"), 2600)), 0.5), (0.05, warm(kit("mark-tree").hit(vel=0.2, dur=1.8), 2800), 0.6)),
    "home-chime": lambda: mix(1.6, (0, inst("marimba").note("C4", vel=0.45, dur=1.0), 0.8), (0, inst("vibes").note("C4", vel=0.3, dur=1.4), 0.55), (0, inst("kalimba").note("C4", vel=0.25, dur=0.8), 0.35)),
    "home-key": lambda: mix(3.0, (0, faded(warm(inst("piano-soft").note("C4", vel=0.35, dur=2.6), 1800), fall=1.4), 0.9)),
    # who else is there: a cat; what the animals in the stable do when a robot comes along (a chain and a hoof, wings in the straw); a crow that takes off; something in the churchyard
    **takes("home-cat", 2, lambda index: mix(1.0, (0, level(warm(effect("756236-cat-meow-young", start=max(0.0, loudest("756236-cat-meow-young", 2, 2.0)[index] - 0.05), dur=0.9), 2600)), 0.8))),
    "home-cow": lambda: mix(2.4, (0, level(warm(effect("611669-chain-rattle", start=0.4, dur=1.6), 1700)), 0.5), (0.5, level(warm(effect("454064-dd-dry-straw", dur=1.7), 2000)), 0.6), (1.3, kit("cajon").hit(vel=0.35, pick=2, dur=0.5), 0.6)),
    "home-horse": lambda: mix(1.8, *[(at, level(warm(effect("725660-wood-knock-3", dur=0.4), 1000)), gain) for at, gain in ((0.0, 0.7), (0.32, 0.5), (0.95, 0.6))], (0.1, level(warm(effect("454064-dd-dry-straw", start=0.3, dur=1.4), 1900)), 0.4)),
    "home-hen": lambda: mix(1.2, (0, level(warm(effect("543110-wings-flap", dur=0.8), 1800)), 0.5), (0.1, level(warm(effect("454064-dd-dry-straw", start=0.2, dur=0.9), 2300)), 0.5)),
    "home-crow": lambda: mix(2.4, (0, level(faded(warm(slower(effect("543110-wings-flap"), 0.85), 1900), fall=1.0)), 0.8)),
    "home-ghost": lambda: 0.8 * bed("447785-cn-singing-glass", (0.5,), start=1.0, dur=6.0, cutoff=900, much=2.4, steady=1.5) + 0.35 * bed("113175-wind-howling", (0.8,), cutoff=800, steady=1.5),
    "home-moan": lambda: mix(4.0, (0, level(faded(warm(slower(effect("447785-cn-singing-glass", start=1.0, dur=2.4), 0.6), 1000), rise=1.0, fall=2.0)), 0.7), (0.3, level(faded(warm(effect("726317-wind", start=1.0, dur=3.2), 900), rise=1.0, fall=1.6)), 0.4)),
})
# ── The band: single notes of real instruments, a few of each, that static/js/music.js plays live, so every place has a tune of its own and no loop is ever heard twice.
#    All notes of an instrument lie in one file, one after the other: SLOT more than their length apart, each beginning AHEAD after the start of its place. The same numbers stand
#    in RECORDED in static/js/music.js (tests/test_wiring.py compares them): the lowest note (MIDI), how many half tones apart, how many, how many seconds of each ──
SLOT, AHEAD = 0.15, 0.03
BAND = {
    # what is plucked or struck: (instrument in the library, lowest, apart, how many, seconds, nothing above)
    "guitar": ("guitar", 40, 5, 7, 2.6, 2600), "piano": ("piano-soft", 41, 6, 7, 3.2, 2200), "harp": ("harp", 43, 6, 7, 2.6, 2500), "kalimba": ("kalimba", 57, 5, 5, 1.4, 2400), "marimba": ("marimba", 45, 6, 6, 1.6, 2000),
    "vibes": ("vibes", 55, 6, 5, 3.0, 2000), "ukulele": ("ukulele", 57, 5, 5, 1.8, 2600), "koto": ("dan-tranh", 50, 5, 7, 2.0, 2800), "khim": ("khim", 52, 5, 6, 2.2, 2600), "banjo": ("strumstick", 50, 5, 6, 1.4, 2400),
    "cembalo": ("harpsichord", 45, 6, 6, 2.2, 2200), "steel": ("steel-guitar", 45, 5, 6, 2.4, 2400), "pans": ("steeldrum", 57, 5, 5, 1.2, 2200), "pizz": ("celli-pizz", 36, 6, 6, 1.0, 1900), "bass": ("bass-finger", 28, 5, 4, 2.4, 900),
    # what is bowed, blown or held
    "celli": ("celli", 36, 5, 7, 5.4, 1500), "violins": ("violins", 55, 6, 5, 5.4, 2000), "viola": ("viola", 50, 5, 6, 4.0, 1900), "choir": ("ooh", 43, 5, 6, 3.0, 1500), "organ": ("organ", 41, 6, 6, 5.4, 1500), "harmonium": ("harmonium", 41, 6, 6, 5.4, 1500),
    "bowed": ("vibes-bowed", 52, 5, 6, 5.4, 1700), "clarinet": ("clarinet", 50, 5, 6, 3.5, 2000), "flute": ("flute-soft", 60, 5, 5, 3.5, 2400), "panflute": ("panflute", 57, 5, 5, 3.0, 2200), "recorder": ("recorder", 60, 5, 5, 3.0, 2300),
    "accordion": ("accordion", 50, 5, 6, 2.0, 2000), "harmonica": ("harmonica", 57, 5, 5, 3.0, 2000), "erhu": ("erhu", 57, 5, 5, 2.4, 2000), "bassoon": ("bassoon", 38, 5, 5, 3.0, 1500), "oboe": ("oboe", 60, 5, 4, 3.0, 2000),
    "horn": ("horn", 41, 5, 6, 3.6, 1400), "tuba": ("tuba", 33, 5, 4, 1.6, 800), "trumpet": ("trumpet", 58, 5, 4, 1.8, 1900),
}
HELD = ("celli", "violins", "viola", "choir", "organ", "harmonium", "bowed", "clarinet", "flute", "panflute", "recorder", "accordion", "harmonica", "erhu", "bassoon", "oboe", "horn", "trumpet", "tuba")
BEAT = 0.9                                # each drum has this long
DRUMS = (("frame-drum", 0, 1500), ("frame-drum", 1, 1500), ("shaker", 0, 4200), ("shaker", 1, 4200), ("cajon", 1, 1800), ("cajon", 4, 2600), ("bongos", 0, 2200), ("bongos", 3, 2400), ("woodblock", 0, 2200), ("woodblock", 3, 2200),
         ("sleigh-bells", 0, 4500), ("tambourine", 0, 3800), ("brush-snare", 0, 3400), ("brush-snare", 2, 3400), ("conga", 0, 1900), ("conga", 3, 2100), ("kit-kick", 0, 700), ("kit-xstick", 0, 2200), ("triangle", 0, 3600), ("timpani", 0, 700))
NOTES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")


def loud(sound: np.ndarray, much: float = 0.085, first: float = 0.5, held: bool = False) -> np.ndarray:
    """As loud as every other note of the band: what counts is the first half second of what is struck, and the loudest one of what is held (a bow takes its time)."""
    count = int(first * SR)
    felt = max(np.sqrt(np.mean(above(sound[at:at + count], 90) ** 2)) for at in range(0, max(1, len(sound) - count) if held else 1, count // 2)) + 1e-9
    sound = sound * (much / felt)
    return sound * min(1.0, 0.92 / (np.max(np.abs(sound)) + 1e-9))


def notes(name: str) -> np.ndarray:
    """All notes of one instrument of the band in one row."""
    instrument, low, apart, count, seconds, cutoff = BAND[name]
    out = np.zeros(int(count * (seconds + SLOT) * SR) + 1)
    for index in range(count):
        note = low + index * apart
        sound = inst(instrument).note(NOTES[note % 12] + str(note // 12 - 1), vel=0.35, dur=seconds - 0.35, release=0.35)
        sound = loud(warm(sound, max(cutoff, 3.2 * 440 * 2 ** ((note - 69) / 12))), held=name in HELD)       # high notes keep what makes them that instrument
        at = int((index * (seconds + SLOT) + AHEAD) * SR)
        out[at:at + len(sound)] += sound[:len(out) - at]
    return out


def drums() -> np.ndarray:
    """Every drum of the band in one row, hit softly."""
    return mix(len(DRUMS) * BEAT, *[(index * BEAT + AHEAD, faded(loud(warm(kit(name).hit(vel=0.4, pick=pick, dur=BEAT - 0.1), cutoff), 0.10, 0.12), fall=0.3), 1.0) for index, (name, pick, cutoff) in enumerate(DRUMS)])


SOUNDS.update({**{f"band-{name}": (lambda name=name: notes(name)) for name in BAND}, "band-drums": drums})
LEVEL = {**{name: 0.45 for name in ("home-shavings", "home-goo", "home-rush", "home-moss", "home-swarm", "home-weed", "home-ship", "home-sea", "home-coins", "home-beads", "home-rice", "home-crunch", "home-sand", "home-grit", "home-snow", "home-ice", "home-leaves", "home-rake", "home-rustle", "home-syrup", "home-stream", "home-hose", "home-water", "home-under", "home-bubbles", "home-wind", "home-breeze", "home-blower", "home-boat", "home-dozer", "home-sweeper", "home-rotor", "home-hum", "home-lamps", "home-cooler", "home-train", "home-ghost", "home-crowd", "home-film", "home-noodles")},
         "home-coin-1": 0.6, "home-wake": 0.6, "home-splat-1": 0.6, "home-splat-2": 0.6, "home-splat-3": 0.6, "home-chains": 0.5, "home-glass-3": 0.5, "home-chime": 0.6, "home-cuckoo": 0.5, "home-pearl-1": 0.5, "home-pearl-2": 0.5, "home-pearl-3": 0.5, "home-mow": 0.45, "home-cut": 0.5, "home-floor": 0.45, "home-rug": 0.45, "home-birds": 0.5, "home-night": 0.4, "home-fire": 0.6, "home-rain": 0.45, "home-clock": 0.45, "home-slurp": 0.55, "home-wade": 0.45, "bed": 0.35, "shift": 0.6, "brush": 0.5, "hum": 0.45, "surge": 0.6}       # the loudest moment of each file; quiet things stay quiet
RUNNING = ("brush", "home-shavings", "home-goo", "home-rush", "home-moss", "home-swarm", "home-weed", "home-ship", "home-sea", "home-coins", "hum", "surge", "home-mow", "home-cut", "home-floor", "home-rug", "home-birds", "home-night", "home-fire", "home-rain", "home-clock", "home-slurp", "home-wade",
           "home-beads", "home-rice", "home-crunch", "home-sand", "home-grit", "home-snow", "home-ice", "home-leaves", "home-rake", "home-rustle", "home-syrup", "home-stream", "home-hose", "home-water", "home-under", "home-bubbles", "home-wind", "home-breeze", "home-blower", "home-boat", "home-dozer", "home-sweeper", "home-rotor", "home-hum", "home-lamps", "home-cooler", "home-train", "home-ghost", "home-crowd", "home-film", "home-noodles")      # sounds that run on (static/js/sfx.js plays them round and round): each repeats after exactly six seconds; birds and night after 24, fire and rain after 20
EDGE = 0.2                                # what a running sound carries before and after its six seconds, so the player can turn round inside the file


def save(name: str, sound: np.ndarray) -> str:
    if not name.startswith("band-"):      # the band is even already: every note as loud as the others
        peak = float(np.max(np.abs(sound))) or 1.0
        sound = sound / peak * LEVEL.get(name, 0.8)
    if name in RUNNING:                   # its end is laid over its beginning; then a little of it is written again at both ends
        lap, edge = int(LAP * SR), int(EDGE * SR)
        body = sound[:-lap].copy()
        body[:lap] = body[:lap] * np.linspace(0, 1, lap) + sound[-lap:] * np.linspace(1, 0, lap)
        sound = np.concatenate([body[-edge:], body, body[:edge]])
    else:
        sound = faded(sound, fall=0.08)
    if name == "bed":                     # its end is laid over its beginning, so it can follow itself without a seam
        lap = int(3.0 * SR)
        body = sound[:-lap].copy()
        body[:lap] = body[:lap] * np.linspace(0, 1, lap) + sound[-lap:] * np.linspace(1, 0, lap)
        sound = body
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as handle:
        raw = handle.name
    with wave.open(raw, "wb") as out:
        out.setnchannels(1); out.setsampwidth(2); out.setframerate(SR)
        out.writeframes((np.clip(sound, -1, 1) * 32767).astype("<i2").tobytes())
    target = os.path.join(OUT, name + ".mp3")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "64k" if name.startswith("band-") else "96k", target], check=True)
    os.unlink(raw)
    spectrum, bins = np.abs(np.fft.rfft(sound)), np.fft.rfftfreq(len(sound), 1 / SR)
    return f"{name:10} {len(sound) / SR:5.1f} s   {os.path.getsize(target) // 1024:4} KiB   loudness {20 * np.log10(np.sqrt(np.mean(sound ** 2)) + 1e-9):6.1f} dB   weight at {np.sum(spectrum * bins) / (np.sum(spectrum) + 1e-9):5.0f} Hz"


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for sound_name in sys.argv[1:] or SOUNDS:
        print(save(sound_name, SOUNDS[sound_name]()))
