"""Put the key for Android where a release finds it: into the two secrets of the repository Crypto90/VacuumAdventure.

    python scripts/android_key_to_github.py [--key ~/VacuumAdventure-android.jks] [--try]

It is for the owner of the key, once. It asks for the password without showing it and looks here first whether the password opens the key, and
whether it is the one named in mobile/android/signed-by.txt. Only then both go to GitHub, encrypted by `gh` on this computer. Nothing of it is
printed, written into a file or named in a command. --try does everything but store them. scripts/build_apk.py and desktop/release.yml use them."""
import argparse
import base64
import getpass
import os
import re
import subprocess
import sys
import warnings
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from build_apk import SIGNED_BY, tool_places  # noqa: E402

REPOSITORY = "Crypto90/VacuumAdventure"


def look(key: Path, password: str) -> str:
    """The fingerprint of the key, once its private half has been opened with this password as apksigner will do it."""
    keytool, environment = tool_places()[0] / "bin" / "keytool", {**os.environ, "ANDROID_KEY_PASS": password}

    def ask(*words: str) -> str:
        done = subprocess.run([str(keytool), "-J-Duser.language=en", *words, "-keystore", str(key), "-storepass:env", "ANDROID_KEY_PASS"], capture_output=True, text=True, env=environment, stdin=subprocess.DEVNULL)
        if done.returncode:
            raise SystemExit("This password does not open the key. Nothing was sent." if re.search("password|Cannot recover key", done.stdout + done.stderr) else "This file is not a key that can be read. Nothing was sent.")
        return done.stdout
    said = ask("-list", "-v")
    names, prints = re.findall(r"^Alias name: (.+)$", said, re.M), re.findall(r"SHA256: ([0-9A-F:]{95})", said)
    if len(names) != 1 or not prints:
        raise SystemExit("There has to be exactly one key in this file. Nothing was sent.")
    ask("-certreq", "-alias", names[0], "-keypass:env", "ANDROID_KEY_PASS")
    return prints[0].replace(":", "").lower()


def store(name: str, value: bytes, trial: bool) -> None:
    done = subprocess.run(["gh", "secret", "set", name, "--repo", REPOSITORY, *(["--no-store"] if trial else [])], input=value, capture_output=True)
    if done.returncode:
        raise SystemExit(f"GitHub did not take {name}: {done.stderr.decode(errors='replace').strip()}")
    print(f"{name}: " + ("encrypted, but not stored (--try)" if trial else f"stored in {REPOSITORY}"))


def main() -> None:
    asked = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    asked.add_argument("--key", type=Path, default=Path.home() / "VacuumAdventure-android.jks")
    asked.add_argument("--try", dest="trial", action="store_true")
    wanted = asked.parse_args()
    key = wanted.key.expanduser()
    if not key.is_file():
        raise SystemExit(f"There is no key at {key}.")
    warnings.simplefilter("error", getpass.GetPassWarning)      # where the password would be seen, it is not asked for at all
    try:
        password = getpass.getpass(f"Password of {key.name} (you will not see it while you type): ")
    except getpass.GetPassWarning:
        raise SystemExit("Here the password would be visible. Run this in a terminal of its own.") from None
    mine = look(key, password)
    if SIGNED_BY.read_text(encoding="utf-8").split() != [mine]:
        raise SystemExit(f"This is another key: {SIGNED_BY.relative_to(ROOT)} does not name it. Nothing was sent.")
    print("The password opens the key, and it is the right one.")
    store("ANDROID_KEY", base64.b64encode(key.read_bytes()), wanted.trial)
    store("ANDROID_KEY_PASS", password.encode(), wanted.trial)
    print("Done." if not wanted.trial else "All of it works. Without --try it is stored.")


if __name__ == "__main__":
    main()
