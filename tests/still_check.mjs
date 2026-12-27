/* The shadows of VacuumAdventure move smoothly, and nothing is missing from them: node tests/still_check.mjs
   What stands still is drawn once and kept (static/js/games/home_still.js). While the sun wanders the next shadows are made a few things at a time beside those that are shown. This
   check counts what is drawn where: every thing exactly once before new shadows are shown, no step of the sun that could be seen, the robot's own shadow in every picture. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), window = globalThis.window = { HOME: {} };
new Function("window", fs.readFileSync(path.join(root, "static/js/games/home_still.js"), "utf8"))(window);
let failed = 0; const check = (what, right, more) => { if (!right) failed += 1; console.log((right ? "ok   " : "FAIL ") + what + (right || more === undefined ? "" : ": " + JSON.stringify(more).slice(0, 600))); };

/** A graphics card that draws nothing, but writes down what it was told to. */
const made = function () {
  const sheets = new Map(), drawn = [], copies = [], gl = { blitFramebuffer: (...a) => copies.push(a), bindFramebuffer() {}, READ_FRAMEBUFFER: 1, DRAW_FRAMEBUFFER: 2, FRAMEBUFFER: 3, DEPTH_BUFFER_BIT: 4, NEAREST: 5 }; let target = null, wiped = 0;
  const of = (t) => { if (!sheets.has(t)) sheets.set(t, { __webglFramebuffer: {} }); return sheets.get(t); };
  const renderer = { capabilities: { maxTextureSize: 4096 }, properties: { get: (t) => sheets.get(t) || {} }, getContext: () => gl, shadowMap: { enabled: true, needsUpdate: false }, getRenderTarget: () => target, setRenderTarget: (t) => { target = t; }, clear: () => { wiped += 1; },
    render: (scene) => { const light = scene.children[0], was = target; if (!light.shadow.needsUpdate) return; target = light.shadow.map; of(target); wiped = 0; renderer.clear();
      drawn.push({ map: light.shadow.map, wiped: wiped, where: light.matrixWorld.elements.slice(12, 15), things: scene.children.slice(2).map((m) => { const r = m.geometry.drawRange, all = m.geometry.index.count; return { m: m, cast: m.castShadow, from: r.start, to: Math.min(all, r.start + r.count) }; }) }); light.shadow.needsUpdate = false; target = was; } };
  return { renderer, drawn, copies, touch: of, forget: () => sheets.clear() };
};
const place = function (things, sun, extra) {
  const group = new THREE.Group(); for (let n = 0; n < things; n++) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 1 + n % 4, 1 + n % 7, 1)); m.position.set(n % 9 * 3 - 12, 0.5, Math.floor(n / 9) * 3 - 12); m.castShadow = true; group.add(m); }
  const big = new THREE.Mesh(new THREE.PlaneGeometry(40, 40, 160, 160)); big.castShadow = true; group.add(big, sun, sun.target); (extra || []).forEach((x) => group.add(x)); return { group, big };
};
const sunAt = (light, hour) => { const a = (hour - 6) / 12 * Math.PI; light.position.set(-Math.cos(a) * 40, Math.sin(a) * 40, 12); }, dir = (light) => light.position.clone().sub(light.target.position).normalize();

for (const [name, pace, every] of [["a quiet round", 0.012, 2], ["a fast round", 0.05, 2], ["a room whose sun has its turn in every ninth picture", 0.02, 9]]) {
  const card = made(), sun = new THREE.DirectionalLight(); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 100 }); sun.shadow.camera.updateProjectionMatrix();
  const { group, big } = place(40, sun), still = window.HOME.still(THREE, { renderer: card.renderer }, group, [sun]); let hour = 9, last = null, most = 0, steps = 0, longest = 0, since = 0, dark = 0, bad = null, open_ = new Map(), whole = 0;
  const meshes = group.children.filter((c) => c.isMesh); check(name + ": everything that stands still is kept", still.count === meshes.length, still.count);
  for (let k = 0; k < 1500; k++) {
    hour += pace / 60; sunAt(sun, hour); if (k % every === 0) sun.shadow.needsUpdate = true; card.drawn.length = 0; const kept = still.lights[0].twin.shadow.map; still.step(k * 16.7, { x: Math.sin(k / 50) * 8, z: Math.cos(k / 70) * 8, up: 0 }); card.touch(sun.shadow.map); sun.updateMatrixWorld(); sun.shadow.updateMatrices(sun);
    card.drawn.forEach((d) => { if (d.wiped) open_.set(d.map, new Map()); const seen = open_.get(d.map); if (!seen) { bad = bad || "a part without a beginning"; return; } if (k > 2 && d.map === still.lights[0].twin.shadow.map && d.map === kept) bad = bad || "drawn into what is shown"; d.things.forEach((t) => { if (!t.cast) bad = bad || "a thing without its shadow"; seen.set(t.m, (seen.get(t.m) || 0) + t.to - t.from); }); });
    if (still.lights[0].twin.shadow.map !== kept) { const seen = open_.get(still.lights[0].twin.shadow.map); meshes.forEach((m) => { if (!seen || seen.get(m) !== m.geometry.index.count) bad = bad || "a thing is missing or twice: " + (seen && seen.get(m)) + " of " + m.geometry.index.count; }); }
    if (meshes.some((m) => m.castShadow || m.geometry.drawRange.start !== 0 || m.geometry.drawRange.count !== Infinity)) bad = bad || "a thing was not left as it was";
    if (!sun.shadow.needsUpdate) dark += 1; if (sun.shadow.map.scissorTest && k % every === 0 && k > 2) bad = bad || "not all of it had its turn " + k; if (!sun.shadow.map.scissorTest) whole += 1; sun.shadow.needsUpdate = false;
    const d = dir(sun); if (last && k > 60) { const turned = d.angleTo(last), dots = turned * 4 / d.y * 4096 / 60; if (turned > 1e-7) { most = Math.max(most, dots); steps += 1; longest = Math.max(longest, since); since = 0; } else since += 1; } last = d;
  }
  check(name + ": every shadow is there exactly once before new ones are shown", !bad, bad); check(name + ": the sun moves on (" + steps + " steps, at most " + most.toFixed(2) + " dots each)", steps > 20 && most < 2, { steps, most }); check(name + ": the robot's shadow is drawn in every picture, the whole place only now and then", dark === 0 && whole < 800, { dark, whole });
  still.drawn = 0; const asks = big; asks.position.x += 1; asks.updateMatrixWorld(true); card.drawn.length = 0; for (let k = 0; k < every + 1; k++) { if (k === every) sun.shadow.needsUpdate = true; still.step(1e5 + k, { x: 0, z: 0, up: 0 }); if (k < every) sun.shadow.needsUpdate = false; }
  check(name + ": what is pushed throws its own shadow from then on, and the others are drawn anew at once", big.castShadow && still.list.length === meshes.length - 1 && card.drawn.some((d) => d.wiped && d.things.length === meshes.length - 1), card.drawn.map((d) => d.things.length));
  const clear = card.renderer.clear; still.end(); check(name + ": afterwards the graphics card draws as before", card.renderer.clear !== clear && !sun.shadow.map.scissorTest);
}
{
  const card = made(), sun = new THREE.DirectionalLight(), lamps = [0, 1, 2].map((n) => { const l = new THREE.SpotLight(0xffffff, n === 2 ? 0 : 5, 30, 0.8); l.position.set(n * 8 - 8, 7, 0); l.target.position.set(n * 8 - 8, 0, 0); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.needsUpdate = true; return l; }); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 }); sunAt(sun, 10);
  const { group } = place(20, sun, lamps.flatMap((l) => [l, l.target])), still = window.HOME.still(THREE, { renderer: card.renderer }, group, [sun, ...lamps]), waited = lamps.map(() => 0); let longest = 0, most = 0;
  for (let k = 0; k < 400; k++) { if (k % 9 === 0) sun.shadow.needsUpdate = true; still.step(k * 16.7, { x: -8, z: 0, up: 0 }); [sun, ...lamps].forEach((l) => { card.touch(l.shadow.map); l.shadow.camera.updateMatrixWorld(); }); let whole = 0; lamps.forEach((l, n) => { const all = l.shadow.needsUpdate && !l.shadow.map.scissorTest; waited[n] = all ? 0 : waited[n] + 1; whole += all; if (l.intensity > 0 && k > 20) longest = Math.max(longest, waited[n]); l.shadow.needsUpdate = false; }); if (k > 20) most = Math.max(most, whole); sun.shadow.needsUpdate = false; }
  check("lamps: each has its turn soon, and never more than one in a picture besides what the place asks for", longest <= 5 && most <= 1, { longest, most }); check("lamps: one that is out is not drawn", waited[2] > 390, waited); still.end();
}
{
  // A place that never asks for the shadows of its sun (a cellar, a room at night): the sun has no picture for them, or the graphics card refuses to draw everything that is lit
  const card = made(), sun = new THREE.DirectionalLight(), own = new THREE.DirectionalLight(), ones = [sun, own]; ones.forEach((l) => { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); }); sunAt(sun, 10); own.position.set(4, 9, 3);
  Object.assign(own.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 4, far: 220 });      // its lamp has a picture of its own size and nobody has told the camera
  const { group } = place(20, sun, [own, own.target]), still = window.HOME.still(THREE, { renderer: card.renderer }, group, ones), kept = group.children.filter((c) => c.isMesh).length; own.shadow.needsUpdate = true;
  for (let k = 0; k < 60; k++) { still.step(k * 16.7, { x: 0, z: 0, up: 0 }); if (own.shadow.map) card.touch(own.shadow.map); own.shadow.needsUpdate = false; }
  check("a light nobody asks for its shadows gets no picture for them", !sun.shadow.map && !sun.shadow.needsUpdate); check("the camera of a lamp's shadows sees as far as the place says", Math.abs(own.shadow.camera.projectionMatrix.elements[0] - 1 / 24) < 1e-6, own.shadow.camera.projectionMatrix.elements[0]);
  card.forget(); card.drawn.length = 0; for (let k = 0; k < 6; k++) { still.step(2000 + k * 16.7, { x: 0, z: 0, up: 0 }); card.touch(own.shadow.map); own.shadow.needsUpdate = false; }
  check("when the graphics card has forgotten everything, all shadows are drawn anew", card.drawn.some((d) => d.wiped && d.things.length === kept), card.drawn.map((d) => d.things.length));
  sun.shadow.needsUpdate = true; still.step(3000, { x: 0, z: 0, up: 0 }); check("a light that is asked later gets its shadows then", !!sun.shadow.map); still.end();
}
{
  // The floor mirror is drawn before the picture and without the dirt: the shadows wait for the picture itself (static/js/play3d.js, kit.draw)
  const code = fs.readFileSync(path.join(root, "static/js/play3d.js"), "utf8"), from = code.indexOf("    kit.draw = function () {"), to = code.indexOf("if (kit.after) kit.after();", from), told = [];
  const renderer = { shadowMap: { needsUpdate: false }, render: () => { told.push("picture " + renderer.shadowMap.needsUpdate); renderer.shadowMap.needsUpdate = false; } }, world = { updateMatrixWorld() {} }, kit = { beat: 0, mirror: { render: () => { told.push("mirror " + renderer.shadowMap.needsUpdate); renderer.shadowMap.needsUpdate = false; } } };
  new Function("kit", "renderer", "scene", "camera", "mask", "let turns = 0;\n" + code.slice(from, to) + "};")(kit, renderer, world, world, null); for (kit.beat = 0; kit.beat < 4; kit.beat++) { renderer.shadowMap.needsUpdate = true; kit.draw(); }
  check("the shadows are drawn with the picture and not with the floor mirror, but for the very first one", from > 0 && told.join(", ").endsWith("picture true, mirror false, picture true, picture true") && told[0] === "mirror true", told);
}
if (failed) { console.log(failed + " wrong"); process.exit(1); } console.log("all right");
