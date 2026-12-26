/* Checks of several pictures from one game (static/js/pictures.js, kit.cuts in static/js/play3d.js), run by tests/test_pictures.py with Node:
   what every picture shows, where the webcam goes and what makes room for it, that the window of the game shows to the dot what it shows alone,
   that nothing no picture shows is drawn, and how the windows open, join, are closed and come back. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const code = (name) => fs.readFileSync(path.join(root, "static/js", name), "utf8");
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed += 1; console.log((ok ? "ok   " : "FAIL ") + name + (detail !== undefined ? "  (" + detail + ")" : "")); };
const near = (a, b, much) => Math.abs(a - b) <= (much === undefined ? 1e-6 : much);
const rest = (ms) => new Promise((done) => setTimeout(done, ms || 0));

// ── Made-up windows: as much of a browser as the two scripts touch ──
const Node_ = (tag, doc) => {
  const node = { tag, id: "", style: {}, children: [], parent: null, width: 300, height: 150, heard: {}, ownerDocument: doc,
    appendChild(one) { one.parent = node; node.children.push(one); return one; },
    after(one) { one.parent = node.parent; const all = node.parent ? node.parent.children : []; all.splice(all.indexOf(node) + 1, 0, one); },
    remove() { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = null; },
    addEventListener(what, run) { (node.heard[what] = node.heard[what] || []).push(run); }, blur() {},
    pens: [], getContext() { return node.pen = node.pen || { calls: [], clearRect() {}, drawImage(...how) { this.calls.push(how); } }; } };
  return node;
};
const Window = (options) => {
  const doc = {}, body = Node_("body", doc), it = { heard: {}, closed: false, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, location: { search: "" }, opener: null, document: doc, focused: 0,
    addEventListener(what, run) { (it.heard[what] = it.heard[what] || []).push(run); }, removeEventListener(what, run) { it.heard[what] = (it.heard[what] || []).filter((one) => one !== run); },
    tell(what, event) { (it.heard[what] || []).slice().forEach((run) => run(event || {})); }, close() { it.closed = true; }, focus() { it.focused += 1; } };
  Object.assign(doc, { body, createElement: (tag) => Node_(tag, doc), hidden: false }); it.parent = it;
  return Object.assign(it, options || {});
};
/** The two scripts as a page runs them, in a window of their own. `told` is the server. */
const Page = (win, told) => {
  const asked = [];
  win.fetch = async (address, how) => { const sent = how && how.body ? JSON.parse(how.body) : null; asked.push([address, sent]); return { json: async () => told(address, sent) }; };
  const names = ["window", "document", "navigator", "fetch", "performance", "setInterval", "console"], given = [win, win.document, win.navigator || { vendor: "Google Inc." }, win.fetch, performance, (run, ms) => { win.timers = win.timers || []; win.timers.push([run, ms]); }, { warn() {} }];
  new Function(...names, code("play3d.js"))(...given); new Function(...names, code("pictures.js"))(...given);
  win.asked = asked; win.beat = () => (win.timers || []).forEach((timer) => timer[0]());
  return win.PICTURES;
};
const P = Page(Window(), async () => ({}));
const set = (more) => Object.assign({ on: true, cam: "none", at: [0.55, 0.06, 0.4, 0.2], shows: "all", look: "broad", whole: false }, more);

// 1. What a picture shows.
{
  const tall = P.plan("tall", set(), 540, 960), wide = P.plan("wide", set(), 960, 540), saving = P.plan("tall", set({ look: "saving" }), 1080, 1920);
  check("a tall picture is 1080 by 1920 dots of the stream, with the robot in the middle of it, however large its window is", near(tall.cut.x0, -540) && near(tall.cut.x1, 540) && near(tall.cut.y0, -960) && near(tall.cut.y1, 960) && !tall.cam);
  check("a wide one is 1920 by 1080", near(wide.cut.x0, -960) && near(wide.cut.y1, 540));
  check("the saving look shows two thirds of it", near(saving.cut.x1, 360) && near(saving.cut.y1, 640));
  const cinema = P.plan("wide", set({ shape: "21:9" }), 960, 405), bars = P.plan("wide", set({ shape: "bars" }), 960, 540), size = (kind, shape) => P.full(kind, set({ shape })).join("x");
  check("every window is as large as its stream", size("tall") === "1080x1920" && size("wide", "16:9") === "1920x1080" && size("wide", "bars") === "1920x1080" && size("wide", "21:9") === "1920x810");
  check("in 21:9 it is as high as the game's own window, and there is more to see at the sides", near(cinema.cut.y1, 540) && near(cinema.cut.x1, 1280) && near(cinema.cut.x0, -1280) && cinema.world.join() === "0,0,1,1");
  check("between black bars the game has three quarters of the height, and shows the very same", near(bars.world[1], 0.125) && near(bars.world[3], 0.75) && bars.world[2] === 1 && Object.keys(bars.cut).every((k) => near(bars.cut[k], cinema.cut[k])));
  const slim = P.plan("tall", set(), 400, 960), broad = P.plan("tall", set(), 700, 960);
  check("a window of another shape shows less at its long sides, and nothing is ever pulled out of shape", [[slim, 400, 960], [broad, 700, 960]].every(([p, w, h]) => near((p.cut.x1 - p.cut.x0) / (p.cut.y1 - p.cut.y0), w / h, 1e-9) && p.cut.x1 <= 540.001 && p.cut.y1 <= 960.001));
}

// 2. The webcam.
{
  const top = P.plan("tall", set({ cam: "top" }), 540, 960), bottom = P.plan("tall", set({ cam: "bottom" }), 540, 960);
  check("a webcam at the top is as wide as the picture and has its own shape; the game has the rest", near(top.cam[3], 540 * 9 / 16 / 960) && near(top.world[1], top.cam[3]) && near(top.world[1] + top.world[3], 1) && near(bottom.world[3], 1 - bottom.cam[3]) && near(bottom.cam[1], bottom.world[3]));
  check("behind it nothing is drawn: the cut is only as high as what the game has", near(top.cut.y1 - top.cut.y0, 1920 * top.world[3], 0.01) && near(top.cut.x1 - top.cut.x0, 1080));
  const left = P.plan("wide", set({ cam: "left" }), 960, 540), right = P.plan("wide", set({ cam: "right" }), 960, 540);
  check("in the wide picture it sits in a lower corner, in its own shape, and the picture stays whole", [left, right].every((p) => near(p.cam[2] * 960 / (p.cam[3] * 540), 16 / 9, 1e-6) && near(p.cam[1] + p.cam[3], 1) && p.world.join() === "0,0,1,1") && left.cam[0] === 0 && near(right.cam[0] + right.cam[2], 1));
  const low = P.plan("wide", set({ cam: "right", shape: "21:9" }), 960, 405), bar = P.plan("wide", set({ cam: "right", shape: "bars" }), 960, 540), strip = P.plan("wide", set({ cam: "free", at: [0, 0, 1, 0.3], shape: "bars" }), 960, 540);
  check("in 21:9 it keeps its own shape, too, and in the picture with bars it stands on the lower edge of the whole window", near(low.cam[2] * 960 / (low.cam[3] * 405), 16 / 9, 1e-6) && near(low.cam[1] + low.cam[3], 1) && near(bar.cam[1] + bar.cam[3], 1) && near(bar.within[1], (0.7 - 0.125) / 0.75) && bar.within[1] + bar.within[3] > 1.1);
  check("a webcam from edge to edge above a picture with bars: the game has what both leave", near(strip.world[1], 0.3) && near(strip.world[3], 0.575) && strip.within === null);
  check("a corner that does not touch the robot leaves the picture where it is", near(left.cut.x0, -960) && near(right.cut.x0, -960) && near(left.cut.y0, -540));
  const over = P.plan("tall", set({ cam: "free", at: [0.2, 0.55, 0.6, 0.25] }), 540, 960), cut = over.cut, cam = over.cam, robot = [[-260, -430], [260, 130]].map(([x, y]) => [(x - cut.x0) / 1080, (cut.y1 - y) / 1920]);
  check("one that would cover the robot pushes the picture aside, by as little as it can, and the robot stays in it", robot[1][1] >= 0 && robot[0][1] <= 1 && (robot[0][1] <= cam[1] + 1e-6 || robot[1][1] >= cam[1] + cam[3] - 1e-6) && near(cut.x1 - cut.x0, 1080), robot.map((r) => r.map((v) => v.toFixed(2)).join("/")).join(" to "));
  let bad = 0, moved = 0;
  for (let n = 0; n < 4000; n++) {
    const kind = n % 2 ? "tall" : "wide", r = () => { n += 0; return Math.abs(Math.sin(n * 12.9898 + (r.k = (r.k || 0) + 1) * 78.233) * 43758.5453) % 1; }, p = P.plan(kind, set({ cam: "free", at: [r() * 1.4 - 0.2, r() * 1.4 - 0.2, r() * 1.2, r() * 1.2], look: r() < 0.3 ? "saving" : "broad", shape: ["16:9", "21:9", "bars"][Math.floor(r() * 3)] }), 300 + r() * 900, 300 + r() * 900), c = p.cam;
    if (c[0] < 0 || c[1] < 0 || c[0] + c[2] > 1.000001 || c[1] + c[3] > 1.000001 || !(p.world[2] > 0.3) || !(p.world[3] > 0.15) || p.cut.x0 > 0 || p.cut.x1 < 0 || !Object.values(p.cut).every(Number.isFinite)) bad += 1; if (!near(p.cut.x0 + p.cut.x1, 0, 0.01)) moved += 1;
  }
  check("wherever the streamer drags it: it stays in the picture, the game keeps a good part of it, and the robot is in it", bad === 0, bad + " bad ones, " + moved + " moved aside");
}

// 3. What lies under the webcam makes room.
{
  const cam = [0, 300, 540, 200], free = P.beside([10, 10, 300, 200], cam, 960);
  check("a panel the webcam does not touch stays", free.y === 0 && free.scale === 1);
  const bad = []; let seed = 5; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let n = 0; n < 6000; n++) {
    const high = 500 + r() * 1400, wide = 300 + r() * 1200, c = [r() * wide * 0.6, r() * high * 0.8, wide * (0.1 + r() * 0.4), high * (0.05 + r() * 0.3)], box = [r() * wide * 0.7, r() * high * 0.7, wide * 0.3, high * (0.05 + r() * 0.25)], go = P.beside(box, c, high);
    const now = [box[0], box[1] + go.y, box[2] * go.scale, box[3] * go.scale], hits = now[0] < c[0] + c[2] && now[0] + now[2] > c[0] && now[1] < c[1] + c[3] - 1e-6 && now[1] + now[3] > c[1] + 1e-6;
    if (go.scale < 0.4 || go.scale > 1 || (hits && go.scale > 0.4) || (go.scale > 0.4 && (now[1] < -1e-6 || now[1] + now[3] > high + 1e-6) && (go.y || go.scale !== 1))) bad.push([box, c, go]);
  }
  check("one that it covers goes above or below it, smaller where it has to be, and stays in the picture", bad.length === 0, bad.length ? JSON.stringify(bad[0]) : "6000 places");
}

// 4. The drawing itself: P3.boot with a renderer that only counts.
/** A canvas is as large as the window, until its style says something else. */
const fills = (canvas, w, h) => { const size = (side, all) => ({ get: () => canvas.style[side] ? parseFloat(canvas.style[side]) : all }); Object.defineProperties(canvas, { clientWidth: size("width", w), clientHeight: size("height", h) }); };
const boot = (win, canvas) => {
  class Renderer { constructor() { Object.assign(this, { shadowMap: {}, ratio: 1, drawn: [], viewport: null, target: null, info: {} }); } setPixelRatio(r) { this.ratio = r; } getPixelRatio() { return this.ratio; }
    setSize(w, h) { canvas.width = Math.floor(w * this.ratio); canvas.height = Math.floor(h * this.ratio); this.viewport = [0, 0, w, h]; } setViewport(...v) { this.viewport = v; } render(scene, camera) { const cover = scene.children.find((c) => c.name === "outside every picture"); this.drawn.push(!!cover && cover.visible); } }
  return win.P3.boot(Object.assign({}, THREE, { WebGLRenderer: Renderer }), canvas, "low");
};
for (const [w, h] of [[1280, 720], [1920, 1080], [540, 960]]) {
  const win = Window({ innerWidth: w, innerHeight: h }); Page(win, async () => ({})); const canvas = Node_("canvas", win.document); fills(canvas, w, h);
  const kit = boot(win, canvas), camera = kit.camera, point = new THREE.Vector3(0.7, -0.4, -6), where = () => { camera.updateMatrixWorld(); const p = point.clone().applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix); return [(p.x + 1) / 2 * canvas.width, (1 - p.y) / 2 * canvas.height]; };
  const alone = where(), size = [canvas.width, canvas.height], cuts = [win.PICTURES.plan("tall", set(), 540, 960).cut, win.PICTURES.plan("wide", set({ cam: "right" }), 960, 540).cut]; kit.cuts(cuts);
  const all = kit.wider, now = where();
  check(w + " by " + h + ": the window shows to the dot what it shows alone", near(now[0] - all.left, alone[0], 1e-3) && near(now[1] - all.top, alone[1], 1e-3) && all.wide === size[0] && all.high === size[1] && near(parseFloat(canvas.style.left) * size[0] / w, -all.left, 1e-6) && near(parseFloat(canvas.style.width) * size[0] / w, all.width, 1e-6), all.width + " by " + all.height);
  check("… and the canvas holds every dot of the other pictures, and hardly one more", cuts.every((c) => all.x + c.x0 * all.dot > -1e-6 && all.x + c.x1 * all.dot < all.width + 1e-6 && all.y - c.y1 * all.dot > -1e-6 && all.y - c.y0 * all.dot < all.height + 1e-6) && all.width <= Math.max(size[0], 1920 * all.dot) + 2 && all.height <= Math.max(size[1], 1920 * all.dot) + 2);
  const cover = kit.scene.children.find((c) => c.name === "outside every picture"), at = cover ? cover.geometry.attributes.position.array : [], hits = (x, y) => { const px = x / all.width * 2 - 1, py = 1 - y / all.height * 2; for (let i = 0; i < at.length; i += 18) if (px > at[i] && px < at[i + 3] && py > at[i + 1] && py < at[i + 7]) return true; return false; };
  const holes = cuts.map((c) => [all.x + c.x0 * all.dot, all.y - c.y1 * all.dot, all.x + c.x1 * all.dot, all.y - c.y0 * all.dot]).concat([[all.left, all.top, all.left + all.wide, all.top + all.high]]); let wrong = 0, shut = 0, looked = 0;
  for (let x = 3; x < all.width; x += 11) for (let y = 3; y < all.height; y += 11) { const seen = holes.some((o) => x >= o[0] && x <= o[2] && y >= o[1] && y <= o[3]), edge = holes.some((o) => x >= o[0] - 7 && x <= o[2] + 7 && y >= o[1] - 7 && y <= o[3] + 7), covered = hits(x, y); looked += 1; if (covered) shut += 1; if (seen && covered || !edge && !covered) wrong += 1; }
  check("… what no picture shows is laid shut, and nothing else", wrong === 0, Math.round(shut / looked * 100) + " % of the canvas");
  let open = null; kit.mirror = { render: () => { open = !cover || !cover.visible; } };
  kit.draw(); check("… only while the picture itself is drawn, and not in the floor, which sees it the other way round", open && (!cover || (kit.renderer.drawn.at(-1) === true && cover.visible === false))); kit.mirror = null;
  kit.share = 0.8; kit.fit(); check("… and it all still fits when the computer draws fewer dots", near(kit.wider.dot, kit.wider.high / (h > w ? 1920 : 1080)) && kit.wider.high < size[1] && kit.over.y >= 1); kit.share = 1;
  kit.cuts([]); check("… one picture again, and everything is as it was", !kit.wider && near(camera.aspect, w / h, 1e-9) && kit.tall === h > w && canvas.width === size[0] && canvas.height === size[1] && where().every((v, n) => near(v, alone[n], 1e-6)) && canvas.style.left === "" && kit.over.x === 1 && win.P3.over.value === 1 && !kit.scene.children.some((c) => c.name === "outside every picture"));
}

// 5. The windows: a game that plays, and the ones it opens.
const stage = (more) => {
  const pictures = { tall: set({ on: false }), wide: set({ on: false, shows: "plain" }) }, heard = {}, opened = [], order = [], other = { plays: false };
  const main = Window(Object.assign({ KeyboardEvent: function (type, how) { return Object.assign({ type, defaultPrevented: false }, how); } }, more)), canvas = Node_("canvas", main.document); main.document.body.appendChild(canvas); fills(canvas, 1280, 720);
  main.TN = { on: (name, run) => { heard[name] = run; } };
  main.open = (address, name) => { order.push("open " + /view=(\w+)/.exec(address)[1]); if (main.refuses) return null; const win = Window({ innerWidth: 540, innerHeight: 960, opener: main, location: { search: address.slice(address.indexOf("?")) }, address, name }); opened.push(win); return win; };
  const PM = Page(main, (address, sent) => { if (address === "/api/play/picture") order.push("ask " + sent.kind); if (other.plays && sent && sent.game === "home" && (address === "/api/play/picture" || sent.on === false)) return { success: true, waits: true, pictures: JSON.parse(JSON.stringify(pictures)) }; if (address === "/api/play/picture") return { success: true, window: "app", width: 540, height: 960 }; if (sent) Object.assign(pictures[sent.kind], { on: sent.on }); return { success: true, pictures: JSON.parse(JSON.stringify(pictures)) }; });
  const kit = boot(main, canvas), loading = PM.mirrored({ to() {}, open() { return Promise.resolve(); }, close() { return Promise.resolve(); }, away() {}, back() {} });
  const sets = async (kind, how) => { Object.assign(pictures[kind], how); heard.play_pictures({ pictures: JSON.parse(JSON.stringify(pictures)) }); await rest(5); };
  /** The page of a window that was opened comes up. */
  const loads = (win) => {
    const seen = [], sheet = Node_("canvas", win.document); win.document.body.appendChild(sheet); const PV = Page(win, () => ({})), show = { place: () => sheet, canvas: () => sheet, film: () => (win.film = win.film || Object.assign(Node_("video", win.document), { play() { this.plays = true; } })) };
    ["map", "set", "where", "paint", "counted", "line", "cannons", "hud", "count", "loading"].forEach((what) => { show[what] = (...told) => seen.push([what, ...told]); });
    win.lost = 0; PV.join(show, () => { win.lost += 1; }); win.seen = seen; win.sheet = sheet; win.show = show; return PV;
  };
  return { main, canvas, PM, kit, heard, opened, order, other, pictures, sets, loads, loading, play: async () => { PM.play({ game: "home", canvas, map: Node_("canvas", main.document), words: { open: "Open" } }); await rest(5); } };
};
{
  const it = stage(); it.PM.tell("where", { deck: "living" }); await it.play();
  check("nothing is switched on: no window opens, and the drawing stays as it is", it.opened.length === 0 && !it.kit.wider && it.kit.after !== null);
  await it.sets("tall", { on: true }); const win = it.opened[0];
  check("a picture is switched on: the server is told, and the page opens its window and keeps the keys", it.opened.length === 1 && win.address === "/overlay/home?view=tall" && it.main.asked.some(([a, s]) => a === "/api/play/picture" && s.game === "home" && s.kind === "tall") && it.main.focused === 1);
  it.PM.tell("paint", { phase: "play" }); it.PM.tell("hud", { share: 0.4, elapsed: 3 }); it.PM.tell("hud", { elapsed: 4 }); it.PM.tell("line", "only once", "#fff"); it.loading.to(0.5, "floor"); it.loading.open();
  const PV = it.loads(win), said = (what) => win.seen.filter((one) => one[0] === what);
  check("the window joins and is told how things stand, but not what is over", PV.view === "tall" && said("where")[0][1].deck === "living" && said("paint")[0][1].phase === "play" && said("hud")[0][1].share === 0.4 && said("hud")[0][1].elapsed === 4 && !said("line").length && said("loading").some((one) => one[1] === "away") && said("set")[0][1].shows === "all");
  check("from then on the drawing holds its picture", !!it.kit.wider && it.kit.wider.height >= it.kit.wider.dot * 1920 - 1);
  it.kit.draw(); const call = win.sheet.getContext().calls.at(-1), all = it.kit.wider;
  check("after every picture its part of the canvas is copied, as large as the window can show it", !!call && call[0] === it.canvas && near(call[1], all.x - 540 * all.dot, 0.01) && near(call[2], all.y - 960 * all.dot, 0.01) && near(call[3], 1080 * all.dot, 0.01) && near(call[4], 1920 * all.dot, 0.01) && call[7] === win.sheet.width && win.sheet.width === 540 && win.sheet.height === 960, call && call.slice(1, 5).map((v) => v.toFixed(1)).join(" "));
  // Names.
  const THREE_ = THREE, material = new THREE_.SpriteMaterial(), sprite = new THREE_.Sprite(material), from = Node_("canvas", it.main.document); from.width = 256; from.height = 64; material.map = { version: 1 }; sprite.userData.canvas = from; sprite.userData.most = [1e6, 1e6]; sprite.position.set(0, 0, -5); sprite.scale.set(1.2, 0.3, 1); it.kit.scene.add(sprite); it.main.P3.names.all.add(sprite); it.kit.scene.updateMatrixWorld(true); it.kit.camera.updateMatrixWorld();
  it.kit.draw(); const sheets = [it.main, win].map((one) => one.document.body.children.find((c) => c.id === "names"));
  check("a name never lies over a panel, however near its robot is", sheets.every((sheet) => /isolation:\s*isolate/.test(sheet.style.cssText)));
  check("a name in the air hangs in every picture that shows names", sheets.every((s) => s && s.children.length === 1), sheets.map((s) => s && s.children.length).join());
  sprite.position.x = -3; it.kit.scene.updateMatrixWorld(true); it.kit.draw(); check("one that is only in the wide window is not in the tall one", sheets[0].children.length === 1 && sheets[1].children.length === 0);
  sprite.position.x = -2.55; it.kit.scene.updateMatrixWorld(true); it.kit.draw(); const edge = sheets[1].children[0]; check("one at the edge is pushed in and not cut in two", !!edge && parseFloat(/translate\(([-\d.]+)px/.exec(edge.style.transform)[1]) >= 0, edge && edge.style.transform); sprite.position.x = 0; it.kit.scene.updateMatrixWorld(true);
  await it.sets("tall", { shows: "plain" }); it.kit.draw(); check("a picture that shows nothing of TikTok has no names", sheets[1].children.length === 0 && sheets[0].children.length === 1);
  const told = [], away = it.main.P3.names.face((secret) => told.push(secret)); check("… and what has a viewer's picture on it in the scene itself is told, because all pictures are one drawing", it.main.P3.names.secret === true);
  await it.sets("tall", { shows: "all" }); await it.sets("tall", { shows: "none" }); await it.sets("tall", { shows: "none" }); check("… each time that changes, and only then, also for a picture with nothing but the game", told.join() === "false,true", told.join());
  await it.sets("tall", { shows: "all" }); away(); await it.sets("tall", { shows: "plain" }); check("… until it is gone", told.length === 3 && it.main.P3.names.faces.size === 0, told.join()); await it.sets("tall", { shows: "all" });
  // The page of the game loads anew, and so does the page of a picture; the windows stay.
  const boxes = () => win.document.body.children.filter((c) => c.id === "names"); it.kit.draw(); const old = boxes(); it.PM.joined(win, "tall", Object.assign({}, win.show)); it.kit.draw();
  check("a window that joins anew has its names once, not a second time over the old ones", old.length === 1 && boxes().length === 1 && boxes()[0] !== old[0] && boxes()[0].children.length === 1, boxes().length);
  win.beat(); const news = win.seen.length; win.seen.length = 0; win.beat(); check("a page that has loaded anew in the same window gets its picture, and asks for it only once", news > 0 && win.seen.length === 0 && boxes().length === 1, [news, win.seen.length]);
  // The robot is put aside.
  it.kit.lead = -330; it.kit.draw(); await rest(5); it.kit.draw(); const aside = win.sheet.getContext().calls.at(-1), far = it.kit.wider, wide_ = far.width; check("where the game puts the robot aside, the tall picture goes along", near(aside[1], far.x - 870 * far.dot, 0.01) && near(aside[3], 1080 * far.dot, 0.01) && wide_ === 1280);
  it.kit.lead = -100; it.kit.draw(); check("… and comes back with it, without the drawing being made anew", near(win.sheet.getContext().calls.at(-1)[1], far.x - 640 * far.dot, 0.01) && it.kit.wider === far); it.kit.lead = 0; for (let n = 0; n < 40; n++) it.kit.draw(); await rest(5); it.kit.draw(); check("… and then the drawing is only as large as it has to be", it.kit.wider !== far && near(win.sheet.getContext().calls.at(-1)[1], it.kit.wider.x - 540 * it.kit.wider.dot, 0.01));
  // Keys.
  const keys = []; it.main.document.body.dispatchEvent = (event) => { keys.push(event.type + " " + event.code); event.defaultPrevented = true; }; let kept = 0; win.tell("keydown", { code: "KeyW", key: "w", preventDefault() { kept += 1; } }); win.tell("keyup", { code: "KeyW", key: "w", preventDefault() {} });
  check("keys that are pressed there drive the game", keys.join() === "keydown KeyW,keyup KeyW" && kept === 1);
  // Its size, a second one, and back.
  win.innerWidth = 700; win.tell("resize"); it.kit.draw(); check("another shape of the window: the picture follows", near(win.sheet.width / win.sheet.height, 700 / 960, 0.01));
  await it.sets("wide", { on: true }); it.loads(it.opened[1]); it.kit.draw(); check("a second one: two windows, one drawing", it.opened.length === 2 && it.opened[1].sheet.getContext().calls.length === 1 && it.kit.renderer.drawn.length >= 5);
  await it.sets("wide", { on: false }); check("switched off: its window closes, and the other one goes on", it.opened[1].closed && !win.closed && !!it.kit.wider);
  win.close(); win.beat(); it.main.beat(); check("a window that is closed by hand: the drawing is small again at once, the setting not yet", !it.kit.wider && it.pictures.tall.on === true && !it.main.document.body.children.some((c) => c.id === "names"));
  await rest(2100); it.main.beat(); await rest(5); check("… two seconds later, when the game is still there, it is switched off and does not come back", it.pictures.tall.on === false && it.opened.length === 2);
}
{
  // Another game with the same settings is being played, and this one is only still open.
  const it = stage(); it.pictures.wide.on = true; await it.play(); const win = it.opened[0]; it.loads(win); it.other.plays = true; it.PM.tell("paint", { enabled: false });
  win.close(); it.main.beat(); await rest(2100); it.main.beat(); await rest(5); check("closed by hand while another game is played: the picture stays switched on for that one", it.pictures.wide.on === true && it.main.asked.some(([a, s]) => a === "/api/play/pictures" && s && s.on === false && s.game === "home") && !it.kit.wider);
  await it.sets("tall", { on: true }); check("… and one that is switched on now opens there, not here as well", it.opened.length === 1);
  it.PM.tell("paint", { enabled: false }); await rest(5); check("… nor as long as this one waits", it.opened.length === 1);
  it.other.plays = false; it.PM.tell("paint", { enabled: true }); it.PM.tell("paint", { enabled: true }); await rest(20); check("it is played again: both come, once", it.opened.length === 3 && new Set(it.opened.slice(1).map((one) => one.name)).size === 2, it.opened.map((one) => one.name).join());
}
{
  const it = stage(); it.pictures.tall.on = true; await it.play(); const win = it.opened[0]; it.loads(win); it.main.closed = true; win.beat();
  check("switched on from the last time: it opens with the game; and it closes with it, and stays switched on", !!win && win.closed && it.pictures.tall.on === true);
}
{
  const it = stage(); it.pictures.wide.on = true; it.pictures.wide.shows = "plain"; await it.play(); const win = it.opened[0]; it.loads(win); check("a coin that lies there while Twitch looks on has no face", it.main.P3.names.secret === true);
  await it.sets("wide", { on: false }); check("… and has it again when that picture is gone", it.main.P3.names.secret === false);
  // The page of the game loads anew while its other window stays: that one asks at once, and the settings are not here yet.
  const late = stage(), sets = [], show = { place: () => Node_("canvas", win.document), set: (one) => sets.push(one) }; late.PM.play({ game: "home", canvas: late.canvas, map: null, words: { open: "" } }); check("a window that asks before the settings are here is not let in, and asks again", late.PM.joined(win, "wide", show) === false && sets.length === 0);
}
{
  const it = stage({ refuses: true }); it.pictures.tall.on = it.pictures.wide.on = true; await it.play(); const button = it.main.document.body.children.filter((c) => c.id === "more-pictures");
  check("a browser that lets no window open: one button, and nothing on it twice", button.length === 1 && it.opened.length === 0); it.main.refuses = false; button[0].heard.click[0](); await rest(5);
  check("a click on it opens them, and it is gone", it.opened.length === 2 && !it.main.document.body.children.some((c) => c.id === "more-pictures"));
}
{
  const it = stage({ navigator: { vendor: "Apple Computer, Inc." } }); let streams = 0, stopped = 0; it.canvas.captureStream = () => { streams += 1; return { getTracks: () => [{ stop() { stopped += 1; } }] }; }; it.pictures.tall.on = true; await it.play(); const win = it.opened[0]; it.loads(win); it.kit.draw(); it.kit.draw();
  const film = win.film, all = it.kit.wider; check("on a Mac the drawing is shown as a film of itself: one film, never copied, and the window shows its part", streams === 1 && film && film.srcObject && film.plays && !(win.sheet.pen && win.sheet.pen.calls.length) && near(parseFloat(film.style.width), all.width / (1080 * all.dot) * 100, 0.01) && near(parseFloat(film.style.left), -(all.x - 540 * all.dot) / (1080 * all.dot) * 100, 0.01));
  await it.sets("tall", { on: false }); check("… and it ends with the last picture", stopped === 1);
}
{
  const it = stage({ obsstudio: {} }); it.pictures.tall.on = true; await it.play(); check("a game that is a source in OBS opens no windows and shows no button", it.opened.length === 0 && it.main.document.body.children.length === 1);
  // Both at once, as when a game starts with both switched on: each is announced and opened before the next one is announced, because Qt does not say which one it is asked for.
  const both = stage(); both.pictures.tall.on = both.pictures.wide.on = true; await both.play(); await rest(20);
  check("two pictures at once open one after the other, each right after it was announced", both.order.join() === "ask tall,open tall,ask wide,open wide" && both.opened.length === 2, both.order);
  // A window of a browser can be pulled larger: it goes back to the shape of the stream.
  for (const [kind, app, w, h] of [["tall", false, 540, 960], ["wide", false, 960, 540], ["tall", true, 540, 960]]) {
    const asked = [], opener = { closed: false, PICTURES: { joined: (_win, _kind, show) => { opener.show = show; return true; } } }, win = Window({ innerWidth: w, innerHeight: h, outerWidth: w, outerHeight: h + 28, opener, location: { search: "?view=" + kind + (app ? "&app=1" : "") } });
    win.resizeTo = (x, y) => { asked.push([x, y]); Object.assign(win, { innerWidth: x, innerHeight: y - 28, outerWidth: x, outerHeight: y }); }; Page(win, () => ({})).join({ set() {} }, () => {}); opener.show.set(set({ shape: "16:9" })); await rest(450); const calm = asked.length === 0;
    Object.assign(win, { innerWidth: w + 200, outerWidth: w + 200 }); (win.heard.resize || []).forEach((run) => run()); await rest(450);
    if (app) check("a window of the app is left alone: nobody can pull at it anyway", calm && asked.length === 0); else check(`a ${kind} window of a browser that was pulled larger goes back to its shape, once`, calm && asked.length === 1 && win.innerWidth === w && win.innerHeight === h, asked);
    if (kind === "wide") { win.innerWidth = w; await rest(1100); opener.show.set(set({ shape: "21:9" })); await rest(450); check("… and in 21:9 it is less high, and as wide as before", asked.at(-1).join() === "960," + (405 + 28), asked); }
  }
  const lone = Window({ location: { search: "?view=tall" } }), PV = Page(lone, () => ({})); let lost = 0; PV.join({}, () => { lost += 1; }); check("another picture without its game says so", lost === 1);
}
console.log(failed ? failed + " checks failed" : "all checks passed");
process.exit(failed ? 1 : 0);
