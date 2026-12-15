"""Copies the 3D models a game uses from the asset library into the app (static/models/<game>/).

    python3 scripts/game_models.py            # every game
    python3 scripts/game_models.py shine      # only this one

The models are public domain (CC0 1.0) and come from the kits in ~/TikNova-assets (its README says how the library
works, its LICENCES.md where every kit comes from). A kit stays there whole; a game gets only the models named
here. Kenney's models are single .glb files that share one small picture of colours (Textures/colormap.png beside
them), so every kit gets a folder of its own inside the game's. Add a model: its name in MODELS, then run this.
"""
import os
import shutil
import sys

LIBRARY = os.path.expanduser("~/TikNova-assets")
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "models")
STATION = os.path.join(LIBRARY, "kenney-space-station-kit", "Models", "GLB format")
SPACE = os.path.join(LIBRARY, "kenney-space-kit", "Models", "GLTF format")
# game -> {the folder the models get in the game: (the kit's folder of .glb files, the models)}
MODELS = {
    "shine": {
        "station": (STATION, ("chair-cushion", "computer", "computer-wide", "display-wall", "container", "container-tall", "container-wide", "container-flat",
                              "table-display-planet", "table-display", "wall-door-wide", "door-double", "skip")),
        "space": (SPACE, ("astronautA", "astronautB", "satelliteDish_detailed", "machine_generator")),
    },
}


def build(game: str) -> None:
    total = 0
    for folder, (kit, names) in MODELS[game].items():
        target = os.path.join(OUT, game, folder)
        os.makedirs(target, exist_ok=True)
        for name in names:
            shutil.copyfile(os.path.join(kit, name + ".glb"), os.path.join(target, name + ".glb"))
            total += os.path.getsize(os.path.join(target, name + ".glb"))
        if os.path.isdir(os.path.join(kit, "Textures")):           # the picture of colours the models of this kit share
            shutil.copytree(os.path.join(kit, "Textures"), os.path.join(target, "Textures"), dirs_exist_ok=True)
            total += sum(os.path.getsize(os.path.join(target, "Textures", item)) for item in os.listdir(os.path.join(target, "Textures")))
    print(f"{game}: {sum(len(names) for _kit, names in MODELS[game].values())} models, {total // 1024} KiB")


if __name__ == "__main__":
    for game_name in sys.argv[1:] or MODELS:
        build(game_name)
