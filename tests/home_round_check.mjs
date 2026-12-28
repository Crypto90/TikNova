/* What holds in the first minute has to hold after three hours and in the next round: node tests/home_round_check.mjs
   The two 3D games themselves (static/js/games/home.js and shine.js) are started here without a graphics card and played picture by picture, with a clock that only moves when the check
   says so. VacuumAdventure gets two small places made up for this check, Station Shine its own decks. What is measured:
     - after three hours nothing goes in larger steps while its pace changes (what gifts drive on, the wind, how fast the robot is) than at an even pace: whoever multiplies the clock
       with a pace instead of adding up the way sees everything leap, further with every hour;
     - no fire flashes more than three times in a second, not even a little;
     - a new place hears nothing of how the last round ended and is as bright as the first one was, and a round that goes on hears at once how clean it is;
     - what lies where the robot never gets does not keep a round open, and what it can get at stays. It shrinks away instead of vanishing from one picture to the next, what is kicked
       meanwhile is as large as before and stays, and what a place has marked itself (piece.fading) is left to the place.
   -v: more about each   -from=DIR: the scripts as they lie in another folder, to compare (mkdir old; git archive HEAD~1 static/js/games | tar -x -C old); what is missing there comes from here */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as real from "three";
import * as C from "cannon-es";
import * as geometry from "three/addons/utils/BufferGeometryUtils.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), from = process.argv.find((word) => word.startsWith("-from=")), other = from && path.resolve(from.slice(6)), loud = process.argv.includes("-v");
const read = (file) => fs.readFileSync(other && fs.existsSync(path.join(other, file)) ? path.join(other, file) : path.join(root, file), "utf8"), HOURS = 3 * 3600 * 1000, PICTURE = 1000 / 60;
let clock = 10000, seed = 1, failed = 0;
performance.now = () => clock;
Math.random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };      // the same dice in every run
const check = (what, right, more) => { if (!right) failed += 1; if (!right || loud) console.log((right ? "ok   " : "FAIL ") + what + (more === undefined ? "" : "  (" + more + ")")); };

// ── A browser and a graphics card that take everything and show nothing ─────────────────────────────────────────────────────
const pen = () => new Proxy({}, { get: (own, name) => name in own ? own[name] : name === "measureText" ? () => ({ width: 10 }) : name === "createImageData" || name === "getImageData" ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : () => ({ addColorStop() {} }), set: (own, name, value) => { own[name] = value; return true; } });
const canvas = () => { const g = pen(); return { width: 300, height: 300, clientWidth: 960, clientHeight: 540, style: {}, getContext: () => g, addEventListener() {} }; };
const document = { hasFocus: () => true, activeElement: null, createElement: canvas, body: {}, addEventListener() {} }, voice = { set() {}, stop() {} }, SFX = { voice: () => voice, sample() {}, state: () => "running" }, TN = { format: String };
const ears = [], window = { P3: null, HOME: {}, SHINE: {}, SFX, TN, MUSIC: () => ({ stop() {}, step() {}, part: () => false, sting: () => false, won: () => false }), devicePixelRatio: 1, innerWidth: 960, innerHeight: 540, addEventListener(what, go) { ears.push([what, go]); }, focus() {} }, key = (what, code) => ears.forEach(([name, go]) => { if (name === what) go({ code, preventDefault() {} }); });
Object.assign(globalThis, { window, document, getComputedStyle: () => ({ fontFamily: "sans-serif" }) });
class Card {
  constructor() { Object.assign(this, { domElement: { width: 960, height: 540 }, shadowMap: {}, capabilities: { maxTextureSize: 4096 }, info: { programs: [] } }); }
  getContext() { return null; } setPixelRatio() {} getPixelRatio() { return 1; } setSize() {} getDrawingBufferSize(size) { return size.set(960, 540); } getRenderTarget() { return null; } setRenderTarget() {} getClearColor(colour) { return colour; } getClearAlpha() { return 1; } setClearColor() {} clear() {} render() {} compileAsync() { return Promise.resolve(); }
}
class Light { fromScene() { return { texture: new real.Texture(), dispose() {} }; } fromCubemap() { return this.fromScene(); } dispose() {} }
class Eye extends real.Object3D { update() {} }
const THREE = { ...real, WebGLRenderer: Card, PMREMGenerator: Light, CubeCamera: Eye };

let wants = [];                                                   // what wants to run with the next picture
const load = (file) => new Function("window", "document", "navigator", "requestAnimationFrame", "setInterval", "SFX", "TN", "P3", "SHINE", read(file))(window, document, { getGamepads: () => [] }, (go) => wants.push(go), () => 0, SFX, TN, window.P3, window.SHINE);
load("static/js/play3d.js"); load("static/js/pad.js"); window.P3.geometry = geometry;
for (const [, part] of read("templates/overlays/home.html").match(/for part in \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)) load("static/js/games/home_" + part + ".js");
for (const part of ["home_tunes", "home", "shine_decks_more", "shine_decks", "shine_tunes", "shine_feel", "shine"]) load("static/js/games/" + part + ".js");
const { HOME, SHINE } = window, run = async (steps) => { let step = steps.next(); while (!step.done) step = steps.next(step.value && step.value.then ? await step.value : undefined); return step.value; };      // the way P3.build does it
const play = (pictures, each, picture = PICTURE) => { for (let n = 0; n < pictures; n++) { clock += picture; const now = wants; wants = []; now.forEach((go) => go(clock)); if (each) each(n); } };

// ── How far a thing goes from one picture to the next ───────────────────────────────────────────────────────────────────────
/** Where everything below a thing is, and how far the clocks in its shaders have come: name → numbers (the last four of a thing are its turn). What is further out than `far` is left out. */
const spots = (top, far = Infinity) => {
  const all = new Map(); top.traverse((part) => {
    const p = part.position, s = part.scale, q = part.quaternion, m = part.material, name = part.name || part.geometry && part.geometry.type || part.type; if (Math.hypot(p.x, p.z) < far) all.set(name + " " + part.id, [p.x, p.y, p.z, s.x, s.y, s.z, q.x, q.y, q.z, q.w]);
    if (m && m.isShaderMaterial && m.uniforms.time) clocks(m).forEach((way) => all.set(name + " " + part.id + ", its shader: " + way.text, [way.at()]));
  }); return all;
};
/** Every product with the clock in a shader (time * 0.05 * (1.0 + 2.0 * wild)), worked out with the numbers the shader is given; what is only known on the graphics card counts as 1. */
const known = new WeakMap(), FACTOR = "(?:\\([^()]*\\)|\\d+\\.?\\d*|[A-Za-z_][\\w.]*(?![\\w.(]))";
const clocks = (m) => {
  if (!known.has(m)) known.set(m, [...new Set((m.vertexShader + ";" + m.fragmentShader).match(new RegExp("(?:" + FACTOR + " \\* )*\\btime\\b(?: \\* " + FACTOR + ")*", "g")) || [])].map((text) => {
    const names = [...new Set(text.match(/[A-Za-z_]\w*/g))].filter((name) => m.uniforms[name] && typeof m.uniforms[name].value === "number"), rest = text.replace(/\.[A-Za-z]\w*/g, "").replace(/[A-Za-z_]\w*/g, (name) => names.includes(name) ? name : "1"), work = new Function(...names, "return " + rest);
    return { text, at: () => work(...names.map((name) => m.uniforms[name].value)) };
  })); return known.get(m);
};
/** How far everything goes from one picture to the next while `go` plays: name → the step only every tenth is larger than (a blink of the eyes now and then, and what runs in a circle and
    leaps back to where it began, is no fault). What a cut ends is not compared with what comes after it. */
const strides = (go, look) => {
  const all = new Map(); let was = null;
  go(() => { const now = look(); if (was) now.forEach((at, name) => { const old = was.get(name); if (!old) return; let far = 0; for (let i = 0; i < Math.min(6, at.length); i++) far = Math.max(far, Math.abs(at[i] - old[i])); if (at.length > 6) far = Math.max(far, 2 * Math.acos(Math.min(1, Math.abs(at[6] * old[6] + at[7] * old[7] + at[8] * old[8] + at[9] * old[9])))); if (!all.has(name)) all.set(name, []); all.get(name).push(far); }); was = now; }, () => { was = null; });
  all.forEach((list, name) => all.set(name, list.sort((a, b) => b - a)[Math.floor(list.length / 10)])); return all;
};
const compare = (what, even, late) => {
  const wrong = []; let most = 0, moving = 0; even.forEach((step, name) => { const then = late.get(name); if (then === undefined) return; if (step > 0.0005) { moving += 1; most = Math.max(most, then / step); } if (then > step * 1.6 + 0.004) wrong.push(name + ": " + then.toPrecision(3) + " instead of " + step.toPrecision(3)); });
  check(what, moving > 0 && !wrong.length, wrong.length ? wrong.length + " of " + even.size + " leap: " + wrong.slice(0, 12).join("; ") : moving + " of " + even.size + " move, at most " + most.toFixed(2) + " times as far");
};
const pace = (n) => 0.5 - 0.5 * Math.cos(n / 40);                 // up and down again

// ── What the robot wears, and the leaves in the wind ────────────────────────────────────────────────────────────────────────
{
  const LOOKS = new Proxy({}, { get: (own, name) => own[name] || (own[name] = new THREE.MeshPhysicalMaterial()) }), worn = [...Object.keys(HOME.COSTUMES).map((name) => ["costume " + name, HOME.COSTUMES[name]]), ...Object.keys(HOME.SKINS).filter((name) => HOME.SKINS[name].extra).map((name) => ["skin " + name, HOME.SKINS[name].extra])], top = new THREE.Group(), steps = [];
  for (const [name, make] of worn) { let one = null; try { one = make(THREE, LOOKS); } catch (error) { if (/ (bat|bee)$/.test(name)) throw error; continue; }      // some need parts that come with their own place
    one.traverse((part) => { part.name = name; }); top.add(one); if (one.userData.step) steps.push(one.userData.step); }
  const drive = (seconds, ...paces) => strides((look, cut) => { for (const speed of paces) { for (let n = -9; n < 500; n++) { const at = seconds + n / 240; clock = at * 1000; steps.forEach((step) => step(at, 4.2 * speed(n))); if (n >= 0) look(); } cut(); } }, () => spots(top));      // (wings beat fast: 240 pictures a second)
  const even = drive(9, () => 0, () => 1), late = drive(10800, pace), moving = new Set([...even].filter(([, step]) => step > 0.0005).map(([name]) => name.replace(/ \d+$/, "")));
  compare("what the robot wears moves after three hours as at an even pace, however its speed changes", even, late); check("the bat's wings and the bee's are among it", moving.has("costume bat") && moving.has("skin bee"), [...moving].join(", "));
}
{
  const green = HOME.foliage(THREE, { sun: new THREE.Vector3(0.4, 0.8, 0.3) }); green.lavender([[0, 0, 1]], HOME.dice(5)); let look = null; green.group.traverse((part) => { if (part.material && Object.prototype.hasOwnProperty.call(part.material, "onBeforeCompile")) look = look || part.material; });
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader }; look.onBeforeCompile(shader);
  const wave = /\bfast = sin\((.*?)\);/.exec(shader.vertexShader), sway = shader.uniforms.sway; if (!wave) throw new Error("home_green.js was rebuilt, find again how its leaves sway");
  const told = /uniform float sway;/.test(shader.vertexShader) === wave[1].includes("sway") && !!sway === wave[1].includes("sway"), at = new Function("when", "much", "sway", "stands", "return Math.sin(" + wave[1] + ")"), here = { x: 3.1, y: 2.2, z: -4.7 };
  const drive = (seconds, ...winds) => strides((see, cut) => { for (const wind of winds) { for (let n = -9; n < 300; n++) { green.step(seconds + n / 60, 0.3 + 1.7 * wind(n)); if (n >= 0) see(); } cut(); } }, () => new Map([["a leaf", [at(shader.uniforms.breeze.value.x, shader.uniforms.breeze.value.y, sway && sway.value, here)]]]));
  const even = drive(9, () => 0, () => 1), late = drive(10800, pace); compare("the leaves sway after three hours as in an even wind, however the wind changes", even, late); check("they do sway, and their shader is told how far", told && even.get("a leaf") > 0.02 && even.get("a leaf") < 0.13, "in steps of " + even.get("a leaf").toFixed(3));
}

// ── No fire flashes ─────────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const fire = HOME.fire(THREE), flashes = (least) => {            // a flash: up and down again, both by more than this part of its strength
    let most = 0, low = Infinity, high = 0;
    for (const begin of [0, 600, 10800]) { let top = 0, down = Infinity, rises = false, mean = 0; const seen = [];
      for (let n = 0; n < 60 * 300; n++) { const t = begin + n / 60; fire.step(t, 1); const v = fire.light.intensity; mean += (v - mean) / (n + 1); low = Math.min(low, v); high = Math.max(high, v); top = Math.max(top, v); down = Math.min(down, v);
        if (rises && v < top - least * mean) { rises = false; down = v; seen.push(t); } else if (!rises && v > down + least * mean) { rises = true; top = v; } while (seen[0] <= t - 1) seen.shift(); most = Math.max(most, seen.length); } }
    return { most, low, high };
  }, strong = flashes(0.12), weak = flashes(0.05);
  check("a fire never flashes more than three times in a second (by 12 % of its strength)", strong.most <= 3, strong.most + " times"); check("nor does it flicker faster in small (by 5 %)", weak.most <= 3, weak.most + " times"); check("and it still burns, it does not only shine", strong.high > strong.low * 1.2, strong.low.toFixed(0) + " to " + strong.high.toFixed(0));
}

// ── VacuumAdventure, played ─────────────────────────────────────────────────────────────────────────────────────────────────
HOME.library = () => Promise.resolve({ hdr: new THREE.DataTexture(new Float32Array(32 * 16 * 4).fill(1), 32, 16), pictures: null, models: null });
const heard = [], posts = [], words = new Proxy({}, { get: () => "{0}" }), options = (state) => ({ canvas: canvas(), map: canvas(), state, T: { streamer: "", free: "", found: "{0}", splat: "", said: words, told: () => "{0}" }, cannon: C, pad: null, extras: null, line() {}, hud() {}, count() {}, auto() {}, music() {}, session: { post: (what, data) => { posts.push([what, data]); return Promise.resolve({ success: true }); } } });
const state = (deck, more) => ({ deck, size: "small", quality: "low", phase: "play", enabled: true, autopilot: false, meter: 0, ready: false, heat: 0, seed: 3, skin: "classic", elapsed: 0, ...more });      // (nothing is drawn anyway)
const sheet = () => [0, 1, 2].map(() => new THREE.Texture());
/** A bare room with two closets nobody gets into, one beside the robot and one far from it. It writes down what it is told. */
const room = (name, more) => function* (site) {
  const stage = HOME.stage(site, { width: 30, depth: 14 }); yield [0.5, "house"]; for (const x of [-13, 13]) stage.block(x + (x < 0 ? 1.6 : -1.6), 5, 0.2, 2, 3), stage.block(x, 3.2, 1.8, 0.2, 3);
  stage.lay({ look: sheet(), start: { x: -9, z: 1, heading: 0 }, kinds: ["corn", "feather", "confetti"] });
  return stage.place(Object.assign({ step(dt, seconds, now) { heard.push({ ...now, place: name, exposure: site.kit.renderer.toneMappingExposure }); if (more) more(site.kit, now); } }));
};
HOME.PLACES.first = room("first", (kit, now) => { kit.renderer.toneMappingExposure = 0.4 * (1 - 0.7 * now.cut); }); HOME.PLACES.second = room("second");
{
  const game = await run(HOME.start(THREE, options(state("first", { autopilot: true })))), live = HOME.live, bright = heard[0].exposure; game.open(); play(5);
  game.event({ effect: "tornado", who: { username: "a", nickname: "A" } }); game.event({ effect: "party", who: { username: "a", nickname: "A" } }); game.event({ effect: "dark", who: { username: "a", nickname: "A" } }); play(200);
  const last = heard[heard.length - 1]; check("the round before is a wild one", last.storm > 0.9 && last.party > 0.9 && last.wild > 0.9 && last.cut > 0.9 && last.moves > 0.3, ["storm", "party", "wild", "cut", "moves"].map((k) => k + " " + last[k].toFixed(2)).join(", "));
  live.floor.wipe(0, 0, 60); live.litter.clear(); key("keydown", "KeyA"); play(2); key("keyup", "KeyA"); const end = heard[heard.length - 1]; check("and it ends in a turn on a clean floor", end.share > 0.98 && Math.abs(end.steer) > 0.9, "share " + end.share.toFixed(2) + ", steer " + end.steer); game.state(state("first", { phase: "won" }));
  heard.length = 0; await run(game.round(state("second"))); const loudest = (k) => Math.max(...heard.map((now) => Math.abs(now[k])));
  check("before its first picture a new place hears nothing of the last round", heard.length > 5 && heard.every((now) => now.place === "second") && ["share", "storm", "party", "wild", "cut", "moves", "work", "fast", "steer"].every((k) => loudest(k) < 0.001), heard.length + " steps: " + ["share", "storm", "party", "wild", "cut", "moves", "work", "fast", "steer"].map((k) => k + " " + loudest(k).toFixed(2)).join(", "));
  check("and it is as bright as the first one was", heard.every((now) => now.exposure === bright), heard[0].exposure + " and " + bright);
  game.open(); play(1); check("the first picture tells it no more than that", heard[heard.length - 1].storm < 0.1 && heard[heard.length - 1].wild < 0.1);

  // What lies out of reach. The robot stands still at -9; the closets are at -13 (near it) and at 13
  const { floor, litter } = HOME.live, reach = HOME.live.place.reach, lies = () => { const all = { near: 0, far: 0, open: 0 }; litter.keep((one) => { all[one.x < -11.4 && one.z > 3.4 ? "near" : one.x > 11.4 && one.z > 3.4 ? "far" : "open"] += 1; return true; }); return Object.values(all).join(" "); }, ended = () => posts.some(([what]) => what === "won");
  floor.wipe(0, 0, 60); litter.clear(); posts.length = 0; const put = (many, x, z) => { for (let n = 0; n < many; n++) litter.add("corn", x + (n % 5 - 2) * 0.2, z + (n % 3 - 1) * 0.2); }; put(20, -12.9, 4.4); put(20, 13, 5.2); put(12, 2, 0); put(8, 9.6, -3); const edge = []; for (let x = 9; x < 13; x += 0.05) if (!reach(x, 5) && reach(x - 0.35, 5)) { edge.push(x); break; } if (edge.length) litter.add("corn", edge[0], 5);
  check("the closets are out of reach, the room is not", !reach(-12.9, 4.4) && !reach(13, 5.2) && reach(2, 0) && reach(9.6, -3) && edge.length === 1); check("everything lies there", lies() === "20 20 21", lies());
  litter.add("feather", 13, 5.2, { y: 6, vy: 0 }); play(130); check("nothing is taken away as soon as it lies there", lies().startsWith("20 2"), lies()); play(450); check("what lies in a closet far from the robot is given up, what lies in the room stays, and so does what is only just out of reach", lies() === "20 0 21", lies());
  play(300); check("where the robot is it lies longer", lies() === "20 0 21", lies()); play(720); check("but not for ever", lies() === "0 0 21", lies()); play(1200); check("in the room nothing ever goes by itself", lies() === "0 0 21", lies());
  // How it goes: picture by picture, each piece in the far closet as large as it is drawn (1: its full size)
  const large = (one) => one.gone ? 0 : Math.hypot(...one.mesh.instanceMatrix.array.slice(one.index * 16, one.index * 16 + 3)) / one.size, there = () => { const all = []; litter.keep((one) => { if (one.x > 11.4 && one.z > 3.4) all.push(one); return true; }); return all; };
  put(20, 13, 5.2); { const all = there(); let was = all.map(large), worst = 0, took = 0, off = 0, like = 1; play(480, () => { const now = all.map(large); now.forEach((size, n) => { worst = Math.max(worst, was[n] - size); }); if (now[0] > 0 && now[0] < 0.999) { took += 1; like *= Math.exp(-8 / 60); off = Math.max(off, Math.abs(now[0] - like)); } was = now; });
    check("nothing vanishes at a stroke: it shrinks away in about half a second", all.length === 20 && all.every((one) => one.gone) && worst < 0.2 && took > 24 && took < 36, all.filter((one) => one.gone).length + " of " + all.length + " gone, in " + took + " pictures, at most " + (worst * 100).toFixed(0) + " % of its size from one to the next"); check("as fast as in the places that do it themselves", took > 0 && off < 0.01, off.toFixed(4)); }
  put(20, 13, 5.2); { const all = there(); let n = 0; while (n++ < 480 && all.every((one) => large(one) > 0.5)) play(1); const small = all.filter((one) => !one.gone).map(large), before = all.filter((one) => one.gone).length; for (const way of [2, -2]) litter.stir(13, 5.2, 2, 0, way, 1); const kicked = all.filter((one) => one.awake), rest = all.filter((one) => !one.awake); play(2); const back = kicked.map(large); play(60);
    check("what is kicked while it shrinks is as large as before", !before && kicked.length > 2 && rest.length > 2 && Math.max(...small) < 0.6 && back.every((size) => Math.abs(size - 1) < 0.001), kicked.length + " of " + all.length + " kicked at " + (Math.max(0, ...small) * 100).toFixed(0) + " %, then " + (Math.min(...back) * 100).toFixed(0) + " %"); check("and stays, while the others go", rest.every((one) => one.gone) && kicked.every((one) => !one.gone && Math.abs(large(one) - 1) < 0.001), rest.filter((one) => one.gone).length + " of " + rest.length + " gone, " + kicked.filter((one) => !one.gone).length + " of " + kicked.length + " stay");
    play(600); check("it gets all of its time again, and then it goes as well", lies() === "0 0 21", lies()); }
  put(20, 13, 5.2); { const all = there(), own = all.filter((one, n) => n % 2); own.forEach((one) => { one.fading = 1; }); play(600); check("what a place has marked itself is left to it", all.every((one) => one.gone !== own.includes(one)) && own.every((one) => one.fading === 1), all.filter((one) => one.gone).length + " of " + all.length + " gone, " + own.filter((one) => !one.gone).length + " of " + own.length + " marked ones there"); litter.keep((one) => !own.includes(one)); }
  put(20, 13, 5.2); { const all = there(); let n = 0; while (n++ < 480 && all.every((one) => large(one) > 0.5)) play(1); const woken = all.filter((one) => !one.gone).slice(0, 5); woken.forEach((one) => { one.awake = true; one.vy = 3; litter.moving.push(one); }); play(4); const free = woken.map((one) => one.gone || !one.mesh.userData.free.includes(one.index)), size = woken.map(large); play(60);
    check("a piece that its place wakes while it shrinks is as large as before and stays", woken.length === 5 && free.every(Boolean) && size.every((one) => Math.abs(one - 1) < 0.001) && woken.every((one) => !one.gone), size.map((one) => (one * 100).toFixed(0) + " %").join(" ")); litter.keep((one) => !woken.includes(one)); }
  { const fade = litter.fade, before = HOME.live.floor.sum; delete litter.fade; let threw = ""; try { play(180); } catch (error) { threw = error.message; } check("a place whose litter is its own and knows no fading is played as well", !threw && Number.isFinite(before), threw); litter.fade = fade; }
  put(40, 13, 5.2); put(40, -12.9, 4.4); litter.keep((one) => one.z > 3.4 && Math.abs(one.x) > 11.4); check("a round with something behind a wall is still open", !ended() && litter.much > 0); play(1800); await null; check("and ends all the same", ended() && posts.find(([what]) => what === "report" && true) !== undefined, ended() ? "" : "what is left: " + lies());
}
{
  // Many pieces at once: what this costs, and that nothing is left hanging in the air
  const { litter, floor } = HOME.live; floor.wipe(0, 0, 60); litter.clear(); let lots = 0; for (const [kind, many] of [["corn", 460], ["feather", 260], ["confetti", 520]]) for (let n = 0; n < many; n++) if (litter.add(kind, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4)) lots += 1;
  const high = () => { const under = new Map(); let hangs = 0; litter.keep((one) => { const key = one.kind + " " + one.cell, n = under.get(key) || 0; under.set(key, n + 1); if (one.level > Math.floor(n / 3)) hangs += 1; return true; }); return hangs; };
  check("heaps are made", lots > 1200 && high() === 0, lots + " pieces, " + high() + " hang"); let half = 0; litter.keep((one) => one.x + one.z > 0.1 * ++half % 2); check("what lay on something that is taken away comes down with it", litter.left > 300 && litter.left < lots && high() === 0, litter.left + " left, " + high() + " hang");
}
{
  // A round that goes on: the first thing its place hears is how clean it is already
  const { floor } = HOME.live; HOME.live.place.dirty(); floor.wipe(-6, 0, 9); const pack = floor.pack(); heard.length = 0; wants = []; await run(HOME.start(THREE, options(state("second", { snapshot: pack, elapsed: 60 }))));
  const share = heard.map((now) => now.share); check("a round that goes on tells its place at once how clean it is", share.length > 5 && share[0] > 0.2 && share[0] < 0.95 && share.every((one) => Math.abs(one - share[0]) < 0.02), share[0]);
}

// ── Station Shine, played ───────────────────────────────────────────────────────────────────────────────────────────────────
{
  const near = () => spots(SHINE.live.kit.scene, 40);             // not the ships far out, which come when they like
  for (const deck of ["cargo", "candy", "reactor", "music"]) {      // the belt and the crane, the lollipops, the plasma, the loudspeakers; the heart is in all of them
    const began = Date.now(); wants = []; clock = 10000; const game = await run(SHINE.start(THREE, options(state(deck)))); game.open(); play(30);
    const heat = (much, pictures, look) => { game.event({ effect: "heat", heat: much }); play(pictures, look); };
    const even = strides((look, cut) => { heat(0, 70, look); cut(); heat(1, 0); play(80, null, 50); heat(1, 70, look); }, near); clock += HOURS; play(9); const late = strides((look) => { heat(0, 110, look); heat(1, 110, look); }, near);
    compare("Station Shine, " + deck + ": everything moves after three hours as at an even pace, however high the gifts drive it", even, late); if (loud) console.log("     " + (Date.now() - began) + " ms");
  }
}
console.log(failed ? failed + " checks failed" : "all checks passed");
process.exit(failed ? 1 : 0);
