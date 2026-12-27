// The card "Preview" of the Live page, its two buttons in the head, and F9, as a streamer uses them: the real page and all of its scripts, with a
// made-up server and a clock that only moves when a check says so. What Windows would show over the card is played by the server; where it belongs is
// what the page says. Run by tests/test_preview_page.py, or by hand: node tests/preview_check.mjs <the dashboard as a file>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Picture, open } from "./mini_dom.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), HTML = fs.readFileSync(process.argv[2], "utf8");
const SCRIPTS = [...HTML.matchAll(/<script src="\/(static\/js\/(?:speaker|worldclock|pictures|gift_sets|dashboard\/[\w-]+)\.js)">/g)].map((match) => path.join(ROOT, match[1]));
SCRIPTS.push({ code: "TN.controller = { show() {}, hide() {} };" });      // the controller is not what is looked at here
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };
const alike = (one, two) => JSON.stringify(one) === JSON.stringify(two);

const picture = (state, more) => ({ state, fps: 0, others: 0, refused: 0, sure: true, ...more });
const NOW = { open: true, source: "viewers", form: "tall", out: false, native: "yes", program: "studio", offers: ["viewers", "studio"], switch: { can: true, key: "F9", away: false, minimized: false }, pictures: { tall: picture("on"), wide: picture("single") }, live: true, match: false };
const CHOICES = { natural: "wide", choices: [{ id: "scene:Game", name: "Game", group: "scenes", canvas: "" }, { id: "scene:<img src=x onerror=alert(1)>", name: "<img src=x onerror=alert(1)>", group: "scenes", canvas: "" },
  { id: "canvas:Tall:Phone", name: "Phone", group: "canvas", canvas: "Tall & slim" }, { id: "source:Camera", name: "Camera", group: "sources", canvas: "" }] };
const PIC = [268, 242, 302, 608], VIEW = [240, 0, 1360, 900];      // where the dark place and the page beside the menu lie in a window of 1600 x 900
const inside = ([left, top, width, height], x, y) => x >= left && x < left + width && y >= top && y < top + height;

/** The page with the card. `now` is what the server says of it at first; `page.tell(...)` is the event with something new. */
async function start(now = {}, options = {}) {
  const said = { state: { ...structuredClone(NOW), ...now }, went: "front", places: [], pictures: {}, choices: CHOICES, held: null, gone: false, refuse: null };
  const answer = async (url, body, method) => {
    if (said.gone) throw new Error("gone");
    const at = url.split("?")[0], after = () => ({ preview: structuredClone(said.state) });
    if (at === "/api/preview/place") { said.places.push(body); return {}; }
    if (at === "/api/preview/picture") {
      if (said.held) await new Promise((go) => said.held.push(go));
      const wait = said.pictures[body.kind];
      return wait ? new Picture({ "X-Wait": String(wait) }) : { success: false, error: "", state: said.state.pictures[body.kind].state, wait: 1000 };
    }
    if (at === "/api/preview/choices") return structuredClone(said.choices);
    if (at === "/api/preview/switch") return said.refuse || { ...after(), went: said.went };
    if (at === "/api/preview/out") { if (said.state.source !== "obs") said.state.out = body.out; return after(); }
    if (at === "/api/preview") { if (method === "POST") Object.assign(said.state, body); return after(); }
    if (at.startsWith("/api/preview/")) return after();
    if (at === "/api/app") return { version: said.version || "1", started_at: said.started || 1 };
    if (at === "/api/status") return { state: "idle", error: "", username: "me", clients: {} };
    if (at === "/api/stats") return { stats: { leaders: {} }, gifts: {}, lastx: {} };
    if (at === "/api/i18n") return { chosen: "en", languages: [], language: "en", version: "1" };
    if (at === "/api/worldclock") return { config: { places: [], on_live: true }, hours: [], languages: [], most: 12 };
    if (at === "/api/songs/config") return { config: { enabled: true, here: false, command: "!sr", max_duration: 600 } };
    if (at === "/api/translate/config") return { languages: [], config: { my_language: "en", voices: {} } };
    if (at === "/api/music") return { where: "", left: 0, settings: { here: false }, spotify: { running: false, can: [] }, position: {}, queue: [], playback_state: "paused" };
    if (at === "/api/update") return { update: { available: false, current: "1", notes: "" } };
    if (at === "/api/dictation") return { dictation: { able: false } };
    return { presets: [], rules: [], goals: [], events: [], likes: [], view: {}, messages: [], queue: [], entrants: [], history: [], sounds: [], files: [], voices: [], scenes: [], sources: [], profiles: [], overlays: [], games: {}, users: [], log: [], config: {}, gifts: [] };
  };
  const page = open(HTML, SCRIPTS, answer, { search: "?app=1", store: { tiknova_welcome_seen: "1", tiknova_tab: "live" }, ...options });
  const $ = page.$, pic = $("#pv-main .pv-pic");
  page.said = said;
  $("#main-content").box = VIEW; pic.box = PIC; $("#pv-wide .pv-pic").box = [606, 194, 288, 162]; $(".lv-main").clientHeight = 733;
  page.lying = null;                               // something of the page that lies over everything: [node, box]
  page.at = (x, y) => {
    const dialog = $(".tn-modal:not(.hidden)");
    if (dialog) return dialog;
    if (page.lying && inside(page.lying[1], x, y)) return page.lying[0];
    return inside(pic.box, x, y) && inside(VIEW, x, y) && pic.getClientRects().length ? pic : $("#main-content");
  };
  page.window.TN.start();
  await page.settle();
  page.socket.connected = true; page.news("connect");
  await page.settle();
  await page.pass(400);
  page.tell = async (more) => { Object.assign(said.state, structuredClone(more)); page.news("preview", structuredClone(said.state)); await page.settle(); };
  page.asked = (url) => page.calls.filter((call) => call.url === "/api/preview" + url && call.method === "POST").map((call) => call.body);
  page.last = () => said.places.at(-1).place;
  page.shows = (selector) => $(selector).getClientRects().length > 0;
  page.stage = (id = "#pv-main") => $(id + " .pv-pic").textContent.replace(/\s+/g, " ").trim();
  page.foot = (id = "#pv-main") => [$(id + " .pv-foot").dataset.dot, $(id + " .pv-foot").textContent.trim()];
  page.press = async (selector) => { page.mouse($(selector)); await page.settle(); };
  page.toasts = () => $("#toasts").textContent;
  return page;
}
/** One part of the checks. If it breaks off, the others still run. */
async function part(run) { try { await run(); } catch (error) { failed++; console.log("FAIL broke off: " + error.message + (error.stack.match(/preview_check\.mjs:\d+/) || [""])[0].replace(/^.*:/, " in line ")); } }

// ── A closed card changes nothing ──
await part(async () => {
  const page = await start({ open: false }), { $ } = page, main = $(".lv-main");
  check("closed: no card, and the page keeps the columns it always had", !page.shows("#pv-main") && !page.shows("#pv-wide") && !main.classList.contains("see"));
  check("closed: the button says so", $("#pv-show").getAttribute("aria-pressed") === "false" && $("#pv-show i").classList.contains("fa-eye-slash"));
  check("closed: the page says once that nothing is to be shown, before it asks how things are", alike(page.said.places.map((one) => one.place), [null]) && page.calls.findIndex((call) => call.url === "/api/preview/place") < page.calls.findIndex((call) => call.url === "/api/preview"));
  await page.pass(20000);
  check("closed: nothing more is said or asked", page.said.places.length === 1 && page.calls.filter((call) => call.url.startsWith("/api/preview")).length === 2);
  await page.press("#pv-show");
  check("the button opens the card, and the server keeps that", alike(page.asked(""), [{ open: true }]) && page.shows("#pv-main") && main.classList.contains("see") && $("#pv-show").getAttribute("aria-pressed") === "true");
  await page.press("#pv-main [data-action='preview.show']");
  check("the cross closes it, and the keyboard goes on at the button", alike(page.asked("")[1], { open: false }) && !page.shows("#pv-main") && page.document.activeElement === $("#pv-show"));
});

// ── Every state: what stands in the place, and what the line says ──
await part(async () => {
  const page = await start(), { $ } = page;
  const states = [
    ["viewers", "nouser", "Tell TikNova your TikTok username first.Open Settings", "none", "No picture"],
    ["viewers", "offline", "You are not live right now. What your viewers see appears here as soon as TikNova is connected to your LIVE.", "none", "No picture"],
    ["viewers", "waiting", "TikNova is not connected to your LIVE yet. What your viewers see appears here as soon as it is.", "none", "No picture"],
    ["viewers", "loading", "TikTok's page is loading…", "none", "No picture yet"],
    ["viewers", "on", "", "on", "Live, a few seconds later"],
    ["viewers", "still", "", "doubt", "The picture stands still"],
    ["viewers", "black", "", "doubt", "The picture is black."],
    ["viewers", "failed", "TikTok's page could not be loaded. Try again Open my LIVE", "none", "No picture"],
    ["studio", "closed", "LIVE Studio is not running.Start it. TikNova notices it by itself.", "none", "No picture"],
    ["studio", "missing", "Open the phone preview in LIVE StudioPress “Mobile preview” in LIVE Studio.Leave that window open and do not minimise it.TikNova finds it by itself. To LIVE Studio", "none", "No picture yet"],
    ["studio", "minimized", "The preview window of LIVE Studio is minimised. Open it again in the taskbar.", "doubt", "No picture"],
    ["studio", "on", "", "on", "Live from LIVE Studio"],
    ["studio", "still", "", "doubt", "The picture stands stillWhat helps?"],
    ["studio", "black", "", "doubt", "The picture is black.What helps?"],
    ["studio", "failed", "Windows does not show this window here. Details are in the app log. Try again", "none", "No picture"],
    ["obs", "password", "OBS refused the password.Open Integrations", "none", "No picture"],
    ["obs", "off", "OBS is not reachable.Start OBS and switch its WebSocket server on. Everything about it is under Integrations.Open Integrations", "none", "No picture"],
    ["obs", "choose", /^Which scene in OBS is your tall picture\?Choose a scene…/, "none", "No picture yet"],
    ["obs", "gone", /^The scene you chose is no longer in OBS\.Choose a scene…/, "none", "No picture"],
    ["viewers", "out", "The preview is in a window of its own.Bring it back here", "none", "In a window of its own"],
    ["studio", "starting", "One moment…", "none", "No picture yet"],
    ["studio", "stopped", "The preview has stopped. Details are in the app log. Try again", "none", "No picture"],
    ["studio", "a word of a newer server", "One moment…", "none", "No picture"],
  ];
  for (const [source, name, stage, dot, line] of states) {
    await page.tell({ source, pictures: { tall: picture(name), wide: picture("single") }, offers: ["viewers", "studio", "obs"], native: name === "stopped" ? "stopped" : "yes" });
    check(`${source} ${name}`, (stage instanceof RegExp ? stage.test(page.stage()) : page.stage() === stage) && alike(page.foot(), [dot, line]) && $("#pv-main .pv-pic").classList.contains("says") === (stage !== "" && name !== "loading"), [page.stage(), page.foot()]);
  }
  await page.tell({ source: "studio", match: true, pictures: { tall: picture("missing"), wide: picture("single") } });
  check("no phone preview during a match: said so, with the way to what viewers see", page.stage() === "During a match LIVE Studio probably does not show this preview.What viewers see" && alike(page.foot(), ["none", "No picture"]), page.stage());
  await page.press("#pv-main .pv-pic [data-source='viewers']");
  check("… which chooses that source", alike(page.asked("").at(-1), { source: "viewers" }) && $("#pv-source [data-source='viewers']").getAttribute("aria-pressed") === "true");
  await page.tell({ source: "viewers", match: false, pictures: { tall: picture("still"), wide: picture("single") } });
  await page.press("#pv-main .pv-foot [data-action='preview.again']");
  check("TikTok's page that stands still can be loaded again", page.asked("/again").length === 1);
  await page.tell({ pictures: { tall: picture("failed"), wide: picture("single") } });
  await page.press("#pv-main .pv-pic [data-action='preview.browser']");
  check("… and one that does not load opens in the browser", page.asked("/browser").length === 1);
  $("#pv-main .pv-pic [data-action='preview.again']").focus();
  await page.tell({ pictures: { tall: picture("loading"), wide: picture("single") } });
  check("the button somebody pressed goes with its words: the keyboard stays in the card", page.document.activeElement === $("#pv-source .active"));
  check("nothing went wrong in the scripts", page.errors.length === 0, page.errors);
});

// ── Is it the right window of LIVE Studio? ──
await part(async () => {
  const page = await start({ source: "studio" }), { $ } = page, more = () => $("#pv-main .pv-more").textContent.trim(), tall = (state, now) => page.tell({ pictures: { tall: picture(state, now), wide: picture("single") } });
  await tall("on", { sure: false });
  check("one window alone may be the chat: the streamer is asked, and nothing is green yet", more() === "Is this your picture?YesNo" && alike(page.foot(), ["none", "Live from LIVE Studio"]), [more(), page.foot()]);
  await page.press("#pv-main .pv-more [data-action='preview.other']");
  check("no: another one", alike(page.asked("/window"), [{ right: false }]));
  await tall("missing", { refused: 1 });
  check("none is left: how the phone preview is opened, and a way to look at the refused ones again", page.stage().startsWith("Open the phone preview in LIVE Studio") && page.shows("#pv-main .pv-pic [data-action='preview.again']") && more() === "");
  await tall("missing");
  check("nothing was refused: nothing to look at again", !$("#pv-main .pv-pic [data-action='preview.again']"));
  await tall("on", { sure: false, others: 1 });
  $("#pv-main .pv-more [data-action='preview.right']").focus();
  await page.press("#pv-main .pv-more [data-action='preview.right']");
  check("yes: that one", alike(page.asked("/window").at(-1), { right: true }));
  check("… and the keyboard does not fall out of the card", page.document.activeElement === $("#pv-source .active"));
  await tall("on");
  check("then it is green, and nobody asks again", more() === "" && alike(page.foot(), ["on", "Live from LIVE Studio"]) && !$("#pv-main .pv-foot .pv-link"));
  await tall("on", { others: 2 });
  check("with others there is still a way to them", page.shows("#pv-main .pv-foot [data-action='preview.other']") && more() === "");
  await page.press("#pv-main .pv-foot [data-action='preview.other']");
  check("… which says that this is not the one", alike(page.asked("/window").at(-1), { right: false }));
});

// ── What helps when it stands still or is black ──
await part(async () => {
  const page = await start({ source: "studio" }), { $ } = page, said = page.said, tall = (state, now, more) => page.tell({ pictures: { tall: picture(state, now), wide: picture("single") }, switch: NOW.switch, ...more });
  for (const sure of [true, false]) {
    const heights = [];                            // nothing below the picture may come or go with what is found out about it, or it gets another size: its window is hidden then, and the doubt with it
    for (const [state, more] of [["on"], ["still"], ["black"], ["on", { switch: { ...NOW.switch, minimized: true } }]]) { await tall(state, { sure }, more); heights.push([$("#pv-main .pv-foot").querySelectorAll("span").length, $("#pv-main .pv-more").textContent]); }
    check("the same lines stand under every picture" + (sure ? "" : " while it is asked for"), heights.every((one) => alike(one, heights[0])) && heights[0][0] === 1, heights);
  }
  const style = fs.readFileSync(path.join(ROOT, "static", "css", "input.css"), "utf8");
  check("the line never becomes two", /\.pv-foot span \{[^}]*overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/.test(style));
  await page.pass(1000);
  await tall("on", {}, { switch: { ...NOW.switch, minimized: true } });
  check("LIVE Studio is minimised: said, while its picture may go on", alike(page.foot(), ["doubt", "LIVE Studio is minimisedWhat helps?"]) && Array.isArray(page.last()), page.foot());
  await tall("still");
  await page.pass(1000);
  check("it stands still: the picture stays where it is, and the whole sentence is there where it is cut off", Array.isArray(page.last()) && page.stage() === "" && $("#pv-main .pv-foot span").title === "The picture stands still");
  $("#pv-main .pv-help").focus();
  await page.press("#pv-main .pv-help");
  check("what helps stands in the place of the picture", page.stage().startsWith("Is its window in LIVE Studio covered or minimised?") && page.last() === null && $("#pv-main .pv-help").getAttribute("aria-expanded") === "true" && $("#pv-main .pv-pic").classList.contains("says"), page.stage());
  check("… and the keyboard is there", page.document.activeElement === $("#pv-main .pv-pic [data-action='preview.help']"));
  await tall("black");
  check("black: the setting of LIVE Studio is named", page.stage().includes("“Hide LIVE Studio from display capture”"));
  await page.press("#pv-main .pv-pic [data-action='preview.help']");
  await page.pass(500);
  check("back to the picture, and to the keyboard's place", page.stage() === "" && Array.isArray(page.last()) && page.document.activeElement === $("#pv-main .pv-help"));
  await page.press("#pv-main .pv-help");
  await tall("on");
  await page.pass(500);
  check("it is all right again: the help goes by itself", page.stage() === "" && Array.isArray(page.last()) && !$("#pv-main .pv-help"));
  await tall("still"); await page.press("#pv-main .pv-help");
  await page.press("#pv-source [data-source='viewers']");
  check("another source: the help does not stay", !page.stage().includes("covered"), page.stage());
  check("nothing went wrong in the scripts", page.errors.length === 0 && said.places.length > 0, page.errors);
});

// ── Tall, wide, both ──
await part(async () => {
  const page = await start({ source: "studio" }), { $ } = page;
  check("only what can be shown is offered", page.shows("#pv-source [data-source='studio']") && !page.shows("#pv-source [data-source='obs']"));
  const both = $("#pv-form [data-form='both']");
  check("LIVE Studio has one format at a time: both cannot be chosen, and it says why", both.disabled && both.title === "LIVE Studio shows one format at a time.", both.title);
  await page.tell({ source: "viewers" });
  check("TikTok's page as well", both.disabled && both.title === "TikTok's page shows one picture at a time.", both.title);
  await page.tell({ form: "both" });
  check("both was chosen for OBS: elsewhere it is the tall one", !page.shows("#pv-wide") && $(".lv-main").dataset.form === "tall" && $("#pv-form [data-form='tall']").classList.contains("active") && !both.classList.contains("active") && alike(page.foot(), ["on", "Live, a few seconds later"]));
  await page.tell({ source: "obs", offers: ["viewers", "obs"], pictures: { tall: picture("choose"), wide: picture("off") } });
  check("… and OBS shows both again", page.shows("#pv-wide") && $(".lv-main").dataset.form === "both" && !both.disabled && both.title === "Both" && both.classList.contains("active"));
  await page.tell({ form: "tall" });
  await page.press("#pv-form [data-form='both']");
  check("both: the second card is there", alike(page.asked(""), [{ form: "both" }]) && page.shows("#pv-wide"));
  await page.tell({ source: "viewers", offers: ["viewers", "studio"] });
  await page.tell({ form: "wide", pictures: { tall: picture("single"), wide: picture("on") } });
  check("wide: one card, with the wide picture", !page.shows("#pv-wide") && $("#pv-main .pv-pic").classList.contains("wide") && alike(page.foot(), ["on", "Live, a few seconds later"]) && $("#pv-main h4 i").classList.contains("fa-display"));
});

// ── A browser tab, a Mac, Linux ──
await part(async () => {
  for (const [what, now, options] of [["a browser tab", {}, { search: "" }], ["a Mac or Linux", { native: "system", program: "obs", offers: ["viewers", "obs"], switch: { can: false, key: "", away: false, minimized: false } }, {}], ["Windows without the program", { native: "missing", program: "obs", offers: ["viewers", "obs"], switch: { can: false, key: "", away: false, minimized: false } }, {}]]) {
    const page = await start(now, options), { $ } = page;
    check(what + ": no button to another program", !page.shows("#pv-to") && page.shows("#pv-show"));
    check(what + ": no window of its own for the preview", !page.shows("#pv-out"));
    check(what + ": says where it works, and opens the LIVE in the browser instead", page.stage().startsWith("TikTok's page can be shown here only in TikNova's own window on Windows.") && page.shows("#pv-main .pv-pic [data-action='preview.browser']") && alike(page.foot(), ["none", "No picture"]), page.stage());
    page.key("F9");
    await page.pass(10000);
    check(what + ": F9 is nobody's, and no place is said", page.asked("/switch").length === 0 && page.said.places.every((one) => one.place === null) && page.said.places.length === (options.search === "" ? 0 : 1), page.said.places);
    await page.tell({ source: "obs", program: "obs", offers: ["viewers", "obs"], pictures: { tall: picture("choose"), wide: picture("single") } });
    check(what + ": OBS works", page.shows("#pv-main .pv-scenes") && page.shows("#pv-out"));
    if (options.search === "") {
      await page.tell({ source: "viewers", offers: ["viewers", "studio"] });      // what the app's own window would offer
      check(what + ": not LIVE Studio, which only the app's own window can show, but OBS", !page.shows("#pv-source [data-source='studio']") && page.shows("#pv-source [data-source='obs']"));
    }
    if (options.search === "") { await page.tell({ source: "studio", offers: ["viewers", "studio"], pictures: { tall: picture("on"), wide: picture("single") } }); check(what + ": LIVE Studio's window belongs to the app's own window", page.stage() === "This picture can be shown only in TikNova's own window."); }
  }
});

// ── The switch and F9 ──
await part(async () => {
  const page = await start({ open: false }), { $ } = page, f9 = async (more) => { page.key("F9", more); await page.settle(); }, count = () => page.asked("/switch").length;
  check("the button names the program", page.shows("#pv-to") && $("#pv-to .lv-word").textContent === "To LIVE Studio" && $("#pv-to").title.includes("F9") && page.shows("#pv-to .tn-key"));
  await page.press("#pv-to");
  check("it goes to the program", alike(page.asked("/switch"), [{ to: "program" }]));
  await f9();
  check("F9 goes to the other one, with the card closed as well", alike(page.asked("/switch").at(-1), { to: "" }));
  await page.press("#tab-goals");
  await f9();
  check("F9 works on every tab", count() === 3);
  await f9({ repeat: true }); await f9({ ctrlKey: true }); await f9({ shiftKey: true }); await f9({ altKey: true }); await f9({ metaKey: true });
  check("a held key and other keys with it do nothing", count() === 3);
  $("#gift-modal").classList.remove("hidden");
  await f9();
  check("also over a dialog: nothing in it is touched", count() === 4 && page.shows("#gift-modal"));
  $("#gift-modal").classList.add("hidden");
  await page.press("#tab-live");
  await page.tell({ switch: { ...NOW.switch, key: "" } });
  await f9();
  check("without the key the button stays, and does not promise it", count() === 4 && page.shows("#pv-to") && !page.shows("#pv-to .tn-key") && !$("#pv-to").title.includes("F9"));
  await page.tell({ switch: NOW.switch });
  for (const [program, went, words] of [["studio", "refused", "Windows does not let TikNova bring LIVE Studio to the front. Click it in the taskbar."], ["studio", "gone", "LIVE Studio is not running."], ["studio", "stayed", "Windows does not let TikNova come to the front. Click it in the taskbar."], ["studio", "minimized", "LIVE Studio is minimised, and Windows does not let TikNova open it. Click it in the taskbar."],
    ["obs", "refused", "Windows does not let TikNova bring OBS to the front. Click it in the taskbar."], ["obs", "gone", "OBS is not running."], ["obs", "minimized", "OBS is minimised, and Windows does not let TikNova open it. Click it in the taskbar."]]) {
    await page.pass(20000);
    await page.tell({ program });
    page.said.went = went;
    await f9();
    check(`${program} ${went}: said in words`, page.toasts().trim() === words, page.toasts());
  }
  check("OBS: the button is called so", $("#pv-to .lv-word").textContent === "To OBS" && $("#pv-to").title === "Bring OBS to the front. F9 brings you there and back.");
  await page.pass(20000);
  for (const went of ["front", "behind", "back"]) { page.said.went = went; await f9(); }
  check("what worked is seen, not said", page.toasts() === "");
  page.said.refuse = { success: false, error: "This works only in TikNova's own window on Windows.", preview: { ...structuredClone(page.said.state), native: "missing", switch: { can: false, key: "", away: false, minimized: false } } };
  await f9();
  check("refused: the reason, and the button goes", page.toasts().includes("only in TikNova's own window") && !page.shows("#pv-to"));
});

// ── Where the picture belongs ──
await part(async () => {
  const page = await start(), { $ } = page, said = page.said, shares = [268 / 1600, 242 / 900, 302 / 1600, 608 / 900].map((share) => Math.round(share * 1e6) / 1e6);
  const moment = () => page.pass(500), first = said.places.map((one) => one.place);
  check("nowhere at first, then the place in shares of the page", first[0] === null && alike(page.last(), shares), first);
  check("with the time, so an older word cannot win", said.places.every((one) => typeof one.at === "number" && one.at > 1e12));
  const before = said.places.length;
  await page.pass(9000);
  check("said again every three seconds, and not more often", said.places.length - before === 3 && alike(page.last(), shares), said.places.length - before);

  const dialog = $("#gift-modal");
  dialog.classList.remove("hidden");
  page.document.dispatchEvent(new page.window.CustomEvent("tn:dialog", { detail: { id: "gift-modal", open: true } }));
  check("a dialog: away at once", page.last() === null);
  const quiet = said.places.length;
  await page.pass(9000);
  check("… said once", said.places.length === quiet);
  dialog.classList.add("hidden");
  await moment();
  check("… and back when it is closed", alike(page.last(), shares));

  page.lying = [$("#toasts"), [560, 230, 200, 60]];
  await moment();
  check("a menu over a corner: away", page.last() === null);
  page.lying = null;
  await moment();
  page.window.TN.toast("Saved.", "success", 4000);
  $(".tn-toast").box = [400, 820, 300, 50];
  await moment();
  check("a notice over the picture: away, although the mouse goes through it", page.last() === null);
  $(".tn-toast").box = [1200, 820, 300, 50];
  await moment();
  check("a notice elsewhere does not matter", alike(page.last(), shares));

  const pic = $("#pv-main .pv-pic");
  pic.box = [268, 200, 302, 608];
  $("#main-content").dispatchEvent(new page.window.Event("scroll"));
  check("scrolling: away at once", page.last() === null);
  await moment();
  check("… and at its new place as soon as it stands", alike(page.last(), [shares[0], Math.round(200 / 900 * 1e6) / 1e6, shares[2], shares[3]]), page.last());
  pic.box = [268, 400, 302, 608];
  await moment();
  check("cut off at the bottom: nothing, and the reason", page.last() === null && page.stage() === "The picture comes back when the whole card is in view.", page.stage());
  pic.box = [268, -20, 302, 608];
  await moment();
  check("cut off at the top as well", page.last() === null);
  pic.box = PIC;
  await moment();
  check("in full view again: the picture, and no words behind it", alike(page.last(), shares) && page.stage() === "");

  page.window.visualViewport = { scale: 1.4 };
  await moment();
  check("drawn larger with two fingers: away", page.last() === null);
  page.window.visualViewport = { scale: 1 };
  await moment();

  page.document.hidden = true; page.document.dispatchEvent(new page.window.Event("visibilitychange"));
  check("a hidden page: away", page.last() === null);
  page.document.hidden = false; page.document.dispatchEvent(new page.window.Event("visibilitychange"));
  await moment();
  check("… and back", alike(page.last(), shares));

  await page.press("#tab-goals");
  check("another tab: away", page.last() === null);
  await page.press("#tab-live");
  await moment();
  check("… and back", alike(page.last(), shares));

  await page.tell({ pictures: { tall: picture("offline"), wide: picture("single") } });
  check("words instead of a picture: away", page.last() === null);
  await page.tell({ source: "studio", pictures: { tall: picture("on"), wide: picture("single") } });
  await moment();
  check("LIVE Studio's window lies there in the same way", alike(page.last(), shares));
  await page.press("#pv-out");
  check("a window of its own", alike(page.asked("/out"), [{ out: true }]) && !page.shows("#pv-out"));
  await page.tell({ out: true, pictures: { tall: picture("out"), wide: picture("single") } });
  check("… then nothing lies over the card, which says where the preview is", page.last() === null && page.stage().startsWith("The preview is in a window of its own."));
  await page.press("#pv-main .pv-pic [data-action='preview.out']");
  check("… and it can be brought back", alike(page.asked("/out").at(-1), { out: false }));
  await page.tell({ out: false, pictures: { tall: picture("on"), wide: picture("single") } });
  await moment();
  await page.press("#pv-show");
  check("the card is closed: away", page.last() === null);
});

// ── The app was away, or is loaded again ──
await part(async () => {
  const page = await start({}, { hash: "#live" }), { $ } = page, said = page.said;
  said.gone = true;
  await page.pass(5000);
  said.gone = false;
  await page.pass(4000);
  check("the app was away for a moment: the place is said again", Array.isArray(page.last()));
  const before = said.places.length;
  page.socket.connected = false; page.news("disconnect");
  await page.pass(200);
  page.socket.connected = true; page.news("connect");
  await page.settle();
  check("connected again: first nowhere, then the state is asked for", said.places.slice(before).some((one) => one.place === null) && page.calls.filter((call) => call.url === "/api/preview" && call.method === "GET").length === 2);
  page.news("language_changed", { language: "de" });
  await page.pass(3000);
  check("loaded again: the page still knows that it is the app's window", page.reloads === 0 || page.address === "/?app=1", [page.reloads, page.address]);
  page.window.location.hash = "#live";
  said.version = "2";
  page.socket.connected = false; page.news("disconnect"); await page.pass(200);
  page.socket.connected = true; page.news("connect"); await page.pass(3000);
  check("another version: loaded again with the address of the app's window", page.reloads > 0 && page.address === "/?app=1", [page.reloads, page.address]);
  const late = await start();
  late.tell({ source: "studio", pictures: { tall: picture("closed"), wide: picture("single") } });
  await late.settle();
  check("the newest word counts", late.stage().startsWith("LIVE Studio is not running."));
  check("the page is left in order", $("#pv-main") !== null);
});

// ── The pictures of OBS ──
await part(async () => {
  const page = await start({ source: "obs", program: "obs", offers: ["viewers", "obs"], pictures: { tall: picture("on", { fps: 16 }), wide: picture("on", { fps: 5 }) } }), { $ } = page, said = page.said, asked = (kind) => page.asked("/picture").filter((body) => body.kind === kind).length;
  await page.pass(2500);
  check("OBS says it works, but there is no picture yet: no green", page.stage() === "One moment…" && alike(page.foot(), ["none", "No picture yet"]), [page.stage(), page.foot()]);
  said.pictures = { tall: 400 };
  await page.pass(1200);
  check("the picture stands in the card", $("#pv-main .pv-img") && $("#pv-main .pv-img").getAttribute("src").startsWith("blob:") && alike(page.foot(), ["on", "Live from OBS"]), page.foot());
  check("as wide as the place", page.asked("/picture").at(-1).width === 302);
  check("nothing lies over the card", said.places.every((one) => one.place === null));
  let count = asked("tall");
  await page.pass(4000);
  check("the next one is asked for when the server says", asked("tall") - count === 10, asked("tall") - count);
  check("one picture is kept, the others are given back", page.urls.size === 1, [...page.urls]);
  said.held = [];
  await page.pass(1000); count = asked("tall");
  await page.pass(8000);
  check("one question at a time", asked("tall") === count && said.held.length === 1);
  said.held.splice(0).forEach((go) => go()); said.held = null;
  await page.pass(500);
  await page.tell({ pictures: { tall: picture("on", { fps: 5 }), wide: picture("on") } });
  check("few pictures: the line says how many, and that the stream is not meant", page.foot()[1] === "Live from OBS, 5 fps" && $("#pv-main .pv-foot span").title.includes("Your stream keeps its own pace."), page.foot());

  await page.press("#pv-form [data-form='both']");
  said.pictures = { tall: 400, wide: 900 };
  await page.pass(1500);
  check("both at once, each for itself", page.shows("#pv-wide") && $("#pv-wide .pv-img") && $("#pv-main .pv-img") && page.urls.size === 2);
  said.pictures = { tall: 400 };
  await page.tell({ pictures: { tall: picture("on"), wide: picture("gone") } });
  await page.pass(1500);
  check("a scene that is gone: no old picture, and the choice", !$("#pv-wide .pv-img") && page.stage("#pv-wide").startsWith("The scene you chose is no longer in OBS.") && page.urls.size === 1, page.stage("#pv-wide"));

  await page.press("#tab-goals");
  count = asked("tall");
  await page.pass(5000);
  check("another tab: no pictures are asked for or kept", asked("tall") === count && page.urls.size === 0, [asked("tall") - count, page.urls.size]);
  await page.press("#tab-live");
  await page.pass(1000);
  check("… and they go on", asked("tall") > count && $("#pv-main .pv-img"));
  $("#pv-main .pv-pic").box = [268, 950, 302, 608]; count = asked("tall");
  await page.pass(5000);
  check("scrolled out of sight: none", asked("tall") <= count + 1);
  $("#pv-main .pv-pic").box = PIC;
  await page.pass(1000);
  await page.press("#pv-out");
  check("OBS opens its own window, and that is said", alike(page.asked("/out"), [{ out: true, kind: "tall" }]) && page.toasts().includes("You close it there."));
  await page.press("#pv-source [data-source='viewers']");
  await page.pass(3000);
  check("another source: the pictures are given back", page.urls.size === 0 && !$("#pv-main .pv-img"));
});

// ── Choosing a scene ──
await part(async () => {
  const page = await start({ source: "obs", program: "obs", offers: ["viewers", "obs"], form: "both", pictures: { tall: picture("choose"), wide: picture("choose") } }), { $ } = page, said = page.said;
  await page.pass(500);
  const tall = () => $("#pv-main .pv-scenes"), wide = () => $("#pv-wide .pv-scenes"), names = (select) => select.querySelectorAll("option").map((option) => option.textContent);
  check("the scenes, those of another canvas, and the sources", alike(tall().querySelectorAll("optgroup").map((group) => group.getAttribute("label")), ["Scenes", "Tall & slim", "Sources"]) && alike(names(tall()), ["Choose a scene…", "Game", "<img src=x onerror=alert(1)>", "Phone", "Camera"]), names(tall()));
  check("a name is never markup", !$("#pv-main .pv-pic img") && !$("#pv-wide .pv-pic img"));
  check("what is on stream is offered where its form is right", names(wide())[1] === "What is on stream" && !names(tall()).includes("What is on stream"));
  check("nothing is chosen yet", tall().value === "" && "disabled" in tall().querySelector("option").attributes);
  const list = tall();
  for (let i = 0; i < 5; i++) await page.tell({ switch: { ...NOW.switch, away: Boolean(i % 2) } });
  check("a list somebody has open stays the same one", tall() === list);
  const lists = page.asked("/choices").length;
  list.focus(); page.window.dispatchEvent(new page.window.Event("focus")); await page.settle();
  check("… also when the window comes to the front again", page.asked("/choices").length === lists);
  page.document.activeElement.blur(); page.window.dispatchEvent(new page.window.Event("focus")); await page.settle();
  check("back from OBS with a new scene: read again", page.asked("/choices").length === lists + 1);
  list.value = "canvas:Tall:Phone"; tall().value = "canvas:Tall:Phone";
  tall().dispatchEvent(new page.window.Event("change")); await page.settle();
  check("a scene is chosen by its own name for it", alike(page.asked("").at(-1), { obs_tall: "canvas:Tall:Phone" }), page.asked(""));
  wide().value = "live"; wide().dispatchEvent(new page.window.Event("change")); await page.settle();
  check("what is on stream is stored as nothing special", alike(page.asked("").at(-1), { obs_wide: "" }));

  said.pictures = { tall: 400, wide: 400 };
  await page.tell({ pictures: { tall: picture("on"), wide: picture("on") } });
  await page.pass(1500);
  check("a picture: the list is gone", !tall() && $("#pv-main .pv-img"));
  await page.press("#pv-main .pv-foot [data-action='preview.scenes']");
  check("another scene can be chosen while there is a picture", tall() && $("#pv-main .pv-img") && $("#pv-main .pv-foot button").getAttribute("aria-expanded") === "true" && !wide());
  check("… and the keyboard is in the list", page.document.activeElement === tall());
  const kept = tall();
  await page.pass(3000);
  check("… and the list stays while the pictures go on", tall() === kept);
  tall().value = "scene:Game"; tall().dispatchEvent(new page.window.Event("change")); await page.settle();
  check("… chosen: the list is gone", alike(page.asked("").at(-1), { obs_tall: "scene:Game" }) && !tall());
  check("… and the keyboard is still in the card", $("#pv-main").contains(page.document.activeElement));
  await page.pass(1500);
  check("… and with the new picture it is where the list was opened", $("#pv-main .pv-img") && page.document.activeElement === $("#pv-main .pv-foot [data-action='preview.scenes']"));
  said.choices = { success: false, error: "OBS is not reachable.", choices: [] }; said.pictures = { wide: 400 };
  await page.tell({ pictures: { tall: picture("gone"), wide: picture("on") } });
  await page.pass(1500);
  check("OBS is away while it is asked for scenes: no notice, an empty list", page.toasts() === "" && alike(names(tall()), ["Choose a scene…"]), page.toasts());
});

// ── Another language: no English word is left, and no sentence is glued together ──
await part(async () => {
  const marked = new Proxy({}, { get: (_all, text) => typeof text === "string" && /[a-z]/i.test(text) && !text.includes("‹") ? "‹" + text + "›" : undefined, has: () => false });
  const page = await start({}, { language: "de", words: marked }), { $ } = page, left = [], root = page.document.documentElement;
  page.changed({ type: "childList", target: root, addedNodes: root.children }); await page.settle();      // a browser tells of the page's own words while it reads the page
  const look = (what) => ["#pv-main", "#pv-wide", "#pv-show", "#pv-to"].forEach((id) => {
    const walk = (node) => {
      if (node.nodeType === 3) { const text = node.nodeValue.trim(); if (/[a-z]/i.test(text) && !(/^‹[^‹›]*›$/.test(text)) && !(node.parentNode.closest && node.parentNode.closest("[data-notranslate]"))) left.push([what, text]); return; }
      ["title", "aria-label", "placeholder", "alt", "label"].forEach((name) => { const text = node.getAttribute && node.getAttribute(name); if (text && /[a-z]/i.test(text) && !/^‹[^‹›]*›$/.test(text) && !(name === "label" && text === "Tall & slim")) left.push([what, name, text]); });
      node.childNodes.forEach(walk);
    };
    walk($(id));
  });
  const all = { viewers: ["nouser", "offline", "loading", "on", "still", "black", "failed", "out", "starting", "stopped"], studio: ["closed", "missing", "minimized", "on", "still", "black", "failed"], obs: ["off", "choose", "gone", "on"] };
  for (const [source, names] of Object.entries(all)) for (const name of names) for (const match of [false, true]) {
    page.said.pictures = source === "obs" && name === "on" ? { tall: 100, wide: 100 } : {};
    await page.tell({ source, match, form: "both", program: source === "obs" ? "obs" : "studio", offers: ["viewers", "studio", "obs"], switch: { ...NOW.switch, minimized: match, key: match ? "" : "F9" }, pictures: { tall: picture(name, { others: 1, fps: 5 }), wide: picture(source === "obs" ? name : "single") } });
    await page.pass(source === "obs" ? 1500 : 200);
    if (source === "obs" && name === "on" && !match) await page.press("#pv-main .pv-foot [data-action='preview.scenes']");
    look(source + " " + name);
  }
  const tab = await start({}, { language: "de", words: marked, search: "" });
  check("every word of the cards and the buttons is translated, and each is one whole sentence", left.length === 0, left.slice(0, 5));
  check("in a browser tab as well", tab.stage().split("›").slice(0, -1).every((text) => text.trim().startsWith("‹")), tab.stage());
});

console.log(failed ? `${failed} failed` : "all fine");
process.exit(failed ? 1 : 0);
