/* Checks of the controllers on a page (static/js/pad.js, static/js/games/home_feel.js, home_touch.js, shine_feel.js), run by tests/test_pads.py with Node: a
   made-up server and a made-up browser, and a clock that only moves when a check says so. Chance is made up as well: grains rattle at random, and with
   real dice a check at the edge of what a hand feels failed in one of six runs, and with it a release. Other dice: PAD_SEED=2 node tests/pad_check.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed += 1; console.log((ok ? "ok   " : "FAIL ") + name + (detail !== undefined && !ok ? "  (" + JSON.stringify(detail) + ")" : "")); };
const PS5 = { id: 7, name: "DualSense", kind: "ps5", labels: ["cross", "circle", "square", "triangle"], link: "cable", battery: 80, shakes: true, trigger_shakes: false, heavy: true, shines: true };
const XBOX = { id: 8, name: "Xbox", kind: "xbox", labels: ["A", "B", "X", "Y"], link: "", battery: null, shakes: true, trigger_shakes: false, heavy: false, shines: false };
const CONFIG = { on: true, feel: "strong", triggers: true, flip: false };

/** Math as the page sees it, with dice that fall the same way in every run */
function dice() {
  let seed = Number(process.env.PAD_SEED || 1);
  const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return Object.create(Math, { random: { value: random } });
}

/** The levels that came after the app bring what is felt there themselves (HOME.FEEL.places.<level> in their own script). They are sold: paid/ is never in the repository. */
const PAID = path.join(root, "paid/home/js"), FRESH = (fs.existsSync(PAID) ? fs.readdirSync(PAID) : []).map((name) => fs.readFileSync(path.join(PAID, name), "utf8")).filter((text) => /HOME\.FEEL\.places\.\w+ = /.test(text)), BROUGHT = FRESH.flatMap((text) => [...text.matchAll(/HOME\.FEEL\.places\.(\w+) = /g)].map((one) => one[1]));

/** A page of its own: { PAD, HOME, P3, pad, said, frame(n), server(event, data), now, browser: { front, pads } } */
function page(options = {}) {
  const world = { now: 1000, said: [], heard: {}, frames: [], timers: [], browser: { front: true, pads: [] }, listeners: {} };
  const window = { addEventListener: (name, run) => (world.listeners[name] ||= []).push(run) };
  const document = { hasFocus: () => world.browser.front, activeElement: null };
  const names = { window, document, Math: dice(), performance: { now: () => world.now }, navigator: { getGamepads: () => world.browser.pads }, requestAnimationFrame: (run) => world.frames.push(run), setInterval: (run, ms) => world.timers.push([run, ms, world.now + ms]), clearInterval: () => {} };
  for (const file of ["static/js/pad.js", "static/js/play3d.js", "static/js/games/home_feel.js", "static/js/games/home_touch.js", "static/js/games/shine_feel.js"]) new Function(...Object.keys(names), fs.readFileSync(path.join(root, file), "utf8"))(...Object.values(names));
  const tables = new Proxy(window.HOME, { get: (all, name) => (all[name] === undefined && /^[A-Z]+$/.test(String(name)) ? (all[name] = {}) : all[name]) }), theirs = { ...names, window: Object.assign(Object.create(window), { HOME: tables }) };      // (the tables this page does not have are empty)
  for (const text of FRESH) new Function(...Object.keys(theirs), text)(...Object.values(theirs));
  for (const name of BROUGHT) if (!window.HOME.FEEL.places[name]) try { tables.PLACES[name]({}).next(); } catch { /* it fills its tables first and then finds no room to build in */ }
  Object.assign(world, { window, document, PAD: window.PAD, HOME: window.HOME, SHINE: window.SHINE, P3: window.P3 });
  world.fire = (name, event = {}) => (world.listeners[name] || []).forEach((run) => run(event));
  world.server = (event, data) => (world.heard[event] || []).forEach((run) => run(data));
  world.frame = (count = 1, each) => { for (let n = 0; n < count; n++) { world.now += 16; if (each) each(n); world.frames.splice(0).forEach((run) => run(world.now)); world.timers.forEach((timer) => { if (world.now >= timer[2]) { timer[2] += timer[1]; timer[0](); } }); } };
  world.pad = window.PAD.open({ say: (what, data) => world.said.push([what, data, world.now]), hear: (what, run) => (world.heard[what] ||= []).push(run), table: options.table === undefined ? window.HOME.FEEL : options.table, always: options.always });
  world.felt = () => world.said.filter((one) => one[0] === "pad_feel").map((one) => one[1]);
  world.join = (pad, config = {}, hand = true) => {      // hand: somebody has it in their hands; false: it is only connected
    world.server("pad_state", { config: { ...CONFIG, ...config }, library: "3.4.22", pads: pad ? [pad] : [], used: pad ? pad.id : null }); world.frame(); if (pad && hand) Object.assign(world.pad, { used: true, hand: Infinity }); };
  world.hold = (axes, down = []) => { world.server("pad_now", { axes: [...axes, 0, 0, 0, 0, 0, 0].slice(0, 6), down }); world.frame(); };
  return world;
}
const heavy = (one, n) => (one && one.weights[n] ? Math.max(...one.weights[n].slice(1, one.weights[n][0] === "slope" ? 3 : 2)) : 0);      // how heavy a trigger is at its heaviest point
const buzzes = (one) => one.weights.some((what) => what && what[0] === "buzz");      // a trigger of a DualSense shakes: its motors are silent as long as it does
const most = (list, n) => list.reduce((top, one) => Math.max(top, one.feel[n]), 0);
const mean = (list, n) => list.reduce((sum, one) => sum + one.feel[n], 0) / Math.max(1, list.length), top = (list) => Math.max(most(list, 0), most(list, 1));

{ // ── Steering ──
  const it = page(); it.join(PS5);
  check("the page says that it needs controllers", it.said[0][0] === "pad_here");
  check("nothing is held: nothing is steered", it.pad.steer() === 0 && it.pad.throttle() === 0 && !it.pad.busy());
  it.hold([0.09, -0.2]); check("a stick that does not rest exactly in its middle steers nothing", !it.pad.busy());
  it.hold([1, 0]); check("the stick steers, and does not drive by that", it.pad.steer() === 1 && it.pad.throttle() === 0);
  it.hold([-0.5, 0]); check("half a stick is less than half a turn", it.pad.steer() < -0.15 && it.pad.steer() > -0.5, it.pad.steer());
  it.hold([0, -1]); check("the stick alone drives forward", it.pad.throttle() === 1);
  it.hold([0, 0, 0, 0, 0, 1]); check("the right trigger drives forward", it.pad.throttle() === 1);
  it.hold([0, 0, 0, 0, 1, 0]); check("the left trigger drives back", it.pad.throttle() === -1);
  it.hold([0, 0, 0, 0, 0.5, 0.5]); check("both triggers cancel out", Math.abs(it.pad.throttle()) < 0.01);
  it.hold([1, -1, 0, 0, 0, 1], ["right", "up"]); check("everything at once is no more than everything", it.pad.steer() === 1 && it.pad.throttle() === 1);
  it.hold([], ["left", "down"]); check("the cross steers as well", it.pad.steer() === -1 && it.pad.throttle() === -1);
  const pressed = [], pad = it.pad; pad.press = (button) => pressed.push(button); pad.pressed.start = () => pressed.push("own");
  it.hold([], ["south"]); it.frame(5); it.hold([], ["south", "start"]); it.hold([], []); it.hold([], ["south"]);
  check("a button counts once for every press", pressed.join() === "south,own,south", pressed);
  it.server("pad_now", { axes: [0, 0, 0, 0, 0, 0], down: ["west"] }); it.server("pad_now", { axes: [0, 0, 0, 0, 0, 0], down: [] }); it.frame();
  check("a press that is over before the next frame counts, too", pressed.at(-1) === "west", pressed);
}
{ // ── The keys and the controller together (P3.input, P3.view) ──
  const it = page(), input = it.P3.input(it.pad), done = []; ["Space", "KeyC", "KeyQ", "KeyM", "KeyH"].forEach((key) => { input.pressed[key] = () => done.push(key); });
  const canvas = { style: {}, addEventListener() {} }, view = it.P3.view(canvas, it.pad);
  it.join(PS5); ["south", "west", "north", "back", "east"].forEach((button) => { it.hold([], [button]); it.hold([]); });
  check("the buttons do what the keys do", done.join() === "Space,KeyC,KeyQ,KeyM,KeyH", done);
  it.frame(200); check("hands off: auto mode may take over", input.idle() > 2 && !input.busy(), input.idle());
  it.hold([0, 0, 0, 0, 0, 0.8]); check("a trigger is a hand on it", input.idle() === 0 && input.busy() && input.throttle() > 0.7);
  it.fire("keydown", { code: "KeyA", preventDefault() {} }); it.hold([1]); check("a key and the stick against each other cancel out", input.steer() === 0, input.steer()); it.fire("keyup", { code: "KeyA" });
  it.hold([0, 0, 1, 0]); it.frame(20); const yaw = view.yaw; check("the right stick turns the camera like dragging does", yaw < -0.5 && view.free(), yaw);
  check("turning the camera is not driving", !input.busy());
  it.hold([0, 0, 0, -1]); it.frame(20); const low = view.pitch; check("up looks up", low < -0.2, low);
  it.hold([], ["shoulder_right"]); it.frame(20); const near = view.zoom; it.hold([], ["shoulder_left"]); it.frame(60); check("the shoulders zoom", near < 0.8 && view.zoom > 1, [near, view.zoom]);
  it.hold([], ["stick_right"]); check("the right stick pressed: the camera goes back", view.yaw === 0 && view.zoom === 1);
  it.hold([]); it.join(PS5, { flip: true }); it.hold([0, 0, 0, -1]); it.frame(20); check("the other way round, if somebody likes that", view.pitch > 0.2, view.pitch);
  const key = (code, tagName) => { const from = done.length; let kept = false; it.fire("keydown", { code, target: { tagName }, preventDefault() { kept = true; } }); return [done.length - from, kept]; };
  check("Space on a button of the page belongs to that button, on the game to the game", key("Space", "BUTTON").join() === "0,false" && key("Space", "INPUT").join() === "0,false" && key("Space", "CANVAS").join() === "1,true");
  const plain = it.P3.input(), alone = it.P3.view(canvas); check("without a controller all of it works as before", plain.steer() === 0 && !plain.busy() && !alone.free());
}
{ // ── Only in the hands of somebody ──
  const it = page(); it.join(PS5, {}, false); it.pad.feel.hold(1, 1); it.frame(60);
  check("one that only lies there is not shaken while somebody plays with the keys", it.felt().length === 0, it.felt().at(-1));
  it.hold([0, 0, 0, 0, 0, 1]); it.pad.feel.hold(1, 1); it.frame(); check("picked up it is", it.pad.used && it.felt().at(-1).feel[0] > 0.7);
  it.pad.feel.hold(1, 1); it.fire("pointerdown"); it.frame(); check("a click with the mouse while the trigger is held changes nothing", !it.pad.used && it.felt().at(-1).feel[0] > 0.7);
  it.hold([]); it.fire("keydown", { code: "KeyW" }); it.pad.feel.hold(1, 1); it.frame(); const last = it.felt().at(-1), many = it.felt().length;
  check("back to the keys: it is let go", last.feel.every((part) => part === 0) && last.weights.every((what) => what === null), last); it.pad.feel.hold(1, 1); it.frame(60); check("and hears nothing any more", it.felt().length === many);
  it.hold([0, 0, 0, 0, 0, 1]); it.hold([]); it.pad.feel.hold(1, 1); it.frame(3500, () => it.pad.feel.hold(1, 1)); check("put down it is still felt for a while", it.felt().at(-1).feel[0] > 0.7);
  it.frame(400, () => it.pad.feel.hold(1, 1)); const quiet = it.felt().length, lies = it.felt().at(-1); check("after a minute it falls silent, and its triggers are free", lies.feel.every((part) => part === 0) && lies.weights.every((what) => what === null), lies);
  it.hold([0.02, 0, -0.05]); it.frame(300, () => it.pad.feel.hold(1, 1)); check("and stays so, however much happens and however little its sticks tremble", it.pad.used && it.felt().length === quiet);
  it.hold([0, 0, 0.3]); it.pad.feel.hold(1, 1); it.frame(); check("a light touch and it is back at once", it.felt().length > quiet && it.felt().at(-1).feel[0] > 0.7);
  it.frame(7500, () => it.pad.feel.hold(1, 1)); check("as long as something is held it goes on", it.felt().at(-1).feel[0] > 0.7);
  const card = page({ always: true }); card.join(PS5, {}, false); card.fire("pointerdown"); card.pad.feel.hold(1, 1); card.frame(); check("the card's buttons to try it are clicked with the mouse, and felt all the same", card.felt().at(-1).feel[0] > 0.7);
}
{ // ── What comes a moment later ──
  const it = page(), feel = it.HOME.feel(it.pad), strike = it.pad.feel.strike; let grains = 0; it.join(PS5); it.pad.feel.strike = (...all) => { grains += 1; return strike(...all); };
  const count = (what) => { feel.stop(); it.frame(20); grains = 0; feel.event(what, 1); it.frame(200, () => feel.step(it.now, 0.016, { playing: true, x: 0, z: 0, moves: 0, throttle: 0, work: 0, wet: 0, held: 0, veil: 0, party: 0, wild: 0, light: null })); return grains; };
  feel.place("living", { mode: "robot", gifts: { rain: ["corn"] } }); const pulse = count("pulse"), corn = count("popcorn");
  check("after a deep breath and after popcorn the grains patter down", pulse >= 8 && corn >= 7, [pulse, corn]);
}
{ // ── Only in front, only when it is wanted ──
  const it = page(); let pressed = 0; it.pad.press = () => { pressed += 1; }; it.join(PS5); it.hold([1, 0, 0, 0, 0, 1]);
  it.pad.feel.hold(1, 1); it.frame(); check("it shakes", it.felt().at(-1).feel[0] > 0.7, it.felt().at(-1));
  it.browser.front = false; it.fire("blur"); const last = it.felt().at(-1), many = it.felt().length;
  check("another window in front: everything is let go", last.feel.every((part) => part === 0) && last.weights.every((what) => what === null));
  it.pad.feel.hold(1, 1); it.hold([1, 0, 0, 0, 0, 1], ["south"]); it.frame(10); check("and nothing is steered, pressed or felt there", !it.pad.busy() && pressed === 0 && it.felt().length === many);
  const heres = () => it.said.filter((one) => one[0] === "pad_here").length; it.frame(1900); const then = heres(); it.frame(1000); check("after half a minute the controller is free for another game", heres() === then && then > 10, [then, heres()]);
  it.browser.front = true; it.fire("focus"); it.frame(); check("back again: it asks at once, and a button that was held all along is no press", heres() === then + 1 && pressed === 0 && it.pad.steer() === 1);
  it.join(PS5, { on: false }); it.frame(); const off = it.felt().length; it.pad.feel.hold(1, 1); it.hold([1], ["south"]); it.frame(5);
  check("switched off: nothing is steered, pressed or felt", it.pad.pad === null && !it.pad.busy() && pressed === 0 && it.felt().length === off);
  it.browser.pads = [{ connected: true, mapping: "standard", id: "Xbox", index: 0, timestamp: 1, axes: [1, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 1, pressed: true })) }]; it.frame(400);
  check("and the browser's own way is switched off with it", it.pad.pad === null && !it.pad.busy() && pressed === 0);
  it.browser.pads = []; it.join(PS5); it.pad.awake(false); const slept = it.said.length; it.frame(500); check("asleep it says nothing at all", it.said.length === slept); it.pad.awake(true); it.hold([1]); check("and awake it is back", it.pad.steer() === 1 && it.said.length > slept);
}
{ // ── Names, and which of the two was touched last ──
  const it = page(), said = []; it.pad.changed((pad) => said.push(pad.used)); it.join(PS5, {}, false);
  const names = () => ["south", "east", "west", "north", "back", "start", "shoulder_left", "trigger_right"].map(it.pad.name).join(" ");
  check("a controller that lies there changes no words", !it.pad.used);
  it.hold([0, 0, 0, 0, 0, 1]); check("one that is used does", it.pad.used && said.at(-1) === true); check("PlayStation", names() === "× ○ □ △ Create Options L1 R2", names());
  it.fire("keydown", { code: "KeyX" }); check("a key is pressed: the keys are named again", !it.pad.used && said.at(-1) === false);
  it.join(XBOX); check("Xbox", names() === "A B X Y View Menu LB RT", names());
  it.join({ ...XBOX, id: 9, kind: "switch", labels: ["B", "A", "Y", "X"] }); check("Nintendo: its letters stand elsewhere", names() === "B A Y X − + L ZR", names());
  it.join({ ...XBOX, id: 10, kind: "steam" }); check("Steam", names() === "A B X Y View Menu L1 R2", names());
  it.join({ ...XBOX, id: 11, kind: "other", labels: ["", "", "", ""] }); check("one nobody knows", names() === "A B X Y Back Start L1 R2", names());
}
{ // ── Every ground feels different ──
  const it = page(); it.join(PS5); const feel = it.HOME.feel(it.pad), table = it.HOME.FEEL; let x = 0;
  const drive = (ground, more = {}, frames = 240) => {
    it.frame(12); const from = it.felt().length; let clicks = 0, before = 0;      // the last grains of the ground before are over
    it.frame(frames, () => { if (more.moves !== 0) x += 4.2 * 0.016; if (ground) feel.run(ground, 1); feel.step(it.now, 0.016, { playing: true, x, z: 0, moves: 1, throttle: 1, work: 0.7, wet: 0, held: 0, jam: false, turbo: false, twist: false, quake: false, veil: 0, gust: 0, party: 0, wild: 0, light: null, ...more }); });
    const list = it.felt().slice(from); list.forEach((one) => { if (one.feel[1] > before + 0.15) clicks += 1; before = one.feel[1]; });
    return { low: list.reduce((sum, one) => sum + one.feel[0], 0) / Math.max(1, list.length), high: list.reduce((sum, one) => sum + one.feel[1], 0) / Math.max(1, list.length), top: most(list, 1), clicks, list, weight: heavy(list.at(-1), 1) };
  };
  const coins = drive("home-coins"), snow = drive("home-snow"), corn = drive("home-crunch"), floor = drive("home-floor", { work: 0 }), rug = drive("home-rug", { work: 0 }), syrup = drive("home-syrup");
  check("coins click", coins.top > 0.6 && coins.clicks > 15, { ...coins, list: 0 }); check("snow is soft and deep", snow.low > 0.08 && snow.top < 0.5 && snow.top < coins.top * 0.6, { ...snow, list: 0 });
  check("popcorn crackles, finer than coins", corn.clicks > 12 && corn.top < coins.top, { ...corn, list: 0 }); check("a clean floor is hardly there", floor.low === 0 && floor.high < 0.02, { ...floor, list: 0 });
  check("a carpet is soft under it", !rug.clicks && rug.top < 0.05 && rug.low < snow.low, { ...rug, list: 0 }); check("syrup holds the trigger back more than snow, snow more than a floor", syrup.weight >= snow.weight && snow.weight > floor.weight, [syrup.weight, snow.weight, floor.weight]);
  check("no two grounds are the same", new Set(Object.values(table.runs).map((ground) => JSON.stringify(ground))).size === Object.keys(table.runs).length);
  const still = drive("home-snow", { moves: 0, work: 0 }, 60); check("standing still nothing is felt, however loud the motor runs", still.list.slice(6).every((one) => one.feel[0] === 0), still.list.at(-1));
  const empty = drive(null, { held: 0, work: 0 }), full = drive(null, { held: 1, work: 0 }); check("the trigger gets heavier as the bin fills", full.weight >= empty.weight + 0.35, [empty.weight, full.weight]);
  feel.press(); it.frame(3, () => feel.step(it.now, 0.016, { playing: true, x, z: 0, moves: 0, throttle: 0, work: 0, wet: 0, held: 0, veil: 0, party: 0, wild: 0, light: null })); check("pressed out: a thump, and the trigger is light", it.felt().slice(-3).some((one) => one.feel[0] > 0.5) && it.felt().at(-1).weights[1] === null, it.felt().slice(-3));
  drive(null, {}, 60); const jam = drive("home-floor", { jam: true }, 60); check("jammed: it knocks in the hands", most(jam.list, 0) > 0.1 && jam.list.every((one) => !buzzes(one)), jam.list.at(-1));
  const storm = drive(null, { twist: true }, 60).list, quake = drive(null, { quake: true }, 60).list; check("the big moments are big", most(storm, 0) > 0.4 && most(quake, 0) > 0.6, [most(storm, 0), most(quake, 0)]);
  const wild = drive("home-snow", { wild: 1 }, 960), tame = drive("home-snow", {}, 960); check("the wilder it gets, the more is felt", wild.low > tame.low * 1.1, [wild.low, tame.low]);
  it.frame(12); const near = it.felt().length; feel.hit("home-corn", { x: x + 1, z: 0, gain: 0.6 }, 1); it.frame(); const close = most(it.felt().slice(near), 1); it.frame(12); const then = it.felt().length; feel.hit("home-corn", { x: x + 12, z: 0, gain: 0.6 }, 1); it.frame(3); const far = most(it.felt().slice(then), 1);
  check("what falls beside the robot is felt, at the other end it is not", close > 0.2 && far === 0, [close, far]);
  feel.hit("home-birds", {}, 1); feel.run("home-fire", 1); feel.hit("something new", {}, 1); it.frame(2); check("what is only heard is not felt", it.felt().at(-1).feel.every((part) => part === 0));
  ["pulse", "bubbles", "turbo", "helper", "crew", "sock", "dark", "tornado", "popcorn", "spill", "party", "unknown"].forEach((what) => feel.event(what, 3)); feel.found(); feel.part(3); feel.ready(); feel.won(); feel.finale(); feel.crank(3); feel.crank(0);
  it.frame(200, () => feel.step(it.now, 0.016, { playing: false, x, z: 0, wild: 0, light: null })); check("every effect ends", it.felt().at(-1).feel.every((part) => part === 0) && it.felt().every((one) => one.feel.every((part) => part >= 0 && part <= 1)));
  feel.stop();
}
{ // ── How strong ──
  const strength = (config, pad = PS5) => { const it = page(); it.join(pad, config); it.frame(3, () => { it.pad.feel.hold(1, 0.5, 0.5, 0.5); it.pad.feel.weigh(0.5, ["buzz", 1, 9]); it.pad.feel.light([1, 0.5, 0]); }); return it.felt().at(-1); };
  const strong = strength({}), soft = strength({ feel: "soft" }), medium = strength({ feel: "medium" }), off = strength({ feel: "off" }), light = strength({ triggers: false });
  check("soft, medium, strong", Math.abs(soft.feel[0] / strong.feel[0] - 0.5) < 0.03 && Math.abs(medium.feel[0] / strong.feel[0] - 0.75) < 0.03 && strong.feel[0] > 0.7, [soft.feel, medium.feel, strong.feel]);
  check("vibration off: nothing shakes, the trigger neither, but it is still heavy", off.feel.every((part) => part === 0) && off.weights[1].join() === "weight,0.125" && off.weights[0][0] === "weight", off);
  check("the strength is for the weight of the triggers, too", [strong, medium, soft, off].map((one) => one.weights[0][1]).join() === "0.5,0.375,0.25,0.25", [strong, medium, soft, off].map((one) => one.weights[0]));
  check("triggers off: they are light, the rest shakes on", light.weights.every((what) => what === null) && light.feel[0] > 0.7, light);
  check("the light is the robot's", strong.light.join() === "255,136,0", strong.light);
  const plain = strength({}, XBOX); check("a controller gets only what it has", plain.weights.every((what) => what === null) && plain.light === null && plain.feel[3] === 0, plain);
  const four = strength({}, { ...XBOX, trigger_shakes: true }); check("motors in the triggers are used", four.feel[3] > 0.45, four);
  check("and left alone, if the streamer wants that", strength({ triggers: false }, { ...XBOX, trigger_shakes: true }).feel[3] === 0);
}
{ // ── How often ──
  const it = page(); it.join(PS5); let from = it.felt().length; it.frame(125, () => it.pad.feel.hold(0.5, 0)); check("the same feeling is said again now and then", it.felt().length - from >= 10 && it.felt().length - from <= 22, it.felt().length - from);
  it.frame(5); from = it.felt().length; it.frame(200); check("silence is said once", it.felt().length === from && it.felt().at(-1).feel[0] === 0);
  from = it.felt().length; it.frame(125, () => it.pad.feel.weigh(0, 0.5)); check("a heavy trigger is said once a second", it.felt().length - from >= 2 && it.felt().length - from <= 5, it.felt().length - from);
  const numbers = it.felt().map((one) => one.n); check("every word has a higher number", numbers.every((n, k) => !k || n > numbers[k - 1]));
  from = it.felt().length; it.pad.feel.hit("home-bead", 1); it.frame(4); const click = it.felt().slice(from).filter((one) => one.feel[1] > 0); check("a click is a click", click.length === 1, click.length);
  const lasts = (pad, what) => { const one = page(); one.join(pad); let long = 0; one.pad.feel.strike(what, 1); one.frame(20, () => { long += one.felt().length && one.felt().at(-1).feel[1] > 0 ? 16 : 0; }); return long; };
  check("a motor that has to spin up gets more time for it", lasts(XBOX, [0, 0.9, 10]) > lasts(PS5, [0, 0.9, 10]) + 10, [lasts(XBOX, [0, 0.9, 10]), lasts(PS5, [0, 0.9, 10])]);
}
{ // ── A dialog ──
  const it = page(), clicked = [], buttons = [[0, 0], [100, 0], [200, 0], [0, 60], [100, 60], [50, 200]].map(([left, top], n) => ({ n, disabled: false, classes: new Set(), classList: { add(name) { this.of.classes.add(name); }, remove(name) { this.of.classes.delete(name); } }, getClientRects: () => [1], getBoundingClientRect: () => ({ left, top, width: 80, height: 40 }), focus() { it.document.activeElement = this; }, click() { clicked.push(n); } }));
  buttons.forEach((button) => { button.classList.of = button; }); const box = { querySelectorAll: () => buttons, contains: (one) => buttons.includes(one) }; buttons.forEach((button) => { button.parentNode = box; }); let back = 0, moved = 0;
  it.join(PS5); it.hold([1]); buttons[5].focus(); it.pad.menu(box, { back: () => { back += 1; }, moved: () => { moved += 1; } }); const at = () => buttons.findIndex((button) => button.classes.has("pad-at"));
  it.frame(60); check("a stick still held from driving does not run through the dialog", at() === 5 && it.pad.steer() === 0, at()); it.hold([]);
  const go = (...way) => { way.forEach((one) => { it.hold([], [one]); it.hold([]); }); return at(); };
  check("up goes to the nearest one above", go("up") === 3 || at() === 4, at()); check("and on to the next row", go("up") < 3); go("left", "left"); check("at the edge it stays", at() === 0, at()); check("right", go("right") === 1); check("down", go("down") === 4);
  it.hold([-1]); it.hold([]); check("the stick does the same", at() === 3, at()); it.hold([0, -1]); it.frame(60); check("held it goes on, to the edge", at() === 0); it.hold([]); it.hold([1]); it.frame(45); check("held it goes on, not too fast", at() === 2); it.hold([]);
  go("south"); check("the lower button chooses", clicked.join() === "2", clicked); check("moving is told", moved > 6); go("east"); check("the right one closes", back === 1);
  const row = [[0, 0], [100, 0], [0, 60], [100, 60]].map(([left, top], n) => ({ n, disabled: false, getClientRects: () => [1], getBoundingClientRect: () => ({ left, top, width: 80, height: 40 }) })), tiles = { querySelectorAll: () => row, contains: (one) => row.includes(one) }, _in = row.forEach((one) => { one.parentNode = tiles; }), next = (from, x, y) => { const to = it.PAD.beside(tiles, row[from], x, y); return to ? to.n : -1; };
  check("the arrow keys go the same way in a list, and at the end of a row they stay", [next(0, 1, 0), next(1, 1, 0), next(1, 0, 1), next(2, 1, 0), next(2, 0, -1), next(3, 0, 1)].join() === "1,-1,3,3,0,-1", [next(0, 1, 0), next(1, 1, 0), next(1, 0, 1), next(2, 1, 0), next(2, 0, -1), next(3, 0, 1)]);
  const group = (places, n) => { const own = { contains: (one) => own.of.includes(one) }; own.of = places.map(([left, top, height = 40]) => ({ n: n++, parentNode: own, disabled: false, getClientRects: () => [1], getBoundingClientRect: () => ({ left, top, width: 80, height }) })); return own.of; };
  const long = [...group([[200, 40, 20]], 0), ...group([[0, -60], [200, -60], [0, 60], [200, 60]], 1)], list = { querySelectorAll: () => long, contains: (one) => long.includes(one) }, up = (from) => { const to = it.PAD.beside(list, long[from], 0, -1); return to ? to.n : -1; };
  check("up in a list that is scrolled: the row behind its head, not the button that closes it, which comes after the last row", up(4) === 2 && up(3) === 1 && it.PAD.beside(list, long[2], 0, 1).n === 4, [up(4), up(3)]);
  it.pad.leave(); check("keys or the mouse take over: the mark is gone", at() === -1 && !it.pad.used);
  it.pad.menu(null); check("closed: the mark is gone and it steers again", at() === -1); it.hold([1]); check("steers", it.pad.steer() === 1);
}
{ // ── The browser's own way ──
  const effects = []; const motor = { effects: ["dual-rumble", "trigger-rumble"], playEffect(kind, how) { effects.push([kind, how]); return Promise.resolve("complete"); }, reset() { effects.push(["reset"]); return Promise.resolve("complete"); } };
  const seen = (id, more = {}) => ({ connected: true, mapping: "standard", id, index: 0, timestamp: 5, axes: [0.9, 0, 0, 0], buttons: Array.from({ length: 17 }, (_x, n) => ({ value: n === 7 ? 1 : 0, pressed: n === 7 || n === 0 })), vibrationActuator: motor, ...more });
  const it = page(); let pressed = []; it.pad.press = (button) => pressed.push(button); it.server("pad_state", { config: CONFIG, library: null, pads: [], used: null }); it.browser.pads = [null, seen("Xbox 360 Controller (XInput STANDARD GAMEPAD)")]; it.frame();
  check("without SDL the browser's controller steers", it.pad.pad && it.pad.pad.via === "browser" && it.pad.steer() > 0.8 && it.pad.throttle() === 1 && pressed.join() === "south", [it.pad.pad, pressed]); check("its name is short", it.pad.pad.name === "Xbox 360 Controller", it.pad.pad.name);
  it.frame(40, () => it.pad.feel.hold(1, 0.5, 0, 0.25)); check("and shakes", effects.length >= 5 && effects.length <= 8 && effects[0][0] === "trigger-rumble" && effects[0][1].strongMagnitude > 0.7 && effects[0][1].weakMagnitude > 0.7 && effects[0][1].rightTrigger >= 0.25, effects.length); check("nothing goes to the server", it.felt().length === 0);
  it.frame(10); check("and stops", effects.at(-1)[0] === "reset"); const quiet = effects.length; it.frame(100); check("once", effects.length === quiet);
  it.browser.pads = [seen("Firefox pad", { vibrationActuator: undefined, id: "054c-0ce6-DualSense Wireless Controller" })]; it.frame(5, () => it.pad.feel.hold(1, 1)); check("a browser that cannot shake it: it steers all the same", it.pad.pad.kind === "ps5" && it.pad.pad.name === "DualSense Wireless Controller" && !it.pad.pad.shakes && it.pad.steer() > 0.8, it.pad.pad);
  it.browser.pads = [seen("Something", { mapping: "" })]; it.frame(); check("one whose buttons nobody knows is left alone", it.pad.pad === null && !it.pad.busy());
  const coming = page(); coming.server("pad_state", { config: CONFIG, library: "", pads: [], used: null }); coming.browser.pads = [seen("Xbox")]; coming.frame(20); check("while SDL comes up the browser waits", coming.pad.pad === null); coming.join(PS5); check("SDL knows more: it goes first", coming.pad.pad.via === "app" && coming.pad.pad.kind === "ps5");
  const windows = page(); effects.length = 0; windows.join(XBOX); windows.browser.pads = [seen("Xbox (STANDARD GAMEPAD Vendor: 045e)")]; windows.frame(3, () => windows.pad.feel.hold(1, 0, 0, 1)); check("Windows: SDL steers, the browser reaches the motors in the triggers", windows.pad.pad.via === "app" && effects.length > 0 && effects[0][1].rightTrigger === 1 && windows.felt().every((one) => one.feel.every((part) => part === 0)), [effects.length, windows.felt()]);
  check("which one it is", ["DualSense Wireless Controller", "054c-09cc-Wireless Controller", "Pro Controller (Vendor: 057e)", "Steam Controller", "xinput", "USB Gamepad"].map(it.PAD.kindOf).join() === "ps5,ps4,switch,steam,xbox,other");
}
{ // ── Station Shine ──
  const it = page({ table: null }); const shine = page({ table: it.SHINE.FEEL }); shine.join(PS5); const feel = shine.SHINE.feel(shine.pad), how = { playing: true, speed: 5, work: 0.8, full: 0, jam: false, turbo: false, floats: false, wild: 0, light: [0, 1, 1] };
  const drive = (more) => { const from = shine.felt().length; shine.frame(120, () => feel.step(shine.now, 0.016, { ...how, ...more })); return shine.felt().slice(from); };
  const dust = drive({}), clean = drive({ work: 0 }), full = drive({ full: 1 }), floats = drive({ floats: true, full: 1 }), jam = drive({ jam: true });
  check("stardust trickles, a clean deck does not", most(dust, 1) > 0.03 && most(dust, 1) < 0.25 && mean(clean, 1) < mean(dust, 1) + 0.01, [most(dust, 1), mean(dust, 1), mean(clean, 1)]); check("the trigger is heavier with a full pod and free without gravity", heavy(full.at(-1), 1) >= 0.5 && floats.at(-1).weights[1] === null, [full.at(-1), floats.at(-1)]); check("jammed: it knocks in the hands", most(jam, 0) > 0.08 && jam.every((one) => !buzzes(one)), most(jam, 0));
  ["pulse", "wave", "turbo", "storm", "zero", "airlock", "drone"].forEach(feel.event); feel.load(); feel.crank(1); feel.crank(0); feel.finale(); feel.hit("slam"); shine.frame(200, () => feel.step(shine.now, 0.016, { ...how, playing: false })); check("every effect ends there, too", shine.felt().at(-1).feel.every((part) => part === 0));
  check("the game keeps what shine_feel.js put there", /window\.SHINE = Object\.assign\(window\.SHINE \|\| \{\}/.test(fs.readFileSync(path.join(root, "static/js/games/shine.js"), "utf8")));
  const none = it.HOME.feel(null); none.run("home-snow", 1); none.hit("home-corn", {}, 1); none.step(1, 0.016, { playing: true, x: 0, z: 0, wild: 0, party: 0, veil: 0, held: 0, wet: 0, work: 0, moves: 1 }); none.stop(); check("a game without a controller page works the same", true);
}
// ── Every place, every deck, every kind of dirt ──
const SOFT = { feel: "soft" }, calm = { playing: true, moves: 1, throttle: 1, work: 0, wet: 0, held: 0, jam: false, turbo: false, twist: false, quake: false, veil: 0, gust: 0, party: 0, wild: 0, light: null };
/** A game page with a place open. go(frames, how, ground): it drives slantwise over the place, so that it comes across every joint; what was felt meanwhile. */
function robot(place, what = {}, pad = PS5, config = SOFT) {
  const it = page(); it.join(pad, config); const feel = it.HOME.feel(it.pad), at = { x: 0.31, z: 0.17 }; feel.place(place, what);
  const go = (frames, how = {}, ground = "home-floor") => { const from = it.felt().length; it.frame(frames, () => { if (how.moves !== 0) { at.x += 2.4 * 0.016; at.z += 3.4 * 0.016; } if (ground) feel.run(ground, 1); feel.step(it.now, 0.016, { ...calm, ...at, heading: Math.atan2(2.4, 3.4), ...how }); }); return it.felt().slice(from); };
  const held = (frames, how, ground) => { const list = []; for (let n = 0; n < frames; n++) { go(1, how, ground); list.push(it.felt().at(-1) || { feel: [0, 0, 0, 0], weights: [null, null] }); } return list; };      // what the hands have, frame by frame: what stays the same is not said again
  return { it, feel, at, go, held };
}
{ // ── Fine dust is hardly there, everything else is ──
  const world = page(), HOME = world.HOME, FEEL = HOME.FEEL, loud = [], droning = [];
  HOME.ORDER = [...fs.readFileSync(path.join(root, "static/js/games/home_site.js"), "utf8").match(/HOME\.ORDER = \[(.*?)\]/)[1].matchAll(/"(\w+)"/g)].map((one) => one[1]);
  for (const place of HOME.ORDER) {
    const clean = robot(place).held(400), dusty = robot(place).held(400, { work: 1 });
    if (mean(clean, 0) + mean(clean, 1) > 0.06 || mean(dusty, 0) + mean(dusty, 1) > 0.15) droning.push([place, mean(clean, 0), mean(clean, 1), mean(dusty, 0), mean(dusty, 1)]);
    const grain = FEEL.floors[FEEL.places[place].floor].grain || [], specks = (Array.isArray(grain[0]) ? grain : grain.length ? [grain] : []).filter((one) => one[4] === "work").map((one) => Math.max(one[1], one[2])); if (specks.some((one) => one > 0.1)) loud.push([place, specks]);
  }
  check("no floor drones, neither clean nor dusty", !droning.length, droning); check("fine dust is hardly there anywhere", !loud.length, loud);
  const dust = (() => { const one = robot("living"); one.go(30, { work: 0 }, null); return one.held(600, { work: 1 }, "home-rug"); })(), bits = {}, weak = [];
  check("dust on the carpet of the living room: next to nothing", mean(dust, 0) + mean(dust, 1) < 0.075 && top(dust) < 0.12, [mean(dust, 0), mean(dust, 1), top(dust)]);
  check("and in both hands", Math.abs(mean(dust, 1) - mean(dust, 0)) < 1e-9 && dust.filter((one) => one.feel[1] > 0).length > dust.length / 2, [mean(dust, 0), mean(dust, 1)]);
  const oneHand = Object.keys(FEEL.runs).filter((name) => { const felt = robot("living").go(300, { work: 0.7 }, name); return mean(felt, 0) > 3 * mean(felt, 1) || most(felt, 0) > 0 && !most(felt, 1); }); check("no ground is only in the left hand", !oneHand.length, oneHand);
  for (const kind of Object.keys(FEEL.bits)) { const one = robot("living"); one.go(20, {}, null); one.feel.bit(kind, { x: one.at.x, z: one.at.z }, true); bits[kind] = top(one.go(20, {}, null)); }
  for (const kind of ["chip", "corn", "stone", "brick", "coin", "screw", "gem", "glass", "flask", "cookie", "bone", "cap", "marble", "shell", "drum"]) if (bits[kind] < 0.18 || bits[kind] < 2 * top(dust)) weak.push([kind, bits[kind]]);
  check("what is big or hard stands out from the dust", !weak.length, weak);
  check("what is fine does not", ["crumb", "grit", "rice", "hair", "confetti", "powder", "petal", "feather", "ash"].every((kind) => bits[kind] < 0.12), ["crumb", "grit", "rice", "hair", "confetti", "powder", "petal", "feather", "ash"].map((kind) => bits[kind]));
  const many = robot("living"); many.go(20, {}, null); const from = many.it.felt().length; many.it.frame(120, (n) => { if (!(n % 2)) many.feel.bit("crumb", many.at, true); many.feel.step(many.it.now, 0.016, { ...calm, ...many.at, moves: 0 }); }); check("a carpet full of crumbs is no drone", mean(many.it.felt().slice(from), 1) < 0.05, mean(many.it.felt().slice(from), 1));
  check("no two kinds of dirt are the same", new Set(Object.values(FEEL.bits).map((one) => JSON.stringify(one))).size === Object.keys(FEEL.bits).length, Object.entries(FEEL.bits).filter(([, one], n, all) => all.some(([, other], k) => k !== n && JSON.stringify(other) === JSON.stringify(one))).map((one) => one[0]));
}
{ // ── A place without a feel of its own is not finished ──
  // Everything there is, read from the scripts: also from the levels that are sold, where this computer has them (paid/ is never in the repository).
  const world = page(), folder = (dir) => (fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)).filter((name) => /^home_\w+\.js$/.test(name) && name !== "home_touch.js").map((name) => fs.readFileSync(path.join(root, dir, name), "utf8")) : []);
  const scripts = [...folder("static/js/games"), ...folder("paid/home/js")], named = (what) => [...new Set(scripts.flatMap((text) => [...text.matchAll(what)].map((one) => one[1])))], FEEL = world.HOME.FEEL, order = [...scripts.join("\n").match(/HOME\.ORDER = \[(.*?)\]/)[1].matchAll(/"(\w+)"/g)].map((one) => one[1]).concat(BROUGHT);
  const lacks = order.filter((name) => { const one = FEEL.places[name]; return !one || !FEEL.floors[one.floor] || one.under && !FEEL.floors[one.under] || !["wall", "stuff", "post"].every((part) => FEEL.bumps[one[part]]) || !FEEL.darks[one.dark] || !(one.beat && one.beat[0] > 100) || !one.whirl; });
  check("every place says what it is made of, how it beats and how it storms (HOME.FEEL.places in home_touch.js)", order.length >= 40 && !lacks.length, lacks); check("and there is none that nobody can play", Object.keys(FEEL.places).every((name) => order.includes(name)), Object.keys(FEEL.places).filter((name) => !order.includes(name)));
  const same = (of) => { const seen = {}; order.forEach((name) => (seen[JSON.stringify(of(FEEL.places[name] || {}, name))] ||= []).push(name)); return Object.values(seen).filter((names) => names.length > 1); };
  check("no two places have the same floor", !same((one) => FEEL.floors[one.floor]).length, same((one) => FEEL.floors[one.floor])); check("the same walls, furniture and posts", !same((one) => [one.wall, one.stuff, one.post, one.floor]).length); check("or the same party", !same((one) => one.beat).length, same((one) => one.beat));
  const kinds = named(/^\s+(\w+): \{ size: [\d.]+, much:/gm).concat(named(/HOME\.BITS\.(\w+) = /g)), jams = named(/\bjam: "(\w+)"/g), modes = named(/\bmode: "(\w+)"/g), without = (names, table) => names.filter((name) => !table[name]);
  check("every kind of dirt is felt in its own way", kinds.length > 25 && !without(kinds, FEEL.bits).length, without(kinds, FEEL.bits)); check("everything that gets caught in the brushes", jams.length >= 2 && !without(jams, FEEL.jams).length, without(jams, FEEL.jams)); check("everything the robot can be", modes.length >= 2 && !without(modes, FEEL.engines).length, without(modes, FEEL.engines));
  const murk = fs.readFileSync(path.join(root, "static/js/games/home_murk.js"), "utf8"), sorts = [...murk.match(/HOME\.MURK = \{([\s\S]*?)\n  \};/)[1].matchAll(/^    (\w+): \{ tone:/gm)].map((one) => one[1]); check("everything that takes the sight", sorts.length >= 20 && !without(sorts, FEEL.weather).length, without(sorts, FEEL.weather));
  const caught = Object.keys(FEEL.jams).map((name) => { const one = robot("living", { gifts: { jam: name } }), felt = one.held(120, { jam: true }); return JSON.stringify(felt.map((now) => Math.round(now.feel[0] * 40))); }); check("a scarf is not a chain", new Set(caught).size > caught.length * 0.8, [new Set(caught).size, caught.length]);
  const storms = Object.keys(FEEL.weather).map((name) => { const felt = robot("living").go(400, { veil: 1, murk: name, gust: 0.6 }); return [name, mean(felt, 0) + mean(felt, 1), top(felt)]; }); check("every weather is felt, and none takes over", storms.every((one) => one[1] > 0.01 && one[1] < 0.25 && one[2] < 0.6), storms.filter((one) => !(one[1] > 0.01 && one[1] < 0.25 && one[2] < 0.6)));
  const sound = fs.readFileSync(path.join(root, "static/js/games/home_feel.js"), "utf8"), own = path.join(root, "paid/home/sounds"), known = new Set([...sound.matchAll(/"((?:home|bump|pop)-[a-z0-9]+)"/g)].map((one) => one[1]).concat(fs.existsSync(own) ? fs.readdirSync(own).flatMap((name) => [name.replace(/\.mp3$/, ""), name.replace(/(-\d+)?\.mp3$/, "")]) : [])), typed = Object.entries(FEEL.places).flatMap(([name, one]) => ["runs", "near", "hits"].flatMap((part) => Object.keys(one[part] || {}).filter((what) => !known.has(what)).map((what) => name + ": " + what))); check("what a place says about a sound is about one that exists", !typed.length, typed);
}
{ // ── Running into something ──
  const hit = (blow, place = "living", pad = PS5, config = SOFT, heading = 0) => { const one = robot(place, {}, pad, config); one.go(20, { moves: 0 }, null); const from = one.it.felt().length; one.feel.bump({ nx: 0, nz: -1, what: null, soft: false, ...blow }, heading); one.it.frame(40, () => one.feel.step(one.it.now, 0.016, { ...calm, ...one.at, heading, moves: 0 })); return one.it.felt().slice(from); };
  const front = hit({ hard: 1 }), light = hit({ hard: 0.25 }), brush = hit({ hard: 0.03 }), long = front.filter((one) => one.feel[0] > 0.15).length * 16;
  check("a bump is strong, also when it is set to soft, and lasts long enough to be noticed", most(front, 0) > 0.6 && most(front, 1) > 0.2 && long >= 90, [most(front, 0), most(front, 1), long]); check("a light one is felt, too, and is weaker", most(light, 0) > 0.25 && most(light, 0) < most(front, 0) * 0.8, [most(light, 0), most(front, 0)]); check("just touching it is none", top(brush) === 0, top(brush));
  const shakes = (list, n) => Math.max(0, ...list.map((one) => (one.weights[n] && one.weights[n][0] === "buzz" ? one.weights[n][1] : 0))), body = (n) => { const one = robot("living"); one.go(20, { moves: 0 }, null); one.feel.bump({ hard: 1, nx: 0, nz: -1, what: null, soft: false }, 0); return one.held(40, { moves: 0 }, null).filter((felt) => felt.feel[n] > 0.5).length * 16; };
  const after = (how) => { const one = robot("living"); one.held(20, { moves: 0 }, null); one.feel.bump({ hard: 0.7, nx: 0, nz: -1, what: null, soft: false, ...how }, 0); return one.held(50, { moves: 0 }, null); };
  check("both triggers shake, alike, whichever way it drives", [{}, { nz: 1 }].every((how) => { const list = after(how); return shakes(list, 0) >= 0.25 && shakes(list, 0) === shakes(list, 1); }), [shakes(after({}), 0), shakes(after({}), 1)]);
  check("straight ahead both hands get exactly the same", [{ hard: 0.3 }, {}, { hard: 1 }].every((how) => after(how).every((one) => one.feel[0] === one.feel[1])));
  const turn = [0, 15, 30, 45, 60, 90].map((degrees) => { const a = degrees * Math.PI / 180, sides = [-1, 1].map((way) => { const list = after({ nx: way * Math.sin(a), nz: -Math.cos(a) }); return [mean(list, 0), mean(list, 1), shakes(list, 0), shakes(list, 1)]; }); return sides; });
  check("the farther out it was hit, the more it is on that side only, step by step", turn.every(([left, right], n) => { const share = (one) => one[0] / (one[0] + one[1]), before = n && turn[n - 1]; return Math.abs(share(left) + share(right) - 1) < 1e-9 && (!n || share(left) >= share(before[0]) && share(left) - share(before[0]) < 0.2 && share(left) > 0.5); }) && turn.at(-1)[0][0] > 3 * turn.at(-1)[0][1], turn);
  check("the trigger on that side shakes as hard as ever, the other one less, but it does", turn.every(([left, right]) => left[2] === turn[0][0][2] && right[3] === turn[0][0][2] && left[3] <= left[2] && left[3] > 0.1 && left[3] === right[2]) && turn.at(-1)[0][3] < 0.5 * turn.at(-1)[0][2], turn.map(([left]) => left.slice(2)));
  const blow = after({ hard: 1 }), begins = blow.findIndex(buzzes), many = blow.filter(buzzes).length;
  check("the hands come first: a DualSense whose trigger shakes has silent motors", begins * 16 >= 100 && many * 16 <= 200 && [0, 1].every((n) => blow.slice(0, begins).filter((one) => one.feel[n] > 0.5).length * 16 >= 80), [begins, many]);
  check("and all of the controller with them: both hands, hard, and not only for a click", [0, 1].every((n) => most(front, n) > 0.7 && body(n) >= 90), [most(front, 0), most(front, 1), body(0), body(1)]);
  const left = hit({ hard: 0.8, nx: -1, nz: 0 }), right = hit({ hard: 0.8, nx: 1, nz: 0 }); check("on the left it is in the left hand, on the right in the right one", mean(left, 0) > 1.5 * mean(left, 1) && mean(right, 1) > 1.5 * mean(right, 0) && left.some((one) => one.weights[0] && one.weights[0][0] === "buzz") && right.some((one) => one.weights[1] && one.weights[1][0] === "buzz"), [mean(left, 0), mean(left, 1), mean(right, 0), mean(right, 1)]);
  const table = page().HOME.FEEL.bumps;
  const course = (name) => { const one = robot("living"); one.held(20, { moves: 0 }, null); one.feel.bump({ hard: 0.8, nx: 0, nz: -1, what: { feel: name, r: 1 }, soft: false }, 0); return one.held(26, { moves: 0 }, null).map((felt) => felt.feel); }, courses = Object.keys(table).map(course), close = [];
  courses.forEach((one, a) => courses.slice(0, a).forEach((two, b) => { const apart = one.reduce((sum, felt, n) => sum + Math.abs(felt[0] - two[n][0]) + Math.abs(felt[1] - two[n][1]), 0) / one.length; if (apart < 0.015) close.push([Object.keys(table)[a], Object.keys(table)[b], apart]); }));
  check("glass is not wood, and wood is not a hedge", !close.length, close); check("a wall, a cupboard and a tree are told apart", new Set([null, { hx: 2, hz: 1, y0: 0, y1: 1 }, { r: 0.4 }].map((what) => JSON.stringify(hit({ hard: 0.8, what }).map((one) => one.feel)))).size === 3);
  check("what gives way is softer", top(hit({ hard: 1, what: { r: 0.3 }, soft: true })) < top(front) * 0.75);
  const along = robot("street"); along.go(60, {}, null); const free = along.go(120, {}, null), scrapes = along.go(120, { along: { what: null } }, null); check("scraping along a wall is felt", mean(scrapes, 1) > mean(free, 1) + 0.02, [mean(free, 1), mean(scrapes, 1)]);
}
{ // ── The triggers ──
  const end = (config, how, ground) => robot("living", {}, PS5, config).go(200, how, ground).at(-1), soft = [0, 0.5, 1].map((held) => end(SOFT, { held, work: 0.6 })), deep = end(SOFT, { held: 1, work: 1 }, "home-syrup");
  check("set to soft the trigger is light: the first of its eight steps with an empty bin, never more than about a quarter, whatever lies there", heavy(soft[0], 1) === 0.125 && heavy(soft[2], 1) > heavy(soft[0], 1) && heavy(soft[2], 1) <= 0.25 && heavy(deep, 1) <= 0.3125, [...soft, deep].map((one) => one.weights[1]));
  const lost = Object.keys(page().HOME.FEEL.places).filter((name) => ["off", "soft", "medium", "strong"].some((feel) => (() => { const one = robot(name, {}, PS5, { feel }); one.go(60, { work: 0.7 }); return one.go(70, { work: 0.7 }); })().some((one) => !one.weights[1] || Math.min(...one.weights[1].slice(1, one.weights[1][0] === "slope" ? 3 : 2)) < 0.125)));
  check("whoever drives feels the trigger, in every place, at every strength and with an empty bin", !lost.length, lost);
  check("the brake has a light spring that is always the same", new Set([...soft, deep].map((one) => JSON.stringify(one.weights[0]))).size === 1 && heavy(soft[0], 0) >= 0.12 && heavy(soft[0], 0) <= 0.25, soft.map((one) => one.weights[0]));
  check("it is there at every strength", ["off", "soft", "medium", "strong"].every((feel) => heavy(end({ feel }, {}), 0) >= 0.12));
}
{ // ── Dirty or clean: there is a difference on every ground, and both hands feel the same ──
  const FEEL = page().HOME.FEEL, both_ = (list) => [mean(list, 0), mean(list, 1)], alike = ([left, right]) => left > 0 && Math.abs(right - left) < 1e-9, still = (list) => list.filter((one) => one.feel[0] + one.feel[1] < 0.02).length / list.length, faint = [], uneven = [], light = [];
  for (const place of Object.keys(FEEL.places)) { const clean = robot(place).held(500), dirty = robot(place).held(500, { work: 1 }), before = Math.max(still(clean), 0.4); if (still(dirty) > before - 0.15 || mean(dirty, 1) < mean(clean, 1) * 1.3) faint.push([place, still(clean), still(dirty), both_(clean), both_(dirty)]); if (!alike(both_(dirty))) uneven.push([place, both_(dirty)]); }
  check("dust is felt on every floor of VacuumAdventure, and where it is clean the robot runs smoothly", !faint.length, faint);
  const machine = (mode, how) => robot("garden", { mode }).held(400, how), modes = Object.keys(FEEL.engines);
  check("every machine has something to do (HOME.FEEL.cleaning)", modes.every((mode) => FEEL.cleaning[mode]), modes.filter((mode) => !FEEL.cleaning[mode]));
  for (const mode of modes.filter((one) => !["vacuum", "flyer"].includes(one))) { const clean = machine(mode, {}), busy = machine(mode, { work: 0.6 }), one = both_(clean), two = both_(busy); if ([0, 1].some((n) => two[n] < one[n] * 2.5 || two[n] < one[n] + 0.03)) light.push([mode, one, two]); if (!alike(two)) uneven.push([mode, two]); if (heavy(busy.at(-1), 1) !== heavy(clean.at(-1), 1) || busy.some(buzzes)) light.push([mode, "R2"]); }
  check("what is cut, scraped or shoved is felt much more than where that is done, in the hands and not in the trigger", !light.length, light); check("the left hand and the right one get the same", !uneven.length, uneven);
  const shaking = Object.keys(FEEL.places).filter((place) => [{}, { work: 1 }, { jam: true }, { twist: true }].some((how) => robot(place).held(120, how).some(buzzes))); check("no trigger of a DualSense shakes for long, wherever it is: the hands would feel nothing", !shaking.length, shaking);
  const over = robot("living"), lies = (rug, frames) => { const list = []; for (let n = 0; n < frames; n++) { over.feel.run("home-rug", rug ? 0.3 : 0); over.feel.run("home-floor", rug ? 0 : 0.3); list.push(...over.held(1, {}, null)); } return list; }; lies(false, 40); const onto = lies(true, 14); lies(true, 60); const off = lies(false, 14), on = lies(false, 60);
  check("the hem of a carpet is felt, onto it and down again, each in its own way, and only there", [0, 1].every((n) => most(onto, n) > 0.12 && most(off, n) > 0.12 && most(on.slice(20), n) < 0.1) && Math.abs(mean(onto, 0) - mean(off, 0)) > 0.005 && !onto.concat(off).some(buzzes), [most(onto, 0), most(off, 0), mean(onto, 0), mean(off, 0)]);
  const lots = (uneven) => both_(robot("garden", { mode: "mower" }).held(400, { work: 0.6, uneven })), onLeft = lots(-1), onRight = lots(1), even_ = lots(0.05);
  check("where only one side cuts, that hand feels it", onLeft[0] > 2 * onLeft[1] && onRight[1] > 2 * onRight[0] && Math.abs(even_[0] - even_[1]) < 1e-9, [onLeft, onRight, even_]);
  const wall = (nx) => both_(robot("living").held(200, { heading: 0, along: { what: null, nx, nz: 0 } })), wallLeft = wall(-1), wallRight = wall(1), ahead = both_(robot("living").held(200, { heading: 0, along: { what: null, nx: 0, nz: -1 } }));
  check("what it scrapes along is felt on that side", wallLeft[0] > 1.5 * wallLeft[1] && wallRight[1] > 1.5 * wallRight[0] && Math.abs(ahead[0] - ahead[1]) < 1e-9, [wallLeft, wallRight, ahead]);
  const hem = (edge) => { const one = robot("living"), how = (x) => ({ heading: 0, x, z: 5, rug: { on: (x_) => (x_ > edge ? 1 : 0) } }); one.held(30, how(-9), null); return one.held(12, how(0), null); }, leftWheel = both_(hem(0.3)), bothWheels = both_(hem(-3));      // looking along z the left is where x is larger
  check("a carpet under the left wheel alone is felt in the left hand, under both in both", leftWheel[0] > 2 * leftWheel[1] && leftWheel[1] > 0 && Math.abs(bothWheels[0] - bothWheels[1]) < 0.02 && bothWheels[1] > leftWheel[1], [leftWheel, bothWheels]);
  const cut = robot("garden", { mode: "mower" }); cut.held(200, { work: 0.6 }); check("off the uncut grass it is quiet within half a second", mean(cut.held(30, {}).slice(-1), 0) < 0.06 && mean(cut.held(120, {}), 0) < 0.04);
}
{ // ── The same game in other hands ──
  const kinds = { xbox: { ...XBOX, trigger_shakes: true }, ps4: { ...XBOX, kind: "ps4" }, steam: { ...XBOX, kind: "steam" }, switch: { ...XBOX, kind: "switch" }, other: { ...XBOX, kind: "other" } }, hands = page().PAD.HANDS;
  check("every kind of controller has a profile", ["ps5", "ps4", "xbox", "switch", "steam", "other"].every((kind) => hands[kind]) && new Set(Object.values(hands).map((one) => JSON.stringify(one))).size === 6);
  for (const [kind, pad] of Object.entries(kinds)) {
    const one = robot("street", {}, pad), drive = one.go(400, { work: 0.5 }), starts = hands[kind].starts, bad = drive.filter((felt) => felt.feel.some((part, n) => part > 0 && part < starts[n] - 0.02)); check(kind + ": no motor is told to do less than it can", !bad.length, bad[0]); check(kind + ": cobbles are felt", drive.filter((felt) => felt.feel.some((part) => part > 0.05)).length > 10);
    const full = robot("living", {}, pad).go(400, { held: 1, work: 0 }, null), empty = robot("living", {}, pad).go(400, { held: 0, work: 0 }, null), strongest = (list) => list.reduce((most_, felt) => Math.max(most_, ...felt.feel), 0); check(kind + ": a full bin knocks, where no trigger can get heavier", strongest(full) > strongest(empty) + 0.05, [strongest(empty), strongest(full)]); check(kind + ": nothing is asked of triggers that cannot", full.every((felt) => felt.weights.every((what) => what === null)));
    const bumped = robot("living", {}, pad); bumped.go(20, { moves: 0 }, null); const from = bumped.it.felt().length; bumped.feel.bump({ hard: 1, nx: 0, nz: -1, what: null, soft: false }, 0); bumped.go(30, { moves: 0 }, null); const felt = bumped.it.felt().slice(from); check(kind + ": a bump is strong", most(felt, 0) > 0.55, most(felt, 0));
    if (pad.trigger_shakes) { check(kind + ": and it is in the trigger", most(felt, 3) > 0.2, most(felt, 3)); check(kind + ": the ground is, too, in the one that drives", most(drive, 3) > most(drive, 2) && most(drive, 3) > 0.06, [most(drive, 2), most(drive, 3)]); const jam = robot("living", { gifts: { jam: "chain" } }, pad).go(120, { jam: true }); check(kind + ": what is caught shakes both", most(jam, 2) > 0.1 && most(jam, 3) > 0.15, [most(jam, 2), most(jam, 3)]); } else check(kind + ": and nothing in triggers it does not have", drive.concat(felt).every((one) => one.feel[2] === 0 && one.feel[3] === 0));
  }
  const quiet = robot("living", {}, PS5).go(400, { held: 1, work: 0 }, null); check("a DualSense does not knock: its trigger is heavy", mean(quiet.slice(60), 0) < 0.01, mean(quiet.slice(60), 0));
}
{ // ── Station Shine, deck by deck ──
  const page_ = (deck, pad = PS5, config = SOFT) => { const it = page({ table: page().SHINE.FEEL }); it.join(pad, config); const feel = it.SHINE.feel(it.pad), at = { x: 0.3, z: 0.2 }; feel.place(deck); const go = (frames, how = {}) => { const from = it.felt().length; it.frame(frames, () => { if (how.speed !== 0) { at.x += 3 * 0.016; at.z += 4 * 0.016; } feel.step(it.now, 0.016, { playing: true, heading: Math.atan2(3, 4), speed: 5, work: 0, full: 0, wild: 0, light: null, ...at, ...how }); }); return it.felt().slice(from); }, held = (frames, how) => { const list = []; for (let n = 0; n < frames; n++) { go(1, how); list.push(it.felt().at(-1) || { feel: [0, 0, 0, 0], weights: [null, null] }); } return list; }; return { it, feel, at, go, held }; };
  const decks = [...fs.readFileSync(path.join(root, "static/js/games/shine_decks.js"), "utf8").match(/ORDER = \[(.*?)\]/)[1].matchAll(/"(\w+)"/g)].map((one) => one[1]), FEEL = page().SHINE.FEEL;
  const lacks = decks.filter((name) => { const one = FEEL.decks[name]; return !one || !one.deck || !one.dust || !["wall", "stuff", "post"].every((part) => FEEL.bumps[one[part]]) || !one.dark || !one.storm; }); check("every deck has a feel of its own (SHINE.FEEL.decks in shine_feel.js)", decks.length >= 11 && !lacks.length && Object.keys(FEEL.decks).length === decks.length, lacks);
  check("no two decks have the same floor, or the same walls", new Set(decks.map((name) => JSON.stringify(FEEL.decks[name].deck))).size === decks.length && new Set(decks.map((name) => ["wall", "stuff", "post", "dark"].map((part) => JSON.stringify(FEEL.decks[name][part])).join())).size === decks.length);
  const droning = decks.map((name) => { const felt = page_(name).held(400, { work: 1 }); return [name, mean(felt, 0) + mean(felt, 1)]; }).filter((one) => one[1] > 0.12); check("no deck drones, however much dust lies there", !droning.length, droning);
  const same = decks.map((name) => { const [clean, dirty] = [0, 1].map((work) => { const list = page_(name).held(500, { work }); return [mean(list, 0), mean(list, 1), list.filter((one) => one.feel[0] + one.feel[1] < 0.02).length / list.length]; }); return [name, clean, dirty]; }); check("dust is felt on every deck, and where it is clean the pod runs smoothly", same.every(([, clean, dirty]) => dirty[2] < Math.max(clean[2], 0.4) - 0.3 && dirty[1] > clean[1] * 1.3), same); check("on every deck both hands get the same", same.every(([, , dirty]) => dirty[0] > 0 && Math.abs(dirty[1] - dirty[0]) < 1e-9), same);
  const one = page_("cargo"); one.go(30, { speed: 0 }); let from = one.it.felt().length; one.feel.bump({ hard: 1, nx: 0, nz: -1, what: { hx: 2, hz: 1 }, soft: false }, 0); one.go(40, { speed: 0 }); const bump = one.it.felt().slice(from); check("a container is hit hard", most(bump, 0) > 0.6 && most(bump, 1) > 0.4, [most(bump, 0), most(bump, 1)]);
  one.go(60, { speed: 0 }); from = one.it.felt().length; one.feel.clink("pin-", 5, one.at.x + 1, one.at.z); one.go(10, { speed: 0 }); const near = top(one.it.felt().slice(from)); one.go(60, { speed: 0 }); from = one.it.felt().length; one.feel.clink("pin-", 5, one.at.x + 14, one.at.z); one.go(10, { speed: 0 }); check("a pin that falls beside the pod is felt, one across the hall is not", near > 0.15 && top(one.it.felt().slice(from)) === 0, near);
  const row = page_("arcade"); row.go(30, { speed: 0 }); from = row.it.felt().length; row.it.frame(240, (n) => { if (!(n % 5)) row.feel.clink("pin-", 3, row.at.x + 1, row.at.z); row.feel.step(row.it.now, 0.016, { playing: true, speed: 0, work: 0, full: 0, wild: 0, light: null, ...row.at }); }); const rattle = row.it.felt().slice(from); check("a pin that is pushed along rattles faintly, it does not hammer", mean(rattle.slice(60), 1) < 0.05 && most(rattle.slice(0, 20), 1) > 2 * most(rattle.slice(80), 1), [mean(rattle.slice(60), 1), most(rattle.slice(0, 20), 1), most(rattle.slice(80), 1)]);
  const slime = page_("zen").go(200, { work: 1, slimy: 1 }).at(-1), dust = page_("zen").go(200, { work: 1 }).at(-1); check("slime holds the trigger", heavy(slime, 1) > heavy(dust, 1), [slime.weights, dust.weights]); check("the brake has its spring there, too", heavy(dust, 0) >= 0.12);
  ["gong", "string", "drum", "spring", "chime", "pylon"].forEach((what) => { const it = page_("music"); it.go(20, { speed: 0 }); it.feel.ring(what, 1, it.at.x + 1, it.at.z); check("the deck answers: " + what, top(it.go(12, { speed: 0 })) > 0.05); });
  const end = page_("mine"); ["pulse", "wave", "turbo", "crew", "drone", "dust", "slime", "jam", "blackout", "storm", "airlock", "zero", "tap", "unknown"].forEach((what) => end.feel.event(what)); end.go(300, { dark: true, storm: true, floats: true }); end.go(400, { speed: 0 }); check("and every deck gets quiet again", end.go(20, { speed: 0 }).every((one) => one.feel.every((part) => part === 0)));
}
process.exit(failed ? 1 : 0);
