/* How loose dirt behaves before the robot (static/js/games/home_litter.js): node tests/litter_check.mjs [another home_litter.js]
   The robot drives straight over a field of every kind of piece. Nothing may run along before it, nothing may hop about, and what lies in its way has to be gone behind it. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import * as geometry from "three/addons/utils/BufferGeometryUtils.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), read = (file) => fs.readFileSync(path.resolve(root, file), "utf8");
const pen = () => new Proxy({}, { get: (own, name) => name in own ? own[name] : name === "measureText" ? () => ({ width: 10 }) : name === "createImageData" || name === "getImageData" ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : () => ({ addColorStop() {} }), set: (own, name, value) => { own[name] = value; return true; } });
const document = globalThis.document = { createElement: () => { const g = pen(); return { width: 1, height: 1, style: {}, getContext: () => g, addEventListener() {} }; }, body: {} }, window = globalThis.window = { P3: null, HOME: {}, devicePixelRatio: 1, addEventListener() {} };
const load = (file) => new Function("window", "document", "navigator", read(file))(window, document, { getGamepads: () => [] });
load("static/js/play3d.js"); window.P3.geometry = geometry; window.P3.gap = () => 9;
for (const part of read("templates/overlays/home.html").match(/for part in \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)) if (part[1] !== "litter") try { load("static/js/games/home_" + part[1] + ".js"); } catch (error) { /* a part that wants a page: not needed here */ }
load(process.argv[2] || "static/js/games/home_litter.js");
const HOME = window.HOME, DT = 1 / 60; let failed = 0; const check = (name, ok, detail) => { if (!ok) failed += 1; console.log((ok ? "ok   " : "FAIL ") + name + (detail ? "  (" + detail + ")" : "")); };
const dice = (seed) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const kinds = Object.keys(HOME.litter(THREE, { floor: { at: () => 0, add() {} }, world: {}, random: dice(1), ground: () => 0, kinds: ["corn"] }).KINDS);

const sums = { along: 0, hop: 0, left: 0, pieces: 0, taken: 0, late: 0 }, worst = [];
for (const kind of kinds) {
  const random = dice(5), taken = []; let litter; try { litter = HOME.litter(THREE, { floor: { at: () => 0, add() {} }, world: {}, random, ground: () => 0, kinds: [kind], taken: (one) => taken.push(one) }); } catch (error) { continue; }      // its shape belongs to a level that is sold
 
  const list = []; for (let n = 0; n < 60; n++) { const one = litter.add(kind, (random() - 0.5) * 3.4, 2 + random() * 9); if (one) list.push({ one, x: one.x, z: one.z }); }
  const rider = { x: 0, z: -1, heading: 0, vx: 0, vz: 4.2, speed: 4.2 }; let along = 0, hop = 0, jerk = 0; const was = new Map();
  for (let k = 0; k < 60 * 4; k++) { rider.z += rider.vz * DT; litter.step(DT, rider, 1);
    list.forEach(({ one }) => { if (one.gone) return; const v = was.get(one) || { x: one.x, y: one.y, z: one.z }, ahead = one.z - rider.z, side = Math.abs(one.x - rider.x), vz = (one.z - v.z) / DT; if (!one.sucked && ahead > 0 && ahead < 2.2 && side < 0.9 && vz > 0.8) along += 1; if (!one.sucked && one.y > v.y + 0.02 && ahead > 0 && ahead < 2.2) hop += 1; was.set(one, { x: one.x, y: one.y, z: one.z }); }); }
  const left = list.filter(({ one, x }) => !one.gone && Math.abs(x) < 0.85 && one.z < rider.z - 1).length, way = list.filter(({ x }) => Math.abs(x) < 0.85).length;
  sums.along += along; sums.hop += hop; sums.left += left; sums.pieces += way; sums.taken += taken.length; worst.push([kind, along, hop, left + "/" + way]);
}
worst.sort((a, b) => b[1] + b[2] - a[1] - a[2]); if (process.argv.includes("-v") || process.argv[2]) worst.slice(0, 14).forEach((w) => console.log("     " + w.join("  ")));
check("nothing runs along before the robot", sums.along < 0.06 * sums.pieces, sums.along + " pictures, " + sums.pieces + " pieces"); check("nothing hops about before it", sums.hop < 0.5 * sums.pieces, sums.hop + " pictures"); check("what lay in its way is gone behind it", sums.left < 0.07 * sums.pieces, sums.left + " of " + sums.pieces);

// A slow computer, twenty pictures a second, and one that stumbles: what has been caught goes in and does not shoot out on the other side
let out = 0, caught = 0;
for (const kind of kinds) for (const pace of [() => 1 / 20, () => 1 / 22, (k) => k % 7 === 6 ? 1 / 20 : 1 / 60]) {
  const random = dice(9); let litter; try { litter = HOME.litter(THREE, { floor: { at: () => 0, add() {} }, world: {}, random, ground: () => 0, kinds: [kind] }); } catch (error) { continue; }
  const list = []; for (let n = 0; n < 40; n++) { const one = litter.add(kind, (random() - 0.5) * 3.4, 2 + random() * 9); if (one) list.push(one); }
  const rider = { x: 0, z: -1, heading: 0, vx: 0, vz: 4.2, speed: 4.2 }, far = new Set(), had = new Set(); litter.spin = 9;
  for (let k = 0, t = 0; t < 4; k++) { const dt = pace(k); t += dt; rider.z += rider.vz * dt; litter.step(dt, rider, 1); list.forEach((one) => { if (one.gone || !one.sucked) return; had.add(one); if (Math.hypot(one.x - rider.x, one.z - rider.z) > 1.4) far.add(one); }); }
  out += far.size; caught += had.size;
}
check("on a slow computer nothing that was caught shoots out again", caught > 500 && out < 0.004 * caught, out + " of " + caught);
console.log(failed ? failed + " checks failed" : "all checks passed"); process.exit(failed ? 1 : 0);
