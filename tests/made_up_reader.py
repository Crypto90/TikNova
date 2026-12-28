"""Stands in for the program that opens TikTok's page (windows/LivePage.cs, tiknova/livepage_mac.py): it says and hears the same lines, but opens nothing.

    made_up_reader.py <how> <a folder> <where it may go>

What it hears is written down in "heard.txt" of that folder, one line each, the script without its text. For every "go" it says the lines of
"says.txt", or of "says-2.txt" at the second one and so on, if that is there; {n} in them is which "go" of this program it is. A test makes it say
more with "tell <line>", and "leave" ends it at once.

``how`` is "good", or: "gone" (ends at once), "failed" (says why, and ends), "silent" (never ready), "deaf" (ready, and then it hangs: reads nothing more
and does not end either), "stubborn" (does not end when it is told to), "crash" (ends after the lines of a "go"), "mute" (closes its mouth after them and
stays), "flood" (says the last of these lines again and again, as fast as it can), "noisy" (the same with lines for the log), "chatty" (twenty times a second), "long" (a line without an end
before the good ones), "unloaded" (no page comes)."""
import base64
import os
import sys
import time

how, folder, origin = sys.argv[1:]
went = 0


def say(line):
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def note(line):
    with open(os.path.join(folder, "heard.txt"), "a", encoding="utf-8") as handle:
        handle.write(line + "\n")


def lines():
    for name in (f"says-{went}.txt", "says.txt"):
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as handle:
                return [line.replace("{n}", str(went)) for line in handle.read().splitlines()]
        except FileNotFoundError:
            pass
    return []


note(f"start {origin} {os.getpid()}")
if how == "gone":
    sys.exit(1)
if how == "failed":
    say("failed DllNotFoundException: there is none")
    sys.exit(3)
for line in sys.stdin:
    word, _, rest = line.rstrip("\n").partition(" ")
    if word == "script":
        text = base64.b64decode(rest, validate=True).decode()
        note("script " + ("whole" if text.startswith("(") and text.endswith(");") and "webcast" in text else "broken"))
        if how != "silent":
            say("log it has started")
            say("ready MadeUp 1.0")
        if how == "deaf":
            time.sleep(3600)
    elif word == "ping":
        say("pong " + rest)
    elif word == "tell":
        say(rest)
    elif word == "leave":
        os._exit(7)
    else:
        note(line.strip())
    if word == "go":
        went += 1
        if how == "unloaded":
            say("page failed 1006")
            continue
        if how == "long":
            sys.stdout.write("note data 1 " + "A" * 5_000_000 + "\n")
        said = lines()
        for one in said:
            say(one)
        say("page on")
        while how == "flood":
            say(said[-1])
        while how == "noisy":
            say("log again and again")
        while how == "chatty":
            say(said[-1])
            time.sleep(.05)
        if how == "crash":
            time.sleep(.3)
            say("failed crashed")
            sys.exit(3)
        if how == "mute":
            time.sleep(.3)
            os.close(1)
            time.sleep(3600)
    if word == "close":
        break
else:
    note("the app has ended")
while how == "stubborn":
    time.sleep(3600)
