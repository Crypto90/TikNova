"""Draws the icon of VacuumAdventure: the robot of its logo (vacuumadventure.com), large and sharp.

    python scripts/game_icon.py

It writes desktop/VacuumAdventure.ico (Windows), desktop/icon-mac.png and static/img/apps/vacuumadventure.png (Linux). They are in the
repository, so this has to run only when the drawing is changed. The same robot is in windows/VacuumAdventure.ico, which TikNova gives the
window of its game (that file stays as it is), and in the app for phones (mobile/android/res/drawable/robot.xml)."""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
LARGE, FINE = 1024, 4                                   # the size of the drawing, and how many times finer it is drawn before it is made smaller
RING, SHELL, LID, DARK = "#7fe9ff", "#f6f2ea", "#ffcd5c", "#1c1220"


def drawing(edge: float) -> Image.Image:
    """The icon with this much empty space around it (a part of its width). In the logo the robot is 66 units wide, and its ring lies half outside of that."""
    size = LARGE * FINE
    room, whole = round(size * edge), Image.new("RGBA", (size, size))
    badge = size - 2 * room
    ImageDraw.Draw(whole).rounded_rectangle((room, room, size - room - 1, size - room - 1), radius=badge * 0.225, fill=DARK)
    unit, centre, draw = badge * 0.76 / 71, size / 2, ImageDraw.Draw(whole)

    def disc(radius: float, colour: str, up: float = 0) -> None:
        draw.ellipse((centre - radius * unit, centre - (radius + up) * unit, centre + radius * unit, centre + (radius - up) * unit), fill=colour)

    disc(35.5, RING)
    below = whole.copy()                                    # what lies 14 units under the middle and deeper is the lid
    disc(30.5, SHELL)
    ImageDraw.Draw(below).ellipse((centre - 30.5 * unit, centre - 30.5 * unit, centre + 30.5 * unit, centre + 30.5 * unit), fill=LID)
    line = round(centre + 14 * unit)
    whole.paste(below.crop((0, line, size, size)), (0, line))
    disc(13, DARK, up=2)
    disc(7.5, SHELL, up=2)
    return whole.resize((LARGE, LARGE), Image.Resampling.LANCZOS)


def main() -> None:
    full, mac = drawing(0.02), drawing(0.098)               # Apple's own icons leave that much around them
    (ROOT / "desktop").mkdir(exist_ok=True)
    mac.save(ROOT / "desktop" / "icon-mac.png", optimize=True)
    full.resize((512, 512), Image.Resampling.LANCZOS).save(ROOT / "static" / "img" / "apps" / "vacuumadventure.png", optimize=True)
    full.save(ROOT / "desktop" / "VacuumAdventure.ico", sizes=[(size, size) for size in (16, 20, 24, 32, 40, 48, 64, 128, 256)])


if __name__ == "__main__":
    main()
