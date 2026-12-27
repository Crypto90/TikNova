"""Stands in for the program that shows the preview (windows/PreviewWindow.cs): it says and hears the same lines, but shows nothing.

    made_up_preview.py <how> <file it writes down what it hears> <number of TikNova's window> <folder of the browser> <where it may go>

``how`` is "good", "failed" (says why and ends), "silent" (never ready), "gone" (ends at once), "deaf" (ready, and then it hangs) or
"slow" (never says that its windows are out of recordings).
What the real one finds out by itself, a test says for it: "tell <line>" makes it say that line, "answer <word>" what becomes of the next switch,
and "busy <seconds>" keeps it from hearing anything for so long."""
import sys
import time

how, notes, owner, browser, origin = sys.argv[1:]
answer = "front"


def say(line):
    print(line, flush=True)


def note(line):
    with open(notes, "a", encoding="utf-8") as handle:
        handle.write(line + "\n")


note(f"start {owner} {origin}")
if how == "gone":
    sys.exit(1)
if how == "failed":
    say("failed DllNotFoundException: there is none")
    sys.exit(3)
if how != "silent":
    for first in ("log it has started", "program studio 0", "program obs 0", "ready"):
        say(first)
for line in sys.stdin:
    word, _, rest = line.strip().partition(" ")
    if word == "ping":
        if how in ("good", "slow"):
            say("pong " + rest)
        continue
    if word == "tell":
        say(rest)
        continue
    if word == "answer":
        answer = rest
        continue
    if word == "busy":
        time.sleep(float(rest))
        continue
    note(line.strip())
    if word == "veil" and how != "slow":
        say("veiled " + rest)
    elif word == "game" and rest != "none":
        say("game on")
    elif word == "show" and rest.startswith("page "):
        say("page loading")
    elif word == "show" and rest == "studio":
        say("source missing 0")
    elif word == "go" and answer != "nothing":
        say("went " + answer)
    elif word == "back":
        say("went " + (answer if answer == "stayed" else "back"))
    elif word == "close":
        break
else:
    note("TikNova has ended")
