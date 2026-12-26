// VacuumAdventure as a game of its own: the real page (templates/overlays/_world.html with static/js/alone/) and the real rules
// (static/js/played.js), with a made-up program behind it, a made-up game in front and a clock that only moves when a check says so.
// Run by tests/test_alone.py, or by hand: node tests/menu_check.mjs <folder> [part]
// In the folder: home.html and shine.html as a computer gets them, and tall.html, another picture of the first for a stream (?view=tall); phone.html and info.js as a phone does (scripts/phone.py). There the page
// answers itself (static/js/alone/phone.js), and only the shell around it is made up.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { open } from "./mini_dom.mjs";

const JS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "static/js/"), given = (name) => fs.readFileSync(path.join(process.argv[2], name), "utf8"), PAGES = { home: given("home.html"), shine: given("shine.html"), phone: given("phone.html"), tall: given("tall.html") };
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };

const BROWSER = `
  location.search = ""; location.href = "http://127.0.0.1/play/home"; location.pathname = "/play/home"; innerWidth = 1280; innerHeight = 720; sessionStorage = localStorage;
  Date.now = function () { return 1.8e12 + performance.now(); };
  location.replace = function (address) { location.href = address; };
  matchMedia = function () { return { matches: false }; };
  let dice = 7; Math.random = function () { dice = dice * 16807 % 2147483647; return dice / 2147483647; };
  requestAnimationFrame = function (run) { return setTimeout(function () { run(performance.now()); }, 90); };      // nothing is drawn here: a picture now and then is enough
  document.createRange = function () { return { selectNodeContents() {}, getBoundingClientRect() { return { width: 10 }; } }; };
  const any = function () { return new Proxy(function () {}, { get: function (_it, key) { return key === Symbol.toPrimitive ? function () { return 0; } : key === "then" ? undefined : any(); }, set: function () { return true; }, apply: function () { return any(); }, construct: function () { return any(); } }); };
  Object.getPrototypeOf(document.createElement("canvas")).getContext = function () { return any(); };
  KeyboardEvent = function (type, more) { return Object.assign(new Event(type), more); };`;
const AROUND = `
  SFX = any(); FX = any(); PLAY = any(); ART.medal = function () { return "<svg></svg>"; }; ART.learn = function () {};
  PAD_ALL = function (box) { return Array.from(box.querySelectorAll("button")).filter(function (one) { return !one.disabled && !one.closest("[hidden]"); }); };
  PAD = { LETTERS: {}, kindOf: function () { return "xbox"; }, open: function () { return PAD.one = { used: false, pad: null, config: { on: true, feel: "soft" }, pressed: {}, told: [], changed: function (run) { this.told.push(run); run(this); }, name: function (b) { return "<" + b + ">"; }, steer: function () { return 0; }, throttle: function () { return 0; }, busy: function () { return false; }, press: function (b) { if (this.pressed[b]) this.pressed[b](); }, leave: function () {}, menu: function (box, how) { PAD.at = box && box.id; PAD.back = how && how.back; } }; },
    beside: function (box, now, x, y) { const all = PAD_ALL(box); return all[all.indexOf(now) + x + y] || null; } };      // one after the other, however they are laid out`;
/** A game that takes three seconds to build a place, and cleans three of a hundred every two seconds while it does not stand still. */
const GAME = `
  P3.load = P3.extras = P3.physics = P3.shapes = function () { return Promise.resolve({}); };
  BUILT = []; HAPPENED = []; ON = []; WORKSHOP = []; const RUNS = { on: true, dirt: 1000, elapsed: 0, open: false };
  const made = { FEEL: {}, live: null, start: function* (_three, given) {
    let state; T = given.T;
    const place = function* (next) { RUNS.open = false; yield [0.5, "dust"]; yield new Promise(function (done) { setTimeout(done, 3000); }); state = next; BUILT.push([next.deck, next.size, next.round]); RUNS.dirt = next.begun ? next.dirt : 1000; RUNS.elapsed = next.elapsed; };
    yield* place(given.state);
    setInterval(function () { const runs = RUNS.on && RUNS.open && state.phase === "play"; if (runs) { RUNS.dirt -= 30; RUNS.elapsed += 2; } given.session.post("report", runs ? { dirt: RUNS.dirt, total: 1000, elapsed: RUNS.elapsed } : {}); }, 2000);
    WIN = function () { return given.session.post("won", { seconds: RUNS.elapsed }); };
    return { round: place, open: function () { RUNS.open = true; }, won: function () {}, wear: function () {}, garage: function (on) { WORKSHOP.push(on); }, event: function (data) { if (data.effect !== "charge") HAPPENED.push([data.effect, RUNS.elapsed]); },
      state: function (next) { const other = next.size !== state.size || next.quality !== state.quality; state = Object.assign({}, state, next); RUNS.on = next.enabled; ON.push(next.enabled); return other; } };
  } };
  const plain = { paint: "#fff", light: "#0ff" };
  HOME = Object.assign({ ORDER: ["living", "garden"], PAINTS: [], LIGHTS: [], SKINS: { classic: plain, ladybird: plain, bee: plain, cat: plain, racer: plain, timber: plain, gold: plain, galaxy: plain, melon: plain, frog: plain, donut: plain } }, made); SHINE = made;`;

/** The program: it keeps what the page gives it, and knows one seat. A second page can be opened with the same one. */
const program = () => ({ kept: {}, seat: "", asked: [], broken: false, store: {}, shop: shop(), update: newest(), app: true,
  pictures: { tall: { on: false, cam: "none", at: [0.55, 0.06, 0.4, 0.2], shows: "all", look: "broad", whole: true }, wide: { on: false, cam: "none", at: [0.72, 0.72, 0.25, 0.25], shows: "plain", look: "broad", whole: true, shape: "16:9" } } });
/** The updater, as tiknova/updater.py says it: this is version 1, and the shop window of GitHub has what a check says. */
const newest = () => ({ current: "1", latest: "", available: false, notes: "", checked_at: 0, error: "", has_download: false, can_install: true, reason: "", system: false, stage: "idle", percent: 0, auto_check: true });
const renewed = (it, what, body) => {
  if (what === "check") Object.assign(it.update, { checked_at: 5, latest: "1" }, it.found);
  if (what === "config") it.update.auto_check = body.auto_check;
  if (what === "install") { if (it.refuses) return { success: false, error: it.refuses }; Object.assign(it.update, { stage: "downloading", percent: 0, error: "" }); }
  return {};
};
/** The levels that are sold, as levels.public in tiknova/levels.py says it: three of them, one newer than the program. */
const shop = () => ({ levels: [{ id: "living", state: "free" }, { id: "garden", state: "free" }, { id: "pirate", state: "locked", shots: 2 }, { id: "moon", state: "locked", shots: 0 }, { id: "pinball", state: "locked", new: true, shots: 0, name: "Pinball machine", line: "Bumpers", told: "Between bumpers and flippers.", picture: "/levels/home/pinball/picture?1" }].map((level) => ({ ready: level.state === "free", waits: false, new: false, ...level })),
  credits: 0, redeemed: false, member: 0, ended: 0, offers: [{ id: "one", levels: 1, price: "3 €" }, { id: "five", levels: 5, price: "10 €" }, { id: "all", levels: 0, price: "25 €" }], price: "4 €", media: "https://vacuumadventure.com/media/", busy: { level: "", done: 0, of: 0, error: "" }, late: 0 });
const levelsOf = (it) => { const open = it.shop.levels.filter((level) => level.state !== "locked" && level.ready).map((level) => level.id); return { shop: structuredClone(it.shop), known: it.shop.levels.map((level) => level.id), open, about: {}, faces: Object.fromEntries(open.map((level) => [level, { picture: `/${level}.webp` }])) }; };
/** What the shop is asked for, and what comes of it. */
const trade = (it, what, body) => {
  const level = (id) => it.shop.levels.find((one) => one.id === id), no = (error) => ({ success: false, error }); let got = {};
  if (what === "redeem") {
    if (body.code === "ABCD-EFGH-JKLM-NPQR") { it.shop.credits = 2; got = { credits: 2, levels: [], member: false }; }
    else if (body.code === "2222-3333-4444-5555") { it.shop.member = 1.9e9; it.shop.levels.forEach((one) => { if (one.state === "locked") one.state = "member"; }); it.shop.busy = { level: "moon", done: 1, of: 3, error: "" }; got = { credits: 0, levels: [], member: true }; }
    else return no("This code is not known. Check it against the e-mail.");
    it.shop.redeemed = true;
  } else if (what === "choose") { it.shop.credits -= 1; level(body.level).state = "yours"; it.shop.busy = { level: body.level, done: 0, of: 1, error: "" }; }
  else if (what === "release") { it.shop = shop(); }
  return { success: true, got };
};
/** The shell of a phone: what it is told, and the answers to what is asked. The page is loaded with what was kept there. */
const shell = (kind, more) => ({ ...program(), kind, start: { kept: {}, packs: {}, kind, system: "android", tag: "en", memory: 4000, fell: false, ...more }, said: [], browser: kind !== "tv" });
const carried = (it, at, text) => {
  const said = JSON.parse(text), answer = (what) => queueMicrotask(() => at.page.window.SHELL.answer(said.id, what)); it.said.push(said);
  if (said.what === "keep") it.start.kept[said.name] = said.text; else if (said.what === "begun") it.start.fell = false; else if (said.what === "visit") answer({ fine: it.browser }); else if (said.id) answer({ error: "no connection" });
};
function play(world, it = program(), around = {}) {                // around: the window that opened this one, and what stands in its address
  const own = [...PAGES[world].matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).find((code) => code.includes("const WORLD"));
  let page = null, more = { ...around.window };
  const scripts = [{ code: BROWSER + "location.search = " + JSON.stringify(around.search || "") + ";" }, JS + "overlay.js", { code: AROUND }, JS + "play3d.js", JS + "pictures.js", JS + "played.js", ...(around.search ? [] : [JS + "alone/host.js"]), ...(it.kind || around.search ? [] : [JS + "alone/streams.js", JS + "alone/updates.js"]), ...(around.search ? [] : [JS + "alone/menu.js"]), { code: GAME }, { code: own + (around.search ? "" : "\nwindow.MENU = menu;") }];
  if (it.kind) {                                                   // as scripts/phone.py puts it together: the shell first, then what stands there for the program, and the fingers
    scripts.splice(0, 2, { code: BROWSER }, { code: "SHELL_START = " + JSON.stringify(it.start) + ";" }, { code: given("info.js") }, JS + "alone/ed25519.js", JS + "alone/levels.js", JS + "alone/phone.js", JS + "overlay.js");
    scripts.splice(scripts.indexOf(JS + "alone/menu.js"), 0, JS + "alone/touch.js"); more = { ...more, SHELL_SEND: (text) => carried(it, more, text), Response, TextEncoder, TextDecoder, Uint8Array, crypto, atob, btoa };
  }
  page = more.page = open(PAGES[it.kind ? "phone" : world], scripts, (url, body) => {
    const what = url.split("/").pop();
    it.asked.push([what, body]);      // the first question comes while the page is still being opened
    if (url === "/api/i18n") { if (body) it.language = body.language; return { language: "en", chosen: it.language || "", languages: [{ code: "en", name: "English" }, { code: "de", name: "Deutsch" }] }; }
    if (url.startsWith("/api/home/levels/")) return trade(it, what, body);
    if (url === "/api/play/pictures") { if (body) { const { kind, ...set } = body; Object.assign(it.pictures[kind], set); } return { success: true, pictures: structuredClone(it.pictures), app: it.app }; }
    if (url === "/api/play/picture") return it.none ? { success: false, error: "This window cannot open other ones." } : { success: true, window: "app", width: 540, height: 960, waits: false };
    if (url.startsWith("/api/update")) return { success: true, ...renewed(it, what, body), update: structuredClone(it.update) };
    if (!url.startsWith("/api/alone/")) return { success: true };
    if (what === "seat") { if (it.seat && it.seat !== body.before && it.seat !== body.page) return { success: true, granted: false }; it.seat = body.page; return { success: true, granted: true, kept: structuredClone(it.kept), window: true, version: "1", levels: levelsOf(it) }; }
    if (what === "levels") return { success: true, levels: levelsOf(it) };
    if (what === "here") return { success: true, granted: it.seat === body.page };
    if (what === "keep") { if (it.broken) return { success: false }; Object.assign(it.kept, structuredClone(body.kept)); return { success: true }; }
    if (what === "leave") { Object.assign(it.kept, structuredClone(body.kept || {})); it.seat = ""; }
    return { success: true };
  }, { store: it.store, window: more });
  const $ = page.$, win = page.window;
  const at = {
    it, page, win, $, run: (code) => vm.runInContext(code, win), pass: (seconds) => page.pass(seconds * 1000), menu: () => win.MENU.open,
    press: async (code, key = code) => { const goes = win.dispatchEvent(new win.Event("keydown", { code, key })); if (goes && key === "Enter") page.document.activeElement.click(); await page.pass(100); },
    on: (key) => page.document.querySelectorAll("button").find((one) => one.dataset.key === key), click: async (key) => { at.on(key).focus(); at.on(key).click(); await page.pass(100); },
    line: (key) => at.on(key).textContent, focus: () => page.document.activeElement.dataset.key || page.document.activeElement.id, title: () => $("#menu-page").hidden ? "" : $("#menu-page").querySelector("h2").textContent,
    state: () => win.ALONE.now().state, wrong: () => page.errors.length > 0 || $("#stage").classList.contains("away"), last: (what) => it.asked.filter(([name]) => name === what).at(-1),
    again: () => { it.store = Object.fromEntries(page.store); return play(world, it); },
  };
  return at;
}

const mode = process.argv[3] || "all", parts = {
  async start() {                                                  // the start screen, the pause, the way through the pages
    const a = play("home"); await a.pass(0.2);
    check("the start screen is there before the game is", a.menu() && !a.$("#menu").hidden && a.win.BUILT.length === 0 && a.focus() === "play" && a.line("play") === "Start playingLiving room", [a.focus(), a.line("play")]);
    check("it shows the picture of the place meanwhile", a.$("#menu-still").style.backgroundImage === 'url("/living.webp")' && !a.$("#menu").classList.contains("built"));
    await a.pass(8);
    check("then the place itself is behind it, and it stands still", a.$("#menu").classList.contains("built") && a.win.ON.at(-1) === false && a.state().elapsed === 0 && a.menu(), a.win.ON);
    a.page.document.activeElement = a.$("#scene3d"); await a.press("ArrowDown");
    check("a key goes on from the line that shines, even if the focus was elsewhere", a.focus() === "levels" && a.on("levels").classList.contains("at"), a.focus());
    await a.press("Enter"); check("Enter opens the levels, on the one that is open", a.title() === "Choose a level" && a.focus() === "level:living", [a.title(), a.focus()]);
    await a.press("ArrowRight"); await a.press("Enter"); check("a level says its sizes", a.title() === "Garden" && a.focus() === "size:medium", [a.title(), a.focus()]);
    await a.press("Escape"); check("Esc goes back, to the same level", a.title() === "Choose a level" && a.focus() === "level:garden", a.focus());
    await a.press("Escape"); check("and to the same line", a.title() === "" && a.focus() === "levels" && a.menu(), a.focus());
    await a.press("Escape"); check("and from the start screen into the round", !a.menu() && a.win.ON.at(-1) === true && a.$("#line").textContent.includes("Living room"));
    await a.pass(20); check("now it runs, and the rules hear of it", a.state().elapsed >= 16 && a.state().dirt < 800, a.state().elapsed);
    const before = a.state().elapsed; await a.press("Escape");
    check("Esc is the pause as well: how far it is stands there", a.menu() && a.win.ON.at(-1) === false && /^Go on playingLiving room, \d+ % clean$/.test(a.line("play")), a.line("play"));
    await a.pass(120); check("in the pause no time passes, and nothing happens", a.state().elapsed - before <= 2 && a.win.HAPPENED.length === 0, [before, a.state().elapsed, a.win.HAPPENED]);
    await a.press("Enter"); check("Enter goes on", !a.menu() && a.win.ON.at(-1) === true);
    a.win.dispatchEvent(new a.win.Event("keydown", { code: "Escape", key: "Escape", repeat: true })); await a.pass(0.2); check("a key that is held down does not open it again and again", !a.menu());
    a.win.PAD.one.pressed.start(); await a.pass(0.1); check("Start on a controller is the pause", a.menu() && a.win.PAD.at === "menu"); await a.click("settings"); a.win.PAD.one.pressed.start(); a.win.PAD.one.pressed.start(); await a.pass(0.1); check("and leads out of every page and back into the round", !a.menu() && a.win.PAD.at === null, a.win.PAD.at);
    await a.press("KeyL", "l"); check("L opens the levels", a.menu() && a.title() === "Choose a level"); await a.press("Escape"); await a.press("Escape");
    await a.press("Escape"); await a.click("workshop"); check("the workshop opens without the menu", !a.menu() && a.win.WORKSHOP.at(-1) === true && !a.$("#garage").hidden); await a.pass(90); check("and stays open: nobody is waiting", !a.$("#garage").hidden);
    await a.press("Escape"); check("Esc closes it and does not open the menu", a.$("#garage").hidden && !a.menu());
    check("nothing went wrong", !a.wrong(), a.page.errors);
  },
  async rounds() {                                                 // other places and sizes, a place that is clean, what is kept
    const a = play("home"); await a.pass(8); await a.press("Escape"); await a.pass(10);
    await a.press("KeyL", "l"); await a.click("level:garden"); check("it says that the running round does not count", a.$("#menu-body").textContent.includes("does not count")); await a.click("size:small");
    check("a size starts that place in it", !a.menu() && a.state().deck === "garden" && a.state().size === "small" && a.state().elapsed === 0, a.state()); await a.pass(6);
    check("and it is built once, without loading the page again", JSON.stringify(a.win.BUILT) === '[["living","medium",1],["garden","small",2]]' && a.page.reloads === 0, a.win.BUILT);
    await a.pass(20); a.win.WIN(); await a.pass(0.3); check("a place that is clean: the card has no hurry", a.$("#stage").classList.contains("over") && a.$("#next").textContent === "", a.$("#next").textContent);
    await a.press("Enter"); check("a button that is still being hammered chooses nothing", a.win.BUILT.length === 2);
    await a.pass(3); check("then the first button can be pressed, with a controller too", a.focus() === "card-next" && a.win.PAD.at === "card-go", [a.focus(), a.win.PAD.at]);
    await a.pass(120); check("no round begins by itself", a.state().phase === "won" && a.win.BUILT.length === 2);
    await a.press("Escape"); check("the start screen offers the next round", a.menu() && a.line("play") === "Next roundGarden is clean" && a.line("levels").endsWith("1 of 6 stars"), [a.line("play"), a.line("levels")]);
    await a.click("levels"); check("the star is on the shelf", a.on("level:garden").querySelectorAll(".got").length === 1 && a.on("level:living").querySelectorAll(".got").length === 0); await a.press("Escape"); await a.press("Escape");
    check("back on the card its button is chosen again", !a.menu() && a.focus() === "card-next", a.focus());
    await a.press("Enter"); await a.pass(6); check("the next place", a.win.BUILT.length === 3 && a.win.BUILT[2][0] === "living" && a.state().phase === "play" && !a.menu(), a.win.BUILT);
    await a.pass(4); a.win.WIN(); await a.pass(3); await a.click("card-again"); await a.pass(6); check("once more: the same place, a new round", a.win.BUILT.length === 4 && a.win.BUILT[3][0] === "living" && a.state().round === 4, a.win.BUILT);
    a.win.WIN(); await a.pass(0.5); await a.press("KeyQ", "q"); a.run("choose({ autopilot: true })"); await a.pass(40); check("in auto mode it goes on by itself", a.state().round > 4 && a.win.BUILT.length > 4, a.win.BUILT);
    a.run("choose({ autopilot: false })"); await a.pass(14);
    const was = a.state(), b = a.again(); await b.pass(0.3); check("the page opens again where it was", b.state().round === was.round && b.state().deck === was.deck && b.menu(), [b.state().round, was.round]);
    check("nothing went wrong", !a.wrong() && !b.wrong(), [a.page.errors, b.page.errors]);
  },
  async settings() {                                               // what is chosen in the menu is kept, and the page comes back to it
    const a = play("home"); await a.pass(1); await a.click("settings"); await a.click("volume-less"); await a.click("music-more");
    check("the sound changes while the place is still being built", a.win.BUILT.length === 0 && a.state().sound.volume === 60 && a.state().sound.music_volume === 80 && a.$("#menu-body").textContent.includes("60 %"), a.state().sound);
    for (let n = 0; n < 7; n++) await a.click("volume-less"); check("at the bottom it is off", a.state().sound.on === false && a.$("#menu-body").textContent.includes("0 %")); await a.click("volume-more"); check("and comes back softly", a.state().sound.on && a.state().sound.volume === 10, a.state().sound);
    await a.pass(8); await a.click("surprises"); check("how often is asked first, on what is set", a.title() === "Surprises" && a.focus() === "how-seldom", a.focus());
    check("what stops the player only comes from “sometimes” on", a.on("sock").disabled && a.on("dark").disabled && !a.on("popcorn").disabled); await a.click("how-often"); check("now it can be chosen", !a.on("sock").disabled && a.on("sock").getAttribute("aria-checked") === "true" && a.on("how-often").getAttribute("aria-pressed") === "true");
    await a.click("sock"); await a.click("party"); await a.click("peak"); await a.pass(1);
    check("all of it is kept", a.it.kept.home.surprises === "often" && a.it.kept.home.surprise_off.join() === "sock" && a.it.kept.home.surprise_feast === true && a.it.kept.home.surprise_peak === true, a.it.kept.home);
    await a.click("how-off"); check("off: there is nothing to choose", ["helper", "popcorn", "sock", "party", "peak"].every((key) => a.on(key).disabled)); await a.press("Escape"); check("the line says it", a.on("surprises").textContent === "SurprisesOff" && a.focus() === "surprises", a.on("surprises").textContent);
    a.it.broken = true; await a.click("hud"); await a.pass(5); check("what cannot be written now", a.it.kept.home.hud !== false); a.it.broken = false; await a.pass(3); check("is written as soon as it goes again", a.it.kept.home.hud === false);
    await a.click("quality-low"); await a.pass(1); check("another picture quality loads the page again", a.page.reloads === 1 && a.last("leave"), a.page.reloads);
    const b = a.again(); await b.pass(1); check("and comes back to the settings", b.menu() && b.title() === "Settings" && b.state().quality === "low", b.title()); await b.press("Escape"); check("behind them is the start screen", b.menu() && b.title() === "");
    await b.click("settings"); await b.click("language"); await b.click("tongue-de"); await b.pass(1); check("a language: kept, and the page loads anew", b.it.language === "de" && b.page.reloads === 1); const c = b.again(); await c.pass(1); check("back in the settings", c.title() === "Settings");
    await c.click("back"); await c.click("controller"); check("the keys are named", c.$("#menu-body").textContent.includes("Pause and menuEsc")); const pad = c.win.PAD.one; if (pad) { pad.pad = { name: "DualSense", kind: "ps5", link: "cable", battery: 80, shakes: true, heavy: true }; pad.used = true; pad.told.forEach((run) => run(pad)); } await c.pass(8);
    check("nothing went wrong", !a.wrong() && !b.wrong() && !c.wrong(), [a.page.errors, b.page.errors, c.page.errors]);
  },
  async alone() {                                                  // what happens by itself, controllers that come and go, a second window
    const it = program(); it.kept = { home: { surprises: "often" } }; const a = play("home", it); await a.pass(8); await a.press("Escape"); a.run("RUNS.dirt = 100000;"); 
    const seen = []; let shown = ""; for (let n = 0; n < 1200 && seen.length < 24; n++) { await a.pass(0.25); const now = a.$("#soon").hidden ? "" : a.$("#soon").textContent; if (now !== shown) { shown = now; if (now) seen.push([now, a.page.time / 1000, a.win.HAPPENED.length]); } }
    const soon = seen.filter(([text]) => /in \d second/.test(text)), first = soon.find(([text]) => text.endsWith("in 3 seconds"));
    check("trouble is announced and counted down", first && soon.some(([text]) => text === first[0].replace("3 seconds", "2 seconds")) && soon.some(([text]) => text === first[0].replace("3 seconds", "1 second")), seen.slice(0, 8));
    const then = first && seen.find(([text, at]) => at > first[1] && text === first[0].replace("in 3 seconds", "now")); check("and then it is there, in the game too", then && then[1] - first[1] >= 2.5 && then[1] - first[1] <= 4 && then[2] > first[2], [first, then]);
    check("a help is said by its name, without a sender", seen.some(([text]) => text.endsWith("comes to help you")) && a.win.T.told("living", "helper") === "" && a.win.T.told("living", "pulse") !== "", seen.map(([text]) => text));
    a.win.ALONE.connected = () => true; check("with a chat it is said who it was", a.win.T.told("living", "helper").includes("{0}")); a.win.ALONE.connected = () => false;
    const pad = a.win.PAD.one, tell = () => pad.told.forEach((run) => run(pad)); pad.pad = { name: "DualSense", kind: "ps5" }; pad.used = true; tell(); check("the hints name the buttons of the controller", a.$("#howto").textContent.includes("<south>") && a.$("#howto").textContent.includes("<start>"), a.$("#howto").textContent);
    pad.pad = null; pad.used = false; tell(); check("the controller is gone in the middle of a round: it waits", a.menu() && a.win.ON.at(-1) === false && a.line("controller") === "ControllerThe connection is lost", a.line("controller"));
    pad.pad = { name: "DualSense", kind: "ps5" }; pad.used = true; tell(); check("and it is back", a.line("controller") === "ControllerDualSense connected", a.line("controller")); await a.press("Enter"); pad.used = false; tell(); pad.pad = null; tell(); check("one that only lay there may go", !a.menu());
    it.seat = "another"; await a.pass(3); check("another window plays now: this one loads again", a.page.reloads === 1, a.page.reloads);
    it.store = {}; const b = play("home", it); await b.pass(2); check("and says why it does not play", b.$("#menu").hidden && b.$("#stage").classList.contains("away") && b.$("#notice").textContent.includes("another window")); await b.press("ArrowDown"); await b.press("Escape"); check("no key does anything there", b.$("#menu").hidden);
    it.seat = ""; await b.pass(12); check("until the other one is closed", !b.$("#menu").hidden && b.menu() && !b.$("#stage").classList.contains("away") && b.win.BUILT.length === 1, b.win.BUILT);
    await b.click("quit"); await b.pass(1); check("quit: kept, said goodbye, and the program is told", b.it.asked.filter(([name]) => name !== "here").slice(-2).map(([name]) => name).join() === "leave,quit" && b.page.document.querySelector(".goodbye"), b.it.asked.slice(-6).map(([name]) => name)); await b.press("ArrowDown"); await b.press("Escape"); await b.pass(5);
    check("nothing went wrong", !a.page.errors.length && !b.page.errors.length, [a.page.errors, b.page.errors]);
  },
  async shop() {                                                   // the levels that are sold, a code, and what it brings
    const a = play("home"), pages = () => a.page.document.querySelectorAll(".tile"), text = () => a.$("#menu-body").textContent, news = () => a.$("#menu-news").hidden ? "" : a.$("#menu-news").textContent, looks = () => a.it.asked.filter(([name]) => name === "look").length;
    const type = async (words) => { const line = a.$("#menu-write"); line.value = words; line.dispatchEvent(new a.win.Event("input")); await a.pass(0.1); }, told = () => a.page.news("home_levels_updated", {});
    await a.pass(8); check("nobody is asked before somebody looks", looks() === 0 && a.line("shop") === "Shop and codesMore levels, your code, membership", a.line("shop"));
    await a.click("levels"); check("the shelf has the open levels first, then the others", pages().map((one) => one.dataset.key).join() === "level:living,level:garden,level:pirate,level:moon,level:pinball" && a.page.document.querySelectorAll(".closed").length === 3 && a.line("level:pirate") === "The Golden GullLocked" && a.line("level:pinball") === "NewPinball machineLocked" && looks() === 1, pages().map((one) => one.textContent));
    await a.click("level:pirate"); check("a level that is closed says what it is like and what it costs", a.title() === "The Golden Gull" && a.focus() === "buy-one" && text().includes("treasure") && a.line("buy-all").endsWith("25 €") && a.line("buy-member").endsWith("4 € a month") && !a.on("size:small"), [a.title(), a.focus(), text().slice(0, 300)]);
    check("its film and its pictures come from the website", a.$("video").src === "https://vacuumadventure.com/media/clips/pirate.mp4" && a.page.document.querySelectorAll(".shots button").length === 3); a.on("shot:2").focus(); check("a picture is shown large when one goes to it", a.$(".seen i").style.backgroundImage.includes("shots/pirate-2.webp") && a.$("video").hidden, a.$(".seen i").style.backgroundImage);
    await a.click("buy-five"); check("Ko-fi opens in the browser, and it is said what comes then", a.last("visit")[1].what === "five" && news().includes("The code comes by e-mail"), [a.last("visit"), news()]);
    await a.click("code"); check("a code can be written at once", a.title() === "Enter a code" && a.focus() === "menu-write" && news() === "" && a.$(".letters").hidden, [a.focus(), news()]);
    await type("abcdefghj"); check("it stands there as in the e-mail", a.$("#menu-write").value === "ABCD-EFGH-J", a.$("#menu-write").value); await a.press("KeyD", "d"); await a.press("KeyF", "f"); check("the letters belong to the line", a.focus() === "menu-write");
    await a.press("Enter"); check("a wrong code: why, and it can be corrected", a.last("redeem")[1].code === "ABCD-EFGH-J" && news().startsWith("This code is not known") && a.$("#menu-news").classList.contains("bad") && a.$("#menu-write").value === "ABCD-EFGH-J" && a.focus() === "menu-write", [news(), a.focus()]);
    await type("psrpt-s1.aBc"); check("a supporter key stays as it is", a.$("#menu-write").value === "psrpt-s1.aBc"); await a.press("ArrowUp"); check("up is the way back", a.focus() === "back"); await a.press("ArrowDown"); a.$("#menu-write").focus(); await a.press("ArrowDown"); check("down is the button", a.focus() === "send");
    await type("ABCDEFGHJKLMNPQR"); a.$("#menu-write").focus(); await a.press("Enter"); check("back at the level, which can be chosen now", a.title() === "The Golden Gull" && a.focus() === "take" && news().includes("choose your levels") && a.line("take").includes("still choose 2 levels") && !a.on("buy-one"), [a.title(), a.focus(), news()]);
    await a.press("Enter"); check("it is asked first, and the safe answer is there", a.title() === "Choose The Golden Gull?" && a.focus() === "no" && !a.last("choose"), [a.title(), a.focus()]); await a.press("Enter"); check("no: nothing has happened", a.title() === "The Golden Gull" && a.focus() === "take" && !a.last("choose"));
    await a.click("take"); await a.click("yes"); await a.pass(0.2); check("yes: it is the player's, and on its way", a.last("choose")[1].level === "pirate" && news() === "The Golden Gull is yours now." && text().includes("Downloading…") && !a.on("take") && !a.on("load"), [news(), text().slice(-80)]);
    Object.assign(a.it.shop.levels[2], { ready: true }); a.it.shop.busy.level = ""; told(); await a.pass(0.3); check("it has arrived: the page says so by itself", a.on("size:small") && a.focus() === "size:medium" && news() === "The Golden Gull is yours now.", a.focus());
    await a.click("size:small"); await a.pass(5); check("and it is played", !a.menu() && a.win.BUILT.at(-1).slice(0, 2).join() === "pirate,small", a.win.BUILT);
    a.win.dispatchEvent(new a.win.Event("pagehide")); const b = a.again(); await b.pass(8); check("loaded again in the middle of a round: it goes on there", !b.menu() && b.win.BUILT.length === 1 && b.win.BUILT[0][0] === "pirate", [b.menu(), b.win.BUILT]);
    await b.press("Escape"); check("a level to choose is on the start screen", b.line("shop") === "Shop and codesYou may still choose one level.", b.line("shop")); await b.click("levels"); check("and on the shelf", b.line("level:moon").endsWith("Choose this one") && !b.on("level:pirate").classList.contains("closed")); await b.press("Escape");

    // with a controller in hand
    const pad = b.win.PAD.one, tell = () => pad.told.forEach((run) => run(pad)); await b.click("shop"); check("the shop begins at the code", b.focus() === "code" && b.on("refresh") && b.on("release"), b.focus()); await b.click("code"); pad.pad = { name: "DualSense", kind: "ps5" }; pad.used = true; tell(); await b.pass(0.1);
    check("the letters are there as buttons", !b.$(".letters").hidden && b.focus() === "letter-2" && b.$(".letters").querySelectorAll("button").length === 33, b.focus()); for (const letter of "222") b.on("letter-2").click(); b.on("letter-A").click(); b.on("rubout").click(); for (const letter of "233334444555") b.on("letter-" + letter).click(); check("not whole yet", b.focus() === "letter-2" && b.$("#menu-write").value === "2222-3333-4444-555", b.$("#menu-write").value);
    b.on("letter-5").click(); check("the last letter leads to the button", b.focus() === "send"); b.on("send").click(); await b.pass(0.2); check("a membership opens everything, and it is said what arrives", b.title() === "Shop and codes" && b.$("#menu-news").textContent === "Thank you! Your levels are being downloaded." && b.$(".how").textContent === "Downloading On the moon (2 of 3)…", [b.title(), b.$("#menu-news").textContent, b.$(".how") && b.$(".how").textContent]);
    b.it.shop.busy.level = ""; b.it.shop.credits = 0; b.page.news("home_levels_updated"); await b.pass(0.2); check("then how long it runs", b.$(".how").textContent.startsWith("Your membership runs until "), b.$(".how").textContent);
    b.it.shop.member = 0; b.it.shop.ended = 1.7e9; b.it.shop.levels.forEach((one) => { if (one.state === "member") one.state = "locked"; }); b.page.news("home_levels_updated"); await b.pass(0.2); check("and when it is over", b.$(".how").textContent.startsWith("Your membership ended on "), b.$(".how").textContent);
    await b.click("lost"); check("an address has letters of its own", b.$(".letters").querySelectorAll("button").length === 42 && b.focus() === "letter-1"); for (const letter of "a@b.de") b.on("letter-" + letter).click(); await b.click("send"); await b.pass(0.2); check("new codes are asked for", b.last("lost")[1].email === "a@b.de" && b.title() === "Shop and codes" && b.$("#menu-news").textContent.includes("new codes are on their way"), b.last("lost"));
    b.it.shop.levels.forEach((one) => { if (one.state !== "free") one.state = "yours"; }); b.page.news("home_levels_updated"); await b.pass(0.2); check("who has everything is offered nothing", !b.on("buy-one") && b.$("#menu-page").querySelector("header p").textContent.startsWith("Every level is yours"));
    await b.click("release"); check("to give the levels back is asked first", b.focus() === "no" && !b.last("release")); await b.click("yes"); await b.pass(0.2); check("then they are gone", b.last("release") && b.title() === "Shop and codes" && b.on("buy-one") && !b.on("release") && b.$("#menu-news").hidden, b.title());
    check("nothing went wrong", !a.wrong() && !b.wrong(), [a.page.errors, b.page.errors]);
  },
  async phone() {                                                  // under the fingers, on a TV, and what the device around it does
    const a = play("home", shell("phone")), root = () => a.$("#touch"), finger = (where, type, x = 0, y = 0, id = 1) => where.dispatchEvent(new a.win.Event(type, { pointerId: id, clientX: x, clientY: y })), said = (what, it = a.it) => it.said.filter((one) => one.what === what);
    await a.pass(0.3); check("the page starts without a program", a.menu() && a.line("play") === "Start playingLiving room" && a.it.asked.length === 0 && said("begun").length === 1, [a.line("play"), a.it.asked]);
    check("the picture begins with what needs the least", a.state().quality === "low", a.state().quality); await a.pass(8);
    check("nothing is said about keys", a.$("#stage").classList.contains("fingers") && !root().classList.contains("away")); await a.click("play"); check("a tap begins the round", !a.menu());
    const pad = a.win.PAD.one, zone = a.$("#touch-zone"), ring = a.$("#touch-ring"), tell = () => pad.told.forEach((run) => run(pad));
    zone.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 });
    check("nobody touches it: it stands still", pad.steer() === 0 && pad.throttle() === 0 && !pad.busy()); finger(zone, "pointerdown", 200, 150); check("nor when the thumb only rests there", pad.steer() === 0 && pad.throttle() === 0 && ring.classList.contains("held"));
    finger(zone, "pointermove", 200, 80); check("up is forward", pad.throttle() === 1 && pad.steer() === 0 && pad.busy(), [pad.throttle(), pad.steer()]); finger(zone, "pointermove", 300, 150); check("to the side it turns and does not drive", pad.steer() === 1 && pad.throttle() === 0, [pad.throttle(), pad.steer()]);
    finger(zone, "pointermove", 0, 400, 2); check("another finger does not steer", pad.steer() === 1); finger(zone, "pointermove", 206, 215); check("down is back", pad.throttle() === -1 && pad.steer() < 0.1, [pad.throttle(), pad.steer()]); finger(zone, "pointerup", 206, 215); check("let go: it stops", pad.throttle() === 0 && !pad.busy() && !ring.classList.contains("held"));
    let breaths = 0, cameras = 0; pad.pressed.south = () => { breaths += 1; }; pad.pressed.west = () => { cameras += 1; }; finger(a.$("#touch-breath"), "pointerdown"); finger(a.$("#touch-breath"), "pointerup"); finger(a.$("#touch-camera"), "pointerdown"); check("the buttons are those of a controller", breaths === 1 && cameras === 1, [breaths, cameras]);
    pad.pad = { name: "DualSense", kind: "ps5" }; pad.used = true; tell(); check("whoever takes a controller sees no buttons", root().classList.contains("away") && !a.$("#stage").classList.contains("fingers")); pad.used = false; tell(); check("a finger brings them back", !root().classList.contains("away") && a.$("#stage").classList.contains("fingers") && !a.menu());
    pad.used = true; tell(); pad.pad = null; pad.used = false; tell(); check("the controller is gone in the middle of a round: it waits, and the fingers can go on", a.menu() && !root().classList.contains("away")); await a.click("play");
    finger(zone, "pointerdown", 200, 150); finger(zone, "pointermove", 200, 80); finger(a.$("#touch-pause"), "pointerdown", 0, 0, 2); await a.pass(0.1); check("pause: the menu is there, and the thumb steers no longer", a.menu() && pad.throttle() === 0); finger(zone, "pointerup"); await a.click("play");

    // the button that leads back, and another app in front
    a.win.SHELL.hear("back"); check("back is the pause", a.menu() && a.title() === ""); await a.click("settings"); check("a phone is always full screen", !a.on("full") && a.on("quality-low")); a.win.SHELL.hear("back"); check("on a page it leads back", a.menu() && a.title() === "" && !said("aside").length); a.win.SHELL.hear("back"); check("and on the start screen out of the game, which stays where it is", said("aside").length === 1 && a.menu());
    await a.click("play"); await a.pass(20); const far = a.state().elapsed; finger(zone, "pointerdown", 200, 150); finger(zone, "pointermove", 200, 80); a.win.SHELL.hear("rest", true); await a.pass(0.1);
    check("another app is in front: the round waits, and everything is written down", a.menu() && pad.throttle() === 0 && JSON.parse(a.it.start.kept.home_game).elapsed === far && far > 0, [far, a.it.start.kept.home_game && a.it.start.kept.home_game.slice(0, 200)]); a.win.SHELL.hear("rest", false); a.win.SHELL.hear("edges", [30, 0, 12.5, 0]); check("what the camera covers is left free", a.page.document.documentElement.style["--edge-left"] === "30px" && a.page.document.documentElement.style["--edge-right"] === "12.5px");
    await a.click("apps"); for (const app of ["tiknova", "controltogether", "cryptopad"]) await a.click("app-" + app); check("the other apps open in the browser", ["tiknova", "controltogether", "cryptopad"].every((app, n) => said("visit")[n].url === a.win.PHONE_INFO.family[app] && said("visit")[n].url.startsWith("https://")) && a.$("#menu-news").hidden, said("visit")); await a.press("Escape");
    await a.click("settings"); await a.click("language"); await a.click("tongue-de"); await a.pass(1); check("another language: past the first page, which knows it", a.win.location.href === "/index.html" && JSON.parse(a.it.start.kept.ui).language === "de", [a.win.location.href, a.it.start.kept.ui]);
    const b = a.again(); await b.pass(8); check("the next start: where it was", b.state().elapsed === far && b.state().round === a.state().round && b.title() === "Settings", [b.state().elapsed, far, b.title()]); b.it.start.fell = true; b.it.start.kept.home = JSON.stringify({ ...JSON.parse(b.it.start.kept.home), quality: "high" });
    const c = b.again(); await c.pass(1); check("after it fell over the picture is a simpler one, and the round is still there", c.state().quality === "low" && c.state().elapsed === far && !c.it.start.fell, [c.state().quality, c.state().elapsed]); await c.press("Escape"); await c.click("quit"); await c.pass(0.5); check("quit: written down, then the shell is told", c.it.said.at(-1).what === "quit" && c.page.document.querySelector(".goodbye"), c.it.said.slice(-2));

    // a TV
    const tv = play("home", shell("tv")); await tv.pass(8); check("no fingers there, but the keys of the remote control", !tv.$("#touch") && tv.$("#menu-keys").textContent.startsWith("OKChoose"), tv.$("#menu-keys").textContent); await tv.press("ArrowDown"); await tv.press("ArrowUp"); await tv.press("Enter"); check("it is played with it", !tv.menu() && tv.$("#howto").textContent === "ArrowsdriveOKDeep breathBackpause", tv.$("#howto").textContent);
    let big = 0; tv.win.PAD.one.pressed.south = () => { big += 1; }; await tv.press("Enter"); check("OK is the big moment", big === 1 && tv.$("#meter-key").textContent === "OK", [big, tv.$("#meter-key").textContent]); tv.win.SHELL.hear("back"); await tv.click("shop"); await tv.click("code"); check("nobody has a keyboard: the letters are there", !tv.$(".letters").hidden && tv.focus() === "letter-2", tv.focus()); await tv.press("ArrowRight"); await tv.press("Enter"); check("and are chosen with the arrows", tv.$("#menu-write").value === "3", tv.$("#menu-write").value);
    await tv.press("Escape"); await tv.press("Escape"); await tv.click("apps"); await tv.click("app-tiknova"); check("without a browser the address is said", tv.$("#menu-news").textContent.endsWith("github.com/Crypto90/TikNova"), tv.$("#menu-news").textContent);
    check("nothing went wrong", !a.wrong() && !b.wrong() && !c.wrong() && !tv.wrong(), [a.page.errors, b.page.errors, c.page.errors, tv.page.errors]);
  },
  async streams() {                                                // the other pictures of the game for a stream: set in the menu, seen in windows of their own
    const opened = [], opens = (address, name) => { const child = play("tall", a.it, { search: address.slice(address.indexOf("?")), window: { opener: a.win, open: () => null, closed: false } }); opened.push({ address, name, child }); child.win.close = () => { child.win.closed = true; }; return child.win; };
    const a = play("home", program(), { window: { open: (...what) => opens(...what) } }), told = () => a.it.asked.filter(([name, body]) => name === "pictures" && body).map(([, body]) => body), both = async (seconds) => { for (let n = 0; n < seconds * 4; n++) { await a.pass(0.25); for (const one of opened) await one.child.pass(0.25); } }, pressed = (key) => a.on(key).getAttribute("aria-pressed") === "true";
    await a.pass(8); await a.click("settings"); check("the settings lead there, and say that no other picture is on", a.line("streams").endsWith("Off"), a.line("streams")); await a.click("streams");
    check("both pictures are off, and nothing was sent", a.title() === "One game, two streams" && a.focus() === "tall-on" && a.on("tall-on").getAttribute("aria-checked") === "false" && a.on("wide-on").getAttribute("aria-checked") === "false" && !told().length, [a.title(), a.focus()]);
    await a.click("wide-shape-21:9"); check("the shape of the wide one", told().at(-1).shape === "21:9" && pressed("wide-shape-21:9") && !pressed("wide-shape-16:9") && a.page.document.querySelectorAll(".sheet")[1].style.aspectRatio === "1920 / 810", told());
    await a.click("tall-look-saving"); check("and how much the tall one shows", told().at(-1).kind === "tall" && told().at(-1).look === "saving" && pressed("tall-look-saving"));
    const cam = a.page.document.querySelectorAll(".sheet .cam")[0], place = () => ["left", "top", "width", "height"].map((side) => parseFloat(cam.style[side])), moves = a.on("tall-left").parentNode;
    check("without a webcam there is none in the drawing, and nothing to move it with", cam.classList.contains("hidden") && moves.hidden); await a.click("tall-cam-top"); check("a webcam at the top is as wide as the picture", !cam.classList.contains("hidden") && place()[1] === 0 && place()[2] === 100 && moves.hidden, place());
    await a.click("tall-cam-free"); const was = place(); check("where I put it: it begins where it stood", was[1] === 0 && was[2] === 100 && !moves.hidden && told().at(-1).at[2] === 1, was);
    for (let n = 0; n < 5; n++) await a.click("tall-less"); await a.click("tall-down"); await a.click("tall-right"); await a.pass(0.5); const now = place(); check("a controller can move it and make it smaller, too", now[2] === 80 && now[1] === 4 && now[0] === 4 && Math.abs(told().at(-1).at[2] - 0.8) < 0.001 && told().at(-1).cam === "free", [now, told().at(-1)]);
    ["tall-cam-top", "tall-cam-free", "tall-less", "tall-less"].forEach((key) => a.on(key).click()); await a.pass(1); check("pressed faster than the program answers, nothing is lost", Math.abs(told().at(-1).at[2] - 0.92) < 0.001 && place()[2] === 92 && a.it.pictures.tall.at[2] === 0.92, [told().at(-1), place()]);
    await a.click("wide-shows"); const off = told().at(-1).shows; await a.click("wide-shows"); check("time and progress: the wide picture never gets more than what does not come from TikTok", off === "none" && told().at(-1).shows === "plain", told().slice(-2)); await a.click("tall-shows"); await a.click("tall-shows"); check("and the tall one shows all there is", told().at(-1).shows === "all");
    await a.click("tall-whole"); check("smaller than the stream, for a small screen", told().at(-1).whole === false);
    a.it.none = true; await a.click("wide-on"); a.page.news("play_pictures", { pictures: structuredClone(a.it.pictures) }); await a.pass(1); check("a window that cannot be opened: the page says why", a.$("#menu-news").textContent === "This window cannot open other ones." && !opened.length, a.$("#menu-news").textContent); a.it.none = false; await a.click("wide-on"); a.page.news("play_pictures", { pictures: structuredClone(a.it.pictures) }); await a.pass(1);
    await a.click("tall-on"); a.page.news("play_pictures", { pictures: structuredClone(a.it.pictures) }); await both(2); const view = opened[0];
    check("one switch, and the window is there: this game's own page, under a name both games share", opened.length === 1 && view.address === "/play/home?view=tall" && view.name === "vacuumadventure-tall", opened.map((one) => [one.address, one.name]));
    check("it has no start screen, and what does not count here is not in it", !view.child.$("#menu") && view.child.$("#soon").hidden && view.child.page.document.title === "VacuumAdventure TikTok", view.child.page.document.title);
    await a.press("Escape"); check("back in the settings the line says it", a.line("streams").endsWith("TikTok"), a.line("streams")); await a.press("Escape"); await a.press("Escape"); await both(1); check("the greeting is in every picture", view.child.$("#line").textContent === a.$("#line").textContent && a.$("#line").textContent.includes("Living room"), view.child.$("#line").textContent);
    a.win.MENU.soon("popcorn"); await both(0.5); const said = view.child.$("#soon"); check("so is what is about to happen", !said.hidden && said.querySelector("b").textContent === a.$("#soon").querySelector("b").textContent && said.lastElementChild.querySelector("span").textContent === "in 3 seconds", said.textContent); await both(1); check("with its seconds", said.lastElementChild.querySelector("span").textContent === "in 2 seconds", said.textContent); await both(6); check("and gone again", said.hidden && a.$("#soon").hidden);
    a.win.WIN(); await both(1); check("a place that is clean: the card is in both, and no picture speaks of a next round that nobody has asked for", view.child.$("#stage").classList.contains("over") && view.child.$("#next").textContent === "", view.child.$("#next").textContent);
    a.it.pictures.tall.on = false; a.page.news("play_pictures", { pictures: structuredClone(a.it.pictures) }); await both(1); check("switched off, the window goes", view.child.win.closed); await a.press("Escape"); await a.click("settings"); check("and the line in the settings knows", a.line("streams").endsWith("Off"), a.line("streams"));
    const b = play("home", { ...program(), app: false }); await b.pass(1); await b.click("settings"); await b.click("streams"); check("in a browser there is no size to choose, and it says that a window may be blocked", !b.on("tall-whole") && b.$("#menu-body").textContent.includes("your browser") && b.$("#menu-body").textContent.includes("In TikNova they play along"), b.$("#menu-body").textContent.slice(-300));
    check("nothing went wrong", !a.wrong() && !b.wrong() && !view.child.page.errors.length, [a.page.errors, b.page.errors, view.child.page.errors]);
  },
  async updates() {                                                // a newer version of the game
    const a = play("home"), text = () => a.$("#menu-body").textContent, corner = () => a.on("newer"), says = async (what) => { Object.assign(a.it.update, what); a.page.news("update_status", structuredClone(a.it.update)); await a.pass(0.2); }, asked = (what) => a.it.asked.filter(([name]) => name === what);
    await a.pass(8); check("nothing newer is known, so the start screen says nothing of it", corner().hidden); await a.click("settings"); check("the settings name the version", a.line("updates") === "Updates1", a.line("updates"));
    await a.click("updates"); check("the page says which version this is, and offers to look", a.title() === "Updates" && a.$("#menu-page").querySelector("header p").textContent === "You have version 1." && text().includes("Not checked yet") && a.focus() === "check", [a.focus(), text()]);
    await a.click("auto"); check("it can be told not to look by itself", asked("config").at(-1)[1].auto_check === false && a.on("auto").getAttribute("aria-checked") === "false"); await a.click("auto");
    await a.click("check"); check("this is the newest one", text().includes("You have the newest version") && !a.on("install") && a.$("#menu-news").hidden, text());
    a.it.found = { latest: "2", available: true, has_download: true, notes: "The garden has a pond.\nThe moon is darker." }; await a.click("check");
    check("a newer one: what is new, and one button that installs it", text().includes("The garden has a pond.") && a.on("install").textContent === "Update and restartVersion 2 is available" && a.focus() === "install" && !a.on("check"), [a.focus(), text()]);
    a.it.found.notes = "## Two streams\n\n- A **tall** picture, see [the page](https://example.org).\n<b>Not a tag</b>\n**For the garden**"; Object.assign(a.it.update, a.it.found); a.page.news("update_status", structuredClone(a.it.update)); await a.pass(0.2); const news = [...a.$("#menu-body").querySelector(".news").children].map((row) => row.tagName + "|" + row.textContent);
    check("it is shown as it is meant, and nothing in it is taken for a page", JSON.stringify(news) === JSON.stringify(["H4|Two streams", "P|A tall picture, see the page.", "P|<b>Not a tag</b>", "H4|For the garden"]), news);
    check("the start screen shows it in its corner", !corner().hidden && corner().textContent === "Version 2 is available"); await a.press("Escape"); check("and the settings do", a.line("updates") === "UpdatesVersion 2 is available"); await a.press("Escape"); await a.click("newer"); check("the corner leads there", a.title() === "Updates" && a.focus() === "install", a.focus());
    a.it.refuses = "TikNova may not write to the folder it is installed in (/opt/games)."; await a.click("install"); check("refused: the program says why, with its own name", a.$("#menu-news").textContent === "VacuumAdventure may not write to the folder it is installed in (/opt/games).", a.$("#menu-news").textContent); a.it.refuses = "";
    a.win.TN_I18N["TikNova may not write to the folder it is installed in ({0})."] = "TikNova darf in {0} nicht schreiben."; a.it.refuses = "TikNova may not write to the folder it is installed in (/opt/games)."; await a.click("install"); check("and in another language too, though only the program knows what stands in the gap", a.$("#menu-news").textContent === "VacuumAdventure darf in /opt/games nicht schreiben.", a.$("#menu-news").textContent); a.it.refuses = "";
    await a.click("install"); check("it loads: how far it is, and nothing that could start it a second time", text().includes("Downloading 0 %") && !a.on("install") && text().includes("Your round is kept."), text());
    const bar = a.$("#menu-body").querySelector(".bar"); await says({ percent: 40 }); check("the bar follows, and the page is not made anew for it", text().includes("Downloading 40 %") && a.$("#menu-body").querySelector(".bar") === bar && String(bar.style["--part"]) === "0.4", bar.style);
    await says({ stage: "testing", percent: 100 }); check("then it is tried out", text().includes("Trying out the new version…") && corner().textContent === "Trying out the new version…", text()); await says({ stage: "restarting" }); check("and this game starts again, not TikNova", text().includes("Restarting VacuumAdventure…") && !text().includes("TikNova"), text());
    await says({ stage: "failed", percent: 0, error: "The downloaded update does not match its checksum, so it was thrown away. Try again." }); check("it went wrong: the page says so, and it can be tried again", text().includes("does not match its checksum") && !!a.on("install"), text());
    await says({ system: true, error: "system:denied" }); check("a package of the system: it says that a password is needed, and that none came", a.on("install").textContent.includes("ask for your password") && text().includes("Your system did not get your password"), text());
    await says({ error: "", stage: "idle", can_install: false, reason: "system:none" }); check("nothing there can ask for it: the way to the page with the downloads", !a.on("install") && text().includes("Your system installed this game as a package")); await a.click("download"); check("which opens in the browser", a.last("visit")[1].what === "update");
    await says({ reason: "You are running TikNova from its source code. Update it with git pull." }); check("run from its source it cannot replace itself", text().includes("You are running VacuumAdventure from its source code."), text());
    const old = program(); old.shop.late = 1; old.shop.redeemed = true; old.shop.levels[4].waits = true; const b = play("home", old); await b.pass(8); await b.click("levels"); await b.click("level:pinball"); check("a level that needs a newer game leads to the updates", !!b.on("updates"), b.$("#menu-body").textContent); await b.click("updates"); check("there", b.title() === "Updates"); await b.press("Escape"); check("and back to the level", b.title() === "Pinball machine", b.title());
    await b.press("Escape"); await b.press("Escape"); await b.click("shop"); check("so does the shop, when bought levels wait for it", !!b.on("updates"));
    const c = play("home", { ...program(), update: { ...newest(), just_updated: true } }); await c.pass(8); check("after an update the start screen says that it worked", c.on("newer").textContent === "VacuumAdventure was updated to version 1." && !c.on("newer").hidden, c.on("newer").textContent);
    const tv = play("home", shell("phone")); await tv.pass(8); await tv.click("settings"); check("on a phone there is no such page", !tv.on("updates") && !tv.on("newer"));
    check("nothing went wrong", !a.wrong() && !b.wrong() && !c.wrong() && !tv.wrong(), [a.page.errors, b.page.errors, c.page.errors, tv.page.errors]);
  },
  async shine() {                                                  // Station Shine has the same start screen
    const a = play("shine"); await a.pass(0.5); check("Station Shine leads back to VacuumAdventure", a.line("other") === "VacuumAdventureThe little robot vacuum" && !a.on("workshop") && !a.on("shop")); await a.pass(8);
    await a.click("levels"); check("its decks are on the shelf", a.title() === "Choose a deck" && a.page.document.querySelectorAll(".tile").length === 11); await a.click("level:lagoon"); await a.click("size:medium"); await a.pass(6);
    check("a deck in the same size is built here", a.page.reloads === 0 && a.win.BUILT.at(-1)[0] === "lagoon", a.win.BUILT); await a.press("KeyL", "l"); await a.click("level:zen"); await a.click("size:large"); await a.pass(1); check("another size is another station: the page loads again", a.page.reloads === 1);
    const b = a.again(); await b.pass(8); check("and goes straight into the round", !b.menu() && b.win.BUILT.length === 1 && b.win.BUILT[0][0] === "zen" && b.win.BUILT[0][1] === "large" && b.win.ON.at(-1) !== false, b.win.BUILT);
    await b.press("Escape"); await b.click("settings"); await b.click("surprises"); check("its surprises have its own names", b.$("#menu-body").textContent.includes("Meteor dust") && b.on("jam").disabled && b.win.T.said.drone === "", b.$("#menu-body").textContent.slice(0, 300));
    await b.press("Escape"); await b.press("Escape"); await b.click("other"); await b.pass(1); check("the other game: everything is kept first", b.last("leave") && b.win.location.href === "/play/home", b.win.location.href);
    const early = play("home"); await early.pass(0.5); await early.click("levels"); await early.click("level:garden"); await early.click("size:large"); await early.pass(1); check("a place chosen before the first one is built: the page begins with it", early.page.reloads === 1); const c = early.again(); await c.pass(8); check("there it is", !c.menu() && c.win.BUILT.length === 1 && c.win.BUILT[0].join() === "garden,large,1", c.win.BUILT);
    check("nothing went wrong", !a.wrong() && !b.wrong() && !early.wrong() && !c.wrong(), [a.page.errors, b.page.errors, early.page.errors, c.page.errors]);
  },
};
for (const name of Object.keys(parts)) if (mode === "all" || mode === name) await parts[name]();
console.log(failed ? `${failed} failed` : "all fine");
process.exit(failed ? 1 : 0);
