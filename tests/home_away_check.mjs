/* Whoever leaves a place of VacuumAdventure leaves nothing behind: node tests/home_away_check.mjs [names].
   A stream runs for hours, and what a place has put on the graphics card and does not take along stays there. Every place is built, looked at from close by and from
   far away, and left, three times. What is made once and kept for all rounds is there after the first; what the third round has drawn and not given back is a leak.
   Without names: the two free places and, where this computer has them, those with the most that is seen in another shape from far away. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as real from "three";
import * as C from "cannon-es";
import * as geometry from "three/addons/utils/BufferGeometryUtils.js";
import * as Firm from "./home_firm.mjs";

/** Every shape, picture and drawing board that was made and not given back yet, and in which round it was made. */
const kept = new Map(); let round = 0;
const THREE = { ...real }, watched = [real.BufferGeometry, real.Texture, real.RenderTarget || real.WebGLRenderTarget];
for (const [name, kind] of Object.entries(real)) if (typeof kind === "function" && kind.prototype && watched.some((base) => kind === base || kind.prototype instanceof base)) THREE[name] = new Proxy(kind, { construct(what, given, target) { const one = Reflect.construct(what, given, target === THREE[name] ? what : target); kept.set(one, { name, round, from: new Error().stack.split("\n").slice(2, 6).map((line) => line.trim().replace(/^at |eval \(eval at load \([^)]*\), ?|file:\/\/\S*\//g, "")).join(" < ") }); one.addEventListener("dispose", () => kept.delete(one)); return one; } });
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
const library = { models: { loadAsync: async (file) => ({ scene: Firm.model(path.join(root, lies("things/" + path.basename(file)))) }) }, pictures: { loadAsync: async (file) => { lies(file.replace(/^\/static\/models\/home\//, "")); return new THREE.Texture(); } } };
const uniform = (value) => ({ value }), sky = { light: new THREE.DirectionalLight(), sun: uniform(new THREE.Vector3(0.4, 0.8, 0.3)), shine: uniform(new THREE.Vector3(1, 1, 1)), around: uniform(new THREE.Vector3(1, 1, 1)), night: 0, dusk: 0.4, hour: 18 };
const run = async (steps) => { let step = steps.next(); while (!step.done) step = steps.next(step.value && step.value.then ? await step.value : undefined); return step.value; };

const wanted = process.argv.slice(2), names = wanted.length ? wanted : ["living", "garden"].concat(["lake", "field", "island", "clouds", "jungle"].filter((key) => sold[key]));
let failed = 0; const check = (what, right, more) => { if (!right) failed += 1; console.log((right ? "ok   " : "FAIL ") + what + (right || more === undefined ? "" : ": " + JSON.stringify(more).slice(0, 900))); };
for (const key of names) try {
  open(key); kept.clear();
  for (round = 1; round <= 3; round++) {
    const feel = HOME.feel(null), sound = HOME.sound(feel), kit = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 900), fine: true, tall: false, over: { x: 1, y: 1 }, lead: 0, renderer: { domElement: { height: 720 }, toneMappingExposure: 1, shadowMap: {}, getRenderTarget: () => null, setRenderTarget() {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {}, clear() {}, render() {} } };
    const site = HOME.site(THREE, { kit, C, sky, extras: null, sound, library, seed: 4711, much: 0.6, taken() {} });
    const place = await run(HOME.PLACES[key](site)); site.again(20261222); place.dirty(); if (place.ready) place.ready(); await run(HOME.firm(THREE, C, place, site));
    const thrifty = HOME.spare(THREE, site.root, [place.litter.group]), drawn = new Set(), looks = new Set(), picture = (value) => { if (value && value.isTexture) drawn.add(value); };
    for (const far of [0, 15, 40, 90, 200, 700]) {
      kit.camera.position.set(place.start.x, 4 + far, place.start.z); kit.camera.lookAt(0, 0, 0); kit.camera.updateMatrixWorld(); thrifty.step(kit.camera);
      place.step(1 / 30, 1, { cut: 0, party: 0, wild: 0, storm: 0, share: 0, rider: { x: 0, z: 0, heading: 0, vx: 0, vz: 0, speed: 0 }, up: 0, moves: 0, work: 0, fast: 0, ride: null, steer: 0 });
      site.root.traverse((part) => { if (part.geometry) drawn.add(part.geometry); [part.material].flat().forEach((look) => look && looks.add(look)); });
    }
    for (const look of looks) { Object.values(look).forEach(picture); const shader = { uniforms: {}, vertexShader: "", fragmentShader: "" }; try { look.onBeforeCompile(shader); } catch { /* it wants to read a real shader; what it has handed over by then counts */ } Object.values(shader.uniforms).forEach((one) => picture(one && one.value)); }
    site.away(); for (const one of [...kept.keys()]) if (!drawn.has(one)) kept.delete(one);
  }
  const left = {}; for (const made of kept.values()) if (made.round === 3) { const from = made.name + ": " + made.from; left[from] = (left[from] || 0) + 1; }
  check(key + ": what was drawn is given back when the place is left", !Object.keys(left).length, left);
} catch (error) { check(key + ": it can be built, left and built again", false, String(error.stack).split("\n").slice(0, 4)); }
process.exit(failed ? 1 : 0);
