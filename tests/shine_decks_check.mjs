/* Checks of Station Shine's decks (static/js/games/shine_decks.js and shine_decks_more.js), run by tests/test_play3d.py with Node. Every deck is put
   together in all three sizes, without a picture: the pod can drive all the way round along the rim, everything the start and
   the airlock need is free, nearly all of the floor can be reached, and nothing loose stands inside something else. Left alone, auto mode cleans every deck. Then the game's
   own physics: the row of dominoes falls to the last stone, wherever and however hard the pod runs into it. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import * as C from "cannon-es";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const window = {}, read = (file) => fs.readFileSync(path.join(root, file), "utf8");
new Function("window", read("static/js/play3d.js"))(window);
const P3 = window.P3, TAU = Math.PI * 2;
for (const file of ["shine_decks_more", "shine_decks"]) new Function("window", "P3", "SFX", read("static/js/games/" + file + ".js"))(window, P3, { sample() {} });
const game = read("static/js/games/shine.js"), SHAPE = new Function("return " + game.match(/const SHAPE = (\[.*?\]);/)[1])(), RADII = new Function("return " + game.match(/RADII = (\{.*?\})/)[1])();
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed += 1; if (!ok || process.argv.includes("-v")) console.log((ok ? "ok   " : "FAIL ") + name + (detail ? "  (" + detail + ")" : "")); };

for (const [size, R] of Object.entries(RADII)) {
  const world = { radius: R - 0.45, rounds: [], boxes: [], soft: [] }, firm = { radius: 1e9, rounds: world.rounds, boxes: world.boxes }, place = new THREE.Group(), loose = [], corners = [];
  const solid = (colour) => new THREE.MeshStandardMaterial({ color: colour });
  const look = { shell: solid(1), shellBoth: solid(1), metal: solid(2), dark: solid(3), accent: solid(4), second: solid(5), line: solid(6), warm: solid(7), colours: null };
  const dice = (seed) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const decks = window.SHINE_DECKS({ THREE, R, HEART: 2.45, look, place, solid, dice, planet: { x: 400, y: 70, z: -560 },
    put: (parent, geometry, material, x, y, z) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); parent.add(mesh); return mesh; },
    block: (w, h, d) => new THREE.BoxGeometry(w, h, d), turned: (points, sides) => new THREE.LatheGeometry(points.map((p) => new THREE.Vector2(p[0], p[1])), sides || 32),
    texture: () => null, paint: () => null, firmly: (x, z, r) => world.rounds.push({ x, z, r }), wall: (x, z, hx, hz, turn) => world.boxes.push(P3.box(x, z, hx, hz, turn)),
    corner: (x, z, colour) => corners.push([x, z, colour]), loose: (mesh, spec) => loose.push({ x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, spec }) });
  for (const key of decks.order) {
    place.clear(); world.rounds.length = world.boxes.length = loose.length = corners.length = 0;
    look.colours = decks.looks[key];
    world.boxes.push(P3.box(0, -(R - 0.5) - 0.15, 2.15, 0.45, 0));      // the airlock (static/js/games/shine.js)
    const deck = decks.build(key), name = key + ", " + size + ": ", START = { x: R * 0.15, z: R * 0.26, heading: Math.atan2(-0.15, -0.26) };
    for (let n = 0; n < 16; n++) { deck.slice(n, true); deck.slice(n, false); }
    deck.glad(100);
    const told = { rider: { x: START.x, z: START.z, vx: 1, vz: 1, jolt: 0 }, waves: [{ x: 0, z: 0, done: 3 }], wind: { x: 1, z: 0 }, loose: [], podOver: () => false, felt() {}, camera: { position: new THREE.Vector3(0, 5, 9) }, wild: 1, share: 0.5, beat: 0 };
    for (let n = 0; n < 5; n++) deck.step(1000 + n * 16, 0.016, 1 + n * 0.016, told);
    let bad = 0;
    place.traverse((part) => { if (![part.position.x, part.position.y, part.position.z, part.scale.x, part.quaternion.w].every(Number.isFinite)) bad += 1; });
    check(name + "everything on it is somewhere", bad === 0, bad + " are nowhere");
    let tight = 99, where = 0;                                    // the lane along the rim: the middle of the pod goes round 1.35 m from the rail
    for (let n = 0; n < 720; n++) { const turn = n / 720 * TAU, x = Math.cos(turn) * (world.radius - 1.35), z = Math.sin(turn) * (world.radius - 1.35); if (z < 0 && Math.abs(x) < 4) continue; const gap = P3.gap(firm, x, z); if (gap < tight) { tight = gap; where = turn; } }
    check(name + "the pod can drive all the way round along the rim", tight >= 1.3, "narrowest " + (tight + 1.35).toFixed(2) + " m at " + where.toFixed(2));
    check(name + "the start is free", P3.gap(world, START.x, START.z) > 2.1, P3.gap(world, START.x, START.z).toFixed(2) + " m");
    check(name + "it is free in front of the airlock", P3.gap(world, 0, -(R - 3)) > 1.7, P3.gap(world, 0, -(R - 3)).toFixed(2) + " m");
    const side = Math.ceil(R * 2), reach = P3.Reach(world, SHAPE, { z: 1.02, r: 1.22 }, side, side, START);
    let open = 0, out = 0;
    for (let x = -R; x < R; x += 0.25) for (let z = -R; z < R; z += 0.25) { if (P3.gap(world, x, z) <= 0.02) continue; open += 1; if (!reach(x, z)) out += 1; }
    check(name + "the brushes reach nearly all of the floor", reach.found && out / open < 0.04, (out / open * 100).toFixed(1) + " % is out of reach");
    const wide = (spec) => spec.ball || (spec.drum ? spec.drum[0] : spec.rod ? spec.rod[0] : Math.min(spec.box[0], spec.box[2])), high = (spec) => spec.ball || (spec.drum ? spec.drum[1] / 2 : spec.rod ? spec.rod[0] : spec.box[1]);
    const inside = loose.filter((item) => P3.gap(world, item.x, item.z) < wide(item.spec) - 0.02);
    check(name + "nothing loose stands inside something firm", inside.length === 0, inside.map((item) => Math.atan2(item.z, item.x).toFixed(2) + " at " + (Math.hypot(item.x, item.z) / R).toFixed(2) + " R").join("; "));
    let both = 0;
    loose.forEach((a, n) => loose.slice(n + 1).forEach((b) => { if (Math.hypot(a.x - b.x, a.z - b.z) < (wide(a.spec) + wide(b.spec)) * 0.92 && Math.abs(a.y - b.y) < (high(a.spec) + high(b.spec)) * 0.92) both += 1; }));
    check(name + "no two loose things stand inside each other", both === 0, both + " pairs");
    check(name + "nothing loose stands at the start", loose.every((item) => Math.hypot(item.x - START.x, item.z - START.z) > 2 + wide(item.spec)));
    if (process.argv.includes("-v")) console.log("     " + loose.length + " loose, " + world.rounds.length + " round and " + world.boxes.length + " square ones stand, " + corners.length + " corners");
  }
}

// ── Auto mode: left alone, the pod brings every deck down to the last crumbs, which the finale takes ─────────────────────────
const LAST = Number(game.match(/floor\.sum \+ grains\.load <= full \* ([\d.]+)/)[1]);      // how little has to be left for the finale
{
  const R = RADII.small, side = Math.ceil(R * 2), world = { radius: R - 0.45, rounds: [], boxes: [], soft: [] }, place = new THREE.Group();
  const paint = (colour) => new THREE.MeshStandardMaterial({ color: colour }), dice = (seed) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const look = { shell: paint(1), shellBoth: paint(1), metal: paint(2), dark: paint(3), accent: paint(4), second: paint(5), line: paint(6), warm: paint(7), colours: null };
  const decks = window.SHINE_DECKS({ THREE, R, HEART: 2.45, look, place, solid: paint, dice, planet: { x: 400, y: 70, z: -560 },
    put: (parent, geometry, material, x, y, z) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); parent.add(mesh); return mesh; },
    block: (w, h, d) => new THREE.BoxGeometry(w, h, d), turned: (points, sides) => new THREE.LatheGeometry(points.map((p) => new THREE.Vector2(p[0], p[1])), sides || 32),
    texture: () => null, paint: () => null, firmly: (x, z, r) => world.rounds.push({ x, z, r }), wall: (x, z, hx, hz, turn) => world.boxes.push(P3.box(x, z, hx, hz, turn)), corner() {}, loose() {} });
  for (const key of decks.order) {
    place.clear(); world.rounds.length = world.boxes.length = 0;
    look.colours = decks.looks[key];
    world.boxes.push(P3.box(0, -(R - 0.5) - 0.15, 2.15, 0.45, 0));
    decks.build(key);
    const BRUSH = { z: 1.02, r: 1.22 }, START = { x: R * 0.15, z: R * 0.26, heading: Math.atan2(-0.15, -0.26) };
    const floor = P3.Floor(THREE, { width: side, depth: side, cell: 0.25, most: 12, relief: [0.012, 0.09], bump: 1.8, thick: 6, sticky: 2.5, looks: [{}, {}] });
    const nav = P3.Nav(floor, world, 1.3, side, side), reach = P3.Reach(world, SHAPE, BRUSH, side, side, START);
    floor.shape((x, z) => { const gap = P3.gap(world, x, z); return gap > 0.02 && reach(x, z) ? Math.min(1, 0.55 + gap / 0.3) : 0; });
    floor.fill(() => 0.9);
    const full = floor.sum, rider = Object.assign(P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE }), START), auto = P3.Auto(floor, world, nav, { shape: SHAPE, width: side, depth: side, speed: 5.4, turn: 2.5, brush: BRUSH, random: dice(7) });
    let t = 0;
    for (; t < 600 && floor.sum > full * LAST; t += 1 / 30) {
      const way = auto.step(t * 1000, 1 / 30, rider);
      for (let half = 0; half < 2; half++) rider.step(1 / 60, way.throttle, way.steer, world);
      floor.clean(rider.x + Math.sin(rider.heading) * BRUSH.z, rider.z + Math.cos(rider.heading) * BRUSH.z, BRUSH.r, 7 / 30 / (floor.cell * floor.cell));
    }
    check(key + ", small: auto mode cleans it to the last crumbs", floor.sum <= full * LAST, (floor.sum / full * 100).toFixed(1) + " % left after " + Math.round(t) + " s");
  }
}

// ── The dominoes of the game deck, in the physics the game runs (its own lines, cut out of static/js/games/shine.js) ──────────
let clock = 1000;
performance.now = () => clock;                                    // the physics goes by the clock: here it runs as fast as it can be counted
const cut = (from, to) => { const start = game.indexOf(from), end = game.indexOf(to, start); if (start < 0 || end < 0) throw new Error("shine.js was rebuilt, find this again: " + (start < 0 ? from : to)); return game.slice(start, end); };
const physics = "const TAU = Math.PI * 2, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), walls = [], stirred = [], loose = []; let space = null, hull3 = null, knocked = 0, headed = 0, waiting = false, lifted = false; const SFX = { sample() {} }, puff = () => {};"
  + cut("    if (C) {\n      space = new C.World", "    // ── The deck of this shift") + cut("    const AHEAD = C ?", "    // Glints:") + "return { loosen, tumble, settle, harden, loose };";
const solid = (colour) => new THREE.MeshStandardMaterial({ color: colour });
const row = function (R) {
  const world = { radius: R - 0.45, rounds: [], boxes: [], soft: [] }, side = Math.ceil(R * 2), floor = P3.Floor(THREE, { width: side, depth: side, cell: 0.25, most: 12, relief: [0.012, 0.09], bump: 1.8, thick: 6, sticky: 2.5, looks: [{}, {}] });
  const rider = P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE }), place = new THREE.Group();
  Object.assign(rider, { x: R * 0.15, z: R * 0.26, heading: 0 });
  const kit = new Function("C", "R", "SHAPE", "rider", "world", "floor", "feel", physics)(C, R, SHAPE, rider, world, floor, { clink() {} }), stones = [];
  const look = { shell: solid(1), shellBoth: solid(1), metal: solid(2), dark: solid(3), accent: solid(4), second: solid(5), line: solid(6), warm: solid(7), colours: null };
  const decks = window.SHINE_DECKS({ THREE, R, HEART: 2.45, look, place, solid, dice: () => () => 0.5, planet: { x: 400, y: 70, z: -560 },
    put: (parent, geometry, material, x, y, z) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); parent.add(mesh); return mesh; },
    block: (w, h, d) => new THREE.BoxGeometry(w, h, d), turned: (points, sides) => new THREE.LatheGeometry(points.map((p) => new THREE.Vector2(p[0], p[1])), sides || 32),
    texture: () => null, paint: () => null, firmly: (x, z, r) => world.rounds.push({ x, z, r }), wall: (x, z, hx, hz, turn) => world.boxes.push(P3.box(x, z, hx, hz, turn)), corner() {},
    loose: (mesh, spec) => { const item = kit.loosen(mesh, spec); if (spec.stone) stones.push(item); return item; } });
  look.colours = decks.looks.arcade;
  const deck = decks.build("arcade");
  kit.harden(); kit.settle();
  return { deck, rider, world, kit, stones };
};
for (const [size, R] of Object.entries(RADII)) for (const [what, from, along, speed] of [["a gentle nudge at its end", 0, true, 1], ["a hard one at its end", 0, true, 5.4], ["a nudge at its other end", -1, true, 1.5], ["the pod driving through its middle", 0.5, false, 5.4]]) {
  const { deck, rider, world, kit, stones } = row(R), at = (n) => stones[n].body.position, n = from < 0 ? stones.length - 1 : Math.floor(from * stones.length), next = at(from < 0 ? n - 1 : n + 1);
  const heading = along ? Math.atan2(next.x - at(n).x, next.z - at(n).z) : Math.atan2(at(n).x, at(n).z);
  Object.assign(rider, { x: at(n).x - Math.sin(heading) * 3.4, z: at(n).z - Math.cos(heading) * 3.4, heading, boost: speed / 5.4 });
  const told = { rider, waves: [], wind: { x: 0, z: 0 }, loose: kit.loose, podOver: () => false, felt() {}, camera: { position: new THREE.Vector3(0, 5, 9) }, wild: 0, share: 0.5, beat: 0, floating: false };
  let touched = false;
  for (let t = 0; t < 20; t += 1 / 60) { clock += 1000 / 60; touched = touched || rider.touching > 0; rider.step(1 / 60, along ? (touched ? 0 : 1) : t < 1 ? 1 : t < 2.2 ? -1 : 0, 0, world); deck.step(clock, 1 / 60, clock / 1000, told); kit.tumble(1 / 60); }
  const down = stones.filter((item) => item.body.quaternion.vmult(new C.Vec3(0, 1, 0)).y < 0.8).length;
  check("arcade, " + size + ": all dominoes fall after " + what, stones.length > 20 && down === stones.length, down + " of " + stones.length);
}
console.log(failed ? failed + " checks failed" : "all checks passed");
process.exit(failed ? 1 : 0);
