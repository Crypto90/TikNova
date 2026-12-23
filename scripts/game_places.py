"""Makes the surfaces, the furniture and the light of the house robot's places (static/models/home/) from the asset library.

    python3 scripts/game_places.py            # all of it; needs Pillow and numpy
    python3 scripts/game_places.py <name> …   # only these

The originals are scans and models by Poly Haven (https://polyhaven.com), public domain (CC0 1.0); they live whole in
~/TikNova-assets/polyhaven (the library's README and LICENCES.md say how it works and where everything comes from).
What the app gets is much smaller: pictures as WebP, a model as one .glb file with its pictures inside, its numbers in
a short form (normals in bytes, places in a picture in 16 bits). A new thing: its name in LOOKS or THINGS, then run this.
"""
import json
import os
import struct
import sys
from io import BytesIO

import numpy as np
from PIL import Image

LIBRARY = os.path.expanduser("~/TikNova-assets/polyhaven")
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "models", "home")

# name in the app: (folder in the library, side of the colour picture, side of the other two, how the colours are changed: grey, contrast, saturation, brightness)
LOOKS = {
    "herringbone_parquet": ("floors", 2048, 1024, None),
    "laminate_floor_02": ("floors", 512, 512, None),
    "old_wooden_floor_01": ("floors", 1024, 1024, None),
    "patio_tiles": ("floors", 1024, 1024, None),
    "leafy_grass": ("floors", 1024, 1024, None),
    "concrete_floor": ("floors", 512, 512, None),
    "farm_soil": ("cloth", 1024, 512, None),
    "rough_linen": ("cloth", 768, 512, (True, 1.5, 1.0, 1.45)),
    "curly_teddy_natural": ("cloth", 1024, 768, None),
    "poly_wool_herringbone": ("cloth", 768, 768, (False, 1.35, 1.0, 1.75)),
    # the Japanese house: mats, sand, rocks, a fence of bamboo
    "tatami_mat": ("floors", 1536, 1024, None),
    "clean_pebbles": ("floors", 1024, 1024, (True, 1.05, 1.0, 1.35)),
    "brown_mud": ("cloth", 1024, 1024, None),
    "bamboo_wall": ("cloth", 1024, 512, None),
    # later places: leaves in autumn, a sea shore, a deck of planks, stone halls, a gym
    "coast_sand_01": ("floors", 1024, 512, None),
    "sand_01": ("floors", 1024, 512, None),
    "damp_beach_sand": ("floors", 1024, 512, None),
    "marble_01": ("cloth", 1024, 512, None),
    "terrazzo_tiles": ("floors", 1024, 512, None),
    "gravel": ("floors", 1024, 768, None),
    "rubber_tiles": ("floors", 512, 512, None),
    # the play centre: the cushions
    "quatrefoil_jacquard_fabric": ("floors", 768, 512, (True, 1.0, 1.0, 3.6)),
    "brown_leather": ("cloth", 512, 512, None),
    "diagonal_parquet": ("floors", 1024, 768, None),
    # the garden in autumn: a wall of field stones, a path, an old shed, bark
    "rustic_stone_wall": ("floors", 1024, 1024, None),
    "mossy_cobblestone": ("floors", 1024, 1024, None),
    "weathered_planks": ("floors", 1024, 768, None),
    "clay_roof_tiles_02": ("floors", 1024, 768, None),
    "bark_brown_02": ("floors", 1024, 768, None),
    "grass_path_3": ("floors", 1024, 1024, None),
    "forest_leaves_02": ("floors", 1024, 768, None),
    "large_sandstone_blocks_01": ("floors", 1024, 768, (False, 0.95, 0.35, 1.28)),
    # snow, sand, mud and the moon (home_grain.js), and what stands there
    "snow_02": ("floors", 1024, 1024, (False, 0.42, 0.7, 1.42)),
    "weathered_brown_planks": ("floors", 1024, 768, None),
    "castle_wall_slates": ("floors", 1024, 768, None),
    "cobblestone_floor_08": ("floors", 1024, 1024, None),
    "red_sand": ("floors", 1024, 1024, (False, 1.15, 0.80, 1.55)),
    "white_sandstone_blocks_02": ("floors", 1024, 1024, None),
    "sandstone_cracks": ("floors", 1024, 1024, None),
    "moon_dusted_01": ("floors", 1024, 1024, (False, 1.3, 0.8, 1.05)),
    "moon_01": ("floors", 768, 1024, (False, 1.2, 0.8, 1.0)),
    "brown_mud_03": ("floors", 1024, 1024, None),
    "brick_pavement_02": ("floors", 1024, 768, None),
    "wood_plank_wall": ("floors", 1024, 768, (False, 1.0, 1.0, 1.35)),
    "plywood": ("floors", 768, 512, None),
    "corrugated_iron": ("floors", 768, 768, None),
    "concrete_slab_wall": ("floors", 1024, 768, None),
    "red_brick_03": ("floors", 1024, 768, None),
    "forest_ground_04": ("floors", 1024, 768, None),
    # on the farm: boards of a barn, its beams and its roof, a yard, cloth of a scarecrow, the farmhouse
    "old_planks_02": ("floors", 1024, 1024, (False, 1.05, 1.15, 1.25)),
    "dark_wooden_planks": ("floors", 1024, 768, (False, 1.0, 1.2, 1.35)),
    "old_wood_floor": ("floors", 1024, 768, (False, 1.0, 1.1, 1.3)),
    "cobblestone_05": ("floors", 1024, 1024, None),
    "dirt_floor": ("floors", 1024, 1024, (False, 1.0, 0.62, 0.86)),
    "denim_fabric_03": ("floors", 512, 512, None),
    "hessian_230": ("floors", 512, 512, None),
    "whitewashed_brick": ("floors", 1024, 768, None),
    # an old town: plaster that takes any colour, painted and bare bricks, big blocks at the foot of a house
    "yellow_plaster": ("floors", 1024, 1024, (True, 0.85, 1.0, 1.55)),
    "painted_worn_brick": ("floors", 1024, 1024, (True, 0.9, 1.0, 1.35)),
    "church_bricks_03": ("floors", 1024, 1024, None),
    "medieval_blocks_03": ("floors", 1024, 1024, (False, 1.0, 0.75, 1.25)),
    # rooms with a story: a Christmas parlour, a church, a shop full of magic, a haunted house, a crypt, a graveyard
    "floral_jacquard": ("floors", 768, 768, (True, 1.0, 1.0, 3.1)),
    "velour_velvet": ("floors", 512, 512, (True, 1.4, 1.0, 3.2)),
    "knitted_fleece": ("floors", 512, 512, (True, 1.5, 1.0, 3.6)),
    "japanese_stone_wall": ("floors", 1024, 1024, None),
    "rectangular_parquet": ("floors", 1024, 768, None),
    "floor_tiles_06": ("floors", 1024, 1024, None),
    "stone_floor": ("floors", 1024, 1024, None),
    "slate_floor_02": ("floors", 1024, 1024, None),
    "wood_inlaid_stone_wall": ("floors", 1024, 1024, None),
    "decrepit_wallpaper": ("floors", 1024, 768, None),
    "damaged_plaster": ("floors", 1024, 1024, None),
    "dirty_carpet": ("floors", 768, 512, None),
    "checkered_pavement_tiles": ("floors", 1024, 768, None),
    "monastery_stone_floor": ("floors", 1024, 1024, None),
    "mossy_stone_wall": ("floors", 1024, 1024, None),
    "stone_tiles_02": ("floors", 1024, 1024, None),
    "withered_grass": ("floors", 1024, 768, None),
    "brown_mud_leaves_01": ("floors", 1024, 1024, None),
    # cherry blossom: the veranda's boards, the bark of the tree, an old plastered wall with moss, silk
    "hinoki_planks": ("floors", 1024, 1024, None),
    "sakura_bark": ("floors", 1024, 1024, (False, 1.0, 0.9, 1.1)),
    "white_plaster_rough_02": ("floors", 1024, 768, (False, 0.85, 0.42, 1.75)),
    "crepe_satin": ("floors", 512, 768, (True, 1.0, 1.0, 1.25)),
    # shops: large tiles on the floor, tiles behind the counters, a car park; the linoleum of an old one
    "granite_tile_04": ("floors", 1536, 1024, (False, 1.0, 0.75, 1.35)),
    "long_white_tiles": ("floors", 768, 768, None),
    "interior_tiles": ("floors", 1024, 768, None),
    "asphalt_02": ("floors", 1024, 768, None),
    "old_linoleum_flooring_01": ("floors", 1024, 1024, None),
    # a stadium: the rubber of the track round the pitch
    "running_track": ("floors", 1024, 512, None),
    # the drive-in: thin grass, and gravel where the cars go
    "sparse_grass": ("floors", 1024, 512, None),
    "gravel_road": ("floors", 1024, 512, None),
    # the museum: granite with dark bands, walls of bricks in two tones
    "granite_tile_02": ("floors", 1024, 512, None),
    # the toy shop: boards that get painted
    "dry_ground_01": ("floors", 1024, 512, None),
    "wood_floor_deck": ("floors", 1024, 512, None),
    "blue_floor_tiles_01": ("floors", 1024, 512, (False, 1.1, 0.55, 1.12)),
}
MORE = {"walnut": ("floors", "old_wooden_floor_01", 1024, (False, 1.0, 0.55, 0.62))}      # only another colour: it shares the other two pictures
THINGS = {                                          # model: side of its pictures
    "hand_plane_no4": 512, "wooden_hammer_01": 512, "lambis_shell": 512, "coast_rocks_01": 1024, "lifebuoy": 512, "ocean_buoy": 512,
    "modern_wooden_cabinet": 1024, "modern_coffee_table_01": 1024, "mid_century_lounge_chair": 1024, "pachira_aquatica_01": 512, "calathea_orbifolia_01": 768,
    "garden_gnome": 512, "watering_can_metal_01": 512, "planter_box_01": 512, "planter_box_02": 512, "stone_fire_pit": 1024, "outdoor_table_chair_set_01": 512,
    "potted_plant_02": 512, "wooden_lantern_01": 512, "wicker_basket_01": 512, "garden_sprinkler_01": 512, "food_apple_01": 512,
    "tea_set_01": 512, "WetFloorSign_01": 512, "lemon": 256, "food_avocado_01": 256, "food_kiwi_01": 256, "croissant": 512, "plastic_crate_02": 512, "long_life_food": 512, "rubber_duck_toy": 512, "football": 512,
    "CashRegister_01": 1024, "wooden_display_shelves_01": 512, "vintage_grandfather_clock_01": 1024, "wooden_crate_01": 512, "yellow_onion": 256, "wine_bottles_01": 512, "CheeseBox_01": 256, "russian_food_cans_01": 512, "worn_metal_rack": 512, "wooden_ladder": 512, "wicker_basket_02": 512,
    "cardboard_box_01": 512, "hand_truck": 512, "metal_tool_chest": 512, "wooden_picnic_table": 512, "fern_02": 512, "shrub_03": 512, "boombox": 512, "gaming_console": 512, "gamepad": 512,
    "chess_set": 512, "brass_pan_01": 256, "electric_stove": 512, "dining_chair_02": 512, "bar_chair_round_01": 512, "steel_frame_shelves_01": 512, "treasure_chest": 512, "american_football": 512,
    "tree_stump_01": 1024, "rock_moss_set_01": 1024, "wooden_bucket_01": 512, "wooden_broom": 512, "rusted_spade_01": 512, "wooden_axe": 512, "rubber_boots": 512, "street_lamp_01": 512, "painted_wooden_bench": 1024, "wooden_barrels_01": 512,
    "dry_branches_medium_01": 512, "Lantern_01": 512, "boulder_01": 1024, "shrub_04": 512,
    "strawberry_chocolate_cake": 1024, "dead_tree_trunk": 512,
    "antique_ceramic_vase_01": 512, "brass_pot_01": 512, "brass_vase_01": 512, "namaqualand_boulder_03": 1024, "old_military_crate": 512, "moon_rock_01": 512, "moon_rock_03": 512, "moon_rock_05": 512, "moon_rock_07": 512,
    "cement_bag": 512, "concrete_road_barrier": 512, "metal_jerrycan": 512, "portable_generator": 512, "old_tyre": 512, "rock_07": 512,
    "vintage_oil_lamp": 512, "wooden_bucket_02": 512, "weed_plant_02": 512, "nettle_plant": 512, "wine_barrel_01": 512,
    "metal_trash_can": 512, "trashbag": 512, "gothic_statue": 1024,
    "Chandelier_02": 512, "brass_candleholders": 512, "brass_goblets": 256, "marble_bust_01": 512, "mantel_clock_01": 512, "GothicCabinet_01": 1024, "GothicCommode_01": 1024, "ornate_mirror_01": 512, "Rockingchair_01": 512,
    "fancy_picture_frame_01": 512, "hanging_picture_frame_01": 512, "sofa_03": 1024, "Ottoman_01": 512, "brass_diya_lantern": 512,
    "old_bed_frame": 512, "spinning_wheel_01": 512, "wooden_bowl_01": 256, "carrot_cake": 512, "bananas": 512, "desk_lamp_arm_01": 512, "grass_medium_01": 512,
}
LIGHTS = ("garden_nook",)
# stones and logs come from the scanner with a hundred thousand triangles; so many cells along the widest side are enough, the rest is in their pictures
COARSE = {"coast_rocks_01": 60, "lambis_shell": 60, "old_bed_frame": 150, "spinning_wheel_01": 150, "boulder_01": 32, "namaqualand_boulder_03": 32, "dead_tree_trunk": 90, "rock_moss_set_01": 80, "tree_stump_01": 52, "bananas": 44, "croissant": 40, "concrete_road_barrier": 60, "moon_rock_01": 32, "rock_07": 34}


def smaller(picture: Image.Image, side: int) -> Image.Image:
    most = max(picture.size)
    return picture if most <= side else picture.resize((round(picture.width * side / most), round(picture.height * side / most)), Image.LANCZOS)


def webp(picture: Image.Image, quality: int) -> bytes:
    out = BytesIO()
    picture.save(out, "WEBP", quality=quality, method=6)
    return out.getvalue()


def toned(picture: Image.Image, how) -> Image.Image:
    """Grey, contrast, saturation and brightness, in that order, as a browser's filters do it."""
    grey, contrast, saturation, brightness = how
    c = np.asarray(picture.convert("RGB"), np.float32) / 255
    light = c @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    if grey:
        c = np.repeat(light[..., None], 3, 2)
    c = np.clip((c - 0.5) * contrast + 0.5, 0, 1)
    if saturation != 1:
        light = (c @ np.array([0.213, 0.715, 0.072], np.float32))[..., None]
        c = np.clip(light + (c - light) * saturation, 0, 1)
    return Image.fromarray((np.clip(c * brightness, 0, 1) * 255 + 0.5).astype(np.uint8))


def write(path: str, data: bytes) -> int:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as handle:
        handle.write(data)
    return len(data)


def surface(name: str) -> int:
    folder, side, other, how = LOOKS[name]
    at, total = os.path.join(LIBRARY, folder, name), 0
    for kind, file, most, quality in (("map", "Diffuse.jpg", side, 80), ("nor", "nor_gl.jpg", other, 84), ("arm", "arm.jpg", other, 74)):
        picture = smaller(Image.open(os.path.join(at, file)).convert("RGB"), most)
        total += write(os.path.join(OUT, "look", name, kind + ".webp"), webp(toned(picture, how) if how and kind == "map" else picture, quality))
    return total


def coarser(places: np.ndarray, normals: np.ndarray, uv: np.ndarray, order: np.ndarray, cells: int):
    """Corners that lie in one small cube become one; those of different patches of the picture stay apart, at the same place, so that nothing gapes."""
    side = float((places.max(0) - places.min(0)).max()) / cells
    cube = np.floor((places - places.min(0)) / side).astype(np.int64)
    key = cube[:, 0] * 1_000_003 + cube[:, 1] * 1009 + cube[:, 2]
    _, spot = np.unique(key, return_inverse=True)
    patch = np.floor(uv * 20).astype(np.int64)
    _, own = np.unique(np.stack([spot, patch[:, 0], patch[:, 1]], 1), axis=0, return_inverse=True)
    own, count = own.reshape(-1), own.max() + 1

    def middle(values: np.ndarray, where: np.ndarray, many: int) -> np.ndarray:
        out = np.zeros((many, values.shape[1]), np.float64)
        np.add.at(out, where, values)
        return out / np.maximum(np.bincount(where, minlength=many), 1)[:, None]

    at = middle(places, spot, spot.max() + 1)
    first = np.zeros(count, np.int64)
    first[own] = spot
    tri = own[order.reshape(-1, 3)]
    corner = first[tri]
    tri = tri[(corner[:, 0] != corner[:, 1]) & (corner[:, 1] != corner[:, 2]) & (corner[:, 0] != corner[:, 2])]
    _, single = np.unique(np.sort(tri, 1), axis=0, return_index=True)
    tri = tri[np.sort(single)]
    nor = middle(normals, spot, spot.max() + 1)[first]
    nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-6)
    return at[first].astype(np.float32), nor.astype(np.float32), middle(uv, own, count).astype(np.float32), tri.reshape(-1)


KINDS = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def thing(name: str, side: int) -> int:
    """A .gltf with its .bin and its pictures becomes one .glb."""
    at = os.path.join(LIBRARY, "models", name)
    with open(os.path.join(at, name + ".gltf"), encoding="utf-8") as handle:
        g = json.load(handle)
    with open(os.path.join(at, g["buffers"][0]["uri"]), "rb") as handle:
        blob = handle.read()
    views, accessors, body, short = [], [], bytearray(), False

    def read(index: int) -> np.ndarray:
        a = g["accessors"][index]
        v, kind, wide = g["bufferViews"][a["bufferView"]], np.dtype(KINDS[a["componentType"]]), WIDE[a["type"]]
        start, stride = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride") or kind.itemsize * wide
        rows = np.lib.stride_tricks.as_strided(np.frombuffer(blob, np.uint8, offset=start), (a["count"], kind.itemsize * wide), (stride, 1))
        return np.ascontiguousarray(rows).view(kind).reshape(a["count"], wide)

    def view(data: bytes, target: int | None = None, stride: int | None = None) -> int:
        while len(body) % 4:
            body.append(0)
        views.append({"buffer": 0, "byteOffset": len(body), "byteLength": len(data), **({"target": target} if target else {}), **({"byteStride": stride} if stride else {})})
        body.extend(data)
        return len(views) - 1

    def accessor(data: np.ndarray, code: int, shape: str, target: int, normalized: bool = False, limits: bool = False) -> int:
        stride = None
        if data.ndim == 2 and data.dtype.itemsize * data.shape[1] % 4:      # every corner starts at a multiple of four bytes
            stride = data.dtype.itemsize * data.shape[1] // 4 * 4 + 4
            wide = np.zeros((len(data), stride // data.dtype.itemsize), data.dtype)
            wide[:, :data.shape[1]] = data
        else:
            wide = data
        made = {"bufferView": view(wide.tobytes(), target, stride), "componentType": code, "count": len(data), "type": shape}
        if normalized:
            made["normalized"] = True
        if limits:
            made.update(min=[float(x) for x in data.min(0)], max=[float(x) for x in data.max(0)])
        accessors.append(made)
        return len(accessors) - 1

    for mesh in g["meshes"]:
        for part in mesh["primitives"]:
            places, more, light = read(part["attributes"]["POSITION"]).astype(np.float32), {}, None
            if name in COARSE and "indices" in part:
                light = coarser(places, read(part["attributes"]["NORMAL"]).astype(np.float32), read(part["attributes"]["TEXCOORD_0"]).astype(np.float32), read(part["indices"]).reshape(-1).astype(np.int64), COARSE[name])
                places = light[0]
            more["POSITION"] = accessor(places, 5126, "VEC3", 34962, limits=True)
            if "NORMAL" in part["attributes"]:
                more["NORMAL"] = accessor(np.round(np.clip(light[1] if light else read(part["attributes"]["NORMAL"]), -1, 1) * 127).astype(np.int8), 5120, "VEC3", 34962, True)
                short = True
            if "TEXCOORD_0" in part["attributes"]:
                uv = light[2] if light else read(part["attributes"]["TEXCOORD_0"]).astype(np.float32)
                if uv.min() >= 0 and uv.max() <= 1:
                    more["TEXCOORD_0"] = accessor(np.round(uv * 65535).astype(np.uint16), 5123, "VEC2", 34962, True)
                else:
                    more["TEXCOORD_0"] = accessor(uv, 5126, "VEC2", 34962)
            part["attributes"] = more
            if "indices" in part:
                order = light[3] if light else read(part["indices"]).reshape(-1)
                part["indices"] = accessor(order.astype(np.uint16), 5123, "SCALAR", 34963) if len(places) < 65535 else accessor(order.astype(np.uint32), 5125, "SCALAR", 34963)
    for image in g.get("images", ()):
        uri = image.pop("uri")
        picture = Image.open(os.path.join(at, uri))
        picture = smaller(picture if picture.mode in ("RGB", "RGBA") else picture.convert("RGB"), side)
        image.update(bufferView=view(webp(picture, 84 if "nor" in uri else 80 if "diff" in uri else 74)), mimeType="image/webp")
    g.pop("animations", None)          # a cabinet whose doors could open: nothing in the game opens them
    g.update(accessors=accessors, bufferViews=views, buffers=[{"byteLength": len(body)}])
    if short:
        g["extensionsUsed"] = sorted({*g.get("extensionsUsed", ()), "KHR_mesh_quantization"})
        g["extensionsRequired"] = sorted({*g.get("extensionsRequired", ()), "KHR_mesh_quantization"})
    text = json.dumps(g, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    body.extend(b"\0" * (-len(body) % 4))
    return write(os.path.join(OUT, "things", name + ".glb"), struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(body)) + struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(body), 0x004E4942) + bytes(body))


def main() -> None:
    total = 0
    for name in sys.argv[1:]:              # only what is new: python3 scripts/game_places.py rustic_stone_wall tree_stump_01
        print(f"{name:28} {(surface(name) if name in LOOKS else thing(name, THINGS[name])) / 1e6:6.2f} MB")
    if sys.argv[1:]:
        return
    for name in LOOKS:
        size = surface(name)
        total += size
        print(f"{name:28} {size / 1e6:6.2f} MB")
    for name, (folder, source, side, how) in MORE.items():
        total += write(os.path.join(OUT, "look", source, name + ".webp"), webp(toned(smaller(Image.open(os.path.join(LIBRARY, folder, source, "Diffuse.jpg")).convert("RGB"), side), how), 80))
    for name, side in THINGS.items():
        size = thing(name, side)
        total += size
        print(f"{name:28} {size / 1e6:6.2f} MB")
    for name in LIGHTS:
        with open(os.path.join(LIBRARY, "light", name + ".hdr"), "rb") as handle:
            total += write(os.path.join(OUT, "light", name + ".hdr"), handle.read())
    print(f"{'all of it':28} {total / 1e6:6.2f} MB in {OUT}")


if __name__ == "__main__":
    sys.exit(main())
