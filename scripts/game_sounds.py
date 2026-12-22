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
LEVEL = {"bed": 0.35, "shift": 0.6, "brush": 0.5, "hum": 0.45, "surge": 0.6}       # the loudest moment of each file; quiet things stay quiet
LAP = 1.0                                 # seconds of a running sound that are laid over its beginning
RUNNING = ("brush", "hum", "surge")                # sounds that run on: each repeats after exactly six seconds (static/js/sfx.js plays them round and round)
EDGE = 0.2                                # what a running sound carries before and after its six seconds, so the player can turn round inside the file


def save(name: str, sound: np.ndarray) -> str:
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
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "96k", target], check=True)
    os.unlink(raw)
    spectrum, bins = np.abs(np.fft.rfft(sound)), np.fft.rfftfreq(len(sound), 1 / SR)
    return f"{name:10} {len(sound) / SR:5.1f} s   {os.path.getsize(target) // 1024:4} KiB   loudness {20 * np.log10(np.sqrt(np.mean(sound ** 2)) + 1e-9):6.1f} dB   weight at {np.sum(spectrum * bins) / (np.sum(spectrum) + 1e-9):5.0f} Hz"


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for sound_name in sys.argv[1:] or SOUNDS:
        print(save(sound_name, SOUNDS[sound_name]()))
