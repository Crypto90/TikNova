/* Checks of VacuumAdventure's places (static/js/games/home_*.js), run by tests/test_play3d.py with Node. Every place is put together the
   way the game does it, in all three sizes and with the real sizes of its models, but without a picture: the start is free, the robot reaches
   nearly all of the floor and all the dirt, nothing loose stands inside something firm, and nothing is nowhere. Then the round is
   played: auto mode takes its lanes, with the loose things in its way, down to the last crumbs, which the finale takes. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import * as C from "cannon-es";
import * as geometry from "three/addons/utils/BufferGeometryUtils.js";
import * as Firm from "./home_firm.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), read = (file) => fs.readFileSync(path.join(root, file), "utf8");
let clock = 1000, failed = 0;
performance.now = () => clock;                                    // the game goes by the clock: here it runs as fast as it can be counted
const check = (name, ok, detail) => { if (!ok) failed += 1; if (!ok || process.argv.includes("-v")) console.log((ok ? "ok   " : "FAIL ") + name + (detail ? "  (" + detail + ")" : "")); };

// A canvas that takes every stroke and shows nothing.
const pen = () => new Proxy({}, { get: (own, name) => name in own ? own[name] : name === "measureText" ? () => ({ width: 10 }) : name === "createImageData" || name === "getImageData" ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : () => ({ addColorStop() {} }), set: (own, name, value) => { own[name] = value; return true; } });
const document = { createElement: () => { const g = pen(); return { width: 1, height: 1, style: {}, getContext: () => g, addEventListener() {} }; }, body: {} };
globalThis.document = document; globalThis.getComputedStyle = () => ({ fontFamily: "sans-serif" });
const window = globalThis.window = { P3: null, HOME: {}, SFX: null, devicePixelRatio: 1, addEventListener() {} };
new Function("window", "document", read("static/js/play3d.js"))(window, document);
window.P3.geometry = geometry;
const P3 = window.P3, page = read("templates/overlays/home.html"), parts = [...page.match(/for part in \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
// The levels that are sold lie in paid/home, on the owner's computer only (scripts/home_levels.py). Every place is built with exactly what its pack holds: a file that is missing in the list is missing here.
const sold = fs.existsSync(path.join(root, "paid/home/levels.json")) ? JSON.parse(read("paid/home/levels.json")).levels : {};
let HOME, own = [];
const load = (key) => {
  HOME = window.HOME = {}; own = sold[key] || [];
  for (const part of parts) new Function("window", "document", read("static/js/games/home_" + part + ".js"))(window, document);
  for (const file of own) if (file.startsWith("js/")) new Function("window", "document", read("paid/home/" + file.replace(".kit.js", ".js")))(window, document);
};
/** Where a surface or a model lies: with the app, or in the pack of the level that is being built. */
const lies = (name) => { const free = "static/models/home/" + name; if (fs.existsSync(path.join(root, free))) return free; if (own.includes(name)) return "paid/home/" + name; throw new Error("missing: " + name); };
load("");
const game = read("static/js/games/home.js"), number = (what) => { const found = game.match(what); if (!found) throw new Error("home.js was rebuilt, find this again: " + what); return new Function("return " + found[1])(); };
const MUCH = number(/MUCH = (\{.*?\})/), PACE = number(/PACE = (\{.*?\})/), LAST = number(/dirt\(\) <= full \* ([\d.]+)/), BUDGET = number(/clean\(bx, bz, rider\.heading, r, (\d+) \* dt/);

const library = {
  models: { loadAsync: async (file) => ({ scene: Firm.model(path.join(root, lies("things/" + path.basename(file)))) }) },
  pictures: { loadAsync: async (file) => { lies(file.replace(/^\/static\/models\/home\//, "")); return new THREE.Texture(); } },
};
const LOOKS = new Proxy({}, { get: (own, name) => own[name] || (own[name] = new THREE.MeshPhysicalMaterial()) });      // the paint of a robot
const uniform = (value) => ({ value }), sun = new THREE.DirectionalLight();
const sky = { light: sun, sun: uniform(new THREE.Vector3(0.4, 0.8, 0.3)), shine: uniform(new THREE.Vector3(1, 1, 1)), around: uniform(new THREE.Vector3(1, 1, 1)), night: 0, dusk: 0.4, hour: 18 };
const quiet = { run() {}, hit() {}, liquid() {}, ear() {}, stop() {} };
/** Which way the pictures travel over the surfaces they lie on, in the place and not on the picture: chocolate once ran up its fountain, because a turned shape (LatheGeometry) counts from its first point and a sheet (PlaneGeometry) from its foot.
    before, after: two moments a twentieth of a second apart (a picture may jump back by its whole width meanwhile) → [{ what, steep: how much of it stands upright (0 to 1), up: how fast it rises there, along: [x, y, z] all over }] */
const flowing = (scene, before, after) => {
  const all = [], found = []; scene.updateMatrixWorld(true); before();
  scene.traverse((part) => { if (!part.isMesh || !part.geometry.attributes.uv) return; for (const m of [part.material].flat()) for (const key of m ? Object.keys(m) : []) if (m[key] && m[key].isTexture) all.push({ part, picture: m[key], key, x: m[key].offset.x, y: m[key].offset.y }); });
  after(); const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), way = new THREE.Vector3();
  for (const one of all) {
    const t = one.picture, went = (now, then) => { const d = now - then; return (d - Math.round(d)) / 0.05; }, du = -went(t.offset.x, one.x) / (t.repeat.x || 1), dv = -went(t.offset.y, one.y) / (t.repeat.y || 1); if (Math.abs(du) + Math.abs(dv) < 1e-4) continue;
    const g = one.part.geometry, p = g.attributes.position, uv = g.attributes.uv, ix = g.index, many = ix ? ix.count : p.count, at = (i) => ix ? ix.getX(i) : i; let area = 0, steep = 0, up = 0; const along = [0, 0, 0];
    for (let i = 0; i + 2 < many; i += 3) {
      const [i0, i1, i2] = [at(i), at(i + 1), at(i + 2)]; a.fromBufferAttribute(p, i0).applyMatrix4(one.part.matrixWorld); b.fromBufferAttribute(p, i1).applyMatrix4(one.part.matrixWorld).sub(a); c.fromBufferAttribute(p, i2).applyMatrix4(one.part.matrixWorld).sub(a);
      const u1 = uv.getX(i1) - uv.getX(i0), v1 = uv.getY(i1) - uv.getY(i0), u2 = uv.getX(i2) - uv.getX(i0), v2 = uv.getY(i2) - uv.getY(i0), d = u1 * v2 - u2 * v1, size = n.crossVectors(b, c).length() / 2; if (Math.abs(d) < 1e-12 || size < 1e-9) continue;
      const k1 = (du * v2 - dv * u2) / d, k2 = (dv * u1 - du * v1) / d; way.set(0, 0, 0).addScaledVector(b, k1).addScaledVector(c, k2); n.normalize(); area += size; along[0] += way.x * size; along[1] += way.y * size; along[2] += way.z * size; if (Math.abs(n.y) < 0.7) { steep += size; up += way.y * size; }
    }
    if (area) found.push({ what: (one.part.name || one.part.geometry.type) + " at " + a.setFromMatrixPosition(one.part.matrixWorld).toArray().map((v) => v.toFixed(1)).join(" ") + " (" + one.key + ")", steep: steep / area, up: steep ? up / steep : 0, along: along.map((v) => v / area) });
  }
  return found;
};
/** Runs a generator the way P3.build does. */
const run = async (steps) => { let step = steps.next(); while (!step.done) step = steps.next(step.value && step.value.then ? await step.value : undefined); return step.value; };

const words = process.argv.slice(2).filter((word) => !word.startsWith("-")), wanted = words.filter((word) => !(word in MUCH)), sizes = Object.keys(MUCH).filter((size) => !words.some((word) => word in MUCH) || words.includes(size));      // names of places: only those; small, medium, large: only these sizes; -v: more about each; -m: a map of it (# stands there, x is out of reach), and of what is left (o and : dust, 1 to 9 and + pieces); -f: only what stands firm and the balls that fall on it, no round; -w with it: why, for each ball; -o: as if HOME.firm did not exist
for (const key of [...HOME.ORDER, ...Object.keys(sold).filter((name) => !HOME.ORDER.includes(name))].filter((name) => (!wanted.length || wanted.includes(name)) && (HOME.PLACES[name] || sold[name]))) for (const size of sizes) {
  load(key);
  const name = key + ", " + size + ": ", kit = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 900), fine: true, tall: false, over: { x: 1, y: 1 }, lead: 0, renderer: { domElement: { height: 720 }, toneMappingExposure: 1, shadowMap: {}, getRenderTarget: () => null, setRenderTarget: () => {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor: () => {}, clear: () => {}, render: () => {} } };
  const site = HOME.site(THREE, { kit, C, sky, extras: null, sound: quiet, library, seed: 4711, much: MUCH[size], taken() {} });
  const place = await run(HOME.PLACES[key](site)), { floor, litter, world, start, nav } = place;
  site.again(20261222); place.dirty(); if (place.ready) place.ready(); const built = place.bodies.loose.filter((one) => one.body.sleepState === C.Body.SLEEPING).map((one) => [one.body, one.body.position.clone(), one.body.quaternion.clone()]), shaped = []; HOME.firm.look = (t, floors, parts) => shaped.push({ t, floors, parts }); const began = process.hrtime.bigint(), looked = process.argv.includes("-o") ? { looked: 0, kept: 0, ms: 0 } : await run(HOME.firm(THREE, C, place, site)); looked.ms = Number(process.hrtime.bigint() - began) / 1e6;
  const dirt = () => floor.sum + litter.much, full = dirt();
  const lacks = [["swept", "step", "shadows", "listen", "tour", "ground", "clack", "dirty"].filter((part) => typeof place[part] !== "function"), ["mode", "width", "depth", "high", "door", "hours", "glow", "speed", "wet", "around", "cushions", "bodies", "eye", "probe"].filter((part) => place[part] === undefined && !(["cushions", "probe"].includes(part) && place.lawn))].flat();
  check(name + "it has all that the game asks for", !lacks.length, lacks.join(", ") || "nothing is missing");
  let nowhere = 0; site.root.traverse((part) => { if (![part.position.x, part.position.y, part.position.z, part.scale.x, part.quaternion.w].every(Number.isFinite)) nowhere += 1; });
  check(name + "everything in it is somewhere", nowhere === 0, nowhere + " are nowhere");
  check(name + "the start is free", P3.gap(world, start.x, start.z) > 1.5, P3.gap(world, start.x, start.z).toFixed(2) + " m");
  check(name + "helpers can come in at the door", P3.gap(world, place.door[0], place.door[1]) > 0.7 && place.reach(place.door[0], place.door[1]), P3.gap(world, place.door[0], place.door[1]).toFixed(2) + " m");
  let open = 0, out = 0;                              // a strip of a hand's width along every edge does not count: no round robot gets there
  for (let x = -place.width / 2; x < place.width / 2; x += 0.25) for (let z = -place.depth / 2; z < place.depth / 2; z += 0.25) { if (P3.gap(world, x, z) <= 0.5) continue; open += 1; if (!place.reach(x, z)) out += 1; }
  check(name + "the brushes reach nearly all of the floor", place.reach.found && out / open < 0.05, (out / open * 100).toFixed(1) + " % is out of reach");
  if (process.argv.includes("-m")) for (let z = -place.depth / 2 + 0.25; z < place.depth / 2; z += 0.5) { let line = ""; for (let x = -place.width / 2 + 0.125; x < place.width / 2; x += 0.25) line += P3.gap(world, x, z) <= 0.02 ? "#" : place.reach(x, z) ? "." : "x"; console.log(line); }
  let lost = 0; litter.keep((one) => { if (!place.reach(one.x, one.z)) lost += litter.KINDS[one.kind].much; return true; });
  check(name + "next to no dirt lies where the brushes cannot reach", lost < full * LAST * 0.4, (lost / full * 100).toFixed(2) + " %");
  const buried = place.bodies.loose.filter((one) => one.body.position.y < 1.5 && P3.gap(world, one.body.position.x, one.body.position.z) < 0.1), near = place.bodies.loose.filter((one) => Math.hypot(one.body.position.x - start.x, one.body.position.z - start.z) < 1.6);
  check(name + "nothing loose stands inside something firm or at the start", !buried.length && !near.length, buried.concat(near).map((one) => one.body.position.x.toFixed(1) + " " + one.body.position.z.toFixed(1)).join(", "));

  const low = Firm.hollow(C, place); check(name + "the ground the physics know is nowhere above the one that is seen", low.deep < 0.12, low.deep.toFixed(2) + " at " + low.at); const wrong = Firm.misplaced(C, place); check(name + "what stands firm is where the physics look for it", !wrong.length, wrong.length + " are not");
  const sight = Firm.seen(place, site.root), lay = place.bodies.loose.map((one) => [one, one.body.position.clone()]), rests = { x: start.x, z: start.z, heading: 0, vx: 0, vz: 0, speed: 0 }; let pushed = 0;
  for (let n = 0; n < 100; n++) { const was = place.bodies.loose.map((one) => one.body.position.clone()); place.bodies.step(1 / 40, rests); place.bodies.loose.forEach((one, k) => { pushed = Math.max(pushed, Math.hypot(one.body.position.x - was[k].x, one.body.position.z - was[k].z)); }); }
  const fell = built.filter(([b, p, q]) => place.bodies.loose.some((one) => one.body === b) && (b.position.distanceTo(p) > 0.7 || 2 * Math.acos(Math.min(1, Math.abs(b.quaternion.x * q.x + b.quaternion.y * q.y + b.quaternion.z * q.z + b.quaternion.w * q.w))) > 0.6)); check(name + "nothing that was set up has fallen over before the round begins", !fell.length, fell.length + " of " + built.length + ": " + fell.slice(0, 4).map(([, p]) => p.x.toFixed(1) + " " + p.z.toFixed(1)).join("; "));
  const went = lay.filter(([one, p]) => one.body.position.distanceTo(p) > 1.5); check(name + "what is loose lies still until somebody comes", !went.length && pushed < 0.2, went.map(([one, p]) => ["x", "y", "z"].map((n) => p[n].toFixed(1)).join(" ") + " to " + ["x", "y", "z"].map((n) => one.body.position[n].toFixed(1)).join(" ")).join("; ") + ", at most " + pushed.toFixed(2) + " at once");
  // Balls from above on everything firm, and thrown the way gifts are: they lie on what one sees, and nowhere else. (The things are the same for every amount of dirt: once is enough.)
  const only = process.argv.includes("-f"); if (only || size === sizes[0]) {
    const groups = place.bodies.loose.map((one) => [one.body, one.body.collisionFilterGroup]); groups.forEach(([b]) => { b.collisionFilterGroup = 4; });      // what lies about is not in their way
    const all = Firm.things(place, site.low); all.forEach(([t, y0]) => sight.stand(t, y0)); const same = Firm.compare(C, place, sight, all);
    if (process.env.GRID) for (const at of process.env.GRID.split(";")) console.log(Firm.grid(C, place, sight, all, shaped, ...at.trim().split(" ").map(Number)));
    const bare = [...place.world.rounds, ...place.world.boxes].filter((o) => Math.abs(o.x) < place.width / 2 && Math.abs(o.z) < place.depth / 2 && !place.bodies.firm.some((one) => one.of === o) && !shaped.some((one) => one.t.of === o)); check(name + "whatever stops the robot also stops what is thrown", !bare.length, bare.map((o) => o.x.toFixed(1) + " " + o.z.toFixed(1)).join(", "));
    check(name + "what stands firm is as high as what one sees", !same.high.length && !same.short.length && (same.many || !all.length), same.high.length + " spots too high: " + same.high.slice(0, 4).join("; ") + " | " + same.short.length + " where something is missing: " + same.short.slice(0, 4).join("; ") + " | of " + same.many);
    check(name + "its sides are closed where one sees a side", !same.open.length && (same.rays || !all.some(([t, y0]) => !t.r && y0 === undefined)), same.open.length + " open: " + same.open.slice(0, 4).join("; ") + " | of " + same.rays);
    const d = { ...Firm.drop(C, place, sight, site.low), toss: Firm.toss(C, P3, place, sight) }; groups.forEach(([b, group]) => { b.collisionFilterGroup = group; });
    check(name + "nothing lies in the air", d.hang.length <= 1 + d.many * 0.01, d.hang.length + " of " + d.many + ": " + d.hang.slice(0, 4).join("; "));
    check(name + "nothing sinks into what one sees", d.through.length <= 1 + d.many * 0.01, d.through.length + " of " + d.many + ": " + d.through.slice(0, 4).join("; "));
    check(name + "nothing is thrown out of anything", d.jump.length <= 1, d.jump.length + " of " + d.many + ": " + d.jump.slice(0, 4).join("; "));
    check(name + "what gifts throw bounces off nothing that is not there", d.toss.air.length <= 2 && d.toss.out.length <= 1, d.toss.air.concat(d.toss.out).slice(0, 4).join("; "));
    if (only) { console.log(JSON.stringify({ key, looked, bodies: place.bodies.space.bodies.length, parts: place.bodies.space.bodies.reduce((n, b) => n + b.shapes.length, 0), went: went.length, pushed, ...d })); if (process.argv.includes("-w")) for (const line of same.high.concat(same.short)) console.log("  height  " + line.padEnd(44) + Firm.why(place, sight, shaped, line.replace(" ", " 0 ")));
      if (process.argv.includes("-w")) for (const line of d.toss.air) console.log("  air     " + line.padEnd(44) + Firm.why(place, sight, shaped, line)); for (const kind of ["hang", "through", "jump"]) for (const line of d[kind]) console.log("  " + kind.padEnd(8) + line.padEnd(34) + Firm.why(place, sight, shaped, line)); site.away(); continue; }
  }

  // The round, with nobody at the keys.
  const rider = Object.assign(P3.Rider(Object.assign({ radius: 0.98, speed: place.speed * PACE[size], turn: 2.6, grip: 9, pivot: true, shape: HOME.SHAPE }, place.drive || {})), { x: start.x, z: start.z, heading: start.heading });
  const lanes = P3.Lanes(floor, world, nav, { shape: HOME.SHAPE, width: place.width, depth: place.depth, speed: place.speed, turn: 2.6, brush: HOME.BRUSH, round: true }), told = { cut: 0, party: 0, wild: 0, storm: 0, share: 0, rider, up: 0, moves: 0, work: 0, fast: 0, ride: null };
  const ride = HOME.RIDES[place.mode] ? HOME.RIDES[place.mode](THREE, LOOKS) : null, carries = new THREE.Group(); if (ride) carries.add(ride.under, ride.on); told.ride = ride;      // what the robot puts on here throws the dirt out as it does in the game
  let t = 0, deepest = 0, where = [0, 0], still = 0, longest = 0, turns = 0;
  const DT = 1 / 40, MOST = Number((process.argv.find((word) => word.startsWith("-s")) || "").slice(2)) || 700;                     // enough for the largest place: which way it takes hangs on small things, the large cinema needs between 500 and 650 s
  for (let frame = 0; t < MOST && dirt() > full * LAST; frame++) {
    t += DT; clock += DT * 1000;
    if (frame % 16 === 0) nav.survey();
    const way = lanes.step(clock, DT, rider), sin = Math.sin(rider.heading), cos = Math.cos(rider.heading);
    const bx = rider.x + sin * HOME.BRUSH.z, bz = rider.z + cos * HOME.BRUSH.z, took = floor.clean(bx, bz, HOME.BRUSH.r, BUDGET * DT * Math.max(1, (place.speed || 4.2) / 4.5)); if (took > 0) place.swept(bx, bz, rider.heading, HOME.BRUSH.r, took, rider, 1);
    if (ride && frame % 40 === 0) { carries.position.set(rider.x, 0, rider.z); carries.rotation.y = rider.heading; carries.updateMatrixWorld(true); ride.step(DT, { speed: Math.hypot(rider.vx, rider.vz), steer: way.steer, work: took > 0 ? 1 : 0, time: t, way: 0, aim: 0 }); }
    rider.boost = 1; for (let k = 0; k < 2; k++) rider.step(DT / 2, way.throttle, way.steer, world);
    litter.step(DT, rider, 1); place.bodies.step(DT, rider); if (frame % 40 === 0) place.step(DT, t, told);
    if (frame % 1200 === 0 && process.argv.includes("-t")) console.log("     " + Math.round(t) + " s: " + (dirt() / full * 100).toFixed(1) + " % left, floor " + floor.sum.toFixed(0) + ", litter " + litter.much.toFixed(0) + ", at " + rider.x.toFixed(1) + " " + rider.z.toFixed(1) + ", " + lanes.what);
    { const deep = P3.gap(world, rider.x, rider.z) - 0.98; if (deep < deepest) { deepest = deep; where = [rider.x, rider.z]; } } turns += Math.abs(way.steer) * DT;
    if (Math.hypot(rider.vx, rider.vz) + Math.abs(way.steer) < 0.05) still += DT; else { longest = Math.max(longest, still); still = 0; }
  }
  if (process.argv.includes("-m") && dirt() > full * LAST) { console.log("     left: floor " + floor.sum.toFixed(0) + ", litter " + litter.much.toFixed(0) + ", of it asleep in " + lanes.what); const lies = new Map(); litter.keep((one) => { const at = Math.floor((one.x + place.width / 2) * 2) + "," + Math.floor(one.z + place.depth / 2); lies.set(at, (lies.get(at) || 0) + 1); return true; }); for (let z = -place.depth / 2 + 0.5; z < place.depth / 2; z += 1) { let line = ""; for (let x = -place.width / 2 + 0.25; x < place.width / 2; x += 0.5) { let any = 0; for (const dx of [-0.1, 0.1]) for (const dz of [-0.4, -0.15, 0.15, 0.4]) any = Math.max(any, floor.at(x + dx, z + dz)); const many = lies.get(Math.floor((x + place.width / 2) * 2) + "," + Math.floor(z + place.depth / 2)); line += many ? (many > 9 ? "+" : String(many)) : P3.gap(world, x, z) <= 0.02 ? "#" : any > 0.3 ? "o" : any > 0.02 ? ":" : "."; } console.log(line); } }
  check(name + "auto mode cleans it to the last crumbs", dirt() <= full * LAST, (dirt() / full * 100).toFixed(1) + " % left after " + Math.round(t) + " s");
  check(name + "it drives through nothing", deepest > -0.12, deepest.toFixed(3) + " m at " + where.map((n) => n.toFixed(1)).join(" "));
  check(name + "it never stands about", longest < 5, longest.toFixed(1) + " s");
  const gone = place.bodies.loose.filter((one) => { const p = one.body.position; return !Number.isFinite(p.x) || p.y < -1 || Math.abs(p.x) > place.width / 2 + 1 || Math.abs(p.z) > place.depth / 2 + 1; });
  check(name + "nothing loose has left the place", !gone.length, gone.map((one) => one.body.shapes[0].constructor.name + " at " + ["x", "y", "z"].map((n) => one.body.position[n].toFixed(1)).join(" ")).join("; "));
  for (const at of [0, 7, 19]) { const eye = place.tour(at); check(name + "the round of the camera stays inside, " + at + " s", eye.every(Number.isFinite) && Math.abs(eye[0]) < place.width / 2 - 1 && Math.abs(eye[2]) < place.depth / 2 - 1); }
  const flows = flowing(site.root, () => place.step(DT, t, told), () => place.step(DT, t + 0.05, told)), rises = flows.filter((one) => one.steep > 0.3 && one.up > 0.05);
  check(name + "nothing flows upwards", !rises.length, rises.map((one) => one.what + " by " + one.up.toFixed(2) + " a second").join("; ")); if (process.argv.includes("-v")) flows.forEach((one) => console.log("     a moving picture on " + one.what + ": " + (one.steep > 0.3 ? "up " + one.up.toFixed(2) : "along " + one.along.map((n) => n.toFixed(2)).join(" ")) + " a second"));
  if (process.argv.includes("-v")) console.log("     " + Math.round(t) + " s, " + Math.round(full) + " of dirt, " + place.bodies.loose.length + " loose things");
  // What gifts bring in this place is there: its rain, its drink, what gets into the brushes, what is thrown, what the helpers wear, its weather.
  const gifts = Object.assign({}, HOME.GIFTS, place.gifts || {}), fails = [], tries = (what, run) => { try { if (!run()) fails.push(what); } catch (error) { fails.push(what + " (" + error.message + ")"); } };
  for (const kind of new Set([...gifts.rain, gifts.burst[0], gifts.confetti, ...gifts.drops])) tries("litter " + kind, () => litter.KINDS[kind] && litter.add(kind, start.x, start.z, { y: 3, vx: 0, vy: 0, vz: 0 }));
  tries("drink " + gifts.drink, () => HOME.DRINKS[gifts.drink](THREE).item); tries("jam " + gifts.jam, () => HOME.jam(THREE, gifts.jam).group.children.length); if (gifts.toss !== "cushion") tries("toss " + gifts.toss, () => { const made = HOME.TOSS[gifts.toss](THREE, Math.random); return made.item && (made.r || made.half); });
  if (gifts.crew) tries("crew " + gifts.crew, () => HOME.CREW[gifts.crew]); for (const kind of [gifts.dark, gifts.feast && gifts.feast.murk]) if (kind) tries("weather " + kind, () => HOME.MURK[kind]);
  check(name + "all that its gifts bring is there", !fails.length, fails.join(", "));
  site.away();
  check(name + "nothing of it is left when it is taken down", !kit.scene.children.length, kit.scene.children.length + " left");
}
console.log(failed ? failed + " checks failed" : "all checks passed");
process.exit(failed ? 1 : 0);
