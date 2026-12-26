"""Puts together what lies in the repository Crypto90/VacuumAdventure, where the game is published:

    python scripts/game_repository.py <folder> [--commit <a commit of Crypto90/TikNova>]

<folder> is a checkout of that repository, or a new folder. It gets README.md, the pictures, the release notes of this version, first-start.md,
LICENSE and the workflow that builds and publishes the game (desktop/release.yml), with the commit that is to be built in both places. What lies
there already and is not one of these files stays as it is, the notes of older versions above all.

Nothing is uploaded from here. The commit has to be on GitHub, and its version in tiknova/program.py is the tag that publishes it."""
import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from tiknova.program import VACUUMADVENTURE as GAME  # noqa: E402

NOBODY = "0" * 40                       # stands in desktop/release.yml where the commit belongs
PLACES = 2


def fill(folder: Path, commit: str) -> list[str]:
    """Every file, as it has to lie there. The names of what was written."""
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or commit == NOBODY:
        raise SystemExit(f"{commit} is not a whole commit")
    first, notes = ROOT / "desktop" / "repository", f"notes/v{GAME.version}.md"
    if not (first / notes).is_file():
        raise SystemExit(f"desktop/repository/{notes} is missing: what is new in this version?")
    files = {path.relative_to(first).as_posix(): path for path in sorted(first.rglob("*")) if path.is_file() and not path.name.startswith(".")}
    files |= {"first-start.md": ROOT / "desktop" / "first-start.md", "LICENSE": ROOT / "LICENSE"}
    for name, source in files.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, folder / name)
    workflow = (ROOT / "desktop" / "release.yml").read_text(encoding="utf-8")
    if workflow.count(NOBODY) != PLACES:
        raise SystemExit("desktop/release.yml does not have the two places for the commit any more")
    target = folder / ".github" / "workflows" / "release.yml"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(workflow.replace(NOBODY, commit), encoding="utf-8", newline="\n")
    return sorted([*files, ".github/workflows/release.yml"])


def _git(*words: str) -> str:
    return subprocess.run(["git", *words], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout.strip()


def ready(commit: str) -> str:
    """The whole name of a commit that can be built: GitHub has it, and it is this version."""
    whole = _git("rev-parse", "--verify", commit + "^{commit}")
    there = [line.strip() for line in _git("branch", "-r", "--contains", whole).splitlines() if line.strip().startswith("github/")]
    if not there:
        raise SystemExit(f"{whole[:7]} is not on GitHub yet, so the workflow could not build it.")
    if f'version="{GAME.version}"' not in _git("show", f"{whole}:tiknova/program.py"):
        raise SystemExit(f"{whole[:7]} is not version {GAME.version}.")
    return whole


def main() -> None:
    asked = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    asked.add_argument("folder", type=Path)
    asked.add_argument("--commit", default="HEAD")
    args = asked.parse_args()
    commit = ready(args.commit)
    print(*fill(args.folder, commit), sep="\n")
    print(f"\nThis builds {commit[:7]}. Look at it, commit it there, and push the tag v{GAME.version}: that publishes the game.")


if __name__ == "__main__":
    main()
