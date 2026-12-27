// The control panel beside a 3D game and the card with its switches, as a streamer uses them: the real dashboard and all of its scripts, with a made-up
// server and a clock that only moves when a check says so. Run by tests/test_cockpit_page.py, or by hand: node tests/cockpit_check.mjs <the dashboard as a file>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "./mini_dom.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), HTML = fs.readFileSync(process.argv[2], "utf8");
const SCRIPTS = [...HTML.matchAll(/<script src="\/(static\/js\/(?:speaker|worldclock|pictures|gift_sets|songlooks|dashboard\/[\w-]+)\.js)">/g)].map((match) => path.join(ROOT, match[1]));
SCRIPTS.push({ code: "TN.controller = { show() {}, hide() {} };" });      // the controller is not what is looked at here
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };
const alike = (one, two) => JSON.stringify(one) === JSON.stringify(two);

const NOW = { can: "yes", on: true, bar: true, chat: true, gift_from: 1000, key: "F8", game: "home", name: "VacuumAdventure", refused: "", panel: "", drives: "yes", picture: "" };
const picture = (state) => ({ state, fps: 0, others: 0, refused: 0, sure: true });
const PREVIEW = { open: true, source: "viewers", form: "tall", out: false, native: "yes", program: "studio", offers: ["viewers", "studio"], switch: { can: true, key: "F9", away: false, minimized: false }, pictures: { tall: picture("on"), wide: picture("single") }, live: true, match: false };
const GAME = [0, 0, 600, 900], PAGE = [600, 60, 1000, 840];      // where the place for the game and the page beside it lie in a window of 1600 x 900
const inside = ([left, top, width, height], x, y) => x >= left && x < left + width && y >= top && y < top + height;

/** The dashboard in TikNova's own window. `now` is what the server says of the panel at first; `page.tell(...)` is the event with something new. */
async function start(now = {}, { tab = "live", preview = {}, status = "connected", silent = false, ...options } = {}) {
  const said = { state: { ...NOW, ...now }, preview: { ...structuredClone(PREVIEW), ...preview }, places: [], closed: [], sent: [], sounds: [{ filename: "Drum roll.mp3" }, { filename: "<b>x</b>.wav" }], refuse: null, status };
  const answer = async (url, body, method) => {
    const at = url.split("?")[0];
    if (at === "/api/cockpit/place") { said.places.push(body.place); said.at = body.at; return {}; }
    if (at === "/api/cockpit/close") { if (!said.state.panel) return { success: false, error: "Unknown action.", cockpit: { ...said.state } }; said.closed.push(body.then); said.state.panel = ""; return { cockpit: { ...said.state } }; }
    if (at === "/api/cockpit" && silent) return {};
    if (at === "/api/cockpit") { if (method === "POST") { if (said.refuse) return said.refuse; said.sent.push(body); Object.assign(said.state, body); } return { cockpit: { ...said.state } }; }
    if (at === "/api/preview") { if (method === "POST") Object.assign(said.preview, body); return { preview: structuredClone(said.preview) }; }
    if (at.startsWith("/api/preview/")) return { preview: structuredClone(said.preview), choices: [], natural: "tall" };
    if (at === "/api/app") return { version: "1", started_at: 1 };
    if (at === "/api/status") return { state: said.status, error: "", username: "me", clients: {} };
    if (at === "/api/stats") return { stats: { leaders: {}, began: Date.now() / 1000 - 5048 }, gifts: {}, lastx: {} };
    if (at === "/api/i18n") return { chosen: "en", languages: [], language: "en", version: "1" };
    if (at === "/api/worldclock") return { config: { places: [], on_live: true }, hours: [], languages: [], most: 12 };
    if (at === "/api/songs/config") return { config: { enabled: true, here: false, command: "!sr", max_duration: 600 } };
    if (at === "/api/translate/config") return { languages: ["en", "de", "es"], config: { my_language: "en", voices: {} } };
    if (at === "/api/music") return { where: "", left: 0, settings: { here: false }, spotify: { running: false, can: [] }, position: {}, queue: [], playback_state: "paused" };
    if (at === "/api/update") return { update: { available: false, current: "1", notes: "" } };
    if (at === "/api/dictation") return { dictation: options.model ? { able: true, ready: true, loaded: true, percent: 0, error: "", size: "1.6 GB" } : { able: false } };
    if (at === "/api/settings") return { tiktok_username: "me" };
    if (at === "/api/sounds") return { sounds: said.sounds };
    if (at === "/api/timer" || at === "/api/timer/add") return { timer: { remaining: 60, running: true, added: said.full ? 0 : 300, on_end_rule: 0, gifts: {} } };
    return { presets: [], rules: [], goals: [], events: [], likes: [], view: {}, messages: [], queue: [], entrants: [], history: [], sounds: [], files: [], voices: [], scenes: [], sources: [], profiles: [], overlays: [], games: {}, users: [], log: [], config: {}, gifts: [] };
  };
  const page = open(HTML, SCRIPTS, answer, { search: "?app=1", store: { tiknova_welcome_seen: "1", tiknova_tab: tab }, ...options }), { $ } = page, body = page.document.body;
  page.said = said;
  $("#ck-game").box = GAME; $("#main-content").box = PAGE; $(".lv-main").clientHeight = 762; $(".lv-main").clientWidth = 968;
  page.lying = null;                               // something of the page that lies over everything
  page.at = (x, y) => $(".tn-modal:not(.hidden)") || (page.lying && inside(page.lying.box, x, y) ? page.lying : inside(GAME, x, y) && !$("#ck-game").classList.contains("hidden") ? $("#ck-game") : $("#main-content"));
  page.window.TN.start();
  await page.settle();
  page.socket.connected = true; page.news("connect");
  await page.settle();
  await page.pass(400);
  page.tell = async (more) => { Object.assign(said.state, more); page.news("cockpit", { ...said.state }); await page.settle(); };
  page.slide = async () => { await page.tell({ panel: "opening" }); await page.tell({ panel: "open", picture: "on" }); };
  page.shows = (selector) => $(selector).getClientRects().length > 0;
  page.press = async (selector) => { page.mouse(typeof selector === "string" ? $(selector) : selector); await page.settle(); };
  page.posts = (url) => page.calls.filter((call) => call.url === url && call.method === "POST").map((call) => call.body);
  page.panel = () => body.classList.contains("cockpit");
  page.tab = () => page.document.querySelectorAll("[data-section]").filter((node) => !node.classList.contains("hidden")).map((node) => node.dataset.section).join();
  page.titled = (node = page.document) => node.querySelectorAll("[title]").filter((one) => one.title);      // a field has an empty one in the panel
  page.titles = () => page.document.querySelectorAll("[title]").filter((node) => node.title && !node.closest("#live-noise")).map((node) => [node, node.title]);      // those two buttons say what a press does next
  return page;
}
/** One part of the checks. If it breaks off, the others still run. */
async function part(run) { try { await run(); } catch (error) { failed++; console.log("FAIL broke off: " + error.message + (error.stack.match(/cockpit_check\.mjs:\d+/) || [""])[0].replace(/^.*:/, " in line ")); } }

// ── The dashboard without a panel stays what it was ──
await part(async () => {
  const page = await start(), { $ } = page;
  check("closed: nothing of the panel is there", !page.panel() && !page.shows("#ck-game") && !page.shows("#ck-head") && page.titles().length > 20);
  page.key("F8"); await page.pass(10000); check("F8 does nothing in TikNova, and nothing is said to the server", page.said.closed.length === 0 && page.said.places.length === 0 && page.posts("/api/cockpit/close").length === 0);
  check("the two buttons stand in the head of the Live page", $("#pv-show").closest("#section-live") && $("#pv-to").closest("#section-live"));
});

// ── Opening and closing ──
await part(async () => {
  const page = await start({}, { tab: "goals" }), { $ } = page, titles = page.titles(), order = () => $("#section-live .tn-head").lastElementChild.children.map((node) => node.id || node.dataset.action), was = order(), live = $(".lv-main");
  live.clientHeight = 806; page.resize(true); const wide = live.style["--tall"];
  page.document.querySelector("#section-goals input, #section-goals button").focus();
  await page.tell({ panel: "opening" });
  check("the panel opens: the Live page beside the place for the game", page.panel() && page.tab() === "live" && page.shows("#ck-game") && page.shows("#ck-head"), page.tab());
  check("the place is said at once, in shares of the page, before the window is there", alike(page.said.places, [[0, 0, 0.375, 1]]) && Math.abs(page.said.at - Date.now()) < 60000, page.said.places);
  check("the keyboard is on the page and on no button: a key that is still held presses nothing", page.document.activeElement === $("#main-content"), page.document.activeElement.id);
  check("which tab was open stays noted", page.store.get("tiknova_tab") === "goals", page.store.get("tiknova_tab"));
  check("what is in the panel is seen when its window is there", !page.document.body.classList.contains("shown")); await page.tell({ panel: "open" }); check("… and not before", page.document.body.classList.contains("shown"));
  check("in the head: the time, the way to LIVE Studio and the way back", /^LIVE 1:24:\d\d$/.test($("#ck-live").textContent) && $("#pv-to").closest("#ck-head") && page.shows("#pv-to") && $("#ck-close").textContent.includes("Continue playing") && page.shows("#ck-close .tn-key"), $("#ck-head").textContent);
  check("while there is no picture yet, the place says which game it is", $("#ck-game").textContent.trim() === "VacuumAdventure", $("#ck-game").textContent);
  await page.pass(3200); await page.pass(3000); check("said again every three seconds: so the server knows that the page is alive", page.said.places.length === 3 && page.said.places.every((place) => alike(place, [0, 0, 0.375, 1])), page.said.places.length);
  page.resize(true); check("the preview is measured as part of the panel, with the player below it", live.style["--tall"] && live.style["--tall"] !== wide || $("#music").offsetHeight === 0, [wide, live.style["--tall"]]);
  await page.tell({ panel: "" });
  check("closed again: the tab from before, and everything where it was", !page.panel() && page.tab() === "goals" && alike(order(), was) && !page.shows("#ck-head") && !page.shows("#ck-game"), [page.tab(), order()]);
  check("every title is back that was there before", titles.every(([node, words]) => !node.isConnected || node.title === words) && page.document.querySelectorAll("[data-title]").length === 0, titles.filter(([node, words]) => node.isConnected && node.title !== words).map(([node, words]) => [node.tagName, node.id, words, node.title]));
  const places = page.said.places.length; await page.pass(50); check("drawn without the panel: that is said, and only then Windows shows this window to others again", page.said.places.length === places + 1 && page.said.places.at(-1) === null, page.said.places.slice(-2));
  await page.pass(9000); check("and nothing more", page.said.places.length === places + 1, page.said.places.length - places);
  check("nothing went wrong in the scripts", page.errors.length === 0, page.errors);
});

// ── What she had not saved yet ──
await part(async () => {
  const page = await start({}, { tab: "settings" }), { $ } = page, field = $("#settings-username"), main = $("#main-content");
  check("(the field is filled by the server)", field.value === "me", field.value); field.focus(); field.value = ""; page.type("mel"); main.scrollTop = 480;
  await page.slide(); check("the panel opens over a field that is half typed", page.panel() && page.tab() === "live"); await page.tell({ panel: "" }); await page.pass(50);
  check("closed: what was typed still stands there, as far down as before", page.tab() === "settings" && field.value === "mel" && main.scrollTop === 480, [field.value, main.scrollTop]);
  await page.slide(); await page.tell({ panel: "" }); await page.pass(50); check("and once more after the next time", field.value === "mel" && main.scrollTop === 480, [field.value, main.scrollTop]);
  page.window.TN.show("goals"); await page.settle(); page.window.TN.show("settings"); await page.settle(); check("who leaves the tab herself finds what is saved, as ever", field.value === "me" && main.scrollTop === 0, [field.value, main.scrollTop]);
  const here = await start(), { $: $$ } = here; $$("#main-content").scrollTop = 220; await here.slide(); check("the panel begins at the top", $$("#main-content").scrollTop === 0); await here.tell({ panel: "" }); check("on the Live page she is back where she was, too", $$("#main-content").scrollTop === 220);
  check("nothing went wrong in the scripts", page.errors.length === 0 && here.errors.length === 0, page.errors);
});

// ── What she had typed, and it stores itself when she leaves the field ──
await part(async () => {
  const page = await start({}, { tab: "worlds" }), { $ } = page, field = $("#section-worlds [data-set=gift_from]"), leaves = field.blur;
  field.blur = function () { if (page.document.activeElement === this) this.dispatchEvent(new page.window.Event("change")); leaves.call(this); };      // as a browser does it
  const typed = async (text) => { field.focus(); field.value = ""; page.type(text); await page.slide(); }, back = async () => { await page.tell({ panel: "" }); await page.pass(50); };
  check("(the field is filled by the server)", page.tab() === "worlds" && field.value === "1000", [page.tab(), field.value]);
  await typed("9999999"); check("F8 out of a number that is too large: what may be is stored", page.panel() && page.said.state.gift_from === 1000000, page.said.sent); await back(); check("closed: what is stored stands there, and not what was typed", page.tab() === "worlds" && field.value === "1000000", field.value);
  await typed("310"); await page.tell({ gift_from: 75 }); await back(); check("changed from elsewhere meanwhile: the old number does not come back", field.value === "75", field.value);
  page.said.refuse = { success: false, error: "No." }; await typed("4000"); page.said.refuse = null; await back(); check("refused by the server: it stands where it stood", page.said.state.gift_from === 75 && field.value === "75", field.value);
  page.window.TN.renew(); await page.settle(); check("and nothing of it counts as typed any more", page.reloads === 1, page.reloads);
});

// ── The page waits to load itself anew: another language, or another version ──
await part(async () => {
  const page = await start({}, { tab: "settings" }), { $ } = page, field = $("#settings-username"), TN = page.window.TN; field.focus(); field.value = ""; page.type("mel"); TN.renew(); await page.settle(); check("(it waits for what is half typed)", page.reloads === 0);
  await page.slide(); check("F8 does not throw it away", page.reloads === 0 && page.panel()); await page.press("[data-action='cockpit.spin']"); TN.renew(); await page.pass(7000); check("nor does anything that is pressed in the panel", page.reloads === 0, page.reloads);
  await page.tell({ panel: "" }); await page.pass(50); check("closed: it is there", page.reloads === 0 && page.tab() === "settings" && field.value === "mel", [page.reloads, field.value]); TN.show("goals"); await page.settle(); check("and as soon as she leaves it, the page is loaded", page.reloads === 1, page.reloads);
  const other = await start({}, { tab: "goals" }); other.window.TN.modal.open("welcome-modal"); await other.settle(); other.window.TN.renew(); await other.slide(); check("an open dialog is waited for as well", other.reloads === 0 && !other.$("#welcome-modal").classList.contains("hidden"));
  other.window.TN.modal.close("welcome-modal"); await other.pass(1500); check("until it is closed", other.reloads === 1, other.reloads); const empty = await start({}, { tab: "goals" }); await empty.slide(); empty.window.TN.renew(); await empty.settle(); check("with nothing typed nobody waits", empty.reloads === 1, empty.reloads);
});

// ── Keys from the game that are still down, and the menu of a narrow window ──
await part(async () => {
  const page = await start({}, { tab: "goals" }), { $, window } = page, press = (more) => { const event = new window.Event("keydown", more); page.document.activeElement.dispatchEvent(event); return event.defaultPrevented; };
  let answer; window.TN.confirm({ title: "Delete?" }).then((said) => { answer = said; }); await page.settle(); await page.slide(); check("a question is still open: it has the keyboard, as in every dialog", $("#confirm-modal").contains(page.document.activeElement));
  page.key("Enter", { repeat: true }); page.key(" ", { repeat: true }); await page.settle(); check("a key that is still held answers nothing", answer === undefined && !$("#confirm-modal").classList.contains("hidden"), answer);
  page.key("Enter"); await page.settle(); check("the first one that is pressed anew counts", answer === false && $("#confirm-modal").classList.contains("hidden"), answer); check("and from then on every key does", !press({ key: "a", repeat: true }));
  await page.tell({ panel: "" }); check("without the panel no key is kept away", !press({ key: "a", repeat: true }));
  const small = await start(); small.resize(false); await small.press("#menu-button"); check("(the menu lies over the page, which can do nothing)", small.$("#main-content").inert === true); await small.slide(); check("the panel opens: the menu is closed, and the page can be used", small.$("#main-content").inert === false && small.document.activeElement === small.$("#main-content"), small.document.activeElement.id);
  check("nothing went wrong in the scripts", page.errors.length === 0 && small.errors.length === 0, [page.errors, small.errors]);
});

// ── F8 ──
await part(async () => {
  const page = await start(), { $ } = page;
  await page.tell({ panel: "opening" }); await page.tell({ panel: "open" });
  page.key("F8", { repeat: true }); await page.settle(); check("F8 held down closes nothing", page.said.closed.length === 0 && page.panel());
  page.key("F8", { shiftKey: true }); await page.settle(); check("with Shift it is another key", page.said.closed.length === 0);
  const field = $(".lv-chat textarea") || $(".lv-chat input"); field.focus(); page.key("F8"); await page.settle();
  check("F8 in a field: back to the game", alike(page.said.closed, [""]) && !page.panel(), page.said.closed);
  await page.slide(); page.window.TN.modal.open("welcome-modal"); page.key("F8"); await page.settle();
  check("also over a dialog, which stays open", page.said.closed.length === 2 && !page.panel() && !$("#welcome-modal").classList.contains("hidden")); page.window.TN.modal.close("welcome-modal"); await page.settle();
  await page.slide(); await page.press("#ck-close"); check("the button does the same", page.said.closed.length === 3 && !page.panel());
  await page.tell({ key: "" }); await page.slide(); page.key("F8"); await page.settle(); check("F8 is one of her own hotkeys: it is left alone, and the button does not promise it", page.said.closed.length === 3 && page.panel() && !page.shows("#ck-close .tn-key"));
  page.said.state.panel = ""; await page.press("#ck-close"); check("closed already, on the other side: the page follows, and says nothing about it", !page.panel() && page.toasts === undefined && !$("#toasts").textContent.trim(), $("#toasts").textContent);
  const other = await start({}, { search: "" }); await other.slide(); check("the dashboard in a browser is never the panel", !other.panel() && other.said.places.length === 0 && other.tab() === "live");
});

// ── The picture must not lie over what TikNova has to say ──
await part(async () => {
  const page = await start(), { $ } = page, last = () => page.said.places.at(-1);
  await page.slide(); page.window.TN.modal.open("welcome-modal"); await page.settle(); check("a dialog: the picture goes at once", last() === null, page.said.places);
  await page.pass(3200); check("and that is said again, too", page.said.places.filter((place) => place === null).length === 2, page.said.places.length);
  page.window.TN.modal.close("welcome-modal"); await page.pass(300); check("the dialog closes: it is back", alike(last(), [0, 0, 0.375, 1]), last());
  page.lying = page.document.createElement("div"); page.lying.box = [500, 850, 400, 50]; page.document.body.append(page.lying); await page.pass(300); check("something else over a corner of it", last() === null); page.lying = null; await page.pass(300);
  page.window.TN.toast("Saved."); const toast = $(".tn-toast"); toast.box = [300, 820, 400, 60]; await page.pass(300); check("a notice", last() === null, last()); toast.remove(); await page.pass(300);
  $("#ck-game").box = [0, 0, 480, 720]; page.window.innerWidth = 1280; page.window.innerHeight = 720; page.at = (x, y) => inside([0, 0, 480, 720], x, y) ? $("#ck-game") : $("#main-content"); page.window.dispatchEvent(new page.window.Event("resize")); await page.settle();
  check("the window gets another size: said at once", alike(last(), [0, 0, 0.375, 1]) && page.said.places.length >= 6, page.said.places.length);
  const said = page.said.places.length; page.document.hidden = true; await page.pass(9000); check("a page nobody sees says nothing", page.said.places.length === said); page.document.hidden = false; page.document.dispatchEvent(new page.window.Event("visibilitychange")); await page.settle(); check("and at once when it is seen again", page.said.places.length === said + 1);
});

// ── No list and no little text of the browser engine: they would be windows of their own over the game, and on stream ──
await part(async () => {
  const page = await start(), { $ } = page, list = () => $("#ck-list"), rows = () => list().querySelectorAll("[role=option]").map((node) => node.textContent), select = page.document.createElement("select");
  select.innerHTML = '<option value="">Choose…</option><optgroup label="Scenes"><option value="a">Alpha</option><option value="b" selected>Beta &lt;b&gt;</option></optgroup><option value="c" disabled>Closed</option><option value="g">Gamma</option>'; select.setAttribute("title", "Which one"); select.box = [900, 300, 200, 36];
  $("#section-live .lv-chat").append(select); let changes = []; select.addEventListener("change", () => changes.push(select.value));
  let native = true; const pressed = (node) => { const event = new page.window.Event("mousedown", { button: 0 }); node.dispatchEvent(event); native = !event.defaultPrevented; };
  pressed(select); check("without the panel a list opens as it always did", native && !list());
  await page.slide();
  check("in the open panel nothing has a title", page.titled().length === 0, page.titled().map((node) => node.id || node.title).slice(0, 5));
  const fields = () => page.document.querySelectorAll("input, select, textarea"), silent = () => fields().filter((node) => node.getAttribute("title") !== ""); check("a field has an empty one: without any the engine would say over it what is wrong with it", fields().length > 100 && silent().length === 0 && select.getAttribute("data-title") === "Which one", silent().map((node) => node.id));
  const nameless = page.document.querySelectorAll("button").filter((node) => node.getClientRects().length && !node.textContent.trim() && !node.getAttribute("aria-label") && !node.getAttribute("aria-labelledby")); check("and still every button that is only a sign has a name", nameless.length === 0, nameless.map((node) => node.id || node.dataset.action));
  const late = page.document.createElement("button"); late.innerHTML = '<i title="Sign"></i>'; late.setAttribute("title", "Later"); $("#section-live").append(late); await page.settle(); check("neither has what is drawn later", !late.hasAttribute("title") && late.getAttribute("data-title") === "Later" && late.getAttribute("aria-label") === "Later" && page.titled($("#section-live")).length === 0);
  const number = page.document.createElement("div"); number.innerHTML = '<input type="number" min="1" title="How many">'; $("#section-live").append(number); await page.settle(); check("a field that is drawn later is as quiet", silent().length === 0 && number.firstElementChild.getAttribute("data-title") === "How many");
  late.title = "Another one"; await page.settle(); check("or named anew", !late.hasAttribute("title") && late.getAttribute("data-title") === "Another one");
  pressed(select); check("a press on a list: the page draws it, and Windows opens nothing", !native && list() && alike(rows(), ["Choose…", "Alpha", "Beta <b>", "Closed", "Gamma"]) && list().querySelectorAll("b").length === 0 && list().textContent.includes("Scenes") && page.document.activeElement === select, list() && rows());
  const scrolls = (selector) => $(selector).dispatchEvent(new page.window.Event("scroll", { bubbles: false })); scrolls("#live-chat"); scrolls("#live-feed"); check("the chat scrolls itself with every message: the list stays", Boolean(list())); if (!list()) pressed(select); scrolls("#ck-list"); check("it can be scrolled itself", Boolean(list())); scrolls("#main-content"); check("the page is scrolled, and the field with it: it goes", !list()); pressed(select);
  check("it begins with what is chosen", $("#ck-list .at").textContent === "Beta <b>" && select.getAttribute("aria-activedescendant") === $("#ck-list .at").id && select.getAttribute("aria-expanded") === "true");
  await page.press(list().querySelectorAll("[role=option]")[3]); check("what cannot be chosen is not chosen", list() && select.value === "b");
  await page.press(list().querySelectorAll("[role=option]")[1]); check("a click chooses, and the page hears it like any other choice", !list() && select.value === "a" && alike(changes, ["a"]) && !select.hasAttribute("aria-expanded"), [select.value, changes]);
  pressed(select); pressed(select); check("a second press closes it", !list() && !native); pressed(select); page.mouse($("#main-content")); check("a press beside it, too", !list());
  select.focus(); page.key("Enter"); check("the keyboard opens it", Boolean(list())); page.key("ArrowDown"); page.key("ArrowDown"); check("the arrows pass over what cannot be chosen", $("#ck-list .at").textContent === "Gamma" && select.value === "a", $("#ck-list .at").textContent);
  page.key("ArrowDown"); page.key("Home"); check("to the first one", $("#ck-list .at").textContent === "Choose…"); page.key("End"); page.key(" "); check("and nothing is chosen before Enter or the space bar", !list() && select.value === "g" && alike(changes, ["a", "g"]), [select.value, changes]);
  page.key("ArrowDown", { altKey: true }); check("Alt and an arrow", Boolean(list())); page.key("b"); check("a letter goes to the next one that begins with it", $("#ck-list .at").textContent === "Beta <b>"); page.key("Escape"); check("Escape changes nothing", !list() && select.value === "g" && changes.length === 2);
  page.key("F4"); check("F4", Boolean(list())); page.key("Tab"); check("Tab goes on, without the list", !list()); pressed(select); select.remove(); await page.settle(); check("its list is painted away: the drawn one goes, too", !list());
  page.window.TN.modal.open("welcome-modal"); const inner = page.document.createElement("select"); inner.innerHTML = "<option>One</option><option>Two</option>"; $("#welcome-modal").append(inner); pressed(inner); check("in a dialog as well", Boolean(list()) && !native); inner.focus(); page.key("Escape"); await page.settle(); check("Escape closes the list and not the dialog under it", !list() && !$("#welcome-modal").classList.contains("hidden")); page.window.TN.modal.close("welcome-modal");
  pressed(inner); $("#section-live .lv-chat").append(select); pressed(select); page.key("F8"); await page.settle(); check("F8 closes the panel with an open list", !page.panel() && !list() && select.value === "g");
  check("every title is back, also the later ones, and no name that was only lent stays", late.getAttribute("title") === "Another one" && !late.hasAttribute("data-title") && !late.hasAttribute("aria-label") && select.getAttribute("title") === "Which one" && page.document.querySelectorAll("[data-title]").length === 0 && page.document.querySelectorAll("[data-named]").length === 0);
  check("and no empty one is left on a field", number.firstElementChild.getAttribute("title") === "How many" && !fields().some((node) => node.getAttribute("title") === ""));
  check("nothing went wrong in the scripts", page.errors.length === 0, page.errors);
});

// ── What was typed before, what is dragged, and what stands in a title ──
await part(async () => {
  const page = await start(), { $ } = page, plain = page.document.createElement("input"), named = page.document.createElement("input"), send = (node, what) => { const event = new page.window.Event(what, {}); node.dispatchEvent(event); return event; };
  named.setAttribute("autocomplete", "nickname"); $("#section-live .lv-chat").append(plain, named); const offers = () => page.document.querySelectorAll("input, textarea").filter((node) => node.getAttribute("autocomplete") !== "off");
  check("without the panel a field offers what was typed before, and a picture can be dragged", offers().length > 2 && !send(plain, "dragstart").defaultPrevented);
  await page.slide(); check("in the panel no field offers anything", offers().length === 0, offers().map((node) => node.id)); check("and nothing can be dragged", send(plain, "dragstart").defaultPrevented);
  const late = page.document.createElement("div"); late.innerHTML = "<input>"; $("#section-live .lv-chat").append(late); await page.settle(); check("not even one that is drawn later", offers().length === 0);
  const sign = page.document.createElement("button"), tips = () => page.document.querySelectorAll(".ck-tip"); sign.title = "What <b>it</b> does"; sign.box = [900, 300, 40, 36]; $("#section-live .lv-chat").append(sign); await page.settle();
  send(sign, "mouseover"); await page.pass(300); check("the mouse on a sign: nothing for a moment", tips().length === 0); await page.pass(300); check("then the page draws what it means, as text", tips().length === 1 && tips()[0].textContent === "What <b>it</b> does" && !tips()[0].querySelector("b"), tips().map((node) => node.textContent));
  send(sign, "mouseover"); await page.pass(600); check("it stays while the mouse is there", tips().length === 1); send(plain, "mouseover"); check("and goes with it", tips().length === 0); await page.pass(600); check("a field without such a text has none", tips().length === 0);
  send(sign, "mouseover"); await page.pass(600); page.mouse($("#main-content")); check("a press takes it away", tips().length === 0); send(plain, "mouseover"); send(sign, "mouseover"); await page.pass(600); sign.remove(); late.append(page.document.createElement("i")); await page.settle(); check("the list is painted anew without that button: its text goes, too", tips().length === 0);
  $("#section-live .lv-chat").append(sign); send(plain, "mouseover"); send(sign, "mouseover"); await page.pass(600); await page.tell({ panel: "" }); check("closed: none is left", tips().length === 0); send(plain, "mouseover"); send(sign, "mouseover"); await page.pass(900); check("and without the panel the engine shows it itself", tips().length === 0 && sign.getAttribute("title") === "What <b>it</b> does");
  check("the fields offer again what they offered", !plain.hasAttribute("autocomplete") && named.getAttribute("autocomplete") === "nickname" && !late.firstElementChild.hasAttribute("autocomplete") && page.document.querySelectorAll("[data-offers]").length === 0); check("and dragging works again", !send(plain, "dragstart").defaultPrevented && page.errors.length === 0, page.errors);
});

// ── The microphone: the first time the engine asks in a window of its own, and that one is on stream ──
await part(async () => {
  const page = await start({}, { model: true }), { $, window } = page, button = $("#section-live [data-mic]"), press = async () => { for (const what of ["pointerdown", "pointerup"]) { button.dispatchEvent(new window.Event(what, { button: 0, pointerId: 1 })); await page.pass(900); } };
  let asked = 0; window.MediaRecorder = class {}; window.navigator.mediaDevices = { getUserMedia: async () => { asked++; throw Object.assign(new Error("no"), { name: "NotAllowedError" }); } }; let state = "prompt"; window.navigator.permissions = { query: async ({ name }) => ({ state: name === "microphone" ? state : "granted" }) };
  const words = () => $("#toasts").textContent, quiet = () => $("#toasts").querySelectorAll(".tn-toast").forEach((node) => node.remove());
  await page.slide(); await press(); check("in the panel it is not asked for: she is told where to do it", asked === 0 && words().includes("Go back to the game, open TikNova as usual and press this button there once."), [asked, words()]); quiet();
  state = "granted"; await press(); check("once she has allowed it, it is used here as well", asked === 1, asked); quiet(); state = "prompt"; await page.tell({ panel: "" }); await press(); check("and outside of the panel the engine asks, as ever", asked === 2 && !words().includes("Go back to the game"), [asked, words()]);
});

// ── The place of the game when there is no picture ──
await part(async () => {
  const page = await start(), { $ } = page, says = () => $("#ck-game").textContent.replace(/\s+/g, " ").trim();
  await page.slide(); for (const picture of ["missing", "failed"]) { await page.tell({ picture }); check(`${picture}: said so, with the way back`, says() === "The picture of the game cannot be shown here. The game goes on, and the automatic mode is driving. Continue playing", says()); }
  await page.tell({ drives: "off" }); check("the game is switched off: then nobody drives", says() === "The game is switched off. Continue playing", says());
  await page.press("#ck-game button"); check("its button leads back", alike(page.said.closed, [""]) && !page.panel());
});

// ── The preview is closed, and another tab in the panel ──
await part(async () => {
  const page = await start({}, { preview: { open: false } }), { $ } = page;
  await page.slide(); check("the preview is closed: its button stands in the head of the panel", $("#pv-show").closest("#ck-head") && $("#pv-show").getAttribute("aria-pressed") === "false" && page.shows("#pv-show"));
  await page.press("#pv-show"); check("and opens it", page.said.preview.open === true && page.shows("#pv-main"));
  check("on the Live page there is no way back to it", !page.shows("#ck-back")); page.window.TN.show("settings"); await page.settle(); check("another tab: the head stays, with the way back", page.shows("#ck-head") && page.shows("#ck-back") && page.panel());
  await page.press("#ck-back"); check("which leads to the Live page", page.tab() === "live" && !page.shows("#ck-back"), page.tab());
  check("and none of it is noted as the tab to begin with", page.store.get("tiknova_tab") === "live"); const other = await start({}, { tab: "goals" }); await other.slide(); other.window.TN.show("settings"); await other.settle(); await other.tell({ panel: "" }); check("closed: the tab from before the panel", other.tab() === "goals" && other.store.get("tiknova_tab") === "goals", other.tab());
});

// ── Game and stream ──
await part(async () => {
  const page = await start(), { $ } = page; await page.slide();
  await page.press("[data-action='cockpit.spin']"); check("the wheel spins", page.posts("/api/wheel/spin").length === 1);
  check("five minutes more", $("#ck-longer").textContent === "Timer +5 min"); await page.press("[data-action='cockpit.longer']"); check("… for the timer", alike(page.posts("/api/timer/add"), [{ seconds: 300 }]) && !$("#toasts").textContent.trim());
  page.said.full = true; await page.press("[data-action='cockpit.longer']"); check("a timer at its limit is said", $("#toasts").textContent.includes("The timer is at its limit"));
  await page.press("#ck-sound"); const files = () => $("#ck-sounds").querySelectorAll("button"); check("the sounds are a list in the page", page.shows("#ck-sounds") && $("#ck-sound").getAttribute("aria-expanded") === "true" && alike(files().map((node) => node.textContent), ["Drum roll", "<b>x</b>"]), $("#ck-sounds").textContent);
  await page.press(files()[0]); await page.press(files()[1]); check("one press plays one, and the list stays", alike(page.posts("/api/sounds/play"), [{ filename: "Drum roll.mp3" }, { filename: "<b>x</b>.wav" }]) && page.shows("#ck-sounds"));
  files()[0].focus(); page.key("Escape"); check("Escape closes it", !page.shows("#ck-sounds") && page.document.activeElement === $("#ck-sound")); page.said.sounds = []; await page.press("#ck-sound"); check("no sounds: said so", $("#ck-sounds").textContent.trim() === "No sounds yet"); await page.press("#ck-sound"); check("the button closes it, too", !page.shows("#ck-sounds"));
  $("#ck-quick").box = [1314, 60, 270, 145]; $("#music").box = [616, 774, 968, 110]; await page.press("#ck-sound"); check("the list ends above the player, however long it is", $("#ck-sounds").style["--room"] === "555px", $("#ck-sounds").style["--room"]);
  await page.press($("#live-chat")); check("a press beside it closes it", !page.shows("#ck-sounds") && $("#ck-sound").getAttribute("aria-expanded") === "false"); await page.press("#ck-sound"); const field = $("#section-live [data-bar='text']"); field.focus(); page.key("Escape"); check("Escape does it from wherever the keyboard is, which stays there", !page.shows("#ck-sounds") && page.document.activeElement === field);
  await page.press("#ck-sound"); page.window.TN.modal.open("welcome-modal"); await page.settle(); page.key("Escape"); await page.settle(); check("over a dialog Escape belongs to the dialog", $("#welcome-modal").classList.contains("hidden")); page.window.TN.modal.close("welcome-modal"); page.key("Escape"); await page.settle();
  check("the keyboard comes to these buttons where the eye does: after the preview and before the lists", page.document.querySelectorAll("#pv-main,#ck-quick,.lv-act,.lv-chat,#music").map((node) => node.id || (node.classList.contains("lv-act") ? "activity" : "chat")).join() === "pv-main,ck-quick,activity,chat,music");
  await page.press("#ck-levels"); check("another level: back in the game, with its list open", alike(page.said.closed, ["levels"]) && !page.panel());
  await page.tell({ game: "lamp", name: "Lamplighter" }); await page.slide(); check("Lamplighter has no levels", !page.shows("#ck-levels") && $("#ck-game").textContent.trim() === "Lamplighter");
  for (const [state, words] of [["paused", "Paused"], ["disconnected", "Not live"]]) { page.said.status = state; page.news("tiktok_status"); await page.pass(1200); check(`the head says: ${words}`, $("#ck-live").textContent === words, $("#ck-live").textContent); }
});

// ── The card with the switches ──
await part(async () => {
  const page = await start({ on: false, game: "", name: "" }), { $ } = page, cards = page.document.querySelectorAll("[data-cockpit]"), field = (name, card = cards[0]) => card.querySelector(`[data-set=${name}]`), note = () => cards[0].querySelector("[data-cockpit-why]");
  check("one card for every game whose window can have it", cards.length >= 3 && ["on", "bar", "chat", "gift_from"].every((name) => cards.every((card) => field(name, card))), cards.length);
  check("off at first, and what belongs to it waits", !field("on").checked && field("bar").disabled && field("chat").disabled && field("gift_from").disabled && !field("on").disabled && Number(field("gift_from").value) === 1000);
  check("with F8 free there is nothing to say", note().classList.contains("hidden") && note().textContent === "");
  field("on").checked = true; field("on").dispatchEvent(new page.window.Event("change")); await page.settle(); check("switched on: kept, and the same in every card", alike(page.said.sent, [{ on: true }]) && cards.every((card) => field("on", card).checked && !field("bar", card).disabled), page.said.sent);
  field("bar").checked = false; field("bar").dispatchEvent(new page.window.Event("change")); await page.settle(); check("without the bar there is no chat in it", alike(page.said.sent.at(-1), { bar: false }) && field("chat").disabled && field("gift_from").disabled); field("bar").checked = true; field("bar").dispatchEvent(new page.window.Event("change")); await page.settle();
  for (const [typed, kept] of [["5000", 5000], ["0", 1], ["9999999", 1000000], ["", 1000], ["12.4", 12]]) { field("gift_from").value = typed; field("gift_from").dispatchEvent(new page.window.Event("change")); await page.settle(); check(`from “${typed}” coins on`, page.said.sent.at(-1).gift_from === kept && Number(field("gift_from").value) === kept, page.said.sent.at(-1)); }
  page.said.refuse = { success: false, error: "No." }; field("chat").checked = false; field("chat").dispatchEvent(new page.window.Event("change")); await page.settle(); check("refused: the switch goes back", field("chat").checked && $("#toasts").textContent.includes("No."), $("#toasts").textContent); page.said.refuse = null;
  const works = () => !cards[0].querySelector("[data-cockpit-works]").classList.contains("hidden");
  for (const [more, words, usable] of [[{ key: "" }, "F8 belongs to one of your own hotkeys.", true], [{ key: "F8", refused: "mark" }, "Windows did not hide the bar from your stream", true], [{ refused: "", can: "system" }, "This works only on Windows.", false], [{ can: "old" }, "Your Windows cannot hide a window from your stream yet.", false], [{ can: "missing" }, "The programs for the windows of the games are missing.", false]]) {
    await page.tell(more); check(words, note().textContent.startsWith(words) && !note().classList.contains("hidden") && works() === usable, note().textContent);
  }
  page.window.navigator.userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"; await page.tell({ can: "system" }); check("the dashboard in a browser on Windows", note().textContent === "This works only in TikNova's own window. Here TikNova runs in a browser.", note().textContent);
  check("nothing went wrong in the scripts", page.errors.length === 0, page.errors);
});

// ── A server of an earlier version ──
await part(async () => {
  const page = await start({}, { silent: true }); page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.settle();
  check("an answer without a word about the panel does no harm", !page.panel() && page.errors.length === 0, page.errors);
});

console.log(failed ? `${failed} failed` : "all fine");
process.exit(failed ? 1 : 0);
