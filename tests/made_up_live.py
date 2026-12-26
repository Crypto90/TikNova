"""VacuumAdventure as a game of its own with a TikTok LIVE that is made up (fake_tiktok.py): the program, its listener and the library are the
real ones, in a process of their own.

    python tests/made_up_live.py <address or -> …    vacuumadventure.py with everything that follows. What the LIVE does comes in through the standard
                                                     input, a line each: ["chat", "mia", "Hello"], ["live", false], ["drops"], … (do() below).
                                                     An address: of a made-up shop (made_up_shop.py)

Never loads anything of ``tiknova`` before the program does: that would settle which program this is."""
import json
import runpy
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]


def main() -> None:
    import fake_tiktok as tt
    stage = tt.FakeTikTok(type("Patch", (), {"setattr": staticmethod(setattr)}))
    stage.live = False
    numbers = {}

    def do(what, *more):
        if what in ("live", "room", "error"):
            setattr(stage, what, RuntimeError(more[0]) if what == "error" and more[0] else more[0] or (False if what == "live" else None))
        elif what == "drops":
            stage.drops()
        elif what == "list":        # TikTok's own list of gifts: name and coins each
            stage.gifts = {"gifts": [{"name": name, "diamond_count": coins, "image": {"url_list": [f"https://example.test/{name}.png"]}, "id": 1} for name, coins in more[0]]}
        elif what == "chat":
            person, numbers[more[0]] = tt.person(more[0]), numbers.setdefault(more[0], 1000 + len(numbers))
            person.id = numbers[more[0]]
            stage.says(tt.chat(person, more[1]))
        elif what == "gift":
            stage.says(tt.gift(tt.person(more[0]), more[1], count=more[2], coins=more[3], to=tt.person(more[4]) if len(more) > 4 else None))
        elif what == "like":
            stage.says(tt.like(tt.person(more[0]), more[1], more[1]))
        elif what in ("follow", "share", "join"):
            stage.says(getattr(tt, what)(tt.person(more[0])))
        elif what == "control":
            stage.says(tt.control(more[0]))
        else:
            raise ValueError(what)

    def listen():
        for line in sys.stdin:
            try:
                do(*json.loads(line))
            except Exception as error:  # noqa: BLE001
                print("the made-up LIVE:", repr(error), flush=True)

    threading.Thread(target=listen, daemon=True).start()
    shop = sys.argv[1]
    sys.argv = [str(ROOT / "vacuumadventure.py"), *sys.argv[2:]]
    if shop != "-":
        import made_up_shop
        made_up_shop.as_shop(shop)
    runpy.run_path(sys.argv[0], run_name="__main__")


if __name__ == "__main__":
    main()
