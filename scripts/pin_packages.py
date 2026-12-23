"""Writes the exact version of every Python package TikNova installs, with its checksum, into requirements.txt and
requirements-dev.txt, for Windows, macOS and Linux at once. A release is built from these files and from nothing else.

    python scripts/pin_packages.py              # after a change in requirements.in or requirements-dev.in
    python scripts/pin_packages.py --upgrade    # also raise every package to its newest version

GitHub does the second by itself once a week and opens a pull request for it (.github/dependabot.yml); merge it when its
tests are green. TikTokLive and yt-dlp have to stay fresh, or the connection to TikTok and the song requests go stale.
Needs uv (https://docs.astral.sh/uv/).
"""
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main() -> None:
    if not shutil.which("uv"):
        raise SystemExit("This needs uv: https://docs.astral.sh/uv/getting-started/installation/")
    for name in ("requirements", "requirements-dev"):
        command = ["uv", "pip", "compile", name + ".in", "--universal", "--python-version", "3.10", "--generate-hashes", "--output-file", name + ".txt"]
        subprocess.run(command + sys.argv[1:], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, env=dict(os.environ, UV_PYTHON_DOWNLOADS="never"))


if __name__ == "__main__":
    main()
