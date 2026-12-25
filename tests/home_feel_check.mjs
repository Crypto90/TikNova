/* What the places of VacuumAdventure feel like in the hands, measured while they are really driven through: node tests/home_feel_check.mjs [names] [-j].
   Every place is put together as in tests/home_places_check.mjs. Auto mode drives through its dirt for a while with a made-up DualSense in somebody's
   hands; then all of it is gone, and the same way is driven once more over the clean floor. What the controller is told is written down, frame by frame.
   The living room and the garden were set by hand on a real controller: they are the measure (tests/pad_check.mjs looks at the tables, this at the drive).
   A cleaned floor is calm, the dirt is at least four times as strong and never stronger than the garden's grass, and both hands feel the same.
   Every new level has to pass: how strong the numbers in its entry really are is only seen here. Without names: all places there are.
   -j: only the numbers, as JSON, one line for every place */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import * as C from "cannon-es";
import * as geometry from "three/addons/utils/BufferGeometryUtils.js";
import * as Firm from "./home_firm.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), read = (file) => fs.readFileSync(path.join(root, file), "utf8");
let clock = 1000, seed = 1;
performance.now = () => clock;
Math.random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };      // the same dice in every run
const pen = () => new Proxy({}, { get: (own, name) => name in own ? own[name] : name === "measureText" ? () => ({ width: 10 }) : name === "createImageData" || name === "getImageData" ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : () => ({ addColorStop() {} }), set: (own, name, value) => { own[name] = value; return true; } });
const document = { hasFocus: () => true, activeElement: null, createElement: () => { const g = pen(); return { width: 1, height: 1, style: {}, getContext: () => g, addEventListener() {} }; }, body: {} };
globalThis.document = document; globalThis.getComputedStyle = () => ({ fontFamily: "sans-serif" });
const voice = { set() {}, stop() {} }, window = globalThis.window = { P3: null, HOME: {}, SFX: { voice: () => voice, sample() {} }, devicePixelRatio: 1, addEventListener() {} };
let frames = [];
const load = (file) => new Function("window", "document", "navigator", "requestAnimationFrame", "setInterval", read(file))(window, document, { getGamepads: () => [] }, (run) => frames.push(run), () => 0);
load("static/js/play3d.js"); load("static/js/pad.js"); window.P3.geometry = geometry;
const P3 = window.P3, page = read("templates/overlays/home.html"), parts = [...page.match(/for part in \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
const sold = fs.existsSync(path.join(root, "paid/home/levels.json")) ? JSON.parse(read("paid/home/levels.json")).levels : {};
let HOME, own = [];
const open = (key) => { HOME = window.HOME = {}; own = sold[key] || []; for (const part of parts) load("static/js/games/home_" + part + ".js"); for (const file of own) if (file.startsWith("js/")) load("paid/home/" + file.replace(".kit.js", ".js")); };
const lies = (name) => { const free = "static/models/home/" + name; if (fs.existsSync(path.join(root, free))) return free; if (own.includes(name)) return "paid/home/" + name; throw new Error("missing: " + name); };
const game = read("static/js/games/home.js"), given = (what) => { const found = game.match(what); if (!found) throw new Error("home.js was rebuilt, find this again: " + what); return new Function("return " + found[1])(); };
const NOISE = given(/const NOISE = (\{.*?\});/s), PACE = given(/PACE = (\{.*?\})/), MUCH = given(/MUCH = (\{.*?\})/), BUDGET = given(/clean\(bx, bz, rider\.heading, r, (\d+) \* dt/);
const library = { models: { loadAsync: async (file) => ({ scene: Firm.model(path.join(root, lies("things/" + path.basename(file)))) }) }, pictures: { loadAsync: async (file) => { lies(file.replace(/^\/static\/models\/home\//, "")); return new THREE.Texture(); } } };
const uniform = (value) => ({ value }), sky = { light: new THREE.DirectionalLight(), sun: uniform(new THREE.Vector3(0.4, 0.8, 0.3)), shine: uniform(new THREE.Vector3(1, 1, 1)), around: uniform(new THREE.Vector3(1, 1, 1)), night: 0, dusk: 0.4, hour: 18 };
const run = async (steps) => { let step = steps.next(); while (!step.done) step = steps.next(step.value && step.value.then ? await step.value : undefined); return step.value; };
const DT = 1 / 60, SECONDS = 45, DUALSENSE = { id: 7, name: "DualSense", kind: "ps5", labels: ["cross", "circle", "square", "triangle"], link: "cable", battery: 80, shakes: true, trigger_shakes: false, heavy: true, shines: true };

/** Drives through one place: what was felt while there was dirt, and on the same way without. */
async function drive(key) {
  open(key); seed = 7; frames = [];
  const heard = {}; let said = null;
  const pad = window.PAD.open({ say: (what, data) => { if (what === "pad_feel") said = data; }, hear: (what, tell) => { heard[what] = tell; }, table: HOME.FEEL, always: true });
  heard.pad_state({ config: { on: true, feel: "soft", triggers: true, flip: false }, library: "3.4.22", pads: [DUALSENSE], used: 7 });
  const feel = HOME.feel(pad), sound = HOME.sound(feel), kit = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 900), fine: true, tall: false, over: { x: 1, y: 1 }, lead: 0, renderer: { domElement: { height: 720 }, toneMappingExposure: 1, shadowMap: {}, getRenderTarget: () => null, setRenderTarget() {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {}, clear() {}, render() {} } };
  const kinds = {}, runs = {}; let gulp = 0, place = null, playing = false;
  const taken = (one, by) => { if (!playing) return; const mine = !by || one.flight; if (mine) { gulp = 1; kinds[one.kind] = (kinds[one.kind] || 0) + 1; } const noise = (HOME.BITS[one.kind] || {}).noise || NOISE[one.kind], felt = feel.bit(one.kind, one, mine); if (noise) sound.hit(noise[0], { x: one.x, z: one.z, gain: noise[1] * (mine ? 1 : 0.6), force: 0.6 + Math.random() * 0.4, felt }); };
  const known = feel.run; feel.run = (name, level) => { if (playing && level > 0.004) runs[name] = Math.max(runs[name] || 0, level); known(name, level); };
  const site = HOME.site(THREE, { kit, C, sky, extras: null, sound, library, seed: 4711, much: MUCH.medium, taken });
  place = await run(HOME.PLACES[key](site)); site.again(20261222); place.dirty(); if (place.ready) place.ready(); await run(HOME.firm(THREE, C, place, site));
  const { floor, litter, world, nav, start } = place, gifts = Object.assign({}, HOME.GIFTS, place.gifts || {});
  const rider = Object.assign(P3.Rider(Object.assign({ radius: 0.98, speed: place.speed * PACE.medium, turn: 2.6, grip: 9, pivot: true, shape: HOME.SHAPE }, place.drive || {})), { x: start.x, z: start.z, heading: start.heading });
  const lanes = P3.Lanes(floor, world, nav, { shape: HOME.SHAPE, width: place.width, depth: place.depth, speed: place.speed, turn: 2.6, brush: HOME.BRUSH, round: true }), told = { cut: 0, party: 0, wild: 0, storm: 0, share: 0, rider, up: 0, moves: 0, work: 0, fast: 0, ride: null };
  feel.place(key, { mode: place.mode, gifts, feel: place.feel });
  let t = 0, work = 0, uneven = 0, up = 0, bumped = -1e9; const way = [];
  const frame = (step, clean) => {
    t += DT; clock += DT * 1000; if (step % 24 === 0 && !clean) nav.survey();
    if (clean) { Object.assign(rider, way[step]); work *= Math.exp(-DT * 5); }
    else {
      const go = lanes.step(clock, DT, rider), bx = rider.x + Math.sin(rider.heading) * HOME.BRUSH.z, bz = rider.z + Math.cos(rider.heading) * HOME.BRUSH.z; uneven += (floor.uneven(bx, bz, rider.heading, HOME.BRUSH.r) - uneven) * (1 - Math.exp(-DT * 9));
      const took = floor.clean(bx, bz, HOME.BRUSH.r, BUDGET * DT * Math.max(1, (place.speed || 4.2) / 4.5)), dust = floor.took ? floor.took[0] : took; if (took > 0) place.swept(bx, bz, rider.heading, HOME.BRUSH.r, took, rider, 1);
      rider.boost = 1; for (let k = 0; k < 2; k++) rider.step(DT / 2, go.throttle, go.steer, world);
      if (rider.blow) { feel.bump(rider.blow, rider.heading); if (rider.blow.hard > 0.06) bumped = clock; rider.blow = null; }
      litter.step(DT, rider, 1); place.bodies.step(DT, rider); const much = Math.min(1, dust / (place.lawn ? 14 : 10) + gulp * 0.5); gulp *= Math.exp(-DT * 5); work += (much - work) * (1 - Math.exp(-DT * 5));
      way.push({ x: rider.x, z: rider.z, heading: rider.heading, vx: rider.vx, vz: rider.vz, speed: rider.speed, along: null });
    }
    const ground = place.ground, sin = Math.sin(rider.heading), cos = Math.cos(rider.heading); up += (((ground(rider.x + sin * 0.8, rider.z + cos * 0.8) + ground(rider.x - sin * 0.8, rider.z - cos * 0.8)) / 2 * (place.firm ? 1 : 0.75) + (place.hover || 0)) - up) * (1 - Math.exp(-DT * 10));
    Object.assign(told, { up, steer: 0, moves: Math.min(1, Math.hypot(rider.vx, rider.vz) / 4.2), work }); if (step % 2 === 0) place.step(DT * 2, t, told);
    kit.camera.position.set(rider.x, 4, rider.z); kit.camera.updateMatrixWorld(); sound.ear(kit.camera); place.listen(told);
    feel.step(clock, DT, { playing: true, x: rider.x, z: rider.z, heading: rider.heading, up, along: clean ? null : rider.along, murk: null, dark: false, moves: told.moves, throttle: rider.speed, work, uneven: clean ? 0 : uneven, rug: place.rug, wet: 0, held: 0.3, jam: false, turbo: false, twist: false, quake: false, veil: 0, gust: 0, party: 0, wild: 0, light: null });
    said = said || { feel: [0, 0, 0, 0], weights: [null, null] }; frames.splice(0).forEach((one) => one(clock));
    return { feel: said.feel.slice(), weights: said.weights, bump: clock - bumped < 700, moves: told.moves };
  };
  playing = true; const dirty = []; for (let n = 0; n < SECONDS / DT; n++) dirty.push(frame(n, false));
  const grounds = { ...runs }; Object.keys(runs).forEach((name) => delete runs[name]); playing = false;
  floor.wipe(0, 0, 400, 0, 0); litter.keep(() => false); feel.stop(); playing = true; const clean = []; for (let n = 0; n < SECONDS / DT; n++) clean.push(frame(n, true));
  site.away(); return { key, mode: place.mode, brought: Object.keys(sold).includes(key), kinds, grounds, after: { ...runs }, dirty: facts(dirty), clean: facts(clean), print: print(dirty, clean) };
}
/** What was felt, in numbers. Blows are left out: how hard those are is not a matter of the ground. */
function facts(list) {
  const on = list.filter((one) => !one.bump && one.moves > 0.3), hands = on.map((one) => Math.max(one.feel[0], one.feel[1])), sorted = hands.slice().sort((a, b) => a - b), at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] || 0; let clicks = 0, last = 0, on_ = 0, buzz = 0;
  hands.forEach((now) => { if (now > last + 0.06) clicks += 1; last = now; if (now >= 0.02) on_ += 1; }); on.forEach((one) => { if (one.weights.some((what) => what && what[0] === "buzz")) buzz += 1; });
  const mean = (of) => on.reduce((sum, one) => sum + of(one), 0) / Math.max(1, on.length), heavy = (what) => (what ? Math.max(...what.slice(1, what[0] === "slope" ? 3 : 2)) : 0);
  return { frames: on.length, left: mean((one) => one.feel[0]), right: mean((one) => one.feel[1]), mean: mean((one) => Math.max(one.feel[0], one.feel[1])), half: at(0.5), high: at(0.95), top: at(0.999), felt: on_ / Math.max(1, hands.length), clicks: clicks / Math.max(1, on.length * DT), weight: mean((one) => heavy(one.weights[1])), buzz: buzz / Math.max(1, on.length) };
}
/** How a place feels as a list of numbers that two places can be compared by: how often each strength is felt, and how fast it changes, dirty and clean. */
function print(...lists) {
  return lists.flatMap((list) => {
    const hands = list.filter((one) => !one.bump && one.moves > 0.3).map((one) => Math.max(one.feel[0], one.feel[1])), many = Math.max(1, hands.length), steps = [0, 0.02, 0.04, 0.07, 0.11, 0.16, 0.23, 0.32, 9], strong = steps.slice(1).map((to, n) => hands.filter((one) => one >= steps[n] && one < to).length / many);
    const long = [0, 0, 0, 0, 0]; let since = 0, high = false, sum = 0; const level = hands.reduce((a, b) => a + b, 0) / many; hands.forEach((one) => { since += 1; if ((one > level) !== high) { long[since <= 1 ? 0 : since <= 3 ? 1 : since <= 8 ? 2 : since <= 25 ? 3 : 4] += since; sum += since; since = 0; high = !high; } });
    return [...strong, ...long.map((one) => one / Math.max(1, sum))].map((one) => Math.round(one * 1000) / 1000);
  });
}

const wanted = process.argv.slice(2).filter((word) => !word.startsWith("-")), json = process.argv.includes("-j"); open("");
const order = [...HOME.ORDER, ...Object.keys(sold).filter((name) => !HOME.ORDER.includes(name))].filter((name) => HOME.PLACES[name] || sold[name]);
const FLOATS = ["boat", "flyer", "diver", "rover"];      // whoever hangs in the air or swims is never quite still
let failed = 0; const check = (what, right, more) => { if (!right) failed += 1; console.log((right ? "ok   " : "FAIL ") + what + ": " + more); };
for (const key of wanted.length ? wanted : order) {
  const one = await drive(key); if (json) { console.log(JSON.stringify(one)); continue; }
  const { clean, dirty } = one, n = (value) => value.toFixed(3), calm = FLOATS.includes(one.mode) ? 0.022 : 0.015;
  check(key + ": cleaned, it is calm", clean.mean <= calm, n(clean.mean) + ", at most " + n(calm));
  check(key + ": the dirt is felt, and no stronger than the garden", dirty.mean >= 0.014 && dirty.mean <= 0.165, n(dirty.mean));
  check(key + ": hands notice where it has been", dirty.mean >= 4 * clean.mean, (dirty.mean / Math.max(clean.mean, 1e-6)).toFixed(1) + " times");
  check(key + ": both hands feel the same, and cleaning is not in the triggers", Math.abs(dirty.left - dirty.right) <= 0.01 && !dirty.buzz && !clean.buzz, n(dirty.left) + " and " + n(dirty.right) + ", triggers " + n(dirty.buzz));
}
process.exit(failed ? 1 : 0);
