"""Draws the fallen leaves of the house robot's places (static/models/home/look/leaves/) from nothing.

    python3 scripts/game_leaves.py [preview.png]      # needs Pillow and numpy

Every leaf is grown the way a real one is: an outline of its kind, a rib, side ribs that run into the tips, finer ones
between them and at last the net of the smallest veins; the green (or the last colour of the year) stays longest beside
the ribs, the rim dries first, here and there sits a fungus or something has eaten a hole. The result is one picture
with twelve leaves, four in a row (map.webp, with its outline in its alpha), and how they rise and fall (nor.webp).
static/js/games/home_leaves.js knows the order and how wide each of them is: WIDE there is WIDE here.
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "models", "home", "look", "leaves")
CELL, FINE = 512, 3                                        # a leaf's side in the picture, and how much finer it is drawn at first
S = CELL * FINE

# Half an outline from the tip (y = 1) down to the stalk (y = 0): x, y and whether it is a point there (1) or runs round (0)
MAPLE = [(0, 1.0, 1), (.030, .90, 0), (.055, .845, 0), (.118, .815, 1), (.098, .755, 0), (.110, .700, 0), (.190, .655, 1), (.150, .600, 0), (.128, .535, 0), (.135, .475, 0), (.175, .465, 0), (.250, .520, 0), (.300, .600, 1), (.330, .590, 0), (.355, .600, 0), (.395, .690, 1), (.430, .660, 0), (.480, .672, 0), (.600, .700, 1), (.560, .630, 0), (.555, .590, 0), (.610, .545, 1), (.540, .520, 0), (.500, .480, 0), (.525, .420, 1), (.440, .400, 0), (.360, .350, 0), (.330, .300, 0), (.380, .285, 0), (.440, .290, 0), (.530, .260, 1), (.460, .220, 0), (.420, .180, 0), (.420, .130, 1), (.330, .130, 0), (.230, .100, 0), (.140, .040, 0), (.060, .045, 0), (0, .075, 0)]
MOMIJI = [(0, 1.0, 1), (.030, .90, 0), (.055, .78, 0), (.062, .64, 0), (.052, .52, 0), (.050, .42, 0), (.085, .45, 0), (.170, .58, 0), (.270, .71, 0), (.400, .84, 1), (.360, .69, 0), (.300, .55, 0), (.220, .42, 0), (.130, .31, 0), (.170, .31, 0), (.290, .38, 0), (.420, .43, 0), (.590, .46, 1), (.480, .36, 0), (.360, .28, 0), (.240, .215, 0), (.130, .185, 0), (.200, .165, 0), (.300, .160, 0), (.420, .110, 1), (.300, .085, 0), (.200, .085, 0), (.090, .110, 0), (0, .115, 0)]
OAK = [(0, 1.0, 0), (.060, .985, 0), (.115, .945, 0), (.130, .895, 0), (.110, .850, 0), (.150, .835, 0), (.215, .830, 0), (.245, .785, 0), (.215, .735, 0), (.140, .690, 0), (.185, .665, 0), (.275, .655, 0), (.320, .605, 0), (.290, .550, 0), (.195, .515, 0), (.140, .485, 0), (.200, .455, 0), (.265, .430, 0), (.285, .380, 0), (.240, .335, 0), (.140, .310, 0), (.100, .285, 0), (.140, .250, 0), (.180, .205, 0), (.155, .165, 0), (.085, .125, 0), (.050, .070, 0), (.062, .025, 0), (.030, .000, 0), (0, .012, 0)]


def oval(wide, at, tip, low, teeth=0, tooth=0.0):
    """An egg-shaped half: widest at `at` (0 to 1 from the stalk), pointed at its tip and rounded below; teeth along its rim."""
    points = [(0.0, 1.0, 1)]
    for n in range(1, 60):
        y = 1 - n / 60
        if y > at:
            x = wide * math.sin(min(1.0, (1 - y) / (1 - at)) * math.pi / 2) ** tip
        else:
            x = wide * math.sin(min(1.0, y / at) * math.pi / 2) ** low
        points.append((x, y, 0))
    if not teeth:
        return points + [(0, 0, 0)]
    line, made = dense([(p[0], p[1], 0) for p in points] + [(0, 0, 0)]), [(0.0, 1.0, 1)]
    far = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    for n in range(1, teeth):
        for part, out in ((0.0, tooth), (0.82, 0.0)):       # a tooth points to the tip: it rises slowly and falls back at once
            t = (n + part) / teeth * far[-1] * 0.985
            i = min(len(line) - 2, int(np.searchsorted(far, t)))
            way = line[i + 1] - line[i - 1]
            way = way / (np.hypot(*way) or 1)
            fade = min(1.0, (teeth - n) / 3) * (1 + 0.5 * (n % 3 == 0))
            made.append((line[i][0] - way[1] * out * fade - way[0] * out * 0.7 * fade, line[i][1] + way[0] * out * fade - way[1] * out * 0.7 * fade, 1 if out else 0))
    return made + [(0, 0, 0)]


def dense(points, steps=14):
    """A smooth line through the points, which keeps its corners where it is pointed."""
    line = []
    for i in range(len(points) - 1):
        b, c = points[i], points[i + 1]
        a = points[i - 1] if i and not b[2] else (2 * b[0] - c[0], 2 * b[1] - c[1], 0)
        d = points[i + 2] if i + 2 < len(points) and not c[2] else (2 * c[0] - b[0], 2 * c[1] - b[1], 0)
        for n in range(steps):
            t = n / steps
            line.append([0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3) for k in (0, 1)])
    line.append(list(points[-1][:2]))
    return np.array(line)


BEECH, BIRCH, LIME, BAY = oval(.31, .50, .72, .62, 9, .012), oval(.345, .30, 1.28, .55, 15, .034), oval(.43, .34, .92, .42, 24, .020), oval(.25, .47, .85, .80)
# name: outline, how wide in the picture, ribs, colours (beside the ribs, between them, at the rim), veins, how dry
LEAVES = [
    ("maple", MAPLE, .80, "palm", ("#efb63a", "#d4481a", "#8e1d10"), "#f3d190", .45), ("oak", OAK, 1.15, 6, ("#c0893f", "#97592a", "#5c3218"), "#dcb67a", .75), ("gold", MAPLE, .80, "palm", ("#c9c24e", "#eeb32a", "#c27a1c"), "#f5e6a4", .35), ("beech", BEECH, 1.2, 8, ("#dd9e48", "#b5612a", "#79381a"), "#ecc58a", .6),
    ("rust", MAPLE, .80, "palm", ("#b9803e", "#8d4a24", "#542a16"), "#d3a870", .9), ("birch", BIRCH, 1.15, 6, ("#c3c04a", "#ecc23a", "#c8871f"), "#f3e39c", .4), ("lime", LIME, 1.0, 7, ("#a2ad46", "#d9ba42", "#a87428"), "#ece0a0", .5), ("momiji", MOMIJI, .80, "hand", ("#ea6a2c", "#c3200f", "#7c0d0c"), "#f2a870", .3),
    ("dead", OAK, 1.15, 6, ("#8a6a46", "#694a2e", "#402919"), "#a68a64", 1.0), ("husk", BEECH, 1.2, 8, ("#92744f", "#6d4c30", "#44301f"), "#ac9270", 1.0), ("fresh", LIME, 1.0, 7, ("#8fb03c", "#5d8f2a", "#4b7a24"), "#cfe09a", .05), ("bay", BAY, 1.3, 9, ("#7ea343", "#437626", "#2c5a1e"), "#bcd38c", .05),
]
WIDE = {leaf[0]: leaf[2] for leaf in LEAVES}


def colour(text):
    return np.array([int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


def blurred(grid, r):
    return np.asarray(Image.fromarray(np.uint8(np.clip(grid, 0, 1) * 255)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255


def noise(rng, cells, octaves=4):
    out, total = np.zeros((S, S), np.float32), 0
    for k in range(octaves):
        n = cells * 2 ** k
        out += np.asarray(Image.fromarray(rng.random((n + 1, n + 1)).astype(np.float32)).resize((S, S), Image.BICUBIC)) * 0.5 ** k
        total += 0.5 ** k
    return np.clip(out / total, 0, 1)


def net(rng, many):
    """The smallest veins: the borders between cells of all shapes. 1 on a vein, 0 in the middle of a cell."""
    seeds = np.stack(np.meshgrid(np.arange(-1, many + 1), np.arange(-1, many + 1)), -1) + rng.random((many + 2, many + 2, 2))
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S * many
    near = np.full((2, S, S), 9.0, np.float32)
    cx, cy = x.astype(int), y.astype(int)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            at = seeds[np.clip(cy + dy + 1, 0, many + 1), np.clip(cx + dx + 1, 0, many + 1)]
            far = np.hypot(at[..., 0] - x, at[..., 1] - y).astype(np.float32)
            near[1] = np.minimum(near[1], np.maximum(near[0], far))
            near[0] = np.minimum(near[0], far)
    return np.clip(1 - (near[1] - near[0]) / 0.16, 0, 1)


def grow(name, half, wide, ribs, tones, pale, dry):
    rng = np.random.default_rng(sum(map(ord, name)) * 7)
    side = [dense([(p[0] * (1 + rng.normal(0, .035)), p[1] + rng.normal(0, .006) * (0 < p[1] < 1), p[2]) for p in half]) * [s, 1] for s in (1, -1)]
    lean = rng.normal(0, .03)
    rib = lambda t: np.array([lean * math.sin(t * math.pi) + .012 * math.sin(t * 7), t])                         # noqa: E731
    line = np.concatenate([side[0], side[1][::-1][1:]])
    line[:, 0] += np.array([rib(min(1, max(0, v)))[0] for v in line[:, 1]])
    px = lambda p: (S * (.5 + p[0] * .84 * wide), S * (.96 - p[1] * .92))                                       # noqa: E731
    mask = Image.new("L", (S, S))
    ImageDraw.Draw(mask).polygon([px(p) for p in line], fill=255)
    inside = lambda p: 0 <= px(p)[0] < S and 0 <= px(p)[1] < S and mask.getpixel(tuple(int(v) for v in px(p))) > 0  # noqa: E731
    big, mid, small = (Image.new("L", (S, S)) for _ in range(3))

    def vein(layer, points, thick, thin):
        pen = ImageDraw.Draw(layer)
        for n in range(len(points) - 1):
            w = thick + (thin - thick) * n / len(points)
            a, b = px(points[n]), px(points[n + 1])
            pen.line([a, b], fill=255, width=max(1, round(w)))
            if w > 3:
                pen.ellipse([b[0] - w / 2, b[1] - w / 2, b[0] + w / 2, b[1] + w / 2], fill=255)

    def run(start, angle, bend, most, wobble=.02):
        """From a place on in a direction (0: to the tip) that bends little by little, until the rim or as far as it may."""
        points, a, step = [np.array(start, float)], angle, .012
        while len(points) * step < most:
            p = points[-1] + step * np.array([math.sin(a), math.cos(a)])
            if not inside(p):
                break
            points.append(p)
            a += bend * step + rng.normal(0, wobble)
        return points

    def branches(main, many, angle, bend, thick, layer=mid, twigs=True):
        for n in range(many):
            for s in (-1, 1):
                t = (n + .55 + (.22 if s > 0 else 0) + rng.normal(0, .06)) / (many + .55)
                i = max(1, min(len(main) - 2, int(t * len(main))))
                way = main[i + 1] - main[i - 1]
                a = math.atan2(way[0], way[1]) + s * angle * (1.08 - .25 * t) * (1 + rng.normal(0, .05))
                one = run(main[i], a, -s * bend, 1.2)
                vein(layer, one, thick * (1 - .45 * t), 1.6)
                if twigs and len(one) > 9:
                    for k in range(3, len(one) - 3, 5):
                        for q in (-1, 1):
                            w = one[min(len(one) - 1, k + 1)] - one[k - 1]
                            vein(small, run(one[k], math.atan2(w[0], w[1]) + q * (1.0 + rng.normal(0, .15)), -q * 2.2, .10 + .10 * rng.random(), .08), 2.6, 1.2)

    if isinstance(ribs, str):                               # from one place to every tip
        foot = np.array([rib(.10)[0], .085 if ribs == "palm" else .125])
        for p in sorted((p for p in half if p[2] and (p[0] == 0 or p[1] in ((.700, .260) if ribs == "palm" else (.84, .46, .11)))), key=lambda p: -p[1]):
            for s in ((1,) if p[0] == 0 else (1, -1)):
                to = np.array([s * p[0] + rib(p[1])[0], p[1]])
                way, bow = to - foot, s * (.05 if p[0] else .01)
                main = [foot + way * t + np.array([way[1], -way[0]]) * -bow * math.sin(t * math.pi) for t in np.linspace(0, .985, 60)]
                vein(big, main, (13 if p[0] == 0 else 10.5) * (.85 if ribs == "hand" else 1), 2.2)
                branches(main, 5 if p[1] > .5 else 4, .78 if ribs == "palm" else .5, .9, 6.0 if ribs == "palm" else 3.4)
    else:
        main = [rib(t) for t in np.linspace(0, .99, 90)]
        vein(big, main, 13, 2.2)
        branches(main, ribs, .92, 1.0 if name not in ("oak", "dead") else .55, 7.0)
    if not isinstance(ribs, str) or ribs == "palm":         # ladders between the ribs
        for _ in range(260):
            p = np.array([rng.uniform(-.6, .6), rng.random()])
            if inside(p):
                vein(small, run(p, math.atan2(p[0], .5) + math.pi / 2 + rng.normal(0, .3), 0, .05 + .06 * rng.random(), .10), 2.0, 1.4)

    body = np.asarray(mask, np.float32) / 255
    v0, v1, v2 = (np.asarray(layer.filter(ImageFilter.GaussianBlur(.8)), np.float32) / 255 for layer in (big, mid, small))
    v3 = net(rng, 74)
    ribbed = np.clip(v0 + v1, 0, 1)
    # colour: by how near the next rib is, how near the rim, and by clouds
    heat = np.clip(blurred(np.clip(v0 + v1 * .9, 0, 1), 26) * 2.4 + blurred(ribbed, 60) * 1.4, 0, 1)
    rim = 1 - np.clip(blurred(body, 34) * 2 - 1, 0, 1)
    clouds, spots, dust = noise(rng, 4), noise(rng, 9, 5), rng.random((S, S)).astype(np.float32)
    k0 = np.clip(heat * 1.15 + (clouds - .5) * 1.1, 0, 1)[..., None]
    k2 = np.clip(rim * 1.25 + (spots - .5) * 1.7 + (clouds - .55) * .6 - .15 + dry * .12, 0, 1)[..., None]
    c = colour(tones[1]) * (1 - k0) + colour(tones[0]) * k0
    c = c * (1 - k2) + colour(tones[2]) * k2
    c *= (.90 + .22 * noise(rng, 40, 3))[..., None]
    c *= (1 - .10 * (1 - v3) * (1 - .4 * dry))[..., None]
    c = c + (colour(pale) - c) * (v3 * .20 + v2 * .34)[..., None]
    burnt = np.clip((rim - .55 + (noise(rng, 14, 4) - .5) * 1.5) * 3.2 * dry, 0, 1)[..., None]
    c = c * (1 - burnt) + np.array([.17, .085, .04]) * burnt
    # a fungus: dark, with a pale ring; and what something has eaten
    y, x = np.mgrid[0:S, 0:S]
    alpha, wound = body.copy(), np.zeros((S, S), np.float32)
    for n in range(int(3 + dry * 9)):
        p, r = np.array([rng.uniform(-.45, .45), rng.uniform(.1, .95)]), S * (.006 + .020 * rng.random() ** 2)
        if not inside(p):
            continue
        q = px(p)
        far = np.hypot(x - q[0], y - q[1]) / r + (spots - .5) * 1.6
        ring, core = np.exp(-(far - 1.45) ** 2 * 5)[..., None] * .55, np.clip(1.5 - far, 0, 1)[..., None]
        c = c + (colour(pale) - c) * ring * .7
        c = c * (1 - core * .9) + np.array([.14, .075, .04]) * core * .9
        if dry > .4 and n % 4 == 1:
            hole = np.clip((1.05 - far) * 4, 0, 1)
            alpha, wound = alpha * (1 - hole), np.maximum(wound, np.exp(-np.abs(far - 1.1) * 3))
    # ribs last: pale, with a dark side
    shadow = np.roll(np.clip(v0 + v1 * .8, 0, 1), (3, 3), (0, 1))
    c *= (1 - .42 * np.clip(shadow - ribbed, 0, 1))[..., None]
    c = c + (colour(pale) - c) * np.clip(v0 * .95 + v1 * .78, 0, 1)[..., None]
    edge = np.clip((1 - np.clip(blurred(body, 5) * 2 - 1, 0, 1)) * 1.2 - .1, 0, 1)
    c *= (1 - .45 * edge * (.4 + .6 * dry) - .5 * wound)[..., None]
    # how it rises and falls: it swells between the ribs, is crumpled where it is dry, and the ribs lie in it like gutters
    high = .55 + .34 * (1 - np.clip(blurred(ribbed, 16) * 3.0, 0, 1)) - .10 * v2 - .055 * v3 + (.22 + .38 * dry) * (noise(rng, 12, 4) - .5) + .10 * (noise(rng, 60, 2) - .5) - .34 * blurred(ribbed, 4) + .20 * v0
    small_ = lambda grid: np.asarray(Image.fromarray(grid.astype(np.float32)).resize((CELL, CELL), Image.LANCZOS))   # noqa: E731
    c = np.stack([small_(c[..., i]) for i in range(3)], -1)
    # beyond its outline the colour goes on, so that no other one shines in when it is drawn small
    a, h = np.clip(small_(alpha), 0, 1), small_(blurred(high, 2))
    solid = np.clip(small_(body), 0, 1)[..., None]
    c = c * solid + colour(tones[2]) * .8 * (1 - solid)
    gx, gy = np.gradient(h, axis=1) * 9, np.gradient(h, axis=0) * 9
    n = np.stack([-gx, gy, np.ones_like(h)], -1)           # green looks up in the picture
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.dstack([np.clip(c, 0, 1), a]), n * .5 + .5


def main() -> None:
    rows = math.ceil(len(LEAVES) / 4)
    look, nor = np.zeros((rows * CELL, 4 * CELL, 4), np.float32), np.zeros((rows * CELL, 4 * CELL, 3), np.float32)
    for n, leaf in enumerate(LEAVES):
        at = np.s_[n // 4 * CELL:(n // 4 + 1) * CELL, n % 4 * CELL:(n % 4 + 1) * CELL]
        look[at], nor[at] = grow(*leaf)
        print(leaf[0])
    os.makedirs(OUT, exist_ok=True)
    picture = Image.fromarray(np.uint8(look * 255 + .5), "RGBA")
    picture.save(os.path.join(OUT, "map.webp"), "WEBP", quality=86, alpha_quality=90, method=6, exact=True)
    Image.fromarray(np.uint8(nor * 255 + .5)).save(os.path.join(OUT, "nor.webp"), "WEBP", quality=84, method=6)
    print(sum(os.path.getsize(os.path.join(OUT, f)) for f in ("map.webp", "nor.webp")) / 1e6, "MB")
    if sys.argv[1:]:
        ground = Image.new("RGBA", picture.size, (70, 70, 66, 255))
        ground.alpha_composite(picture)
        ground.convert("RGB").save(sys.argv[1])


if __name__ == "__main__":
    main()
