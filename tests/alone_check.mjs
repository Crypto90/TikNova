/* The 3D games played alone (static/js/played.js with host.alone): what happens by itself now and then, how far apart, never when the round stands still,
   and that cleaning charges the breath. Run by tests/test_played.py with Node; the clock only moves when a check says so, and chance is made up.
       node tests/alone_check.mjs [home, shine or rest: only this part] [another played.js]
   And the page of the game with a level that is newer than itself: when it hears what the gifts are called there. Run by tests/test_alone.py, which has the page.
       node tests/alone_check.mjs page <folder with home.html, phone.html and info.js> */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { open } from "./mini_dom.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed += 1; console.log((ok ? "ok   " : "FAIL ") + name + (ok || detail === undefined ? "" : "  " + JSON.stringify(detail).slice(0, 600))); };
const window = {};
new Function("window", fs.readFileSync(process.argv[2] !== "page" && process.argv[3] || path.join(root, "static/js/played.js"), "utf8"))(window);
const { PLAYED } = window, TOTAL = 1000, part = process.argv[2] || "";

/** Somebody plays: a window that reports every two seconds while the round runs, and the rules look at the clock four times a second. */
function table(key = "home", { seed = 1, alone = true, settings = {} } = {}) {
  const it = { now: 5000, elapsed: 0, dirt: TOTAL, came: [], heard: [], connected: false, paused: false, box: {}, dice: seed };
  const random = () => { it.dice = it.dice + 0x6D2B79F5 | 0; let t = Math.imul(it.dice ^ it.dice >>> 15, 1 | it.dice); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const host = { clock: () => it.now, random, store: { get: (name) => (name in it.box ? (name === key ? { ...it.box[name] } : structuredClone(it.box[name])) : null), set: (name, value) => { it.box[name] = JSON.parse(JSON.stringify(value)); } },
    emit: (name, data) => { it.heard.push([name, data]); if (name === key + "_event" && (data.id || data.effect === "soon")) it.came.push({ at: it.elapsed, real: it.now, what: data.effect, soon: data.what, who: data.who, round: it.round }); },
    decks: ["living", "garden", "japan"], asks: () => it.connected, connected: () => it.connected, avatar: () => "", gift: () => "", currency: () => "", earn: () => {}, ...(alone ? { alone: true } : {}) };
  const what = PLAYED.GAMES[key];
  it.trouble = (one) => what.troubles.includes(one.what);
  it.open = () => { it.game = PLAYED.open(what, host); it.game.post("seat", { page: "one" }); };
  it.report = () => it.game.post("report", { page: "one", ...(it.paused ? {} : { total: TOTAL, dirt: Math.round(it.dirt), elapsed: it.elapsed, credits: {} }) });
  /** So many seconds pass; meanwhile so much is cleaned in a second. */
  it.pass = (seconds, cleans = 0, step = 0.25) => { for (let n = 0; n < seconds / step; n++) { it.now += step; if (!it.paused) { it.elapsed += step; it.dirt = Math.max(1, it.dirt - cleans * step); } if (Math.round(it.now * 4) % 8 === 0) it.report(); it.game.tick(); } };
  it.win = () => it.game.post("won", { page: "one", seconds: it.elapsed });
  it.next = () => { it.game.post("begin", { page: "one" }); it.elapsed = 0; it.dirt = TOTAL; };
  it.state = () => it.game.now().state;
  it.open(); it.game.configure({ enabled: true, ...settings });
  return it;
}
const ALLOWED = {
  home: { helps: ["helper", "turbo", "crew", "bubbles"], gentle: ["popcorn", "spill", "pillows"], rough: ["sock", "dark"], feast: "party", peak: "tornado", wave: "bubbles" },
  shine: { helps: ["drone", "turbo", "crew", "wave"], gentle: ["dust", "slime", "storm"], rough: ["jam", "blackout"], feast: "airlock", peak: "zero", wave: "wave" },
};
/** Many rounds of ten minutes each, one after the other. */
const minutes = 10;
function rounds(key, settings, many = 12) {
  const it = table(key, { settings, seed: 7 });
  for (let n = 0; n < many; n++) { it.round = n; it.pass(minutes * 60, 0, 0.5); it.win(); it.next(); }
  return it;
}

for (const key of part ? ["home", "shine"].filter((one) => one === part) : ["home", "shine"]) {
  const own = ALLOWED[key];
  check(key + ": by itself it is seldom, without what makes everything dirty again and without the big moment", (({ surprises, surprise_feast, surprise_peak }) => surprises === "seldom" && !surprise_feast && !surprise_peak)(table(key).state()));
  check(key + ": switched off, nothing ever comes", !rounds(key, { surprises: "off" }, 3).came.length);
  for (const [often, [least, most], share, kinds] of [["seldom", [120, 180], 1 / 3, own.gentle], ["sometimes", [60, 90], 2 / 5, [...own.gentle, ...own.rough]], ["often", [30, 50], 1 / 2, [...own.gentle, ...own.rough]]]) {
    const { came, trouble } = rounds(key, { surprises: often }, { seldom: 45, sometimes: 24, often: 14 }[often]), done = came.filter((one) => one.what !== "soon"), name = `${key}, ${often}: `;
    const apart = came.flatMap((one, n) => (n && one.round === came[n - 1].round && came[n - 1].what !== "soon" ? [one.at - came[n - 1].at] : [])), bad = done.filter(trouble).length;
    check(name + "as far apart as it should be", apart.length > 20 && Math.min(...apart) >= least && Math.min(...apart) < least + 0.06 * (most - least) && Math.max(...apart) <= most + 0.5 && Math.max(...apart) > most - 0.1 * (most - least), [Math.min(...apart), Math.max(...apart), apart.length]);
    check(name + "as much trouble as it should be", Math.abs(bad / done.length - share) < 0.06, [bad, done.length]);
    check(name + "no trouble follows another, not even in the next round", done.every((one, n) => !n || !(trouble(one) && trouble(done[n - 1]))));
    check(name + "every trouble is announced three seconds before, and a help is not", came.every((one, n) => (one.what === "soon" ? one.at > minutes * 60 - 4 || (came[n + 1].what === one.soon && Math.abs(came[n + 1].at - one.at - 3) < 0.51) : !trouble(one) || came[n - 1].what === "soon")), came.filter((one, n) => one.what === "soon" && came[n + 1] && Math.abs(came[n + 1].at - one.at - 3) > 0.01));      // what was announced when the round was won does not come
    check(name + "nothing in the first forty-five seconds", came.every((one) => one.at >= 45) && (often !== "often" || came.some((one) => one.at < 46)), Math.min(...came.map((one) => one.at)));
    check(name + "all that may come does come, and nothing else", [...new Set(done.map((one) => one.what))].sort().join() === [...own.helps, ...kinds].sort().join(), [...new Set(done.map((one) => one.what))]);
    check(name + "the wave that cleans a quarter comes once in a round", done.filter((one) => one.what === own.wave).every((one, n, all) => !n || one.round !== all[n - 1].round));
    check(name + "it comes from nobody", came.every((one) => !one.who));
    check(name + "the same trouble does not come twice in a row", done.filter(trouble).every((one, n, all) => !n || one.round !== all[n - 1].round || one.what !== all[n - 1].what));
  }
  const all = new Set(rounds(key, { surprises: "often", surprise_feast: true, surprise_peak: true }, 16).came.map((one) => one.what));
  check(key + ": whoever wants them gets the party and the big moment too", all.has(own.feast) && all.has(own.peak), [...all]);
  const less = rounds(key, { surprises: "often", surprise_off: [own.helps[0], own.rough[0], own.wave, "pulse", 7] }, 8), left = new Set(less.came.map((one) => one.what)), named = less.came.map((one) => one.soon);
  check(key + ": what the player does not want never comes, and the rest still does", ![own.helps[0], own.rough[0], own.wave].some((one) => left.has(one) || named.includes(one)) && left.has(own.helps[1]) && left.has(own.rough[1]) && left.has(own.gentle[0]), [...left]);
  const helps = rounds(key, { surprises: "sometimes", surprise_off: [...own.gentle, ...own.rough] }, 4);
  check(key + ": whoever wants no trouble at all gets only help", helps.came.length > 20 && helps.came.every((one) => own.helps.includes(one.what)), [...new Set(helps.came.map((one) => one.what))]);
  const bare = rounds(key, { surprises: "often", surprise_off: [...own.helps, ...own.gentle, ...own.rough] }, 2); check(key + ": and nothing left is nothing, without a fault", !bare.came.length, bare.came.slice(0, 3));
}

if (!part || part === "rest") {
{ // Who pauses, opens the list of levels or looks at another window misses nothing and is caught by nothing
  const straight = table("home", { settings: { surprises: "often" } }), paused = table("home", { settings: { surprises: "often" } });
  straight.pass(300);
  for (let n = 0; n < 20; n++) { paused.pass(15); paused.paused = true; paused.report(); const before = paused.came.length; paused.pass(400); if (paused.came.length !== before) paused.woken = true; paused.paused = false; paused.report(); }
  check("while the round stands still nothing comes", !paused.woken && straight.came.length > 8);
  check("and afterwards the same things come after the same time of play", straight.came.map((one) => one.what + Math.round(one.at)).join() === paused.came.map((one) => one.what + Math.round(one.at)).join(), [straight.came.map((one) => [one.what, one.at]), paused.came.map((one) => [one.what, one.at])]);
}
{ // A pause between the warning and the trouble
  const it = table("home", { settings: { surprises: "often" } });
  while (!it.came.some((one) => one.what === "soon")) it.pass(0.25);
  const many = it.came.length;
  it.paused = true; it.report(); it.pass(60);
  check("trouble that was announced waits for the player as well", it.came.length === many);
  it.paused = false; it.report(); it.pass(4);
  check("and comes when they are back", it.came.length === many + 1 && it.came.at(-1).what === it.came.at(-2).soon);
}
{ // A window that says nothing any more: the computer sleeps, or the browser has put the page to rest
  const it = table("home", { settings: { surprises: "often" } });
  it.pass(41.5); const heard = it.report; it.report(); it.report = () => {}; it.pass(5.5);      // three seconds of silence are still play: up to 44.5, half a second before the first thing may come
  check("nothing comes while the window is silent", !it.came.length && it.state().open);
  it.report = heard; it.report(); it.pass(8);
  check("and it does when it speaks again", it.came.length);
}
{ // The place is built anew in the middle of a round (another size), and the time begins again
  const it = table("home", { settings: { surprises: "often" } });
  it.pass(400); const many = it.came.length; it.elapsed = 0; it.dirt = TOTAL; it.report(); it.pass(44);
  check("a round that begins again from the start is quiet at first", it.came.length === many);
  it.pass(12);
  check("and does not wait for the time it had planned before", it.came.length > many, it.came.slice(-3));
}
{ // The end of a round belongs to the player
  const it = table("home", { settings: { surprises: "often" } });
  it.dirt = 110; it.pass(600);
  check("nothing comes any more when almost everything is clean", !it.came.length);
  it.dirt = 300; it.pass(60);
  check("and it does again if there is more to do", it.came.length);
}
{ // With viewers
  const it = table("home", { settings: { surprises: "often" } });
  it.connected = true; it.pass(300, 1);
  check("while a chat is there nothing comes by itself", !it.came.length);
  check("and cleaning does not charge the breath: the likes do", it.state().meter === 0);
  it.connected = false; it.pass(120);
  check("without it, it goes on", it.came.length > 1);
}
{ // Another choice in the middle of a round
  const it = table("home", { settings: { surprises: "seldom" } });
  it.pass(60); it.game.configure({ surprises: "often" }); it.pass(52);
  check("more often: it counts at once", it.came.length >= 1);
  it.game.configure({ surprises: "off" }); const many = it.came.length; it.pass(600);
  check("off: nothing any more, not even what was announced", it.came.length === many);
  check("a word that is no choice changes nothing", it.game.configure({ surprises: "constructor", surprise_feast: 1 }).config.surprises === "off" && it.state().surprise_feast === true);
}
{ // Closed and opened again in the middle of a round
  const it = table("home", { settings: { surprises: "seldom" } });
  it.pass(100); it.game.save(); it.open(); it.pass(19);
  check("a game that is opened again goes on where it was: nothing comes at once", !it.came.length);
  it.pass(70);
  check("but in its time", it.came.length);
}
{ // Records
  const it = table("home", { settings: { surprises: "off", size: "small", deck: "garden" } });
  it.game.post("new"); it.elapsed = 0; it.pass(90); it.win();
  check("a round in peace has a record of its own", it.state().record === 90 && it.state().calm && it.game.now().calm.garden.small === 90 && !it.game.now().records.garden, it.game.now());
  it.next(); it.game.configure({ surprises: "often", size: "medium" }); it.game.post("new"); it.elapsed = 0; it.pass(200); it.win();
  const now = it.game.now();
  check("one with surprises another one", now.records.garden.medium === 200 && !now.calm.garden.medium && !now.state.calm && now.state.record === 200, now);
  check("a star is a star, whichever way it was won", now.state.stars.join() === "small,medium", now.state.stars);
  it.next(); it.pass(120); it.game.configure({ surprises: "off" });
  check("a round in which something has happened does not become a quiet one by switching it off", !it.state().calm && it.came.some((one) => one.round === undefined));
  it.win(); it.next();
  check("the next one is", it.state().calm);
}
{ // A place from the shelf, in a size of its own
  const it = table("home", { settings: { surprises: "off" } }), at = () => { const { deck, size, round } = it.state(); return [deck, size, round].join(); };
  const play = (deck, size) => { it.game.post("play", { page: "one", deck, size }); it.elapsed = 0; };
  play("garden", "large"); check("a level can be started in another size, and a round nobody has begun keeps its number", at() === "garden,large,1", at());
  it.pass(5, 10); play("garden", "large"); check("the same one again is a new round, once it has begun", at() === "garden,large,2" && it.state().elapsed === 0, at());
  play("garden", "large"); check("and stays where it is as long as nobody has driven", at() === "garden,large,2", at());
  play("garden", "small"); check("another size alone is another place as well", at() === "garden,small,2", at()); it.pass(30, 10); it.win(); check("its record belongs to that size", it.game.now().calm.garden.small === 30);
  play("living", "enormous"); check("a size that does not exist changes nothing", at() === "living,small,3", at());
  const viewers = table("home", { alone: false }); viewers.game.post("play", { page: "one", deck: "garden", size: "large" }); check("in TikNova the size is a setting, not a part of this", viewers.state().size === "medium" && viewers.state().deck === "garden", viewers.state().size);
}
{ // The breath
  const it = table("home", { settings: { surprises: "off" } });
  it.pass(10, 10);
  const half = it.state().meter;
  it.pass(15, 10);
  check("cleaning charges the breath", half > 0.3 && half < 0.6 && it.state().ready && it.heard.some(([, data]) => data.effect === "charge" && data.ready), [half, it.state().meter]);
  check("and it can be set off", it.game.post("pulse").success && it.state().meter === 0 && it.came.at(-1).what === "pulse" && it.state().calm);
  it.dirt += 200; it.pass(4);
  check("new dirt charges nothing", it.state().meter === 0);
}
{ // TikNova, where viewers play along, has none of this
  const it = table("home", { alone: false });
  it.pass(900, 1);
  check("in TikNova nothing comes by itself", !it.came.length && !("surprises" in it.state()) && !("surprises" in it.game.now().config) && !("calm" in it.game.now()) && it.state().meter === 0);
}
}

// ── The page itself, with a made-up program behind it and a game that takes three seconds to build a place ──
const AROUND = `
  Date.now = function () { return 1.8e12 + performance.now(); }; sessionStorage = localStorage; innerWidth = 1280; innerHeight = 720;
  location.href = "http://127.0.0.1/play/home"; location.pathname = "/play/home"; matchMedia = function () { return { matches: false }; }; requestAnimationFrame = function (run) { return setTimeout(function () { run(performance.now()); }, 90); };
  document.createRange = function () { return { selectNodeContents() {}, getBoundingClientRect() { return { width: 10 }; } }; };
  const any = function () { return new Proxy(function () {}, { get: function (_it, key) { return key === Symbol.toPrimitive ? function () { return 0; } : key === "then" ? undefined : any(); }, set: function () { return true; }, apply: function () { return any(); }, construct: function () { return any(); } }); };
  Object.getPrototypeOf(document.createElement("canvas")).getContext = function () { return any(); };
  SFX = any(); FX = any(); PLAY = any(); ART.medal = function () { return "<svg></svg>"; }; LEARNED = []; ART.learn = function (name) { LEARNED.push(name); };
  PAD_ALL = function (box) { return Array.from(box.querySelectorAll("button")); };
  PAD = { LETTERS: {}, kindOf: function () { return "xbox"; }, beside: function () { return null; }, open: function () { return { used: false, pad: null, config: { on: true, feel: "soft" }, pressed: {}, changed: function (run) { run(this); }, name: function (b) { return b; }, steer: function () { return 0; }, throttle: function () { return 0; }, busy: function () { return false; }, press: function () {}, leave: function () {}, menu: function () {} }; } };`;
const GAME = `
  P3.load = P3.extras = P3.physics = P3.shapes = function () { return Promise.resolve({}); }; OPENED = [];
  const plain = { paint: "#fff", light: "#0ff" };
  HOME = { ORDER: ["living", "garden"], PAINTS: [], LIGHTS: [], SKINS: { classic: plain, ladybird: plain, bee: plain, cat: plain, racer: plain, timber: plain, gold: plain, galaxy: plain, melon: plain, frog: plain, donut: plain }, FEEL: {}, live: null, start: function* (_three, given) {
    const place = function* () { yield [0.5, "dust"]; yield new Promise(function (done) { setTimeout(done, 3000); }); };
    yield* place(); return { round: place, open: function () { OPENED.push(document.getElementById("legend").textContent); }, won: function () {}, wear: function () {}, garage: function () {}, event: function () {}, state: function () { return false; } };
  } };`;
const CARD = { name: "Teapot", line: "Inside the big pot", told: "Tea leaves everywhere.", gifts: { sock: ["Sugar in the brushes", "sugar", null, null] }, drawings: { sugar: "<path/>" } };
/** The page with these levels open. brings(): what is said when it asks what a level brings along, after so many seconds. once: the picture of the teapot is only told with what the shop has. */
function visit(brings, { after = 1, about = {}, kept = {}, once = false } = {}) {
  const html = fs.readFileSync(path.join(process.argv[3], "home.html"), "utf8"), own = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).find((code) => code.includes("const WORLD"));
  const it = { asked: [], kept, faces: { living: { picture: "/l.webp" }, garden: { picture: "/g.webp" }, teapot: { picture: "/levels/home/teapot/picture?1", name: "Teapot" } } }, js = (...names) => names.map((name) => path.join(root, "static/js", name + ".js"));
  const levels = () => structuredClone({ shop: { levels: Object.keys(it.faces).map((id) => ({ id, state: id === "teapot" ? "yours" : "free", ready: true, waits: false, new: false, ...it.faces[id] })), credits: 0, redeemed: true, member: 0, ended: 0, offers: [], price: "", media: "", busy: { level: "", done: 0, of: 0, error: "" }, late: 0 }, known: Object.keys(it.faces), open: Object.keys(it.faces), faces: once ? { ...it.faces, teapot: { name: it.faces.teapot.name } } : it.faces, about });
  const page = it.page = open(html, [{ code: AROUND }, ...js("overlay", "play3d", "pictures", "drive", "played", "alone/host", "alone/twitch", "alone/audience", "gift_sets", "alone/presets", "alone/crowd", "alone/streams", "alone/updates", "alone/menu"), { code: GAME }, { code: own }], (url, body) => {
    const what = url.split("/").pop();
    if (what === "scripts") { it.asked.push(url); return new Promise((done, failed) => page.window.setTimeout(() => { try { done(brings()); } catch (error) { failed(error); } }, after * 1000)); }
    if (what === "seat") return { success: true, granted: true, kept: structuredClone(it.kept), window: true, version: "1", levels: levels() };
    if (what === "levels") return { success: true, levels: levels() };
    if (what === "keep") Object.assign(it.kept, structuredClone(body.kept));
    return { success: true, granted: true, gifts: [], languages: [], update: { stage: "idle" }, pictures: {} };
  }, { window: { IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} } } });
  return Object.assign(it, { run: (code) => vm.runInContext(code, page.window), pass: (seconds) => page.pass(seconds * 1000), legend: () => page.$("#legend").textContent, word: () => page.$("#deck-word").textContent,
    usual: () => it.run("EFFECT.sock[0]"), play: (deck) => it.run(`anew(ALONE.play("${deck}", "medium").state)`), broken: () => page.errors.length > 0 || page.$("#stage").classList.contains("away") });
}
if (part === "page") {
  { // its card is in its pack, and comes while the place is being built
    const a = visit(() => ({ scripts: [], sounds: [], card: CARD })); await a.pass(8);
    check("a round in a place of the game's own asks for nothing", a.run("OPENED.length") === 1 && !a.asked.length && a.legend().includes(a.usual()), [a.run("OPENED.length"), a.asked, a.legend(), a.page.errors.map(String)]);
    const before = a.run("WORLD.places.garden"); a.play("garden"); await a.pass(8);
    check("and it keeps its own name", !a.asked.length && a.run("WORLD.places.garden") === before && before && a.word().includes(before), a.word());
    a.play("teapot"); await a.pass(8);
    const opened = a.run("OPENED").at(-1);
    check("a newer one opens with the names of its own gifts, and their drawings are here", a.run("OPENED.length") === 3 && opened.includes("Sugar in the brushes") && !opened.includes(a.usual()) && a.run("LEARNED.includes('sugar')") && a.word().includes("Teapot"), [opened, a.word(), a.page.errors.map(String)]);
    await a.pass(30); check("the page asks for them once", a.asked.join() === "/levels/home/teapot/scripts", a.asked);
    a.faces.teapot.name = "Teekanne"; a.page.news("home_levels_updated", {}); await a.pass(5); a.run("ALONE.choose({ coins: 60 })"); await a.pass(1);
    check("something new about the levels in the middle of a round takes no name away, and brings a better one of the place", a.legend().includes("Sugar in the brushes") && a.run("WORLD.places.teapot") === "Teekanne" && a.asked.length === 1, [a.legend(), a.run("WORLD.places.teapot"), a.asked]);
    a.faces.teapot.picture = "/levels/home/teapot/picture?2"; a.page.news("home_levels_updated", {}); await a.pass(5); a.run("ALONE.choose({ coins: 50 })"); await a.pass(3);
    check("a level that has another pack is asked again", a.asked.length === 2 && a.legend().includes("Sugar in the brushes") && !a.broken(), a.asked);
    a.play("living"); await a.pass(8); check("and the next place calls them as always", a.legend().includes(a.usual()) && a.asked.length === 2, a.legend());
    a.run("ALONE.play('teapot', 'medium'); ALONE.save()"); await a.pass(5); const b = visit(() => ({ card: CARD }), { kept: a.kept }); await b.pass(9);
    check("so does a page that begins with it", b.run("OPENED.length") === 1 && b.run("OPENED[0]").includes("Sugar in the brushes") && b.asked.length === 1, [b.run("OPENED"), b.asked, b.page.errors.map(String)]);
  }
  for (const [how, brings, after] of [["never comes", () => ({ card: CARD }), 1e6], ["fails", () => { throw new Error("nobody there"); }, 1], ["has no card", () => ({ success: false }), 1]]) {
    const a = visit(brings, { after }); await a.pass(8); a.play("teapot"); await a.pass(20);
    a.page.news("home_levels_updated", {}); await a.pass(5); a.run("ALONE.choose({ coins: 60 })"); await a.pass(5);
    check(`if the answer ${how}, the place opens with its name and the usual gifts, and nobody asks again`, a.run("OPENED.length") === 2 && a.legend().includes(a.usual()) && a.word().includes("Teapot") && a.asked.length === 1 && !a.broken(), [a.run("OPENED"), a.word(), a.asked, a.page.errors.map(String)]);
  }
  { // it comes when the round runs already
    const a = visit(() => ({ card: CARD }), { after: 12 }); await a.pass(8); a.play("teapot"); await a.pass(8); const first = a.legend(); await a.pass(8);
    check("a late answer changes the names in the round that runs", first.includes(a.usual()) && a.legend().includes("Sugar in the brushes") && a.run("OPENED.length") === 2 && !a.broken(), [first, a.legend()]);
  }
  { // the first newer ones have their card in the shop's list
    const a = visit(() => ({ card: CARD }), { about: { teapot: { card: CARD } } }); await a.pass(8); a.play("teapot"); await a.pass(8);
    check("a card that came with the list is not asked for", a.run("OPENED").at(-1).includes("Sugar in the brushes") && !a.asked.length, [a.run("OPENED"), a.asked]);
    const b = visit(() => ({ card: CARD }), { about: { teapot: { card: CARD } }, once: true }), face = async () => (await b.run("server.places()")).places.find((one) => one.deck === "teapot").picture; await b.pass(8); const first = await face(); b.page.news("home_levels_updated", {}); await b.pass(5);
    check("a phone tells its picture only once, and it is there all the same", first === "/levels/home/teapot/picture?1" && await face() === first, [first, await face()]);
  }
  { // on a phone the page answers itself, and what is unpacked there comes from the shell as a file (static/js/alone/phone.js; the levels are made up here, tests/phone_check.mjs has the real ones)
    const files = { "/levels/home/teapot/look/card.json": JSON.stringify(CARD) }, given = (name) => fs.readFileSync(path.join(process.argv[3], name), "utf8"), js = (name) => path.join(root, "static/js/alone", name + ".js");
    const more = { Response, TextEncoder, TextDecoder, Uint8Array, crypto, atob, btoa, SHELL_SEND() {}, fetch: async (address) => new Response(files[address] || "", { status: files[address] ? 200 : 404 }) };
    const page = open(given("phone.html"), [{ code: 'location.pathname = "/play/home"; SHELL_START = ' + JSON.stringify({ kept: {}, packs: {}, kind: "phone", system: "android", tag: "en", memory: 4000 }) + ";" }, { code: given("info.js") }, js("ed25519"),
      { code: "LEVELS = { open: async function (_info, shell) { return { keepUp: async function () {}, scripts: async function (level) { const text = await shell.file(level, 'look/card.json'); return text ? { scripts: [], card: JSON.parse(text) } : null; } }; } };" }, js("versions"), js("phone")], () => ({}), { window: more });
    const ask = async (level) => { const answer = page.window.fetch("/levels/home/" + level + "/scripts"); await page.settle(); return [(await answer).status, await (await answer).json()]; }, [fine, none] = [await ask("teapot"), await ask("harbour")];
    check("a phone reads the card out of the pack", fine[0] === 200 && fine[1].card.gifts.sock[0] === "Sugar in the brushes" && none[0] === 404 && !page.errors.length, [fine, none, page.errors.map(String)]);
  }
}
console.log(failed ? failed + " failed" : "all fine");
process.exit(failed ? 1 : 0);
