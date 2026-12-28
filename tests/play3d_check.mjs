/* Checks of the 3D tool box (static/js/play3d.js), run by tests/test_play3d.py with Node: nothing that stands can be
   driven through, the brushes reach every place where dust lies, and dust that is thrown is not lost. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const window = {};
new Function("window", fs.readFileSync(path.join(root, "static/js/play3d.js"), "utf8"))(window);      // the script as the page runs it, with a window of its own
const P3 = window.P3, TAU = Math.PI * 2;
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed += 1; console.log((ok ? "ok   " : "FAIL ") + name + (detail ? "  (" + detail + ")" : "")); };

// A deck like Station Shine's: a globe in the middle, six planters, seats, desks that stand at an angle.
const R = 19, SHAPE = [{ x: 0, z: -0.42, r: 0.74 }, { x: 0, z: 0.34, r: 0.78 }, { x: -0.62, z: 1.02, r: 0.58 }, { x: 0.62, z: 1.02, r: 0.58 }, { x: 0, z: 1.08, r: 0.5 }];
const world = { radius: R - 0.9, rounds: [{ x: 0, z: 0, r: 2.05 }], boxes: [], soft: [] };
for (let n = 0; n < 6; n++) { const turn = n / 6 * TAU + 0.52; world.rounds.push({ x: Math.cos(turn) * R * 0.52, z: Math.sin(turn) * R * 0.52, r: 1 }); }
[[0.76, 0], [-0.76, 0], [0, 0.76], [0, -0.76]].forEach((place) => [-0.9, 0, 0.9].forEach((off) => world.boxes.push(P3.box(place[0] * R + (place[0] ? 0 : off), place[1] * R + (place[0] ? off : 0), 0.32, 0.37, Math.atan2(-place[0], -place[1])))));
[0.9, 2.4, 3.95].forEach((turn) => { const x = Math.cos(turn) * R * 0.86, z = Math.sin(turn) * R * 0.86, facing = Math.atan2(-Math.cos(turn), -Math.sin(turn)); world.boxes.push(P3.box(x, z, 0.8, 0.53, facing), P3.box(x + Math.cos(facing) * 1.4, z - Math.sin(facing) * 1.4, 0.4, 0.44, facing - 0.45)); });
[2.09, 5.24].forEach((turn) => world.boxes.push(P3.box(Math.cos(turn) * R * 0.33, Math.sin(turn) * R * 0.33, 0.99, 0.66, -turn)));

// 1. P3.gap: inside, on the edge and outside of a turned box.
{
  const lone = { radius: 100, rounds: [], boxes: [P3.box(3, 4, 2, 1, 0.6)] }, cos = Math.cos(0.6), sin = Math.sin(0.6);
  const at = (lx, lz) => P3.gap(lone, 3 + lx * cos + lz * sin, 4 + lz * cos - lx * sin);
  check("a turned box: its middle is inside, a point beside it is as far as it should be", Math.abs(at(0, 0) + 1) < 1e-9 && Math.abs(at(3, 0) - 1) < 1e-9 && Math.abs(at(0, -2.5) - 1.5) < 1e-9 && Math.abs(at(3, 2) - Math.SQRT2) < 1e-9);
}

// 2. The rider is never inside anything that stands, however it drives into it.
{
  let seed = 7;
  const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };      // the same drives every time
  let worst = -Infinity, runs = 0, stalled = 0;
  const deepest = (rider) => { let deep = -Infinity; const sin = Math.sin(rider.heading), cos = Math.cos(rider.heading); for (const part of SHAPE) deep = Math.max(deep, part.r - P3.gap(world, rider.x + part.x * cos + part.z * sin, rider.z + part.z * cos - part.x * sin)); return deep; };
  while (runs < 400) {
    const rider = P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE }), turn = random() * TAU, far = Math.sqrt(random()) * (R - 3);
    Object.assign(rider, { x: Math.cos(turn) * far, z: Math.sin(turn) * far, heading: random() * TAU });
    if (deepest(rider) > -0.05) continue;                         // it has to start free
    runs += 1;
    rider.boost = runs % 5 ? 1 : 1.3;                             // every fifth with power brushes: faster
    const steer = runs % 3 === 0 ? (random() - 0.5) * 2 : 0;
    let last = 0;
    for (let step = 0; step < 60 * 9; step++) {
      rider.step(1 / 60, step % 240 < 200 ? 1 : -1, step % 90 < 30 ? steer : 0, world);
      worst = Math.max(worst, deepest(rider));
      if (step === 60 * 9 - 30) last = Math.hypot(rider.x, rider.z);
    }
    if (!Number.isFinite(rider.x + rider.z + rider.heading)) { stalled = -1; break; }
  }
  check("400 drives into the furniture and the rails: no part of the pod is ever inside anything", worst < 0.06 && stalled === 0, "deepest " + worst.toFixed(3) + " m");
}

// 3. Head-on into a box: the brushes stop at it (the old pod, one circle at its middle, sank 0.6 m into it).
{
  const wall = { radius: 100, rounds: [], boxes: [P3.box(0, 10, 40, 0.5, 0)], soft: [] }, rider = P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE });
  for (let step = 0; step < 60 * 5; step++) rider.step(1 / 60, 1, 0, wall);
  check("head-on into a wall: the brushes' front stops at it and the pod stands still", Math.abs(rider.z + 1.6 - 9.5) < 0.05 && Math.abs(rider.vz) < 0.6, "front at " + (rider.z + 1.6).toFixed(3) + " of 9.5");
  const glance = P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE });
  Object.assign(glance, { x: -8, z: 7.4, heading: 1.25 });       // along the wall, a little towards it
  for (let step = 0; step < 60 * 3; step++) glance.step(1 / 60, 1, 0, wall);
  check("at a flat angle it slides along the wall and is turned to run beside it", glance.x > 0 && Math.abs(wrapped(glance.heading - Math.PI / 2)) < 0.25, "x " + glance.x.toFixed(1) + ", heading " + glance.heading.toFixed(2));
}
function wrapped(angle) { return Math.atan2(Math.sin(angle), Math.cos(angle)); }

// 4. Loose things: a light one hardly slows the pod, one that cannot get away stops it.
{
  const pin = { x: 0.2, z: 6, r: 0.17, share: 1.1 / 8.1, vx: 0, vz: 0 }, open = { radius: 100, rounds: [], boxes: [], soft: [pin] }, light = P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE });
  let slowest = 9;
  for (let step = 0; step < 60 * 3; step++) {
    light.step(1 / 60, 1, 0, open);
    if (step > 60) slowest = Math.min(slowest, light.speed);
    if (pin.z - light.z < 1.6 + pin.r) { pin.z = light.z + 1.6 + pin.r + 0.02; pin.vz = light.vz * 1.1; }      // the pin gives way, as the physics make it: it is knocked on ahead
  }
  const pinned = { radius: 100, rounds: [], boxes: [], soft: [{ x: 0, z: 6, r: 0.6, share: 14 / 21 }] }, heavy = P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE });
  let deep = 0;
  for (let step = 0; step < 60 * 3; step++) { heavy.step(1 / 60, 1, 0, pinned); for (const part of SHAPE) deep = Math.max(deep, 0.6 + part.r - Math.hypot(heavy.x + part.x, heavy.z + part.z - 6)); }
  check("a pin that gives way hardly slows the pod, a heavy thing that cannot move stops it", slowest > 4 && light.z > 9 && heavy.z < 5 && Math.abs(heavy.speed) < 2 && deep < 0.25, "slowest at the pin " + slowest.toFixed(1) + " m/s, into the heavy thing " + deep.toFixed(2) + " m");
}

// 5. The brushes can get to every place where dust lies, and a closed yard gets none.
{
  const yard = { radius: world.radius, rounds: world.rounds, boxes: world.boxes.concat([P3.box(-9, -9, 2.2, 0.2, 0), P3.box(-9, -5, 2.2, 0.2, 0), P3.box(-11, -7, 0.2, 2.2, 0), P3.box(-7, -7, 0.2, 2.2, 0)]) };
  const side = R * 2, start = { x: R * 0.15, z: R * 0.26, heading: Math.atan2(-0.15, -0.26) }, reach = P3.Reach(yard, SHAPE, { z: 1.02, r: 1.22 }, side, side, start);
  let free = 0, dusty = 0;
  for (let x = -R; x < R; x += 0.125) for (let z = -R; z < R; z += 0.125) if (P3.gap(yard, x, z) > 0.02) { free += 1; if (reach(x, z)) dusty += 1; }
  check("the brushes reach nearly all of the free deck", reach.found && dusty / free > 0.9, (dusty / free * 100).toFixed(1) + " % of it");
  check("no dust in a yard that is walled in", !reach(-9, -7) && !reach(-8.5, -6.5) && reach(-9, -11.5));
  // every dusty place is really within the brushes' reach of a place where the pod fits
  const fits = (x, z, heading) => SHAPE.every((part) => P3.gap(yard, x + part.x * Math.cos(heading) + part.z * Math.sin(heading), z + part.z * Math.cos(heading) - part.x * Math.sin(heading)) >= part.r);
  let lost = 0, tried = 0;
  for (let x = -R; x < R; x += 0.5) for (let z = -R; z < R; z += 0.5) {
    if (P3.gap(yard, x, z) <= 0.02 || !reach(x, z)) continue;
    tried += 1;
    let found = false;
    for (let turn = 0; turn < 32 && !found; turn++) for (let back = 0; back <= 1.2 && !found; back += 0.2) for (let off = -0.6; off <= 0.6 && !found; off += 0.3) {
      const heading = turn / 32 * TAU, bx = x - Math.sin(heading) * back - Math.cos(heading) * off, bz = z - Math.cos(heading) * back + Math.sin(heading) * off;      // where the brushes' middle would be
      found = Math.hypot(bx - x, bz - z) <= 1.22 && fits(bx - Math.sin(heading) * 1.02, bz - Math.cos(heading) * 1.02, heading);
    }
    if (!found) lost += 1;
  }
  check("every dusty place can be brushed from somewhere the pod fits", lost === 0, lost + " of " + tried + " places not");
}

// 5b. On which side there is more to clean, whichever way it looks: a controller is felt in that hand.
{
  const floor = P3.Floor(THREE, { width: 12, depth: 12, cell: 0.125, looks: [{}, {}] }), looks = [0, 0.7, Math.PI / 2, 2.5, Math.PI, -1.9], wrong = [];
  floor.shape((x, z) => Math.hypot(x, z) < 5.5); const right = (heading) => (x, z) => (-(x * Math.cos(heading) - z * Math.sin(heading)) > 0 ? 0.9 : 0);      // the same right hand as PAD.side
  for (const heading of looks) { floor.fill(right(heading)); const one = floor.uneven(0, 0, heading, 1); floor.fill(right(heading + Math.PI)); const two = floor.uneven(0, 0, heading, 1); if (one < 0.95 || two > -0.95) wrong.push([heading, one, two]); }
  floor.fill(() => 0.9); const all = looks.map((heading) => floor.uneven(0, 0, heading, 1)); floor.fill(() => 0); const none = floor.uneven(0, 0, 0.4, 1);
  check("the floor says on which side there is more to clean, and nothing where it is the same", !wrong.length && all.every((one) => Math.abs(one) < 0.01) && none === 0, JSON.stringify([wrong, all, none]));
}

// 6. The floor: what is taken and thrown lies somewhere else afterwards; nothing is lost and nothing appears.
{
  const floor = P3.Floor(THREE, { width: 12, depth: 12, cell: 0.125, most: 1.6, bump: 2, looks: [{}, {}] });
  floor.shape((x, z) => Math.hypot(x, z) < 5.5 && !(Math.abs(x - 2) < 0.5 && Math.abs(z) < 0.5));
  floor.fill(() => 0.9);
  const before = floor.sum;
  const removed = floor.clean(0, 0, 1.2, 40);
  check("brushes take what they are given, and say what of it was dust", Math.abs(removed - 40) < 1e-6 && Math.abs(floor.took[0] - 40) < 1e-6 && Math.abs(before - floor.sum - 40) < 1e-3);
  const laid = floor.drop(0.3, 0.2, 25, 0) + floor.drop(3, 3, 15, 0);
  check("what is thrown lies on the floor again, on a heap if need be", Math.abs(laid - 40) < 1e-6 && Math.abs(floor.sum - before) < 1e-3 && floor.at(3, 3) > 1 && floor.at(3, 3) <= 1.6 + 1e-6, "heap " + floor.at(3, 3).toFixed(2));
  const sum = floor.sum, here = floor.at(-2, -2), moved = floor.plough(-2, -2, 0.5, 1, 0, 0.5);
  check("a ball that rolls through the dust leaves a track and loses none", moved > 0.5 && floor.at(-2, -2) < here * 0.8 && Math.abs(floor.sum - sum) < 1e-3, "moved " + moved.toFixed(1));
  floor.clean(1.3, 0, 0.4, 30);
  check("no dust under what stands", floor.at(2, 0) === 0 && floor.drop(2, 0, 3, 0, 0.3) > 2.99 && floor.at(2, 0) === 0);
  let exact = 0;
  for (let index = 0; index < floor.dust.length; index++) exact += floor.dust[index] + floor.slime[index];
  check("the count is what lies on the floor", Math.abs(exact - floor.sum) < 0.05, exact.toFixed(2) + " and " + floor.sum.toFixed(2));
  floor.fill(() => 0);
  const added = floor.flood(0, -5.5, 0, 3, 0.93) + floor.flood(0, -5.5, 3, 20, 0.93);
  check("a gale of dust covers the whole floor, band by band", Math.abs(added - floor.squares * 0.93) < 0.5 && Math.abs(floor.sum - added) < 0.5);
  floor.add(1, 1, 1, 1, 1);
  const text = floor.pack(), kept = floor.sum;
  floor.fill(() => 0);
  check("the floor comes back from what the server keeps", floor.unpack(text) && Math.abs(floor.sum - kept) / kept < 0.06);
}

// 6b. Heaps: gift after gift the dust lies higher, a heap slides until it is no steeper than dust can lie, and loses nothing.
{
  const floor = P3.Floor(THREE, { width: 12, depth: 12, cell: 0.125, most: 12, looks: [{}, {}] });
  floor.shape((x, z) => Math.hypot(x, z) < 5.5 && x < 3);      // a wall at x = 3
  floor.fill(() => 0.9);
  const plain = floor.sum, capped = floor.add(0, 0, 1.3, 3.2, 0);
  check("dust that only falls fills a plain layer and no more", capped > 0 && floor.at(0, 0) <= 1 + 1e-6);
  for (let n = 0; n < 4; n++) floor.add(0, 0, 1.3, 3.2, 0, true);
  const peak = floor.at(0, 0), heaped = floor.sum;
  check("four meteors on one spot: the heap is higher with each", peak > 9 && peak <= 12 + 1e-6 && heaped > plain + 2000, "peak " + peak.toFixed(1) + " layers");
  let slid = 0, passes = 0;
  for (; passes < 600; passes++) { const now = floor.settle(0.9, 0.22); slid += now; if (now < 0.01) break; }
  let steepest = 0;
  for (let index = 0; index < floor.dust.length; index++) if (floor.open[index] && index % floor.cols < floor.cols - 1 && floor.open[index + 1] && Math.max(floor.dust[index], floor.dust[index + 1]) > 1.05) steepest = Math.max(steepest, Math.abs(floor.dust[index] - floor.dust[index + 1]));
  check("the heap slides into a cone and loses nothing", slid > 50 && passes < 600 && Math.abs(floor.sum - heaped) < 0.5 && steepest < 1.0, "peak now " + floor.at(0, 0).toFixed(1) + ", steepest step " + steepest.toFixed(2) + ", after " + passes + " passes");
  floor.clean(-3.5, 0, 1, 1e6);
  const lane = floor.at(-3.5, 0), beside = floor.at(-3.5, 1.4);
  for (let n = 0; n < 200; n++) floor.settle(0.9, 0.22);
  check("a plain layer beside a cleaned lane stays where it lies", lane === 0 && floor.at(-3.5, 0) === 0 && Math.abs(floor.at(-3.5, 1.4) - beside) < 1e-6);
  floor.add(2.6, 0, 0.8, 6, 0, true);
  for (let n = 0; n < 300; n++) floor.settle(0.9, 0.22);
  check("a heap leans against a wall and none of it goes through", floor.at(3.2, 0) === 0 && floor.at(2.9, 0) > 1.5, "at the wall " + floor.at(2.9, 0).toFixed(1));
  const top = floor.at(0, 0), taken = floor.wipe(0, 0, 2, 2.5), ring = floor.wipe(0, 0, 3, 0, 2);
  check("a pulse takes the top off a heap, and a ring wipes only its ring", Math.abs(top - floor.at(0, 0) - 2.5) < 1e-6 && taken > 0 && ring > 0 && floor.at(0, 0) > 0 && floor.at(2.5, 0) === 0);
  const text = floor.pack(), kept = floor.sum, high = floor.at(0, 0);
  floor.fill(() => 0);
  check("a floor with heaps comes back from what the server keeps", floor.unpack(text) && Math.abs(floor.sum - kept) / kept < 0.02 && Math.abs(floor.at(0, 0) - high) < 0.08);
}

// 6c. Slime gathers into puddles that creep outwards, costs the brushes more than dust does, and is never lost by itself.
{
  const floor = P3.Floor(THREE, { width: 12, depth: 12, cell: 0.125, most: 12, thick: 6, sticky: 2.5, looks: [{}, {}] });
  floor.shape((x, z) => Math.hypot(x, z) < 5.5);
  floor.fill(() => 0);
  floor.add(0, 0, 0.7, 0.9, 1);
  const thin = floor.at(0, 0);
  for (let n = 0; n < 5; n++) floor.add(0, 0, 0.7, 0.9, 1, true);
  const puddle = floor.at(0, 0), lies = floor.sum;
  check("trail on trail: the slime gets thick, up to six layers and no more", thin <= 1 + 1e-6 && puddle > 5 && puddle <= 6 + 1e-6 && floor.add(0, 0, 0.3, 5, 1, true) < 20, "thin " + thin.toFixed(1) + ", puddle " + puddle.toFixed(1));
  const full = floor.sum;
  let crept = 0;
  for (let n = 0; n < 900; n++) crept += floor.ooze(0.3, 0.05);
  check("a puddle creeps outwards, gets flatter and loses nothing", crept > 20 && floor.at(0, 0) < puddle && floor.at(0.85, 0) > 0.3 && floor.at(0.6, 0.6) > 0.3 && Math.abs(floor.at(0.85, 0) - floor.at(0, 0.85)) < 0.2 && Math.abs(floor.sum - full) < 0.5, "middle now " + floor.at(0, 0).toFixed(1) + ", beyond its first rim " + floor.at(0.85, 0).toFixed(1) + ", across the corner " + floor.at(0.6, 0.6).toFixed(1));
  floor.fill(() => 0);
  floor.add(-2, 0, 0.8, 1, 1); floor.add(2, 0, 0.8, 1, 0);
  const gooTaken = floor.clean(-2, 0, 1, 30), dustTaken = floor.clean(2, 0, 1, 30);
  check("slime is sticky: the same brushing takes two and a half times as much dust", Math.abs(dustTaken - 30) < 1e-6 && Math.abs(gooTaken - 12) < 1e-6 && Math.abs(floor.work(-2, 0) / floor.at(-2, 0) - 2.5) < 1e-6, "slime " + gooTaken.toFixed(1) + ", dust " + dustTaken.toFixed(1));
  for (let n = 0; n < 4; n++) floor.add(3, 3, 1, 3, 0, true);
  check("slime does not climb a heap of dust", floor.add(3, 3, 0.4, 2, 1, true) === 0 && floor.drop(3, 3, 2, 1, 0.2) < 2);
  floor.fill(() => 0);
  for (let n = 0; n < 4; n++) floor.add(0, 0, 0.9, 1, 1, true);
  const text = floor.pack(), kept = floor.sum, deep = floor.at(0, 0);
  floor.fill(() => 0);
  check("a floor with puddles comes back from what the server keeps", floor.unpack(text) && Math.abs(floor.sum - kept) / kept < 0.02 && Math.abs(floor.at(0, 0) - deep) < 0.05);
}

// 7. Grains: every one that is thrown lands, with all it carried, where it really falls.
{
  let landed = 0, carried = 0, farthest = 0;
  const grains = P3.Grains(THREE, null, 300, (grain) => { landed += 1; carried += grain.load; farthest = Math.max(farthest, grain.x); });
  for (let n = 0; n < 200; n++) grains.one({ x: 0, y: 0.1, z: 0, vx: 2 + n / 100, vy: 2, vz: 0, colour: [1, 1, 1], load: 0.5, drag: 1.1 });
  check("two hundred grains are in the air with what they carry", grains.count === 200 && Math.abs(grains.load - 100) < 1e-6);
  for (let step = 0; step < 60 * 6; step++) grains.step(1 / 60);
  check("all of them land, with all they carried, about a metre and a half on", landed === 200 && Math.abs(carried - 100) < 1e-6 && grains.count === 0 && grains.load === 0 && farthest > 0.8 && farthest < 3, "farthest " + farthest.toFixed(2) + " m");
  for (let n = 0; n < 300; n++) grains.one({ x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, colour: [1, 1, 1] });
  check("when the air is full, one more is refused, not lost without a word", grains.one({ x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, colour: [1, 1, 1] }) === false);
  grains.clear();
  const pull = { x: 3, y: 0.3, z: 0 };
  grains.one({ x: 0, y: 0.05, z: 0, vx: 0, vy: 1, vz: 2, colour: [1, 1, 1], life: 0.6, pull });
  for (let step = 0; step < 60; step++) grains.step(1 / 60);
  check("a grain that is sucked in is gone when it arrives, and does not land", grains.count === 0 && landed === 200);
  grains.wind.x = 5;
  let blown = 0;
  const windy = P3.Grains(THREE, null, 10, (grain) => { blown = grain.x; });
  windy.wind.x = 5;
  windy.one({ x: 0, y: 6, z: 0, vx: 0, vy: 0, vz: 0, colour: [1, 1, 1], fall: 0.6, drag: 1.4, bounces: 0, life: 9 });
  for (let step = 0; step < 60 * 9; step++) windy.step(1 / 60);
  check("wind carries a falling grain along", blown > 4, blown.toFixed(1) + " m");
}

// 8. Lanes: a robot that turns on the spot cleans a room in straight lanes, around what stands in it, until nothing is left.
{
  const W = 24, D = 16, SHAPE = [{ x: 0, z: 0, r: 0.98 }], BRUSH = { z: 0.12, r: 1.02 };
  const world = { radius: 200, rounds: [{ x: -4, z: 1, r: 1.3 }], boxes: [P3.box(0, -9, 13, 1), P3.box(0, 9, 13, 1), P3.box(-13, 0, 1, 10), P3.box(13, 0, 1, 10), P3.box(5, -3, 2.4, 1.1, 0.4)], soft: [] };
  const floor = P3.Floor(THREE, { width: W, depth: D, cell: 0.125, looks: [{}, {}] }), start = { x: 10, z: 6, heading: Math.PI };
  const reach = P3.Reach(world, SHAPE, BRUSH, W, D, start), nav = P3.Nav(floor, world, 1.15, W, D);
  floor.shape((x, z) => (P3.gap(world, x, z) > 0.02 && reach(x, z) ? 1 : 0)); floor.fill(() => 1);
  const full = floor.sum, rider = Object.assign(P3.Rider({ radius: 0.98, speed: 4.4, turn: 2.6, grip: 9, pivot: true, shape: SHAPE }), start), lanes = P3.Lanes(floor, world, nav, { shape: SHAPE, width: W, depth: D, speed: 4.4, turn: 2.6, brush: BRUSH });
  let seconds = 0, straight = 0, laned = 0, through = 0, most = 0;
  for (; seconds < 400 && floor.sum / full > 0.001; seconds += 1 / 60) {
    const way = lanes.step(seconds * 1000, 1 / 60, rider);
    rider.step(1 / 60, way.throttle, way.steer, world);
    floor.clean(rider.x + Math.sin(rider.heading) * BRUSH.z, rider.z + Math.cos(rider.heading) * BRUSH.z, BRUSH.r, 1e9);
    if (lanes.what === "lane" && rider.speed > 4.1) { laned += 1; if (Math.min(Math.abs(Math.cos(rider.heading)), Math.abs(Math.sin(rider.heading))) < 0.12) straight += 1; }      // along the room, or across it at both ends; while it turns at an end it is slower
    most = Math.max(most, Math.abs(way.steer)); if (P3.gap(world, rider.x, rider.z) < 0.9) through += 1;
  }
  check("a room is cleaned in lanes until a thousandth is left", floor.sum / full <= 0.001 && seconds < 200, seconds.toFixed(0) + " s, " + (floor.sum / full * 100).toFixed(2) + " % left");
  check("its lanes are straight, and it drives through nothing", laned > 1200 && straight / laned > 0.95 && through === 0 && most <= 1, "straight " + (straight / laned * 100).toFixed(0) + " %, " + (laned / 60).toFixed(0) + " s in lanes");
  floor.fill(() => 0);
  const idle = lanes.step(seconds * 1000, 1 / 60, rider);
  check("on a clean floor it rests", idle.steer === 0 && idle.throttle === 0);
}

// 8b. Two jars stand jammed, and the plan knows nothing of them (the user, 28 Dec 2026: in two films the robot did nothing but push against one).
{
  const W = 24, D = 16, SHAPE = [{ x: 0, z: 0, r: 0.98 }], BRUSH = { z: 0.12, r: 1.02 }, walls = [P3.box(0, -9, 13, 1), P3.box(0, 9, 13, 1), P3.box(-13, 0, 1, 10), P3.box(13, 0, 1, 10)];
  const plan = { radius: 200, rounds: [], boxes: walls, soft: [] }, world = { radius: 200, rounds: [{ x: 3, z: 3.2, r: 0.9 }, { x: -6, z: -2, r: 0.7 }], boxes: walls, soft: [] };
  const floor = P3.Floor(THREE, { width: W, depth: D, cell: 0.125, looks: [{}, {}] }), start = { x: 10, z: 6, heading: Math.PI }, reach = P3.Reach(world, SHAPE, BRUSH, W, D, start), nav = P3.Nav(floor, plan, 1.15, W, D);
  floor.shape((x, z) => (P3.gap(world, x, z) > 0.02 && reach(x, z) ? 1 : 0)); floor.fill(() => 1);
  const full = floor.sum, rider = Object.assign(P3.Rider({ radius: 0.98, speed: 4.4, turn: 2.6, grip: 9, pivot: true, shape: SHAPE }), start), lanes = P3.Lanes(floor, plan, nav, { shape: SHAPE, width: W, depth: D, speed: 4.4, turn: 2.6, brush: BRUSH, round: true });
  let seconds = 0, at = { x: start.x, z: start.z, t: 0 }, longest = 0, pushed = 0;
  for (; seconds < 400 && floor.sum / full > 0.01; seconds += 1 / 60) {
    const way = lanes.step(seconds * 1000, 1 / 60, rider); rider.step(1 / 60, way.throttle, way.steer, world);
    floor.clean(rider.x + Math.sin(rider.heading) * BRUSH.z, rider.z + Math.cos(rider.heading) * BRUSH.z, BRUSH.r, 1e9);
    if (Math.hypot(rider.x - at.x, rider.z - at.z) > 0.5) at = { x: rider.x, z: rider.z, t: seconds }; else { longest = Math.max(longest, seconds - at.t); if (seconds - at.t > 1.2) pushed += 1 / 60; }
  }
  check("a jar that does not give way holds it up for a moment only", longest < 4.5 && pushed < 5, "longest " + longest.toFixed(1) + " s, " + pushed.toFixed(1) + " s in all");
  check("… and the room gets clean all the same", floor.sum / full <= 0.01 && seconds < 240, seconds.toFixed(0) + " s, " + (floor.sum / full * 100).toFixed(1) + " % left");
}

// 8c. What came of remembering such places (found before 2.5.2 went out): new dirt beside a jar at a wall, a jar in a doorway, a place that has the robot for a moment.
{
  const SHAPE = [{ x: 0, z: 0, r: 0.98 }], BRUSH = { z: 0.12, r: 1.02 };
  const hall = (W, D, inside, jars, from, change = (nav) => nav) => {
    const walls = [P3.box(0, -D / 2 - 1, W / 2 + 1, 1), P3.box(0, D / 2 + 1, W / 2 + 1, 1), P3.box(-W / 2 - 1, 0, 1, D / 2 + 2), P3.box(W / 2 + 1, 0, 1, D / 2 + 2), ...inside], plan = { radius: 200, rounds: [], boxes: walls, soft: [] }, world = { radius: 200, rounds: jars, boxes: walls, soft: [] };
    const floor = P3.Floor(THREE, { width: W, depth: D, cell: 0.125, looks: [{}, {}] }), nav = P3.Nav(floor, plan, 1.15, W, D), reach = P3.Reach(world, SHAPE, BRUSH, W, D, from);
    floor.shape((x, z) => (P3.gap(world, x, z) > 0.02 && reach(x, z) ? 1 : 0)); floor.fill(() => 1);
    const rider = Object.assign(P3.Rider({ radius: 0.98, speed: 4.4, turn: 2.6, grip: 9, pivot: true, shape: SHAPE }), from), lanes = P3.Lanes(floor, plan, change(nav), { shape: SHAPE, width: W, depth: D, speed: 4.4, turn: 2.6, brush: BRUSH, round: true });
    return { floor, nav, rider, lanes, world, full: floor.sum, drive: (seconds, dt = 1 / 60) => { const way = lanes.step(seconds * 1000, dt, rider); for (let k = 0; k < dt * 59; k++) rider.step(1 / 60, way.throttle, way.steer, world); floor.clean(rider.x + Math.sin(rider.heading) * BRUSH.z, rider.z + Math.cos(rider.heading) * BRUSH.z, BRUSH.r, 1e9); return way; } };
  };
  let longest = 0, worst = "";
  for (const [x, z, dx] of [[-4, 4.2, 0], [0, 4.2, -2], [3, 3.6, 2], [-4, -4.2, 2]]) {
    const one = hall(16, 10, [], [{ x, z, r: 0.7 }], { x: 6, z: 3, heading: Math.PI }); let since = 0;
    for (let t = 0; t < 110; t += 1 / 60) { if (Math.abs(t - 45) < 1 / 120) one.floor.add(x + dx, z - Math.sign(z) * 1.5, 2, 1, 0); const way = one.drive(t); since = !way.steer && !way.throttle && one.lanes.what !== "rest" && one.floor.sum > 5 ? since + 1 / 60 : 0; if (since > longest) { longest = since; worst = x + ", " + z; } }
  }
  check("new dirt beside a jar at a wall: it never just stands there", longest < 1, "longest " + longest.toFixed(1) + " s" + (worst ? ", jar at " + worst : ""));

  // a doorway that is closed for a while: what lies behind it is not given up
  const door = [P3.box(0, -4.7, 0.3, 3.3), P3.box(0, 4.7, 0.3, 3.3)], jar = { x: 0, z: 0, r: 0.6 }, jars = [], two = hall(30, 16, door, jars, { x: -12, z: 5, heading: 0 }), behind = two.lanes.all.filter((lane) => lane.a > 0);
  jars.push(jar); let gone = -1, given = 0, seconds = 0;
  for (; seconds < 260 && two.floor.sum / two.full > 0.015; seconds += 1 / 60) {
    if (jars.length && Math.hypot(two.rider.x - jar.x, two.rider.z - jar.z) < 1.65) { if (gone < 0) gone = seconds; if (seconds - gone > 5) { given = behind.filter((lane) => lane.done && lane.b - lane.a > 4).length; jars.pop(); } } else if (gone >= 0 && jars.length && seconds - gone > 5) { given = behind.filter((lane) => lane.done && lane.b - lane.a > 4).length; jars.pop(); }
    two.drive(seconds);
  }
  check("a jar in a doorway: the lanes behind it are not given up", gone >= 0 && !jars.length && given === 0, "touched after " + gone.toFixed(1) + " s, given up: " + given);
  check("… and both rooms get clean", two.floor.sum / two.full <= 0.015, seconds.toFixed(0) + " s, " + (two.floor.sum / two.full * 100).toFixed(1) + " % left");

  // five walls with a doorway each and a jar in every one, which rolls away five seconds after it was touched: many lanes that cannot be reached for a while, and places it remembers and drives through
  let still = 0, most = 0, left = 0;
  for (const doors of [[2, -3, 1, 4, -2], [-4, 0, 3, -1, 2]]) {
    const walls = [], stand = [], touched = new Map(); doors.forEach((z, n) => { const x = -46 / 2 + 46 * (n + 1) / 6, a = z - 1.4 + 7, b = 7 - z - 1.4; walls.push(P3.box(x, -7 + a / 2, 0.3, a / 2), P3.box(x, 7 - b / 2, 0.3, b / 2)); stand.push({ x, z, r: 0.5 }); });
    const row = hall(46, 14, walls, [], { x: -21, z: 0, heading: 0 }), world = row.world; world.rounds = stand;
    for (let t = 0; t < 330 && row.floor.sum / row.full > 0.015; t += 1 / 30) {
      const way = row.drive(t, 1 / 30); for (const j of stand.slice()) { if (Math.hypot(row.rider.x - j.x, row.rider.z - j.z) < 1.53 && !touched.has(j)) touched.set(j, t); if (t - touched.get(j) > 5) stand.splice(stand.indexOf(j), 1); }
      still = !way.steer && !way.throttle && row.lanes.what !== "rest" ? still + 1 / 30 : 0; most = Math.max(most, still);
    }
    left = Math.max(left, row.floor.sum / row.full);
  }
  check("doorways that are closed for a while: it does not stop to think", most < 0.5 && left <= 0.015, "longest " + most.toFixed(2) + " s, " + (left * 100).toFixed(1) + " % left");

  // a place has the robot for a moment: it is not stuck, and goes on with its lane
  const free = hall(24, 16, [], [], { x: 10, z: 6, heading: Math.PI }); let backwards = 0, taken = 0, done = 0;
  for (; done < 200 && free.floor.sum / free.full > 0.01; done += 1 / 60) {
    if (done % 12 > 9.5) { free.lanes.lifted(); taken += 1 / 60; continue; }      // two seconds and a half on its knees
    const way = free.drive(done); if (way.throttle < -0.5) backwards += 1;
  }
  check("a place that holds it for a moment: it does not take that for being stuck", taken > 5 && backwards === 0, backwards + " pictures backwards, " + taken.toFixed(0) + " s held");
  check("… and the room gets clean", free.floor.sum / free.full <= 0.01, done.toFixed(0) + " s");
  free.rider.x = -10; free.rider.z = -6; free.lanes.lifted(); free.floor.add(-8, -6, 1.5, 1, 0); let near = 1e9; for (let t = 0; t < 6; t += 1 / 60) { free.drive(done + 3 + t); near = Math.min(near, Math.hypot(free.rider.x + 8, free.rider.z + 6)); }
  check("set down somewhere else it looks around anew", near < 1.2, near.toFixed(1) + " m");

  // Levels that are sold bring maps of their own: one that knows only what there was before, one that puts itself before path() and hands on what it knows
  for (const [what, change] of [["a map of its own", (nav) => ({ get worth() { return nav.worth; }, index: nav.index, x: nav.x, z: nav.z, survey: nav.survey, path: (x, z, a, b) => nav.path(x, z, a, b) })], ["a path() of its own", (nav) => { const path = nav.path; nav.path = function (x, z, leasts, detours) { return path(x, z, leasts, detours); }; return nav; }]]) {
    const one = hall(24, 16, [], [{ x: 3, z: 6.9, r: 0.9 }, { x: -6, z: -2, r: 0.7 }], { x: 10, z: 6, heading: Math.PI }, change); let wrong = "", back = 0, t = 0, push = 0, at = { x: 0, z: 0, t: 0 };
    for (; t < 300 && one.floor.sum / one.full > 0.015 && !wrong; t += 1 / 60) {
      try { if (t % 60 > 57) { const way = one.lanes.step(t * 1000, 1 / 60, one.rider); if (way.throttle === -0.7) back += 1; } else one.drive(t); } catch (error) { wrong = error.message; }      // held for three seconds in every minute
      if (Math.hypot(one.rider.x - at.x, one.rider.z - at.z) > 0.5) at = { x: one.rider.x, z: one.rider.z, t }; else push = Math.max(push, t - at.t);
    }
    check("a level with " + what + " can be driven as well, also when something holds the robot", !wrong && back > 0 && one.floor.sum / one.full <= 0.015 && push < 6, wrong || t.toFixed(0) + " s, longest " + push.toFixed(1) + " s");
  }

  // what the robot remembers does not concern the helpers
  const few = hall(24, 16, [], [], { x: 10, z: 6, heading: Math.PI }); few.nav.worth.fill(0); few.nav.worth[few.nav.index(9, 0)] = 1;
  few.nav.mind([{ x: 0, z: 0, r: 1.58 }]); const around = few.nav.path(-9, 0, [0.5]); few.nav.mind(null); const straight = few.nav.path(-9, 0, [0.5]), inside = few.nav.path(0.2, 0.2, [0.5]);
  check("the helpers go through what only the robot avoids, and find out of it", straight && inside && straight.some((p) => Math.hypot(p.x, p.z) < 1.2) && around && around.every((p) => Math.hypot(p.x, p.z) > 1.3));
}

// ── The names of viewers in the scene ──
for (const [what, aspect, fov, place] of [["from above, tall", 0.5625, 74, [0, 9, 0.01]], ["behind it, tall", 0.5625, 74, [0, 3.2, 5.2]], ["far away, tall", 0.5625, 62, [0, 14, 22]], ["behind it, wide", 1.7778, 56, [0, 3.2, 5.2]]]) {
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 200), at = { x: 0, z: 0 }, high = aspect < 1 ? 960 : 540, edge = high * aspect;
  camera.position.set(...place); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const name = (scale) => { const sprite = new THREE.Object3D(); sprite.scale.set(...scale, 1); sprite.material = {}; sprite.userData.most = [520, 46]; return sprite; };
  const seen = (sprite) => { sprite.updateMatrixWorld(true); P3.names.fit(sprite, camera); const m = sprite.matrixWorld.elements, v = new THREE.Vector3(m[12], m[13], m[14]).applyMatrix4(camera.matrixWorldInverse), dots = camera.projectionMatrix.elements[5] * high / -v.z; return { x: v.x * dots, y: v.y * dots, wide: Math.hypot(m[0], m[1], m[2]) * dots, high: Math.hypot(m[4], m[5], m[6]) * dots, far: -v.z }; };
  const five = [0, 1, 2, 3, 4].map((slot) => { const sprite = name([6, 0.5]); P3.names.climb(sprite, slot, 0.5, at, camera); return seen(sprite); }), from = camera.position.length();
  check(what + ": no name is larger than it may be", five.every((one) => one.wide < 521 && one.high < 46.5), five.map((one) => one.wide.toFixed(0) + "x" + one.high.toFixed(0)).join(" "));
  check(what + ": five at once stand over each other and over the robot", five.every((one, n) => one.y > (n ? five[n - 1].y + (one.high + five[n - 1].high) / 2 : 0)), five.map((one) => one.y.toFixed(0)).join(" "));
  check(what + ": none comes towards the camera", five.every((one) => one.far > from * 0.85), five.map((one) => one.far.toFixed(1)).join(" ") + " of " + from.toFixed(1));
  check(what + ": none is cut off at the side", five.every((one) => Math.abs(one.x) + one.wide / 2 <= edge * (aspect < 1 ? 0.72 : 1) + 1), five.map((one) => one.x.toFixed(0)).join(" "));
}

// ── The camera behind a robot: nobody gets seasick ──
for (const [what, options, calm, most] of [["when it drives by itself", undefined, true, 0.7], ["with hands on it", undefined, false, 1.9], ["in Station Shine", { hands: { gain: 3.4, most: 2, soft: 11 } }, false, 2]]) {
  const dt = 1 / 60, swing = P3.Swing(options), run = (seconds, goal) => { const angles = []; for (let t = 0; t < seconds; t += dt) angles.push(swing.step(dt, goal(t), calm)); return angles; };
  swing.set(0);
  const round = run(9, () => 3), pace = round.map((a, n) => (a - (n ? round[n - 1] : 0)) / dt), jerk = pace.map((v, n) => Math.abs(v - (n ? pace[n - 1] : 0)) / dt);
  check("the camera " + what + ": it comes round, never faster than it may", Math.abs(round.at(-1) - 3) < 0.06 && Math.max(...pace) <= most + 1e-6, round.at(-1).toFixed(2) + " of 3, " + Math.max(...pace).toFixed(2) + " a second");
  check("… it starts softly and does not swing past", Math.max(...round) < 3.03 && Math.max(...jerk) < most * 11.5, "up to " + Math.max(...round).toFixed(3) + ", jerk " + Math.max(...jerk).toFixed(1));
  swing.set(0); const wiggle = run(4, (t) => 0.06 * Math.sin(t * 9));
  check("… a wiggle of a few degrees leaves the picture almost where it is", Math.max(...wiggle.map(Math.abs)) < 0.0125, Math.max(...wiggle.map(Math.abs)).toFixed(4));
  swing.set(3); const over = run(4, () => -3); check("… it takes the short way round the back", over.every((a) => Math.abs(a) > 2.9));
  if (!calm) for (const pace of [2.6, 3.3]) {                      // whoever drives in circles: it falls behind and then keeps up, it never swings back
    swing.set(0); let last = 0, back = 0, fast = 0; run(14, (t) => { const by = swing.pace; back = Math.min(back, by); fast = Math.max(fast, by); last = pace * t; return pace * t; });
    check("… and goes round with somebody who drives in circles (" + pace + " a second)", back > -0.02 && fast < pace * 1.08 && Math.abs(swing.pace - pace) < 0.1, "between " + back.toFixed(2) + " and " + fast.toFixed(2));
  }
}
for (const dt of [1 / 144, 1 / 60, 1 / 20]) {
  const eye = { high: 2 }, way = []; for (let t = 0; t < 3; t += dt) { P3.settle(eye, "high", 6, 2.6, dt); way.push(eye.high); }
  const at = way[Math.round(0.88 / dt) - 1];
  check("a camera that has to look over something goes up softly and stops there, " + Math.round(1 / dt) + " pictures a second", way.every((h, n) => h <= 6.0001 && (!n || h >= way[n - 1])) && way[0] - 2 < 45 * dt * dt && at > 5.4 && way.at(-1) > 5.98, "after 0.88 s " + at.toFixed(2) + ", first step " + (way[0] - 2).toFixed(3));
}

console.log(failed ? failed + " checks failed" : "all checks passed");
process.exit(failed ? 1 : 0);
