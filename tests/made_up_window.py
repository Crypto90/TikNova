"""Stands in for the program with the window of a game (windows/GameWindow.cs): it says and hears the same lines, but shows nothing.

    made_up_window.py <how> <file it writes down what it hears> <address> <folder of the browser> <width> <height> [<x> <y>]

``how`` is "good", "second" (good as well, for a second game at the same time), "old" (a program from before there was a bar), "failed" (no browser
engine), "silent" (never ready) or "gone" (ends at once).
What the real one finds out by itself, a test says for it: "tell <line>" makes it say that line. "answer <words>" is what it says of the bar."""
import sys

how, notes, address, browser, width, height, *at = sys.argv[1:]
box, bar = [*(at or ("300", "200")), width, height], "on"


def say(line):
    print(line, flush=True)


def note(line):
    with open(notes, "a", encoding="utf-8") as handle:
        handle.write(line + "\n")


note("start " + " ".join([address, width, height, *at]))
if how == "gone":
    sys.exit(1)
say("place " + " ".join(box))
if how == "failed":
    say("failed WebView2RuntimeNotFoundException: there is none")
    sys.exit(3)
if how in ("good", "second"):
    say("window 815" if how == "good" else "window 816")
if how in ("good", "second", "old"):
    say("ready")
for line in sys.stdin:
    word, *numbers = line.split()
    if word == "tell":
        say(" ".join(numbers))
        continue
    if word == "answer":
        bar = " ".join(numbers)
        continue
    note(line.strip())
    if word == "size":
        box[2:] = numbers
        say("place " + " ".join(box))
    elif word == "picture":                     # another picture of the game: it opens where it is told, or for the first time at 700, 40
        kind, _how, *there = numbers
        say("picture " + " ".join([kind, *(there[2:] or ("700", "40")), *there[:2]]))
    elif word == "bar" and numbers != ["none"]:
        say("bar " + bar)
    elif word == "drag":                        # what the streamer does with the mouse
        if numbers[0].isalpha():                # another picture
            say("picture " + " ".join(numbers))
        else:
            box = numbers
            say("place " + " ".join(box))
    elif word == "close":
        break
else:
    note("TikNova has ended")
say("closed")
