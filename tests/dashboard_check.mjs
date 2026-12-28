// The dashboard as a streamer uses it: the real page and all of its scripts, with a made-up server and a clock that only moves
// when a check says so. Run by tests/test_round2_dashboard.py, or by hand: node tests/dashboard_check.mjs <the dashboard as a file>
// <the Controls dock> <the Chat dock>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BROKEN, open } from "./mini_dom.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), HTML = fs.readFileSync(process.argv[2], "utf8");
const SCRIPTS = [...HTML.matchAll(/<script src="\/(static\/js\/(?:speaker|worldclock|pictures|gift_sets|songlooks|dashboard\/[\w-]+)\.js)">/g)].map((match) => path.join(ROOT, match[1]));
const VERSION = HTML.match(/data-version="([^"]+)"/)[1];
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };

/** What the made-up server knows. `gone` is the app that is closed; `wait(url)` holds an answer back until release() is called. */
function server(more) {
  const say = { gone: false, version: VERSION, language: "en", held: [], hold: null, goals: [], rules: [], presets: [], chat: [], events: [], queue: [], music: { where: "", left: 0, settings: { here: false }, spotify: { running: false, can: [] }, position: {} }, reply: null,
    pictures: { tall: { on: false, cam: "none", at: [0.55, 0.06, 0.4, 0.2], shows: "all", look: "broad", whole: false }, wide: { on: false, cam: "none", at: [0.72, 0.72, 0.25, 0.25], shows: "plain", look: "broad", whole: false, shape: "16:9" } }, ...more };
  say.release = () => say.held.splice(0).forEach((go) => go());
  say.answer = async (url, body, method) => {
    if (say.gone) throw new Error("gone");
    const data = known(url, body, method);
    if (say.hold && url.startsWith(say.hold)) await new Promise((go) => say.held.push(go));
    return data;
  };
  const known = (url, body, method) => {
    const at = url.split("?")[0], asked = new URLSearchParams(url.split("?")[1]);
    if (at === "/api/app") return { version: say.version, started_at: say.started || 1 };
    if (at === "/api/status") return say.status || { state: "idle", error: "", username: "me", clients: {} };
    if (at === "/api/stats") return { stats: { leaders: {} }, gifts: {}, lastx: {}, match: say.match };
    if (at === "/api/events") return { events: say.events.filter((row) => !asked.get("type") || row.type === asked.get("type")).reverse().slice(0, Number(asked.get("limit"))), likes: say.likes || [], view: { likes: true, joins: true, ...say.view } };
    if (at === "/api/live/view") { say.view = { ...say.view, ...body }; return { view: { likes: true, joins: true, ...say.view } }; }
    if (at === "/api/stats/gifts") return structuredClone(say.gifts);
    if (at === "/api/stats/followers") return { total: say.followed.length, viewers: say.followed };
    if (at === "/api/chat" && asked.get("search")) { const rows = say.chat.filter((row) => row.message.toLowerCase().includes(asked.get("search").toLowerCase())).reverse(); return { messages: rows.slice(0, Number(asked.get("limit"))), total: rows.length }; }
    if (at === "/api/chat") { const older = say.chat.filter((row) => !Number(asked.get("before")) || row.id < Number(asked.get("before"))).reverse(), rows = older.slice(0, Number(asked.get("limit"))); return { messages: rows, more: older.length > rows.length }; }
    if (at === "/api/actions") { if (method === "POST") say.rules.push({ id: say.rules.length + 1, enabled: true, last: null, ...body }); return { rules: [...say.rules] }; }
    if (at === "/api/goals") return { goals: [...say.goals] };
    if (at === "/api/music") return { ...say.music, queue: say.queue, playback_state: "playing" };
    if (at === "/api/spotify/browse") return { queue: say.up || [] };
    if (at === "/api/queue") return { queue: say.queue, playback_state: "playing" };
    if (at === "/api/songs/config") return { config: { enabled: true, here: false, command: "!sr", max_duration: 600, blocked_words: [], blocked_viewers: [], blocked_songs: [], answer: true, answer_added: false, show_next: true, show_answers: false, look: "modern", look_next: "", look_answers: "gold", ...body } };
    if (at === "/api/translate/config") return { languages: [{ code: "en", name: "English" }, { code: "es", name: "Spanish" }], config: { my_language: "en", my_language_name: "English", autocorrect: false, reply_speak: true, voices: {} } };
    if (at === "/api/translate/reply") { if (say.reply) return say.reply; return { reply: { translated: "Hola", corrected: "", note: "" } }; }
    if (at === "/api/update") return { update: { available: false, current: VERSION, notes: "" } };
    if (at === "/api/settings") { if (method === "POST") { if (say.refuses) throw new Error("no"); Object.assign(say.settings = say.settings || {}, body); } return { tiktok_username: "me", theme: "modern", ...say.settings }; }
    if (at === "/api/i18n") return { chosen: "en", languages: [], language: say.language, version: say.version };
    if (at === "/api/tts/config") return { config: {}, voices: [] };
    if (at === "/api/dictation") return { dictation: { able: true, ready: Boolean(say.model), stage: "", percent: 0, error: "", name: "Whisper small", megabytes: 190, seconds: 60 } };
    if (at === "/api/dictation/text") return { text: "thank you" };
    if (at === "/api/overlays/links") { if (method === "POST") say.studio = body.studio; return { studio: Boolean(say.studio), ready: true }; }
    if (at === "/api/play/pictures") { if (method === "POST") Object.assign(say.pictures[body.kind], body, { kind: undefined }); return { app: true, pictures: structuredClone(say.pictures) }; }
    if (at === "/api/worldclock") return { config: { places: [], on_live: true }, hours: [], languages: [], most: 12 };
    if (at === "/api/overlays" && say.overlays) return { overlays: say.overlays };
    if (at === "/api/giveaway") return { config: { rule_id: 1 }, state: { phase: "idle", winners: [], refused: {}, count: 0, left: 0 } };
    return { presets: say.presets, entrants: [], history: [], sounds: [], files: [], voices: [], scenes: [], sources: [], profiles: [], overlays: [], games: {}, users: [], log: [] };
  };
  return say;
}
async function start(more = {}, options = {}) {
  const said = server({ language: options.language || "en", ...more }), page = open(HTML, SCRIPTS, (...asked) => said.answer(...asked), { store: { tiknova_welcome_seen: "1" }, ...options });
  page.said = said;
  page.window.TN.start();
  await page.settle();
  page.socket.connected = true; page.news("connect");
  await page.settle();
  page.shows = (id) => !page.$("#" + id).classList.contains("hidden");
  page.tab = async (id) => { page.mouse(page.$("#tab-" + id)); await page.settle(); };
  page.focused = () => page.document.activeElement;
  page.posts = (url) => page.calls.filter((call) => call.method !== "GET" && call.url === url);
  page.toasts = () => page.$("#toasts").textContent;
  return page;
}
/** One part of the checks. If it breaks off, the others still run. */
async function part(run) { try { await run(); } catch (error) { failed++; console.log("FAIL broke off: " + error.message + (error.stack.match(/dashboard_check\.mjs:\d+/) || [""])[0].replace(/^.*:/, " in line ")); } }
const rule = (id, name) => ({ id, name, enabled: true, trigger_type: "follow", trigger: { who: "everyone" }, action_type: "overlay", action: { text: "x" }, last: null });
const message = (id, more) => ({ id, username: "u" + id, nickname: "U" + id, message: "line " + id, avatar_url: "", created_at: "2026-12-22T20:00:00", ...more });

// ── Dialogs: nothing typed is lost by a slip of the hand ─────────────────────
await part(async () => {
  const page = await start({ rules: [rule(1, "One"), rule(2, "Two")] }), { $ } = page;
  await page.tab("actions");
  const create = $('#section-actions [data-action="actions.create"]'), beside = $("#rule-modal");
  const editor = async () => { page.mouse(create); await page.settle(); };
  await editor();
  check("the rule editor opens with the focus on its name", page.shows("rule-modal") && page.focused().name === "name", page.focused().id);
  page.key("Escape"); await page.settle();
  check("nothing typed, nothing asked", !page.shows("rule-modal") && !page.shows("confirm-modal"));
  check("and the focus is back on the button", page.focused() === create, page.focused().id);
  await editor(); page.type("My rule"); page.key("Escape"); await page.settle();
  check("Escape asks before it throws away what was typed", page.shows("confirm-modal") && page.shows("rule-modal"));
  page.mouse($("#confirm-cancel")); await page.settle();
  check("no: the text is still there and the focus back in its field", page.shows("rule-modal") && page.focused().value === "My rule", page.focused().id);
  page.mouse($("#rule-form"), beside); await page.settle();
  check("a text selected past the edge of the dialog does not close it", page.shows("rule-modal") && !page.shows("confirm-modal"));
  page.mouse(beside, $("#rule-form")); await page.settle();
  check("nor does a press beside it that ends inside", page.shows("rule-modal") && !page.shows("confirm-modal"));
  page.mouse(beside); await page.settle(); check("a click beside it asks, and Enter then keeps the text", page.shows("confirm-modal") && page.focused().id === "confirm-cancel", page.focused().id);
  page.mouse($("#confirm-ok")); await page.settle(); check("yes: it closes", !page.shows("rule-modal"));
  await editor(); page.type("ab"); page.write(""); page.key("Escape"); await page.settle();
  check("typed and deleted again, nothing to ask", !page.shows("rule-modal") && !page.shows("confirm-modal"));
  await editor(); page.type("Twice"); page.said.hold = "/api/actions"; page.key("Enter"); page.key("Enter"); await page.settle(); page.said.hold = null; page.said.release(); await page.settle();
  check("two presses of Enter make one rule", page.posts("/api/actions").length === 1, page.posts("/api/actions").length);
  // the keyboard stays inside
  await editor();
  for (let i = 0; i < 80; i++) page.key("Tab");
  check("Tab goes round in the dialog", beside.contains(page.focused()));
  for (let i = 0; i < 40; i++) page.key("Tab", { mac: true });
  check("also in a window that stops only at text fields", beside.contains(page.focused()));
  page.key("Escape"); await page.settle();
  // a Mac: a click does not put the focus on a button
  page.said.rules = Array.from({ length: 9 }, (_x, i) => rule(i + 1, "Rule " + i)); await page.tab("live"); await page.tab("actions");
  page.mouse($("#actions-search"), undefined, true); page.shown.length = 0;
  const pen = $('#actions-body tr:last-child [data-action="actions.edit"]');
  page.mouse(pen, undefined, true); await page.settle(); page.shown.length = 0; page.mouse($("#rule-modal [data-close]"), undefined, true); await page.settle();
  check("closing leads back to what was clicked, not to a field used earlier", page.focused() === pen, page.focused().id);
  check("and the page does not jump", page.shown.length === 0, page.shown.map((node) => node.id));
  // the search
  page.mouse($("#actions-search")); page.write("rule 7"); await page.settle();
  const lines = () => $("#actions-body").children.filter((line) => !line.classList.contains("hidden")).map((line) => line.dataset.id);
  check("the search leaves the rule that fits", lines().join() === "8" && !page.shows("actions-nothing"), lines());
  page.write("zebra"); check("and says when none does", !lines().length && page.shows("actions-nothing"));
  await editor(); page.type("New"); page.key("Enter"); await page.settle();
  check("a new rule is seen after saving, whatever was searched", lines().length === 10, lines());
});

// ── The welcome guide ────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: {} }), { $ } = page;
  page.window.TN.modal.open("welcome-modal"); await page.settle();
  check("the guide is not marked as seen while it is open", !page.store.has("tiknova_welcome_seen"));
  page.type("nova"); page.mouse($('#welcome-modal [data-leave]')); await page.settle();
  check("closing the guide asks about the typed name", page.shows("confirm-modal") && page.shows("welcome-modal"));
  page.mouse($("#confirm-cancel")); await page.settle();
  $("#welcome-username").focus(); page.key("Enter"); await page.settle();
  check("Enter saves the name", page.posts("/api/settings").some((call) => call.body.tiktok_username === "nova") && !page.shows("welcome-modal"));
  check("then it counts as seen", page.store.get("tiknova_welcome_seen") === "1");
});

// ── Answers: said once, and nothing typed is lost ────────────────────────────
await part(async () => {
  const page = await start({ hold: "/api/translate/reply" }), { $ } = page, bar = $("#section-live [data-answer-bar]"), field = $('#section-live [data-bar="text"]');
  $('#section-live [data-bar="language"]').value = "es";
  page.mouse(field); page.type("Hi"); page.key("Enter"); page.key("Enter"); page.type("next"); await page.settle();
  check("a second Enter is no mistake", page.toasts() === "", page.toasts());
  page.said.release(); await page.settle();
  check("two presses say it once", page.posts("/api/translate/reply").length === 1, page.posts("/api/translate/reply").length);
  check("what was typed meanwhile stays", field.value === "next" && page.focused() === field, field.value);
  page.said.reply = { success: false, error: "No translation service answered." }; page.said.hold = null;
  page.write("lost?"); page.key("Enter"); await page.settle(); check("a failed answer comes back", field.value === "lost?", field.value);
  page.said.hold = "/api/translate/reply"; page.write("first words"); page.key("Enter"); page.type("second"); page.said.release(); await page.settle(); page.said.release(); await page.settle();
  check("or is named when the next one is being typed", field.value === "second" && page.toasts().includes("first words"), [field.value, page.toasts()]);
  page.said.reply = null; page.write("one more"); page.key("Enter"); page.window.TN.confirm({ title: "?" }); page.said.release(); await page.settle(); page.said.release(); await page.settle();
  check("an answer that is said meanwhile does not take the focus out of a dialog", $("#confirm-modal").contains(page.focused()), page.focused().dataset.bar);
  page.mouse($("#confirm-cancel")); await page.settle(); check("the bar is still there", bar.contains(field));
  // the dialog on the Translator tab
  page.said.hold = null; await page.tab("translator"); page.mouse($('#section-translator [data-action="translator.reply"]')); await page.settle();
  $("#reply-language").value = "es"; $("#reply-text").focus(); page.type("Hi all");
  page.key("Enter", { isComposing: true }); await page.settle(); check("Enter that picks a Japanese word says nothing", $("#reply-text").value === "Hi all");
  page.key("Enter"); await page.settle(); check("the dialog says it", $("#reply-text").value === "" && page.shows("reply-result"));
  page.key("Escape"); await page.settle(); check("what was said is not asked about", !page.shows("reply-modal") && !page.shows("confirm-modal"));
  // the chatbot's own line
  await page.tab("chatbot"); $("#chatbot-say-text").focus(); page.type("Welcome"); page.said.hold = "/api/chatbot/say"; page.key("Enter"); page.key("Enter"); page.type("and"); page.said.release(); await page.settle();
  check("the chatbot says it once, too", page.posts("/api/chatbot/say").length === 1 && $("#chatbot-say-text").value === "and", $("#chatbot-say-text").value);
});

// ── The microphone buttons ───────────────────────────────────────────────────
await part(async () => {
  const page = await start(), button = page.$('#section-live [data-mic]'), press = (name) => button.dispatchEvent(new page.window.Event(name, { button: 0, pointerId: 1 }));
  press("pointerdown"); await page.settle(); press("pointerup"); await page.settle();
  check("without the speech model the button explains the download, and nothing is loaded yet", page.shows("mic-modal") && page.posts("/api/dictation/download").length === 0);
  page.mouse(page.$("#mic-get")); await page.settle(); check("only when the streamer says so", page.posts("/api/dictation/download").length === 1);
});
await part(async () => {
  const page = await start({ model: true }), button = page.$('#section-live [data-mic]'), press = (name) => button.dispatchEvent(new page.window.Event(name, { button: 0, pointerId: 1 }));
  press("pointerdown"); await page.settle(); press("pointerup"); await page.settle();
  check("a window without a microphone says where to go", page.toasts().includes("Open ") && page.toasts().includes("in your browser"), page.toasts());
});
/** The page with a microphone that is always spoken into. The words come when page.said.release() is called. */
async function speaking() {
  const page = await start({ model: true, hold: "/api/dictation/text" }), { window, document } = page, send = (at, name, more) => at.dispatchEvent(new window.Event(name, more));
  page.tracks = [];
  window.navigator.mediaDevices = { getUserMedia: async () => { const track = { on: true, stop() { this.on = false; } }; page.tracks.push(track); return { getTracks: () => [track] }; } };
  window.MediaRecorder = class { constructor() { this.state = "inactive"; this.on = {}; } addEventListener(name, run) { this.on[name] = run; } start() { this.state = "recording"; } stop() { this.state = "inactive"; this.on.dataavailable({ data: new Blob(["sound"]) }); this.on.stop(); } };
  window.AudioContext = class { createAnalyser() { return { getByteTimeDomainData() {} }; } createMediaStreamSource() { return { connect() {} }; } async decodeAudioData() { return { getChannelData: () => new Float32Array(16000) }; } close() {} };
  page.hold = async (button) => { send(button, "pointerdown", { button: 0, pointerId: 1 }); await page.pass(900); send(button, "pointerup", { pointerId: 1 }); await page.settle(); };
  page.down = (key, repeat) => page.key(key, { repeat: Boolean(repeat) }); page.up = (key) => send(document.activeElement, "keyup", { key });
  page.words = async () => { page.said.release(); await page.settle(); };
  page.other = (name) => send(page.$("#live-chat"), name, { pointerId: 2 });
  return page;
}
await part(async () => {
  const page = await speaking(), { $ } = page, button = $("#section-live [data-mic]"), field = $('#section-live [data-bar="text"]');
  await page.hold(button); check("while it is written down the microphone is off", page.tracks.length === 1 && !page.tracks[0].on);
  await page.words(); check("the words stand in the field, and the cursor is there", field.value === "thank you" && page.focused() === field, field.value);
  await page.hold(button); $("#music-query").focus(); page.type("never gonna "); await page.words(); page.type("give you up");
  check("a streamer who types elsewhere by now keeps the cursor", $("#music-query").value === "never gonna give you up" && field.value === "thank you thank you", [$("#music-query").value, field.value]);
  page.window.Event && button.dispatchEvent(new page.window.Event("pointerdown", { button: 0, pointerId: 1 })); await page.pass(500); page.other("pointerup"); await page.settle();
  check("another finger does not end it", page.tracks.at(-1).on); button.dispatchEvent(new page.window.Event("pointerup", { pointerId: 1 })); await page.settle(); check("the one on the button does", !page.tracks.at(-1).on);
});
await part(async () => {
  const page = await speaking(), { $ } = page, button = $("#section-live [data-mic]"), field = $('#section-live [data-bar="text"]');
  $('#section-live [data-bar="language"]').value = "es"; button.focus(); page.down("Enter"); await page.pass(900); page.up("Enter"); await page.settle();
  page.down("Enter"); await page.words(); for (let i = 0; i < 5; i++) page.down("Enter", true); await page.settle();
  check("a key that is still held does not send words nobody has read", page.focused() === field && field.value === "thank you" && !page.posts("/api/translate/reply").length, [field.value, page.posts("/api/translate/reply").length]);
  page.up("Enter"); page.down("Enter"); await page.settle(); check("the next press does", page.posts("/api/translate/reply").length === 1);
  button.focus(); page.down(" "); await page.pass(900); field.focus(); check("a held key goes on listening", page.tracks.at(-1).on); page.up(" "); await page.settle(); check("and ends it wherever the cursor is", !page.tracks.at(-1).on);
});
await part(async () => {
  const page = await start(), button = page.$("#section-live [data-mic]"); button.focus(); page.key("Enter"); await page.settle();
  for (let i = 0; i < 5; i++) page.key("Enter", { repeat: true }); await page.settle(); check("a held key does not close the dialog it has opened", page.shows("mic-modal"));
});
await part(async () => {
  const page = await speaking(), { $ } = page, tts = $("#tts-test-text"), words = $("#trans-text");
  await page.tab("tts"); const example = tts.value; await page.hold($('[data-mic="#tts-test-text"]')); await page.words(); check("on the speech page the example gives way", example.length > 5 && tts.value === "thank you", tts.value);
  tts.value = "Welcome back."; await page.hold($('[data-mic="#tts-test-text"]')); await page.words(); check("and what the streamer has typed does not", tts.value === "Welcome back. thank you", tts.value);
  tts.focus(); page.down("Enter"); for (let i = 0; i < 5; i++) page.down("Enter", true); await page.settle(); check("Enter says it once, however long it is held", page.posts("/api/tts/speak").length === 1, page.posts("/api/tts/speak").length);
  await page.tab("translator"); words.focus(); page.write("Good evening"); page.key("Enter", { shiftKey: true }); await page.settle(); check("Shift+Enter is a new line in the Translator", !page.posts("/api/translate").length); page.key("Enter"); await page.settle(); check("and Enter translates", page.posts("/api/translate").length === 1);
  $("#trans-source").value = "auto"; await page.hold($('[data-mic="#trans-text"]')); check("a language that is to be found out is found out in the voice as well", page.calls.at(-1).url.endsWith("language=auto"), page.calls.at(-1).url); await page.words();
  page.window.MediaRecorder = class { constructor() { throw new Error("no"); } }; await page.hold($('[data-mic="#trans-text"]')); check("a window that cannot record says so and lets the microphone go", !page.tracks.at(-1).on && page.toasts().includes("The microphone cannot be used."), page.toasts());
});

// ── Where the LIVE is read from ─────────────────────────────────────────────
await part(async () => {
  const page = await start({ settings: { own_page: true, page_here: true } }), { $, said } = page, box = $("#settings-page"), says = (way) => { said.status = { state: way ? "connected" : "offline", error: "", username: "me", clients: {}, way }; page.news("tiktok_status"); return page.settle(); };
  const press = async (on) => { box.checked = on; box.dispatchEvent(new page.window.Event("change")); await page.settle(); };
  await page.tab("settings"); check("the switch for TikTok's own page stands as it was saved", box.checked && page.shows("settings-own-page") && !page.shows("settings-service"));
  check("while nobody is live nothing is said about the way", !page.shows("settings-way"));
  await says("page"); check("a LIVE says that it is read from the page", page.shows("settings-way") && $("#settings-way").textContent.includes("own page"), $("#settings-way").textContent);
  await says("service"); check("and that it is read through the service", $("#settings-way").textContent.includes("EulerStream"), $("#settings-way").textContent);
  await says(""); check("and nothing any more when it is over", !page.shows("settings-way"));
  await press(false); check("the switch is saved by itself", JSON.stringify(page.posts("/api/settings").map((call) => call.body)) === '[{"own_page":false}]', page.posts("/api/settings"));
  said.refuses = true; await press(true); check("one that was refused goes back", box.checked === false);
});
await part(async () => {
  const page = await start({ settings: { own_page: true, page_here: false } }); await page.tab("settings");
  check("where there is no such page the service is named, and no switch is shown", !page.shows("settings-own-page") && page.shows("settings-service"));
});

// ── The app is gone for a while ──────────────────────────────────────────────
await part(async () => {
  const page = await start({ goals: [{ id: 1, name: "First", goal_type: "custom", current_value: 0, target_value: 5, active: true }] }), { $, said } = page, goal = (id, name) => ({ id, name, goal_type: "custom", current_value: 0, target_value: 5, active: true });
  const away = async (ms) => { page.socket.connected = false; said.gone = true; page.news("disconnect"); await page.pass(ms); }, back = async () => { said.gone = false; page.socket.connected = true; page.news("connect"); await page.settle(); };
  check("a page that was just opened asks once", page.calls.filter((call) => call.url.startsWith("/api/chat")).length === 1);
  await away(1900); check("a short gap shows nothing", !page.shows("gone"));
  said.chat.push(message(1)); await back(); check("but what was missed is fetched", $("#live-chat").textContent.includes("line 1") && !page.shows("gone"), $("#live-chat").textContent);
  await page.tab("goals"); $("#goals-body input").focus(); await away(2100); check("after two seconds the page says that TikNova is gone", page.shows("gone"));
  said.goals.push(goal(2, "Second")); await back(); check("a switch that has the focus does not keep the tab old", $("#goals-body").textContent.includes("Second") && !page.shows("gone"));
  page.mouse($('#section-goals [data-action="goals.create"]')); await page.settle(); await away(3000); said.goals.push(goal(3, "Third")); await back();
  check("an open dialog is left alone", page.shows("goal-modal") && !$("#goals-body").textContent.includes("Third")); page.key("Escape"); await page.pass(1100);
  check("and the tab behind it catches up when it closes", $("#goals-body").textContent.includes("Third"));
  await page.tab("settings"); $("#settings-username").focus(); page.write("half_typed"); $("#settings-form button").focus(); await away(3000); await back();
  check("typed text that is not saved stays", $("#settings-username").value === "half_typed", $("#settings-username").value);
  said.version = "9.9"; await away(3000); await back(); check("a newer version waits for it as well", page.reloads === 0); await page.tab("goals"); check("and the page is loaded again with the next tab", page.reloads === 1, page.reloads);
});
await part(async () => {
  const page = await start({}, { store: { tiknova_welcome_seen: "1", tiknova_tab: "goals" } }), { $, said } = page;
  page.socket.connected = false; said.gone = true; page.news("disconnect"); await page.tab("live"); said.gone = false; said.chat.push(message(1)); page.socket.connected = true; page.news("connect"); await page.settle();
  check("the Live tab opened while the app was gone fills itself", $("#live-chat").textContent.includes("line 1")); page.news("chat_message", message(2)); await page.pass(200);
  check("and shows every message once", $("#live-chat").children.length === 2, $("#live-chat").children.length);
  page.window.TN.modal.open("goal-modal"); await page.settle(); page.news("language_changed", { language: "de" }); await page.settle(); check("another language waits for an open dialog", page.reloads === 0); page.key("Escape"); await page.pass(1100); check("and follows when it closes", page.reloads === 1);
});

/** The app is closed and comes back as another version: is the page loaded again? */
const newer = async (page, meanwhile) => {
  page.socket.connected = false; page.said.gone = true; page.news("disconnect"); await page.pass(100);
  if (meanwhile) { await meanwhile(); await page.settle(); }
  page.said.gone = false; page.said.version = "9.9"; page.socket.connected = true; page.news("connect"); await page.settle();
  return page.reloads;
};
await part(async () => {
  const page = await start(); page.mouse(page.$("#live-test")); await page.settle();
  const field = page.$('#live-test-panel input[type="text"], #live-test-panel input:not([type])'); field.focus(); page.type("luna");
  check("the made-up viewer of a test does not keep the page old", await newer(page) === 1, page.reloads);
});
await part(async () => {
  const page = await start({ goals: [{ id: 1, name: "First", goal_type: "custom", current_value: 0, target_value: 5, active: true }] }); await page.tab("goals");
  check("nor does a switch that was refused", await newer(page, async () => { const field = page.$("#goals-body input"), press = (name) => field.dispatchEvent(new page.window.Event(name)); field.checked = !field.checked; press("input"); press("change"); }) === 1, page.reloads);
});
await part(async () => {
  const page = await start(), text = page.$('#section-live [data-bar="text"]'); text.focus(); page.type("Thank you so");
  page.news("language_changed", { language: "de" }); await page.pass(4000); check("half an answer is not thrown away by another language", page.reloads === 0 && text.value === "Thank you so");
  page.write(""); await page.pass(4000); check("which comes when it is sent", page.reloads === 1, page.reloads);
});
await part(async () => {
  const page = await start(), box = page.$("#quiz-own"); await page.tab("arcade"); page.window.TN.typing(box, true); box.value = "My question";
  if (box.getClientRects().length) { page.news("language_changed", { language: "de" }); await page.settle(); check("what a tab says is not stored yet holds the page", page.reloads === 0, page.reloads); page.window.TN.typing(box, false); await page.settle(); }
  else page.news("language_changed", { language: "de" });
  await page.settle(); check("until it is stored", page.reloads === 1, page.reloads);
});
await part(async () => {
  const page = await start({ goals: [{ id: 1, name: "First", goal_type: "custom", current_value: 0, target_value: 5, active: true }] }), { said } = page; await page.tab("goals");
  page.mouse(page.$('#section-goals [data-action="goals.create"]')); await page.settle();
  page.socket.connected = false; said.gone = true; page.news("disconnect"); await page.pass(100); page.key("Escape"); await page.pass(1500);
  said.goals.push({ id: 2, name: "Second", goal_type: "custom", current_value: 0, target_value: 5, active: true }); said.gone = false; page.socket.connected = true; page.news("connect"); await page.settle();
  check("a dialog closed while the app is away does not use up the refresh", page.$("#goals-body").textContent.includes("Second"));
});
await part(async () => {
  const page = await start(), { said } = page, asked = () => page.calls.filter((call) => call.url.startsWith("/api/logs")).length; await page.tab("logs");
  for (let i = 0; i < 2; i++) { page.socket.connected = false; said.gone = true; page.news("disconnect"); await page.pass(100); said.gone = false; page.socket.connected = true; page.news("connect"); await page.settle(); }
  const before = asked(); await page.pass(8100); check("the log is asked for as often as before after two restarts", asked() - before === 2, asked() - before);
  await page.tab("live"); const left = asked(); await page.pass(8100); check("and not at all from another tab", asked() === left, asked() - left);
});
await part(async () => {
  const page = await start({ chat: [message(1, { message: "apple pie" })] }), { said } = page; await page.tab("chat"); const field = page.$("#chat-search"); field.focus();
  said.hold = "/api/chat?"; page.write("apple"); await page.pass(400); said.hold = null; said.chat = [message(2, { message: "cherry cake" })]; page.write("cherry"); await page.pass(400); await page.settle();
  said.release(); await page.settle(); const rows = page.$("#chat-list").textContent;
  check("a slow search does not write over the one after it", rows.includes("cherry cake") && !rows.includes("apple pie"), rows);
});

// ── An update restarts the app under an open page ─────────────────────────────
await part(async () => {
  const page = await start(), { $, said } = page, next = { available: true, current: VERSION, latest: "9.9", stage: "restarting", percent: 0, notes: "" };
  page.window.TN.modal.open("update-modal"); await page.settle(); page.news("update_status", next); await page.pass(2000); check("while the app is the old one the page stays", page.reloads === 0);
  said.started = 2; await page.pass(2000); check("the new one is loaded at once", page.reloads === 1 && !page.shows("update-modal"), page.reloads);
});
await part(async () => {
  const page = await start(), { said } = page;
  page.window.TN.modal.open("goal-modal"); await page.settle(); page.type("My goal"); page.news("update_status", { available: true, current: VERSION, latest: "9.9", stage: "restarting", percent: 0 }); said.started = 2; await page.pass(4000);
  check("but not while something is being typed", page.reloads === 0 && page.shows("goal-modal")); page.mouse(page.$("#goal-modal [data-close]")); await page.pass(1100); check("then when it is finished", page.reloads === 1, page.reloads);
});

// ── A tab is set up before it is shown ───────────────────────────────────────
await part(async () => {
  const page = await start(), done = []; let ready = null;
  page.window.TN.tab("charts", { init: () => { done.push("init"); return new Promise((go, no) => { ready = { go, no }; }); }, show: () => { done.push("show"); } });
  await page.tab("charts"); check("show waits for init", done.join() === "init"); ready.no(Object.assign(new Error("gone"), { handled: true })); await page.settle(); check("a set-up that failed shows nothing", done.join() === "init");
  await page.tab("live"); await page.tab("charts"); await page.tab("live"); await page.tab("charts"); ready.go(); await page.settle(); check("and is tried again the next time", done.join() === "init,init,show", done);
  await page.tab("live"); await page.tab("charts"); check("once it worked it is not repeated", done.join() === "init,init,show,show", done);
});

// ── Lists that grow by themselves ────────────────────────────────────────────
await part(async () => {
  const names = { "Gifts": "Geschenke" }, page = await start({}, { language: "de", words: names }), { $, said } = page, chat = $("#live-chat"), ids = (box) => box.children.map((row) => Number(row.dataset.key));
  for (let id = 1; id <= 5; id++) page.news("chat_message", message(id));
  check("rows are collected for a moment", chat.children.length === 0); await page.pass(150); check("and added together", ids(chat).join() === "1,2,3,4,5", ids(chat));
  page.news("chat_message", message(6)); page.news("chat_translated", { id: 6, translated: "Zeile 6", language: "en" }); check("a translation finds a message that still waits", chat.children.at(-1).textContent.includes("Zeile 6"));
  page.news("chat_message", message(6.5, { badges: [{ kind: "level", side: "left", text: "26", color: "#2A19EEBF" }, { kind: "rank", side: "right", place: 1 }] })); await page.pass(150);
  { const row = chat.children.at(-1), worn = row.querySelectorAll("[data-badge]").map((one) => one.getAttribute("data-badge")); check("the badges of TikTok stand around the name", worn.join() === "level,rank" && /26U6\.5No\. 1/.test(row.textContent), [worn, row.textContent]); row.remove(); }
  // the list is filled again while chat goes on
  said.chat = [1, 2, 3, 4, 5, 6, 7].map((id) => message(id)); said.hold = "/api/chat"; page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.settle();
  page.news("chat_message", message(7)); page.news("chat_message", message(8, { nickname: "Gifts", message: "Gifts" })); await page.pass(150); page.news("chat_message", message(9)); said.release(); said.hold = null; await page.pass(200);
  check("filled while chat goes on: no line twice, none missing", ids(chat).join() === "1,2,3,4,5,6,7,8,9", ids(chat));
  check("and what a viewer wrote is not translated", !chat.textContent.includes("Geschenke"), chat.children.at(-2).textContent);
  for (let id = 10; id < 200; id++) page.news("chat_message", message(id)); await page.pass(150); check("the Live page keeps the newest 80", chat.children.length === 80 && ids(chat).at(-1) === 199);
  // the Chat Log
  said.chat = Array.from({ length: 900 }, (_x, i) => message(i + 1)); await page.tab("chat"); const log = $("#chat-list"), older = async () => { page.mouse($('[data-action="chat.more"]')); await page.settle(); };
  let next = 900;
  for (let i = 0; i < 14; i++) { await older(); said.chat.push(message(++next)); page.news("chat_message", message(next)); await page.pass(150); }
  check("older messages can be read down to the first while chat goes on, each once", log.children.length === next && ids(log).every((id, i) => id === i + 1), [log.children.length, ids(log)[0]]); check("then there are no more to load", $("#chat-more-bar").classList.contains("hidden"));
  log.scrollTop = log.scrollHeight; page.news("chat_message", message(++next)); await page.pass(150); check("back at the newest one the list is short again, and the older ones can be loaded", log.children.length === 600 && !$("#chat-more-bar").classList.contains("hidden"), log.children.length);
});

// ── Names the streamer typed that are also words of the app ──────────────────
await part(async () => {
  const page = await start({ rules: [rule(1, "Gifts"), { ...rule(2, "Coins"), action_type: "group", action: { mode: "all", rule_ids: [1] } }], presets: ["Coins"] }, { language: "de", words: { Gifts: "Geschenke", Coins: "Münzen", Nothing: "Nichts", "spoken on stream": "gesprochen", "shown as a subtitle": "gezeigt" } }), { $ } = page;
  await page.tab("actions"); page.mouse($('#actions-body tr[data-id="2"] [data-action="actions.edit"]')); await page.settle();
  check("a rule keeps its name in the list of rules to run", $("#rule-group-list").textContent.includes("Gifts"), $("#rule-group-list").textContent); page.key("Escape"); await page.settle();
  await page.tab("giveaway"); const preset = $("#giveaway-presets option"); check("a preset called Coins stays Coins and can be chosen", preset.textContent === "Coins" && $("#giveaway-presets").value === "Coins", [preset.textContent, $("#giveaway-presets").value]);
  page.news("translation_config", { my_language: "en", my_language_name: "English", reply_speak: true, reply_show: true }); check("what happens to an answer is said in the language of the app", $('[data-bar="does"]').textContent === "gesprochen, gezeigt", $('[data-bar="does"]').textContent);
  check("and so does a rule in a select, while the app's own word is translated", $("#giveaway-rule").textContent === "NichtsGiftsCoins", $("#giveaway-rule").textContent);
});

// ── Lists that are painted again keep the keyboard ───────────────────────────
await part(async () => {
  const goals = [1, 2, 3].map((id) => ({ id, name: "Goal " + id, goal_type: "custom", current_value: 0, target_value: 5, active: true })), page = await start({ goals }), { $ } = page;
  await page.tab("goals"); $('#goals-body tr[data-id="2"] [data-mode="add"]').focus(); page.news("goals_updated", { goals: goals.map((goal) => ({ ...goal, current_value: 1 })) });
  const at = () => [page.focused().closest("[data-id]") && page.focused().closest("[data-id]").dataset.id, page.focused().dataset.mode || page.focused().dataset.action].join(" ");
  check("the same button has the focus", at() === "2 add", at()); $('#goals-body tr[data-id="2"] [data-action="goals.remove"]').focus(); page.news("goals_updated", { goals: [goals[0], goals[2]] }); check("or the one of the row that took its place", at() === "3 goals.remove", at());
});

// ── Songs that wait, and why ─────────────────────────────────────────────────
await part(async () => {
  const song = { id: 1, title: "Song", platform: "youtube", requester: "mia", is_playing: false }, page = await start({ queue: [song] }, { store: { tiknova_welcome_seen: "1", tiknova_tab: "songs" } }), { $, said } = page;
  check("the Songs tab says that no player is open", page.shows("songs-note") && $("#songs-note").textContent.includes("no player is open in OBS") && !$("#songs-now").textContent.includes("automatically"), [$("#songs-now").textContent, $("#songs-note").textContent]);
  page.news("music_player", { where: "obs" }); check("and stops when one is", !page.shows("songs-note"));
  said.queue = [{ ...song, platform: "spotify" }]; page.news("queue_update", { queue: said.queue, playback_state: "playing" }); check("a song for Spotify waits for Spotify", $("#songs-note").textContent.includes("Spotify app"), $("#songs-note").textContent);
});
// ── What comes next can be played and moved, in both lists ───────────────────
await part(async () => {
  const songs = ["a", "b", "c"].map((name, n) => ({ id: n + 1, title: "Song " + name, platform: "youtube", requester: "mia", video_id: name, is_playing: false })), spotify = { running: true, can: ["queue"], search: true, title: "Now", artist: "X", playing: true, position: 0, duration: 200 };
  const page = await start({ queue: songs, music: { where: "obs", left: 0, settings: { here: false }, spotify, position: {} } }), { $, said } = page, row = (n) => page.document.querySelectorAll("#music-list .mu-row")[n];
  const buttons = (n) => [...row(n).querySelectorAll("[data-do]")].map((button) => button.dataset.do + (button.getAttribute("aria-disabled") === "true" ? "-" : "")).join(" "), press = async (n, what) => { page.mouse(row(n).querySelector(`[data-do="${what}"]`)); await page.settle(); await page.pass(1100); };
  check("the first request has no way further up", buttons(0) === "first- play remove" && buttons(2) === "first play remove", [buttons(0), buttons(2)]);
  await press(0, "first"); check("and that button does nothing there", !page.posts("/api/action").length);
  await press(2, "first"); check("a request goes to the front", JSON.stringify(page.posts("/api/action").at(-1).body) === '{"action":"first","id":3}', page.posts("/api/action"));
  await press(1, "play"); check("or plays now", page.posts("/api/music/play_now").at(-1).body.value === 2);
  const focused = () => { const at = page.document.activeElement, home = at.closest("[data-id]"); return home && home.dataset.id + " " + (at.dataset.do || at.dataset.action); }, order = (...ids) => { said.queue = ids.map((id) => songs[id - 1]); page.news("queue_update", { queue: said.queue, playback_state: "playing" }); };
  row(1).querySelector('[data-do="first"]').focus(); order(3, 1, 2); order(1, 3, 2);
  check("the keyboard stays with the song when the list changes", focused() === "2 first", focused());
  page.mouse(row(2).querySelector('[data-do="first"]')); order(2, 1, 3); await page.pass(150); page.mouse(row(2).querySelector('[data-do="first"]')); await page.settle();
  check("a double-click moves one song", page.posts("/api/action").length === 2 && page.posts("/api/action").at(-1).body.id === 2, page.posts("/api/action")); order(1, 2, 3); await page.pass(1000);
  said.up = ["d", "e", "f"].map((name) => ({ video_id: "spotify:track:" + name, title: "List " + name, channel: "X", duration: 60, queued: name !== "f" }));
  page.mouse($('#music [data-source="spotify"]')); await page.settle();
  check("Spotify's own list has buttons as well", [0, 1, 2].map(buttons).join("|") === "queue- jump|queue- jump|queue- jump", [0, 1, 2].map(buttons));
  await press(2, "jump"); check("a song further down plays now", JSON.stringify(page.posts("/api/spotify/jump").at(-1).body) === '{"value":"spotify:track:f","place":2}', page.posts("/api/spotify/jump"));
  said.up = said.up.map((song) => ({ ...song, queued: false })); page.mouse($('#music [data-source="requests"]')); await page.settle(); page.mouse($('#music [data-source="spotify"]')); await page.settle();
  check("without a queue a song can be the next", [0, 1, 2].map(buttons).join("|") === "queue- jump|queue jump|queue jump" && row(1).querySelector("[data-do=queue]").title === "Play next", [0, 1, 2].map(buttons));
  said.up = [{ ...said.up[2], queued: true }, ...said.up]; await press(2, "queue");
  check("and the list shows it", page.posts("/api/spotify/queue").at(-1).body.value === "spotify:track:f" && row(0).textContent.includes("List f") && buttons(3) === "queue jump" && row(3).querySelector("[data-do=queue]").title === "Add to the queue", row(0).textContent);
  page.mouse($("#tab-songs")); await page.settle(); page.news("queue_update", { queue: songs, playback_state: "playing" });
  page.mouse($('#songs-queue tr[data-id="3"] [data-action="songs.first"]')); page.mouse($('#songs-queue tr[data-id="1"] [data-action="songs.play"]')); await page.pass(500); page.mouse($('#songs-queue tr[data-id="2"] [data-action="songs.play"]')); await page.settle();
  check("the Songs tab does the same, and the second click of a double-click nothing", page.posts("/api/action").length === 3 && page.posts("/api/music/play_now").length === 2);
});
// ── The docks in OBS ─────────────────────────────────────────────────────────
const dock = async (file, answer) => {
  const html = fs.readFileSync(file, "utf8"), code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
  const page = open(html, [path.join(ROOT, "static/js/overlay.js"), { code }], answer);
  page.socket.connected = true; page.news("connect"); await page.settle();
  page.press = async (label) => { page.mouse(page.document.querySelectorAll("button").find((button) => button.textContent === label)); await page.settle(); };
  page.posts = (url) => page.calls.filter((call) => call.url === url).length;
  page.trouble = () => page.$("#trouble").classList.contains("show") ? page.$("#trouble").textContent : "";
  return page;
};
await part(async () => {
  let running = null, says = {};
  const page = await dock(process.argv[3], async (url) => {
    if (says === "gone") throw new Error("gone");
    if (url === "/api/arcade") return { running };
    if (url === "/api/timer") return { timer: { running: false, remaining: 60, server_time: 0 } };
    if (url === "/api/actions") return { rules: [{ id: 4, name: "My rule" }] };
    return says;
  }), heads = () => page.document.querySelectorAll("section").filter((part) => part.style.display !== "none").map((part) => part.querySelector("h2").textContent);
  check("the streamer's own rules come right after the timer", heads()[1] === "Your rules" && !heads().some((head) => head.startsWith("Arcade")), heads());
  running = { key: "comet", name: "Comet Run" }; page.news("arcade_changed", {}); await page.settle();
  check("the game that runs brings its buttons", heads().includes("Arcade gameComet Run") && page.$("main").textContent.includes("Boost my comet"), heads());
  running = { key: "versus", name: "Chat versus you" }; page.news("arcade_changed", {}); await page.settle(); check("and the numbers say what they are", heads().includes("Arcade gameChat versus you: your column") && !page.$("main").textContent.includes("Boost my comet"), heads());
  running = null; page.news("arcade_changed", {}); await page.settle(); check("and takes them away", !heads().some((head) => head.startsWith("Arcade")), heads());
  says = { success: false, error: "Nobody has entered yet." }; await page.press("Draw winners"); check("a button that did nothing says why", page.trouble() === "Nobody has entered yet.", page.trouble());
  await page.pass(5000); check("for a few seconds", page.trouble() !== ""); await page.pass(1500); check("and not longer", page.trouble() === "");
  await page.press("Draw winners"); says = {}; await page.press("Open giveaway"); check("what works takes the notice away", page.trouble() === "", page.trouble());
  says = BROKEN; await page.press("−1 min"); check("a fault in the app is not called an app that is gone", page.trouble().startsWith("Something went wrong"), page.trouble());
  says = "gone"; await page.press("−1 min"); check("and an app that is gone is", page.trouble() === "TikNova is not answering.", page.trouble());
  const language = async (name, data) => { page.news(name, data); await page.settle(); };
  await language("language_changed", { language: "en" }); check("the language it has already changes nothing", page.reloads === 0);
  await language("language_changed", { language: "de" }); check("the dock follows the language", page.reloads === 1);
  says = {}; await language("connect"); check("an answer without a language changes nothing", page.reloads === 1);
  says = { language: "de" }; await language("connect"); check("also when it was chosen while the dock was away", page.reloads === 2, page.reloads);
  let plays = true; page.window.TN.busy = async () => plays;
  await language("language_changed", { language: "de" }); await page.pass(12000); check("a 3D game is not interrupted by it", page.reloads === 2);
  plays = false; await page.pass(5000); check("it follows when the round is over", page.reloads === 3, page.reloads);
  plays = true; await language("language_changed", { language: "de" }); await language("language_changed", { language: "en" }); plays = false; await page.pass(12000); check("and not at all if it was changed back meanwhile", page.reloads === 3, page.reloads);
  delete page.window.TN_I18N; await language("language_changed", { language: "de" }); check("a page without words of the app stays as it is", page.reloads === 3);
});
await part(async () => {
  let says = { success: false, error: "No translation service answered." };
  const page = await dock(process.argv[4], async (url) => url.startsWith("/api/chat") ? { messages: [message(2, { language: "es" }), message(1, { language: "es" })] } : says), field = page.$("#answer-text");
  const row = (index) => page.document.querySelectorAll(".row")[index];
  page.mouse(row(1)); page.document.getElementById("answer-text").focus(); page.type("Hi"); page.key("Enter"); page.key("Enter"); await page.settle();
  check("the chat dock sends an answer once, gives it back when it fails and says why", page.posts("/api/translate/reply") === 1 && field.value === "Hi" && page.trouble() === "No translation service answered.", [page.posts("/api/translate/reply"), field.value, page.trouble()]);
  page.key("Enter"); page.type("next"); await page.settle(); check("or names it when the next one is being typed", field.value === "next" && page.trouble().includes("Not said: Hi"), page.trouble());
  says = { reply: { language_name: "Spanish", corrected: "" } }; page.write("Hola"); page.key("Enter"); page.mouse(row(0)); await page.settle();
  check("an answer that is said does not write over the viewer picked since", page.$("#answer-to").textContent === "To U1" && page.trouble() === "", page.$("#answer-to").textContent);
});

await part(async () => {
  const page = await start(), link = () => page.$("#wheel-url").value, named = "http://tiknova.gamernova.net", pick = (studio) => page.mouse(page.$('#links-for button[data-studio="' + studio + '"]'));
  await page.tab("wheel"); check("the links are for OBS at first", link().endsWith("/overlay/wheel") && !link().startsWith(named), link());
  page.news("overlay_links", { studio: true }); check("a choice in another window changes the links that are shown", link().startsWith(named) && link().endsWith("/overlay/wheel"), link());
  page.news("overlay_links", { studio: false }); await page.tab("overlays"); await page.settle();
  check("no word about the address while the links are for OBS", !page.shows("links-ready") && !page.shows("links-missing"));
  page.said.hold = "/api/overlays/links"; pick(1); await page.settle(); check("the links follow at once, also when looking up the name takes long", link().startsWith(named) && !page.shows("links-ready"), link());
  const late = page.said.held.splice(0); page.said.hold = null; pick(0); await page.settle(); late.forEach((go) => go()); await page.settle();
  check("an answer that was overtaken by a click no longer counts", !link().startsWith(named) && !page.shows("links-ready"), link());
  pick(1); await page.settle(); check("LIVE Studio is told that the address is found", link().startsWith(named) && page.shows("links-ready") && !page.shows("links-missing"), link());
  const again = await start({ studio: true }); await again.tab("overlays"); await again.settle(); await again.tab("wheel"); check("the choice is there again after a start", again.$("#wheel-url").value.startsWith(named), again.$("#wheel-url").value);
});

// ── The 3D games: what runs, what comes next, and choosing a level ──
await part(async () => {
  const level = (id, more) => ({ id, state: "free", ready: true, waits: false, new: false, shots: 0, ...more });
  const worlds = {}, posts = [], fresh = (deck) => ({ enabled: true, open: false, begun: false, phase: "play", round: 1, seed: 1, deck, next: "", stay: "", after: "vote", total: 0, dirt: 0, elapsed: 0, record: 0, helpers: 0, meter: 0, ready: false, top: [], worst: [], vote: [], size: "medium", autopilot: false, hud: true, sound: { on: true, volume: 50, music: true, music_volume: 50 } });
  worlds.shine = { state: fresh("observatory"), config: { enabled: true, vote: true, deck: "tour" }, records: {} }; worlds.home = { state: fresh("living"), config: { enabled: true, vote: true, deck: "tour" }, records: { living: { medium: 200 } } };
  const shop = { levels: [level("living"), level("garden"), level("market", { state: "locked", new: true }), level("japan", { state: "yours" }), level("aquarium", { state: "locked", name: "The great aquarium", line: "Fish and corals", told: "A big tank.", picture: "/levels/home/aquarium/picture?1" })], credits: 0, redeemed: false, member: 0, ended: 0, offers: [{ id: "fifteen", levels: 15, price: "20 €", url: "https://ko-fi.com/s/fifteen" }, { id: "all", levels: 0, price: "25 €", url: "https://ko-fi.com/s/all", until: "2099-01-31", then: "39 €" }], price: "5 €", membership: "", standalone: "", media: "https://example.test/", busy: { level: "", done: 0, of: 0, error: "" }, late: false, own: false };
  let window = "app", remembered = [];
  const page = await start(), known = page.said.answer, box = () => page.$('[data-world="home"]');
  page.said.answer = async (url, body, method) => {
    if (method === "POST") posts.push([url, body]);
    if (url === "/api/home/levels") return structuredClone(shop);
    if (url === "/api/play") return { remembered };
    if (url === "/api/play/open") return { window: body.shape === "front" && window === "browser" ? "elsewhere" : window };
    const [, id, what] = url.match(/^\/api\/(home|shine)(?:\/(\w+))?$/) || []; if (!id) return known(url, body, method);
    const it = worlds[id];
    if (what === "play") Object.assign(it.state, { deck: body.deck, begun: false, elapsed: 0, seed: it.state.seed + 1 }); if (what === "then") { it.state.next = body.deck === "tour" ? "" : body.deck; if (body.deck === "tour") { it.state.after = "vote"; it.state.stay = ""; } }
    if (what === "config") { Object.assign(it.config, body); it.state.stay = it.config.deck !== "tour" ? it.config.deck : ""; it.state.after = it.state.stay ? "same" : it.config.vote ? "vote" : "tour"; }
    return structuredClone(it);
  };
  const eyes = []; page.window.IntersectionObserver = class { constructor(run, how) { Object.assign(this, { run, how, on: new Set() }); eyes.push(this); } observe(node) { this.on.add(node); } unobserve(node) { this.on.delete(node); } disconnect() { this.on.clear(); } see(node, near = true) { if (this.on.has(node)) this.run([{ target: node, isIntersecting: near }]); } };      // what comes near the view: only what a check shows it
  let cut = false; const loads = []; page.window.Image = class { set src(address) { loads.push(address); this[cut ? "onerror" : "onload"](); } };      // cut: there is no connection to the website
  const text = (what) => box().querySelector(what).textContent, tile = (id) => box().querySelector('[data-place="' + id + '"]'), marks = () => box().querySelectorAll(".tn-level").filter((one) => one.dataset.mark).map((one) => one.dataset.place + ":" + one.dataset.mark).join(" "), shows = (what) => !box().querySelector(what).closest(".hidden"), sent = (end) => posts.filter(([url]) => url.endsWith(end)).map(([, body]) => body);
  const hand = { config: { on: true, feel: "soft", triggers: true, flip: false }, state: { library: "SDL", refused: false }, pad: null, told: [], changed(run) { this.told.push(run); run(this); }, awake() {} }, tell = () => hand.told.forEach((run) => run(hand));
  page.window.PAD = { open: () => hand }; page.window.HOME = { FEEL: {}, feel: () => ({ stop() {} }) };
  await page.tab("worlds"); page.mouse(page.$('#worlds-picker [data-game="home"]')); await page.settle();
  const hints = () => page.document.querySelectorAll("[data-controller-words]").map((one) => one.textContent + (one.hasAttribute("data-notranslate") ? "!" : "")), feelable = "With a controller you feel every floor, best of all with a DualSense";
  check("the banner of both games says what a controller does", hints().join("|") === [feelable, feelable].join("|"), hints());
  hand.pad = { name: "DualSense", kind: "ps5", link: "wireless", battery: 80, shakes: true, heavy: true, via: "app" }; tell(); check("and which one is there, a name nobody translates", hints().join("|") === "DualSense · connected!|DualSense · connected!", hints());
  hand.config = { ...hand.config, on: false }; tell(); check("switched off, it says again what there would be", hints().join("|") === [feelable, feelable].join("|"), hints());
  const priced = () => page.$("#home-offers").querySelectorAll(".tn-stat").map((one) => one.textContent.replace(/\s+/g, " ").trim());
  check("what is sold stands there with its price, and a launch price says how long it is there and what comes after it", priced().length === 3 && priced()[0].startsWith("15 levels20 €") && !priced()[0].includes("Launch") && priced()[1].includes("still to come. Launch price until January 31, 2099, then 39 €."), priced());
  let brought = 0; page.$("#controller").scrollIntoView = () => { brought += 1; }; page.mouse(box().querySelector("[data-controller-hint]")); await page.settle(); check("a press on it goes to the card of the controller", brought === 1, brought);
  check("the level that stands ready is named and marked, and the tour comes next", text("[data-now-word]") === "Ready" && text("[data-now-name]") === "Living room" && marks() === "tour:next living:now" && text("[data-next-name]") === "The chat votes", [text("[data-now-word]"), text("[data-now-name]"), marks(), text("[data-next-name]")]);
  check("nothing asks to start over what nobody has begun", !shows("[data-now-again]") && text("[data-now-play]") === "Start playing");
  Object.assign(worlds.home.state, { begun: true, total: 1000, dirt: 910, elapsed: 21 }); page.news("home_updated", { event: "beat", state: structuredClone(worlds.home.state) });
  check("a round that was left says how far it is", text("[data-now-word]") === "Started" && text("[data-now-note]").startsWith("9% clean") && shows("[data-now-again]") && text("[data-now-play]") === "Play on", text("[data-now-note]"));

  page.mouse(tile("garden")); await page.settle();
  check("a click on a level opens its window and changes nothing yet", page.shows("level-modal") && page.$("#level-title").textContent === "Garden" && posts.filter(([url]) => /play|then|config/.test(url)).length === 0, posts);
  check("there it can be played now or next, and it says what that ends", page.$("#level-now").textContent === "Play here now" && page.$("#level-next").textContent === "Play it next" && page.$("#level-play-note").textContent.includes("Living room") && !page.shows("level-over") && !page.shows("level-buy"));
  page.mouse(page.$("#level-now").closest("button"), undefined, false, 2); await page.settle(); check("the second click of a double-click on a tile does not begin it", page.shows("level-modal") && !sent("/play").length);
  page.mouse(page.$("#level-next-button")); await page.settle();
  check("played next: set, marked, and the tour comes after that", !page.shows("level-modal") && sent("/then").at(-1).deck === "garden" && marks() === "tour:later living:now garden:next" && text("[data-next-name]") === "Garden" && shows("[data-next-clear]"), [marks(), text("[data-next-name]")]);
  page.mouse(tile("japan")); await page.settle(); page.mouse(page.$("#level-now").closest("button")); await page.settle();
  check("played now: this level begins, and its window opens", sent("/play").at(-1).deck === "japan" && sent("/play/open").at(-1).shape === "landscape" && marks() === "tour:later garden:next japan:now", [sent("/play"), marks()]);
  page.mouse(box().querySelector("[data-next-clear]")); await page.settle(); check("what was set can be taken back", sent("/then").at(-1).deck === "" && !shows("[data-next-clear]") && marks() === "tour:next japan:now", marks());

  page.mouse(box().querySelector('[data-after="same"]')); await page.settle();
  check("the same level again: the tour is off, and the switch of the vote rests", sent("/config").at(-1).deck === "japan" && marks() === "japan:now" && text("[data-next-name]") === "Japanese house" && box().querySelector("[name='vote']").disabled, marks());
  page.mouse(tile("tour")); await page.settle(); check("its tile switches the tour on again", sent("/then").at(-1).deck === "tour" && marks() === "tour:next japan:now" && !page.shows("level-modal"), marks());

  worlds.home.state.open = true; page.news("home_updated", { event: "open", state: structuredClone(worlds.home.state) }); check("while the window is open the button leads to it", text("[data-now-word]") === "Playing now" && text("[data-now-play]") === "To the game");
  page.mouse(box().querySelector('[data-action="worlds.play"]')); await page.settle(); check("and it only comes to the front, as big as it is", sent("/play/open").at(-1).shape === "front");
  window = "browser"; page.mouse(box().querySelector('[data-action="worlds.play"]')); await page.settle(); check("a game that runs in a browser or in OBS is not opened twice", page.toasts().includes("open already"), page.toasts());

  // the window as last time: once it has been closed, every way to play opens it where it was and as big as it was
  const pressed = () => box().querySelectorAll("[data-shape]").filter((one) => one.getAttribute("aria-pressed") === "true").map((one) => one.dataset.shape).join(), play = async () => { page.mouse(box().querySelector('[data-action="worlds.play"]')); await page.settle(); return sent("/play/open").at(-1).shape; };
  window = "app"; worlds.home.state.open = false; page.news("home_updated", { event: "open", state: structuredClone(worlds.home.state) });
  check("before the first time there is nothing to repeat: a wide window", !shows('[data-shape="last"]') && pressed() === "landscape" && await play() === "landscape", pressed());
  page.news("play_windows", { remembered: ["home"] }); check("a window that was closed is offered as last time, and that is the choice", shows('[data-shape="last"]') && pressed() === "last", pressed());
  check("Start playing opens it so, without another click", await play() === "last" && await play() === "last");
  page.mouse(tile("garden")); await page.settle(); page.mouse(page.$("#level-now").closest("button")); await page.settle(); check("and so does Play here now", sent("/play/open").at(-1).shape === "last" && sent("/play").at(-1).deck === "garden");
  page.mouse(box().querySelector('[data-shape="portrait"]')); check("another shape counts for one time", pressed() === "portrait" && await play() === "portrait" && pressed() === "last" && await play() === "last", pressed());

  const shown = () => box().querySelectorAll(".tn-level").filter((one) => !one.classList.contains("hidden")).map((one) => one.dataset.place), chip = (what) => page.mouse(box().querySelector('[data-filter="' + what + '"]'));
  check("a level newer than the app has a tile as well, and the count says what is open", tile("aquarium") && tile("aquarium").querySelector(".tn-level-name").textContent === "The great aquarium" && !tile("aquarium").dataset.mark, text("[data-levels-count]"));
  chip("new"); check("only the new ones", shown().join() === "market", shown()); chip("starless"); check("only those without a star that are mine", !shown().includes("living") && !shown().includes("market") && shown().includes("garden"), shown());
  chip("all"); const field = box().querySelector("[data-levels-search]"); field.focus(); page.write("aqua"); check("a word finds a level", shown().join() === "aquarium", shown()); page.write("zzz"); check("and says so when there is none", shown().length === 0 && shows("[data-levels-none]")); page.write(""); check("without a word all are there again, the tour first", shown()[0] === "tour" && shown().length > 40, shown().length);
  Object.assign(worlds.home.state, { begun: true, total: 1000, dirt: 400, elapsed: 50 }); page.news("home_updated", { event: "beat", state: structuredClone(worlds.home.state) }); const plays = sent("/play").length;
  page.mouse(tile("garden")); await page.settle(); page.mouse(page.$("#level-over")); await page.settle(); check("to start over is asked first, here as well", page.shows("confirm-modal") && sent("/play").length === plays);
  page.mouse(page.$("#confirm-ok")); await page.settle(); check("and then it does", sent("/play").length === plays + 1 && !page.shows("level-modal"), sent("/play").length);
  Object.assign(worlds.home.state, { phase: "won", open: true }); page.news("home_updated", { event: "won", state: structuredClone(worlds.home.state) }); const promise = text("[data-now-note]"); worlds.home.state.open = false; page.news("home_updated", { event: "open", state: structuredClone(worlds.home.state) });
  check("a window closed in the celebration: nothing begins in a moment", promise.includes("in a moment") && text("[data-now-note]") === "Everything is clean", [promise, text("[data-now-note]")]);
  Object.assign(worlds.home.state, { phase: "play", begun: false }); page.news("home_updated", { event: "round", state: structuredClone(worlds.home.state) });
  Object.assign(worlds.home.state, { stay: "japan", after: "same" }); page.news("home_updated", { event: "config", state: structuredClone(worlds.home.state) });
  check("nobody has begun: the place the streamer stays in is the one that opens", text("[data-now-name]") === "Japanese house" && marks() === "japan:now", [text("[data-now-name]"), marks()]);
  Object.assign(worlds.home.state, { stay: "", after: "vote" }); page.news("home_updated", { event: "config", state: structuredClone(worlds.home.state) });
  page.mouse(tile("market")); await page.settle(); check("a level that is locked can only be bought", page.shows("level-buy") && !page.shows("level-play") && !page.shows("level-load"));
  shop.levels[2].state = "yours"; shop.levels[2].ready = false; page.news("home_levels_updated", structuredClone(shop)); check("bought while its window is open: it says that it has to be downloaded", !page.shows("level-buy") && page.shows("level-load"));
  page.mouse(page.document.querySelector('[data-action="levels.load"]')); await page.settle(); check("and that this one is wanted first", sent("/refresh").at(-1).level === "market", sent("/refresh"));
  shop.busy.error = "A level did not arrive whole. Try again."; page.news("home_levels_updated", structuredClone(shop)); check("a download that failed says why, in the same window", page.$("#level-load").textContent.includes("did not arrive whole")); shop.busy.error = "";
  shop.levels[2].ready = true; page.news("home_levels_updated", structuredClone(shop)); check("and once it is here, it can be played", page.shows("level-play") && !page.shows("level-load"));

  page.mouse(page.document.querySelector('[data-close="level-modal"]')); await page.settle();
  Object.assign(worlds.home.state, { deck: "aquarium", begun: true, open: false, next: "", after: "vote" }); page.news("home_updated", { event: "round", state: structuredClone(worlds.home.state) });
  check("a round in a level that is closed by now is not offered: another one opens", text("[data-now-word]") === "Ready" && text("[data-now-name]") === "A random level" && text("[data-now-play]") === "Start playing" && !shows("[data-now-again]") && marks() === "tour:next", [text("[data-now-word]"), text("[data-now-name]"), marks()]);
  check("and there is none to stay in", box().querySelector('[data-after="same"]').disabled);
  Object.assign(worlds.home.state, { deck: "japan", begun: false, next: "market" }); page.news("home_updated", { event: "config", state: structuredClone(worlds.home.state) }); const set = marks(); worlds.home.state.next = ""; worlds.home.state.deck = "living"; shop.levels[2].state = shop.levels[3].state = "locked"; page.news("home_levels_updated", structuredClone(shop)); await page.settle();
  check("levels that are closed while the tab is open: what was set for later is asked again", set === "tour:later japan:now market:next" && marks() === "tour:next living:now", [set, marks()]);
  page.mouse(page.$('#worlds-picker [data-game="shine"]')); await page.settle();
  const deck = page.$('[data-world="shine"] [data-place="zen"]'); page.mouse(deck); await page.settle();
  check("Station Shine is chosen the same way", page.shows("level-modal") && page.$("#level-title").textContent === "Zen garden" && page.shows("level-play") && !page.shows("level-buy") && !page.shows("level-take"));
  page.mouse(page.$("#level-now").closest("button")); await page.settle(); check("and begins there", posts.some(([url, body]) => url === "/api/shine/play" && body.deck === "zen"));

  // a thousand levels: the dashboard asks for the picture of a tile only when that comes near the view, and has it where it is large all the same
  const site = (n) => "https://example.test/levels/made" + n + ".webp", gallery = page.$("#home-gallery"), stands = (id) => gallery.children.find((one) => one.dataset.place === id), made = (n) => stands("made" + n), worn = (node) => (node.style.backgroundImage || "").slice(5, -2), wears = () => gallery.children.filter((one) => /^(made|bare|late)/.test(one.dataset.place) && worn(one.querySelector(".tn-level-picture"))).map((one) => one.dataset.place + " " + worn(one.querySelector(".tn-level-picture"))).join(), news = () => page.news("home_levels_updated", structuredClone(shop)), errors = page.errors.length;
  for (let n = 1; n <= 1000; n++) shop.levels.push(level("made" + n, { state: n > 700 ? "yours" : "locked", name: "Made up " + n, picture: site(n), ...(n === 7 ? {} : { line: "A line about number " + n, told: "What lies there, number " + n }) }));
  shop.levels.push(level("bare", { state: "locked" })); page.mouse(page.$('#worlds-picker [data-game="home"]')); await page.settle(); const [eye] = eyes;
  check("a thousand levels: each has its tile, and none of them its picture yet", gallery.children.length > 1040 && made(500).querySelector(".tn-level-name").textContent === "Made up 500" && made(500).textContent.includes("Locked") && wears() === "", wears().slice(0, 300));
  check("one looks after them all, on the page that scrolls", eyes.length === 1 && eye.on.has(made(1)) && eye.on.has(made(1000)) && eye.how.root.id === "main-content" && /^[1-9]/.test(eye.how.rootMargin), [eyes.length, eye.on.size]);
  eye.see(made(500), false); check("a tile that is still far away gets none", wears() === ""); eye.see(made(500)); check("the one that comes near the view gets its own, and no other one", wears() === "made500 " + site(500) && !eye.on.has(made(500)), wears());
  Object.assign(worlds.home.state, { deck: "made800", next: "made801", after: "vote", stay: "" }); page.news("home_updated", { event: "round", state: structuredClone(worlds.home.state) });
  check("what runs now and what comes next have theirs, though nobody has seen their tiles", worn(box().querySelector("[data-now-picture]")) === site(800) && worn(box().querySelector("[data-next-picture]")) === site(801) && text("[data-now-name]") === "Made up 800" && wears() === "made500 " + site(500), [worn(box().querySelector("[data-now-picture]")), wears()]);
  page.mouse(made(600)); await page.settle(); check("and so has the window of a level", page.shows("level-modal") && worn(page.$("#level-stage")) === site(600) && page.$("#level-told").textContent === "What lies there, number 600" && wears() === "made500 " + site(500), worn(page.$("#level-stage"))); page.mouse(page.document.querySelector('[data-close="level-modal"]')); await page.settle();
  page.mouse(made(7)); await page.settle(); check("a level nothing is told about yet has a tile and a window as well", page.shows("level-modal") && page.$("#level-title").textContent === "Made up 7" && [".tn-level-text", ".tn-level-told"].every((what) => made(7).querySelector(what).textContent === "") && page.$("#level-line").textContent === "" && page.$("#level-told").textContent === "", made(7).textContent); page.mouse(page.document.querySelector('[data-close="level-modal"]')); await page.settle();
  page.mouse(made(40)); await page.settle(); const words = () => ["#level-title", "#level-line", "#level-told"].map((one) => page.$(one).textContent).join("|"), kept = page.$("#level-title").firstChild; news(); await page.settle();
  check("news of the levels leave the window of a level as it is", words() === "Made up 40|A line about number 40|What lies there, number 40" && page.$("#level-title").firstChild === kept, words());
  Object.assign(shop.levels.find((one) => one.id === "made40"), { name: "Forty", line: "The line came late", told: "And so did the rest", picture: site(41) }); news(); await page.settle();
  check("what a level is called comes a moment after it: the window that is open says it as well", words() === "Forty|The line came late|And so did the rest" && worn(page.$("#level-stage")) === site(41), words()); page.mouse(page.document.querySelector('[data-close="level-modal"]')); await page.settle();
  cut = true; eye.see(made(60)); const asked = loads.length; check("a picture that does not come leaves its tile without one", loads.at(-1) === site(60) && worn(made(60).querySelector(".tn-level-picture")) === "" && !eye.on.has(made(60)));
  cut = false; news(); await page.settle(); check("at the next news it waits for the view again", eye.on.has(made(60)) && loads.length === asked, loads.length - asked); eye.see(made(60)); check("and has it now", worn(made(60).querySelector(".tn-level-picture")) === site(60)); news(); await page.settle(); check("once", loads.length === asked + 1 && !eye.on.has(made(60)), loads.length - asked);
  check("one that is not even named has the tile of its id", stands("bare") && stands("bare").querySelector(".tn-level-name").textContent === "bare" && stands("bare").querySelector(".tn-level-text").textContent === "");
  const before = made(3).querySelector(".tn-level-name").firstChild, arrived = shop.levels.filter((one) => ["made500", "made501"].includes(one.id)); arrived.forEach((one) => Object.assign(one, { state: "yours", picture: "/levels/home/" + one.id + "/picture" })); shop.levels.find((one) => one.id === "made7").line = "Now there is one"; news(); await page.settle();
  check("a level has arrived: the tile that was seen has the picture that lies here now, the other one waits as before", wears() === "made60 " + site(60) + ",made500 /levels/home/made500/picture", wears()); eye.see(made(501)); check("and gets the new one", wears().endsWith("made501 /levels/home/made501/picture"), wears());
  check("a line that comes later is there, and what is the same is not written again", made(7).querySelector(".tn-level-text").textContent === "Now there is one" && made(3).querySelector(".tn-level-name").firstChild === before);
  page.window.IntersectionObserver = undefined; shop.levels.push(level("late", { state: "locked", name: "A late one", picture: site(0) })); news(); await page.settle(); check("a window that cannot tell what is near the view has the picture at once", wears().endsWith("late " + site(0)), wears()); check("and nothing went wrong", page.errors.length === errors, page.errors.slice(errors));
});

// ── One game, two streams: the other pictures of a 3D game, and where the webcam goes in them ──
await part(async () => {
  const page = await start(), told = () => page.calls.filter((call) => call.url === "/api/play/pictures" && call.method === "POST").map((call) => call.body), box = (kind) => page.$('[data-picture="' + kind + '"]'), at = (node) => ["left", "top", "width", "height"].map((side) => parseFloat(node.style[side]));
  await page.tab("worlds"); const tall = box("tall"), cam = tall.querySelector("[data-cam]"), field = (kind, name) => box(kind).querySelector('[name="' + name + '"]'), change = async (kind, name, value) => { const input = field(kind, name); if (typeof value === "boolean") input.checked = value; else input.value = value; input.dispatchEvent(new page.window.Event("change")); await page.settle(); };
  check("the card shows what is set: nothing is on, and the wide picture leaves out what comes from TikTok", !field("tall", "on").checked && field("wide", "shows").value === "plain" && cam.classList.contains("hidden") && !told().length, field("wide", "shows").value);
  await change("tall", "on", true); check("one switch, and the picture is on", told().at(-1).kind === "tall" && told().at(-1).on === true && !page.$("#pictures [data-sheet]").classList.contains("opacity-50"), told());
  await change("tall", "cam", "top"); check("a webcam at the top: the drawing shows it there, and the game under it", !cam.classList.contains("hidden") && at(cam)[1] === 0 && at(cam)[2] === 100 && Math.abs(at(tall.querySelector("[data-scene]"))[1] - at(cam)[3]) < 0.02, [at(cam), at(tall.querySelector("[data-scene]"))]);
  tall.querySelector("[data-sheet]").getBoundingClientRect = () => ({ x: 0, y: 0, width: 100, height: 200 }); cam.setPointerCapture = () => {}; const E = page.window.Event, mouse = (type, x, y, target = cam) => { const event = new E(type, { clientX: x, clientY: y, pointerId: 1 }); target.dispatchEvent(event); }, before = told().length;
  mouse("pointerdown", 50, 20); mouse("pointerup", 50, 20); await page.settle(); check("only touched, it stays at the top", told().length === before && field("tall", "cam").value === "top");
  mouse("pointerdown", 99, 60, cam.querySelector("[data-corner]")); for (let n = 1; n <= 40; n++) { mouse("pointermove", 99 - n, 60); await page.pass(10); } mouse("pointerup", 59, 60); await page.settle();
  check("pulled at its corner it gets smaller, and stands where the streamer puts it", field("tall", "cam").value === "free" && Math.abs(at(cam)[2] - 60) < 0.1 && told().at(-1).cam === "free" && Math.abs(told().at(-1).at[2] - 0.6) < 0.001, [at(cam), told().at(-1)]);
  check("an open game follows while it is dragged, but not with every dot", told().length - before >= 2 && told().length - before <= 6, told().length - before);
  mouse("pointerdown", 10, 10); mouse("pointermove", 500, 900); mouse("pointerup", 500, 900); await page.settle(); check("it cannot be dragged out of the picture", at(cam)[0] === 40 && Math.abs(at(cam)[1] + at(cam)[3] - 100) < 0.02, at(cam));
  cam.dispatchEvent(new E("keydown", { key: "ArrowUp" })); cam.dispatchEvent(new E("keydown", { key: "ArrowUp" })); cam.dispatchEvent(new E("keydown", { key: "ArrowLeft", shiftKey: true })); await page.pass(300); check("the arrow keys move it, too, and with Shift they change its size", Math.abs(told().at(-1).at[2] - 0.59) < 0.001 && Math.abs(told().at(-1).at[1] + told().at(-1).at[3] - 0.98) < 0.001, told().at(-1).at);
  const key = (name, node = cam) => node.dispatchEvent(new E("keydown", { key: name })), top = () => at(cam)[1], stood = top(); page.said.hold = "/api/play/pictures"; key("ArrowUp"); await page.pass(210); const older = structuredClone(page.said.pictures); key("ArrowUp"); key("ArrowUp"); page.said.release(); await page.settle(); page.news("play_pictures", { pictures: older }); await page.settle();
  check("an answer that is older than the last key does not put the webcam back", Math.abs(stood - top() - 3) < 0.02, [stood, top()]); await page.pass(210); page.news("play_pictures", { pictures: older }); await page.settle(); check("nor what the server says while the last change is on its way", Math.abs(stood - top() - 3) < 0.02, [stood, top()]);
  page.said.hold = null; page.said.release(); await page.settle(); check("and in the end it stands where the keys put it, here and there", Math.abs(stood - top() - 3) < 0.02 && Math.abs(told().at(-1).at[1] * 100 - top()) < 0.02, [stood, top(), told().at(-1).at]);
  const now = structuredClone(page.said.pictures); now.tall.on = false; page.news("play_pictures", { pictures: now }); await page.settle(); check("a window that was closed by hand is switched off here as well", !field("tall", "on").checked);
  const wide = box("wide"), sheet = wide.querySelector("[data-sheet]"); await change("wide", "shape", "21:9"); check("the drawing takes the shape that was chosen", told().at(-1).shape === "21:9" && sheet.style.aspectRatio === "1920 / 810" && at(wide.querySelector("[data-scene]"))[3] === 100, sheet.style.aspectRatio);
  await change("wide", "shape", "bars"); check("with black bars the game lies between them", sheet.style.aspectRatio === "1920 / 1080" && at(wide.querySelector("[data-scene]"))[1] === 12.5 && at(wide.querySelector("[data-scene]"))[3] === 75, at(wide.querySelector("[data-scene]")));
  await change("wide", "shape", "16:9"); await change("wide", "cam", "right"); await change("wide", "cam", "free"); check("where I put it: it begins where it stood", Math.abs(told().at(-1).at[0] - 0.7) < 0.001 && Math.abs(told().at(-1).at[3] - 0.3) < 0.001, told().at(-1)); check("nothing broke", page.errors.every((error) => error.includes("PAD is not defined")), page.errors);      // the controller card next to it is not part of this check
});

// ── Song requests: what the viewers see of them ──────────────────────────────
await part(async () => {
  const overlay = (id, name, height, chosen) => ({ id, name, group: "Essentials", description: "About " + name, path: "/overlay/" + id, width: 500, height, options: [{ key: "rows", label: "Rows", type: "number", default: 5, min: 1, max: 10 }], tests: [], chosen });
  const page = await start({ overlays: [overlay("chat", "Chat", 700, {}), overlay("nextsongs", "Next Songs", 560, { rows: 3 }), overlay("songreply", "Song Request Answers", 220, {})] }), told = () => page.posts("/api/songs/config").map((call) => call.body), box = (id) => page.$('[data-songs-overlay="' + id + '"]');
  await page.tab("songs");
  const list = box("nextsongs"), link = list.querySelector(".tn-url input"), frame = list.querySelector("iframe");
  check("the card names the overlay, its size and its link with the options that were chosen", list.querySelector("[data-name]").textContent === "Next Songs" && list.querySelector("[data-size]").textContent === "500 × 560" && link.value.endsWith("/overlay/nextsongs?rows=3"), link.value);
  check("and shows it as it will look", frame.src.includes("/overlay/nextsongs?") && frame.src.includes("preview=1") && frame.src.includes("rows=3") && box("songreply").querySelector("iframe").src.includes("/overlay/songreply?preview=1"), frame.src);
  const added = page.$('#songs-answers [name="answer_added"]'), refused = page.$('#songs-answers [name="answer"]');
  check("the chatbot explains a refusal, and confirms nothing unless it is told to", refused.checked && !added.checked);
  const shown = (id) => box(id).querySelector('input[type="checkbox"]');
  check("each overlay has a switch, and shows how it stands", shown("nextsongs").checked && !shown("songreply").checked);
  shown("nextsongs").checked = false; shown("nextsongs").dispatchEvent(new page.window.Event("change")); await page.settle();
  check("it is saved by itself", JSON.stringify(told()) === '[{"show_next":false}]', told());
  page.calls.length = 0;
  added.checked = true; added.dispatchEvent(new page.window.Event("change")); await page.settle();
  check("the switch is saved, and nothing else with it", told().length === 1 && JSON.stringify(told()[0]) === JSON.stringify({ answer_added: true, answer: true }), told());
  page.news("music_settings", { enabled: true, here: false, command: "!sr", blocked_words: [], blocked_viewers: [], blocked_songs: [], answer: false, answer_added: true, show_next: false, show_answers: true, look: "comic", look_next: "led", look_answers: "" }); await page.settle();
  check("a change in another window or on the phone is seen here", !refused.checked && added.checked && !shown("nextsongs").checked && shown("songreply").checked && page.$("#songs-look_next").value === "led" && page.$("#songs-look_answers").value === ""
    && page.$('#songs-looks [data-look="comic"]').getAttribute("aria-pressed") === "true");
  const songs_ = (look) => page.news("music_settings", { enabled: true, here: false, command: "!sr", blocked_words: [], blocked_viewers: [], blocked_songs: [], look, look_next: "", look_answers: "" }), player = page.$("#songs-preview"), loads = [];
  { let src = player.src; Object.defineProperty(player, "src", { get: () => src, set: (next) => { src = next; loads.push(next); } }); }
  for (let n = 0; n < 50; n++) { songs_(n % 2 ? "vinyl" : "led"); await page.pass(20); }
  await page.pass(500); check("of many changes from elsewhere the player is loaded with the last one only", loads.length === 1 && loads[0].includes("theme=vinyl"), loads);
  let ended = 0; frame.removeAttribute = () => { ended++; }; await page.tab("live"); check("the preview ends with the tab", ended === 1);
  loads.length = 0; songs_("gold"); await page.pass(500); check("and none is loaded behind another tab", loads.length === 0, loads);
  await page.tab("overlays"); page.$("#overlays-search").value = "something else"; await page.tab("songs");
  let seen = null; const card = () => page.$('#overlay-gallery [data-overlay="songreply"]'); card().scrollIntoView = () => { seen = card().dataset.overlay; };
  page.mouse(box("songreply").querySelector('[data-action="overlays.open"]')); await page.settle();
  check("the button leads to the options of this overlay, whatever was searched for before", page.shows("section-overlays") && seen === "songreply" && page.$("#overlays-search").value === "" && !card().classList.contains("hidden"), seen);
});

// ── Song requests: the choice of designs ─────────────────────────────────────
await part(async () => {
  const overlays = ["nextsongs", "songreply"].map((id) => ({ id, name: id, group: "Essentials", description: "", path: "/overlay/" + id, width: 500, height: 260, options: [], tests: [], chosen: {} }));
  const page = await start({ overlays }), { $ } = page, tiles = () => page.document.querySelectorAll("#songs-looks [data-look]"), tile = (look) => $('#songs-looks [data-look="' + look + '"]'), root = (look) => tile(look).querySelector("[data-stage]").shadowRoot;
  const loaded = () => tiles().forEach((one) => root(one.dataset.look).firstElementChild.dispatchEvent(new page.window.Event("load"))), said = (look) => root(look).querySelector(".words").textContent, names = page.window.SONGLOOK.names;
  await page.tab("songs"); loaded();
  check("every design can be chosen, in the order of the script, and the simple cards after them", names.length >= 15 && tiles().slice(0, names.length).every((one, at) => one.dataset.look === names[at]) && tiles().length >= names.length + 15, tiles().map((one) => one.dataset.look));
  check("each is drawn as the card it is on the stream", names.every((look) => root(look).querySelector(".songcard.now .title") && root(look).lastElementChild.classList.contains("theme-" + look)) && root("gold").querySelector(".songbox .title").textContent === "Midnight Drive" && said("vinyl") === "Now playingMidnight DriveRequested by @luna", said("vinyl"));
  check("the simple cards lie open while one of them is worn", tile("modern").getAttribute("aria-pressed") === "true" && tile("modern").classList.contains("active") && $("#songs-simple").open === true);
  const press = async (kind) => { page.mouse($('[data-action="songs.state"][data-kind="' + kind + '"]')); await page.settle(); };
  await press("yes"); check("an accepted request can be looked at in every design", tiles().every((one) => said(one.dataset.look).startsWith("Place 3 in the queue")) && names.every((look) => root(look).querySelector(".songcard.yes")), said("comic"));
  await press("no"); check("and a refused one", tiles().every((one) => said(one.dataset.look).includes("@luna: That song is already in the queue.")) && root("led").querySelector(".songcard.no"), said("led"));
  page.mouse(tile("jukebox")); await page.settle();
  check("a click takes the design, for the player and the previews at once", page.posts("/api/songs/config").map((call) => JSON.stringify(call.body)).join() === '{"look":"jukebox"}' && tile("jukebox").getAttribute("aria-pressed") === "true" && tile("modern").getAttribute("aria-pressed") === "false" && $("#songs-preview").src.includes("theme=jukebox"), page.posts("/api/songs/config"));
  const next = $("#songs-look_next"), answers = $("#songs-look_answers");
  check("each of the two overlays may look different", next.value === "" && answers.value === "gold", [next.value, answers.value]);
  next.value = "planet"; next.dispatchEvent(new page.window.Event("change")); await page.settle();
  check("and only that is saved", JSON.stringify(page.posts("/api/songs/config").map((call) => call.body)) === '[{"look":"jukebox"},{"look_next":"planet"}]', page.posts("/api/songs/config"));
  page.mouse($('[data-action="songs.looks"]')); check("the player's card leads there", page.shown.at(-1) === $("#songs-looks"));
  check("nothing broke", !page.errors.length, page.errors);
});

// ── The menu: a slim bar in a narrow window, a sidebar that folds in a wide one ──
await part(async () => {
  const page = await start({}, { broad: false }), { $ } = page, menu = $("#menu"), button = $("#menu-button"), open = () => menu.classList.contains("open"), said = () => button.getAttribute("aria-expanded");
  check("a narrow window begins with the menu closed, and the bar names the section", !open() && said() === "false" && $("#topbar-name").textContent === "Live" && $("#topbar-icon").classList.contains("fa-tower-broadcast"), $("#topbar-name").textContent);
  page.mouse(button); await page.settle();
  check("its button opens it, with the focus on the section that is open", open() && said() === "true" && page.focused().id === "tab-live" && $("#menu-shade").classList.contains("open"), page.focused().id);
  check("the page behind it is out of reach", $("#main-content").inert === true && $("#topbar").inert === true && menu.getAttribute("role") === "dialog" && menu.getAttribute("aria-modal") === "true");
  let inside = true; for (let i = 0; i < 70; i++) { page.key("Tab", { shiftKey: i > 40 }); inside = inside && menu.contains(page.focused()); }
  check("Tab goes round in the menu, both ways", inside, page.focused().id);
  $("#main-content").focus(); check("the focus is led back when something takes it away", page.focused().id === "tab-live", page.focused().id);
  page.key("Escape"); await page.settle();
  check("Escape closes it, and the focus is back on its button", !open() && said() === "false" && page.focused() === button && $("#main-content").inert === false && !menu.hasAttribute("role"), page.focused().id);
  page.key("Enter"); await page.settle(); page.mouse($("#menu-shade")); await page.settle(); check("so does a press beside it", !open() && page.focused() === button, page.focused().id);
  page.mouse(button); await page.settle(); page.mouse($("#menu-close")); await page.settle(); check("and the x, which lies where the button was", !open() && page.focused() === button);
  page.mouse(button); await page.settle(); await page.tab("goals");
  check("a section that is chosen closes it, and the bar names the new one", !open() && page.shows("section-goals") && $("#topbar-name").textContent === "Goals" && $("#topbar-icon").classList.contains("fa-trophy") && page.focused() === button, $("#topbar-name").textContent);
  page.window.TN.show("sounds"); await page.settle(); check("also one that is opened by another button", $("#topbar-name").textContent === "Sounds" && !open());
  // an update and its dialog, which lies above the menu
  check("no mark without an update", !page.shows("menu-mark"));
  page.news("update_status", { available: true, current: VERSION, latest: "9.9", stage: "", percent: 0 }); await page.settle(); check("an update that waits marks the button", page.shows("menu-mark") && page.shows("update-pill"));
  page.mouse(button); await page.settle(); page.mouse($("#update-pill")); await page.settle(); check("its dialog opens above the menu and has the focus", page.shows("update-modal") && open() && $("#update-modal").contains(page.focused()), page.focused().id);
  page.key("Tab"); check("and keeps it", $("#update-modal").contains(page.focused()), page.focused().id);
  page.key("Escape"); await page.settle(); check("Escape closes only the dialog", !page.shows("update-modal") && open() && page.focused().id === "update-pill", page.focused().id);
  page.key("Escape"); await page.settle(); check("and then the menu", !open() && page.focused() === button);
  // another width
  page.mouse(button); await page.settle(); page.resize(true); check("a wide window has its sidebar and nothing over the page", !open() && $("#main-content").inert === false && !$("#menu-shade").classList.contains("open") && !menu.hasAttribute("aria-modal"));
  page.resize(false); await page.settle(); check("narrow again, the menu does not open by itself, nor does it slide", !open() && !menu.classList.contains("slides") && said() === "false");
  // the state of TikTok
  const status = page.window.TN.status, tell = async (state, error, username) => { Object.assign(page.said, { status: { state, error, username, clients: {} } }); page.news("tiktok_status"); await page.settle(); };
  await tell("connected", "", "nova"); check("the bar shows how TikTok is connected", status.state === "connected" && $("#topbar-text").textContent === "Live: @nova" && $("#topbar-status").title === "Live: @nova" && $("#topbar-dot").classList.contains("bg-emerald-500"), $("#topbar-status").title);
  await tell("error", "The user was not found.", "nova"); check("and what is wrong when the mouse is over it", $("#topbar-text").textContent === "Connection problem" && $("#topbar-status").title === "Connection problem\nThe user was not found." && $("#topbar-dot").classList.contains("bg-red-500"), $("#topbar-status").title);
  check("nothing broke", page.errors.length === 0, page.errors);
});
await part(async () => {
  const page = await start(), { $ } = page, root = page.document.documentElement, rail = () => root.classList.contains("tn-rail"), fold = $("#menu-fold");
  check("a wide window begins with the whole sidebar", !rail() && fold.getAttribute("aria-expanded") === "true" && fold.title === "Collapse the menu" && !$("#tab-tts").title);
  $("#menu-button").click(); check("the menu never lies over a wide page", !$("#menu").classList.contains("open"));
  page.mouse(fold); check("folded, the icons say their names", rail() && $("#tab-tts").title === "Text-to-Speech" && $("#menu a[data-own-title]").title === "Buy me a coffee" && fold.getAttribute("aria-expanded") === "false" && fold.title === "Expand the menu" && fold.getAttribute("aria-label") === fold.title, $("#tab-tts").title);
  page.news("update_status", { available: true, current: VERSION, latest: "9.9", stage: "", percent: 0 }); await page.settle(); check("the update, too", $("#update-pill").title === "Version 9.9 is available", $("#update-pill").title);
  await page.tab("tts"); check("a section is chosen as ever", page.shows("section-tts") && rail());
  const next = await start({}, { store: Object.fromEntries(page.store) }); check("it is remembered", next.document.documentElement.classList.contains("tn-rail") && next.$("#tab-tts").title === "Text-to-Speech");
  next.mouse(next.$("#menu-fold")); check("and unfolded again", !next.document.documentElement.classList.contains("tn-rail") && !next.$("#tab-tts").title && next.store.get("tiknova_menu") === "full");
  // Another language: the words come from the page, which arrives translated. They are not translated a second time.
  const abroad = await start({}, { language: "de", words: { "Live": "Sounds", "Sounds": "Falsch", "Collapse the menu": "Menü einklappen", "Expand the menu": "Menü ausklappen", "No TikTok user set": "Kein Name", "Not connected": "Nicht verbunden", "Connection problem": "Verbindungsproblem" }, broad: false }), tab = abroad.$("#tab-live .tn-nav-word");
  tab.nodes[0].nodeValue = "Sounds"; abroad.window.TN.show("live"); abroad.mouse(abroad.$("#menu-fold")); await abroad.settle();
  check("a name that means something else in English stays as it is", abroad.$("#topbar-name").textContent === "Sounds" && abroad.$("#tab-live").title === "Sounds", [abroad.$("#topbar-name").textContent, abroad.$("#tab-live").title]);
  check("the bar speaks the language, too", abroad.$("#topbar-text").textContent === "Nicht verbunden" && abroad.$("#topbar-status").title === "Nicht verbunden" && abroad.$("#menu-fold").title === "Menü ausklappen", [abroad.$("#topbar-text").textContent, abroad.$("#topbar-status").title]);
});

// ── The Live page: what happens, counted and filtered ────────────────────────
const NOON = 1798000000, event = (type, name, at, more) => ({ type, username: name.toLowerCase(), nickname: name, avatar_url: "", at: NOON + at, ...more });
const logged = (id, type, name, at, data = {}) => ({ id, type, username: name.toLowerCase(), nickname: name, avatar_url: "", data, created_at: new Date((NOON + at) * 1000).toISOString() });
const lines = (box) => box.children.map((row) => row.querySelector("span.text-sm").textContent.replace(/\s+/g, " ").trim());
await part(async () => {
  const page = await start({}, { language: "de", words: { "Gifts": "Geschenke" } }), { $ } = page, feed = $("#live-feed"), happens = (...what) => page.news("live_event", event(...what)), likes = (name, at, total, count = 15) => happens("like", name, at, { count, user_likes_after: total });
  for (let i = 1; i <= 5; i++) likes("Luna", i / 10, i * 15);
  check("likes are collected for a moment", feed.children.length === 0); await page.pass(400); check("and one row says how many a viewer sent in this stream", lines(feed).join() === "Luna sent 75 likes so far", lines(feed));
  happens("gift", "Mia", 2, { gift: "Rose", count: 2, diamonds_total: 2 }); happens("follow", "Gifts", 3); await page.pass(200);
  for (let i = 1; i <= 100; i++) { likes("Luna", 3 + i, 75 + i); if (i % 10 === 0) await page.pass(300); }
  check("whoever goes on tapping is counted where the row stands: gifts and follows stay in view", lines(feed).join() === "Luna sent 175 likes so far,Mia sent 2× Rose,Gifts followed", lines(feed));
  check("so does the title, and what stands at the end of the row in a narrow list", feed.children[0].querySelector("[data-line]").title === "Luna sent 175 likes so far" && feed.children[0].querySelector(".lv-total").textContent === "175 likes", feed.children[0].querySelector(".lv-total").textContent);
  likes("Luna", 104 + 119, 190); await page.pass(400); check("up to two minutes without a like", lines(feed)[0].includes("190"));
  likes("Luna", 104 + 119 + 121, 191); await page.pass(400); check("after that the row goes and a new one comes at the bottom", lines(feed).join() === "Mia sent 2× Rose,Gifts followed,Luna sent 191 likes so far", lines(feed));
  likes("Tom", 350, 1, 1); await page.pass(400); check("a single like is one like", lines(feed).at(-1) === "Tom sent 1 like so far", lines(feed).at(-1));
  check("the time in the row is that of the last like", feed.children.at(-1).title === page.window.TN.fmt.clock(new Date((NOON + 350) * 1000).toISOString()), feed.children.at(-1).title);
  // people who come in
  happens("join", "Ana", 400); await page.pass(400); check("one who joins", lines(feed).at(-1) === "Ana joined", lines(feed).at(-1));
  happens("join", "Gifts", 401); await page.pass(400); check("two who join are one row", lines(feed).at(-1) === "Gifts and 1 other joined" && feed.children.length === 5, lines(feed));
  happens("join", "Ana", 402); happens("join", "<b>Cem</b>", 403); await page.pass(400);
  check("the latest by name, everybody once, and no name is markup or a word of the app", lines(feed).at(-1) === "<b>Cem</b> and 2 others joined" && feed.children.at(-1).querySelector("span.text-sm").title === "<b>Cem</b>, Ana, Gifts", [lines(feed).at(-1), feed.children.at(-1).querySelector("span.text-sm").title]);
  happens("share", "Tom", 410); happens("join", "Dan", 440); await page.pass(400); check("the row of joins stays where it is, too", lines(feed).slice(-2).join() === "Dan and 3 others joined,Tom shared the stream", lines(feed));
  happens("join", "Eva", 501); await page.pass(400); check("after a minute without anybody a new row begins", lines(feed).slice(-3).join() === "Dan and 3 others joined,Tom shared the stream,Eva joined", lines(feed));
  // a very busy stream
  for (let i = 0; i < 60; i++) likes("V" + i, 510 + i / 100, 15); await page.pass(400);
  const count = (type) => feed.children.filter((row) => row.dataset.type === type).length;
  check("likes and joins are 40 rows at most, and push out nothing else", count("like") + count("join") === 40 && count("gift") === 1 && count("follow") === 1 && count("share") === 1, [count("like"), count("join")]);
  for (let round = 1; round < 5; round++) { for (let i = 0; i < 60; i++) likes("V" + i, 510 + round, 15 + round); await page.pass(400); }
  const order = feed.children.filter((row) => row.dataset.type === "like").map((row) => row.dataset.key.slice(5)).join(); check("sixty who tap at once do not drive each other round the list", order === Array.from({ length: 40 }, (_x, i) => "v" + (i + 20)).join() && lines(feed).at(-1) === "V59 sent 19 likes so far", order);
  for (let i = 0; i < 100; i++) happens("follow", "F" + i, 520); await page.pass(300); check("beside them the newest 80 of everything else stay", count("follow") === 80 && count("like") + count("join") === 40, [count("follow"), count("like")]);
  feed.scrollTop = 300; likes("V59", 530, 100); await page.pass(400); check("a row that counts up moves nothing for whoever reads further up", feed.scrollTop === 300 && lines(feed).includes("V59 sent 100 likes so far"), feed.scrollTop);
  check("nothing broke", page.errors.length === 0, page.errors);
});
await part(async () => {
  const page = await start({ events: [logged(1, "gift", "Mia", 0, { gift: "Rose", diamonds: 5, repeat_count: 3, gift_image: "/rose.png" }), logged(2, "follow", "Tom", 50)], likes: [{ username: "luna", nickname: "Luna", avatar_url: "", total: 300, at: NOON + 65, since: NOON + 60 }, { username: "ben", nickname: "Ben", avatar_url: "", total: 1200, at: NOON + 55, since: NOON + 20 }] });
  const { $, said } = page, feed = $("#live-feed"), happens = (...what) => page.news("live_event", event(...what)), back = async () => { page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.pass(400); };
  check("after a reload the likes are there again, each where the tapping began", lines(feed).join() === "Mia sent 3× Rose,Ben sent 1,200 likes so far,Tom followed,Luna sent 300 likes so far", lines(feed));
  const gift = feed.children[0]; check("a gift stands out: its own picture, its colour and its coins", gift.classList.contains("lv-given") && gift.querySelector("[data-gift-picture]").getAttribute("src") === "/rose.png" && gift.querySelector(".lv-coins").textContent.trim() === "15" && !feed.children[2].classList.contains("lv-given"));
  happens("gift", "Mia", 61, { gift: "Lion", count: 1, diamonds_total: 0, gift_image: "" }); await page.pass(200); check("without a picture it is the sign, without a price no coins", !feed.children.at(-1).querySelector("[data-gift-picture]") && !feed.children.at(-1).querySelector(".lv-coins") && feed.children.at(-1).querySelector("i").classList.contains("fa-gift"));
  happens("like", "Luna", 70, { count: 15, user_likes_after: 315 }); await page.pass(400); check("and they count on", lines(feed)[3] === "Luna sent 315 likes so far", lines(feed));
  happens("join", "Ana", 71); await page.pass(400);
  // the app was away, and something happens while the list is on its way
  said.events.push(logged(3, "gift", "Mia", 61, { gift: "Lion", diamonds: 0, repeat_count: 1 })); said.likes = [{ username: "luna", nickname: "Luna", avatar_url: "", total: 330, at: NOON + 80, since: NOON + 60 }]; said.hold = "/api/events"; await back();
  happens("like", "Luna", 79, { count: 15, user_likes_after: 320 }); happens("like", "Ben", 81, { count: 1, user_likes_after: 1201 }); happens("join", "Eva", 82); happens("share", "Tom", 83); await page.pass(400); said.hold = null; said.release(); await page.pass(400);
  check("the list is filled again while people tap and join: every row once, with the newest number", lines(feed).join() === "Mia sent 3× Rose,Tom followed,Luna sent 330 likes so far,Mia sent Lion,Eva and 1 other joined,Tom shared the stream,Ben sent 1,201 likes so far", lines(feed));
  // Clear
  page.mouse($('[data-action="live.clear"]')); await page.settle(); check("Clear asks the app", page.posts("/api/live/clear").at(-1).body.what === "activity");
  page.news("live_cleared", { what: "activity" }); await page.settle(); check("and the list is empty", feed.children.length === 0 && page.shows("live-feed-empty"));
  happens("like", "Luna", 90, { count: 15, user_likes_after: 345 }); happens("join", "Eva", 91); await page.pass(400); check("who goes on tapping gets a new row, with all their likes", lines(feed).join() === "Luna sent 345 likes so far,Eva joined" && !page.shows("live-feed-empty"), lines(feed));
  happens("like", "Luna", 92, { count: 15, user_likes_after: 360 }); page.news("live_cleared", { what: "activity" }); await page.pass(400); check("what waited for its place is gone as well", feed.children.length === 0, lines(feed));
  said.hold = "/api/events"; await back(); page.news("live_cleared", { what: "activity" }); said.hold = null; said.release(); await page.pass(400); check("an answer from before the clearing does not bring everything back", feed.children.length === 0, lines(feed));
  check("nothing broke", page.errors.length === 0, page.errors);
});
await part(async () => {
  const page = await start({ events: [logged(1, "gift", "Mia", 0, { gift: "Rose", diamonds: 1, repeat_count: 1 }), ...Array.from({ length: 60 }, (_x, i) => logged(i + 2, "share", "S" + i, i + 1)), logged(70, "follow", "Tom", 90)], likes: [{ username: "luna", nickname: "Luna", avatar_url: "", total: 300, at: NOON + 60, since: NOON + 60 }] });
  const { $, said } = page, feed = $("#live-feed"), kind = $("#live-kind"), happens = (...what) => page.news("live_event", event(...what)), choose = async (name) => { page.mouse($('[data-kind="' + name + '"]')); await page.settle(); }, pressed = (name) => $('[data-noise="' + name + '"]').getAttribute("aria-pressed");
  check("the newest 40 do not reach back to the gift", !lines(feed).some((line) => line.includes("Rose")));
  await choose("gift"); check("Gifts asks for the gifts", page.calls.at(-1).url === "/api/events?live=1&type=gift&limit=80", page.calls.at(-1).url);
  check("and shows only them, also older ones", page.shows("live-kind") && !page.shows("live-feed") && lines(kind).join() === "Mia sent Rose" && $('[data-kind="gift"]').getAttribute("aria-pressed") === "true" && $('[data-kind="all"]').getAttribute("aria-pressed") === "false", lines(kind));
  check("where there are no likes there is nothing to hide", !page.shows("live-noise"));
  happens("gift", "Ben", 100, { gift: "GG", count: 1, diamonds_total: 1 }); happens("follow", "Eva", 101); happens("like", "Luna", 102, { count: 1, user_likes_after: 301 }); await page.pass(400); check("new ones keep arriving, others do not", lines(kind).join() === "Mia sent Rose,Ben sent GG", lines(kind));
  await choose("all"); check("back at All everything is there", page.shows("live-feed") && !page.shows("live-kind") && page.shows("live-noise") && lines(feed).slice(-2).join() === "Ben sent GG,Eva followed" && lines(feed).includes("Luna sent 301 likes so far"), lines(feed).slice(-3)); check("and one sees the end of it", feed.scrollTop >= feed.scrollHeight - feed.clientHeight, feed.scrollTop);
  await choose("subscribe"); check("nothing of a kind says so", page.shows("live-kind-empty") && !page.shows("live-feed-empty")); happens("subscribe", "Eva", 103); await page.pass(200); check("until there is something", !page.shows("live-kind-empty") && kind.children.length === 1);
  // a slow answer for a kind that is not shown any more
  said.hold = "/api/events?live=1&type=share"; await choose("share"); said.hold = null; await choose("follow"); said.release(); await page.settle(); check("an older answer does not come over a newer one", lines(kind).join() === "Tom followed", lines(kind));
  await choose("gift"); page.news("live_cleared", { what: "activity" }); await page.settle(); check("Clear empties it, too", kind.children.length === 0 && page.shows("live-kind-empty") && feed.children.length === 0);
  await choose("all"); happens("like", "Luna", 104, { count: 1, user_likes_after: 302 }); happens("join", "Eva", 105); happens("gift", "Ben", 106, { gift: "GG", count: 1, diamonds_total: 1 }); await page.pass(400);
  // hiding likes and joins
  page.mouse($('[data-noise="likes"]')); await page.settle(); check("likes can be hidden, and the app remembers it", JSON.stringify(page.posts("/api/live/view").at(-1).body) === '{"likes":false}' && feed.classList.contains("no-likes") && !feed.classList.contains("no-joins") && pressed("likes") === "false" && pressed("joins") === "true", page.posts("/api/live/view").at(-1).body);
  const press = (name) => $('[data-noise="' + name + '"]').title; check("the switches say what a press does", press("likes") === "Show likes" && press("joins") === "Hide who joined", [press("likes"), press("joins")]);
  page.news("live_view", { likes: true, joins: false }); await page.settle(); check("every window follows", !feed.classList.contains("no-likes") && feed.classList.contains("no-joins") && pressed("likes") === "true" && pressed("joins") === "false");
  page.news("live_cleared", { what: "activity" }); happens("join", "Eva", 107); await page.pass(400); check("a list of which nothing is seen says what comes here", feed.children.length === 1 && page.shows("live-feed-empty"));
  page.news("live_view", { likes: true, joins: true }); await page.settle(); check("and shows it as soon as it may", !page.shows("live-feed-empty"));
  const next = await start({ view: { likes: false } }); check("the next time it begins like that", next.$("#live-feed").classList.contains("no-likes") && next.$('[data-noise="likes"]').getAttribute("aria-pressed") === "false" && next.$('[data-kind="all"]').getAttribute("aria-pressed") === "true");
  check("nothing broke", page.errors.length + next.errors.length === 0, [page.errors, next.errors]);
});

// A stream that goes on for hours: who keeps a row, and where the rows stand.
await part(async () => {
  const page = await start(), { $, said } = page, feed = $("#live-feed"), happens = (...what) => page.news("live_event", event(...what)), sent = new Map();
  const likes = (name, at, count = 15) => { sent.set(name, (sent.get(name) || 0) + count); happens("like", name, at, { count, user_likes_after: sent.get(name) }); }, row = (name) => lines(feed).find((line) => line.startsWith(name + " sent") && line.includes("like")), count = (type) => feed.children.filter((node) => node.dataset.type === type).length;
  for (let at = 0; at < 450; at += 5) { likes("Luna", at); if (at % 10 === 0) likes("Once" + at / 10, at + 1); await page.pass(300); }
  check("whoever taps all the time keeps their row and its place, however many others tapped once", lines(feed)[0] === "Luna sent 1,350 likes so far" && count("like") === 40, lines(feed)[0]);
  check("the row that goes is the one in which nothing has happened for the longest time", !row("Once0") && !row("Once5") && row("Once6") && row("Once44"), lines(feed).slice(0, 3));
  // more tap at once than there are rows: they do not drive each other round, but whoever had to make room is back when there is some
  const crowd = (from, to, at) => { for (let i = from; i < to; i++) likes("C" + i, at + i / 100); };
  for (let round = 0; round < 3; round++) { crowd(0, 60, 1000 + round); await page.pass(300); } check("sixty at once: forty rows", count("like") === 40 && !row("C0") && row("C59"), count("like"));
  for (let at = 1010; at < 1150; at += 10) { crowd(0, 30, at); await page.pass(300); } check("the others have stopped: everybody who still taps has a row", Array.from({ length: 30 }, (_x, i) => row("C" + i)).every(Boolean) && count("like") === 40, lines(feed));
  // likes that are hidden
  page.news("live_cleared", { what: "activity" }); page.news("live_view", { likes: false, joins: true }); ["Ana", "Ben", "Cem"].forEach((name, i) => happens("join", name, 2000 + i * 70)); await page.pass(300); for (let i = 0; i < 60; i++) likes("H" + i, 2200 + i); await page.pass(300);
  check("hidden likes take no room from who joined", count("join") === 3 && count("like") === 40 && !page.shows("live-feed-empty"), [count("join"), count("like")]);
  page.news("live_view", { likes: true, joins: true }); likes("H59", 2300); happens("follow", "Eva", 2301); await page.pass(300); check("shown again, they are 40 together", count("join") + count("like") === 40, [count("join"), count("like")]);
  // somebody joins all the time
  page.news("live_cleared", { what: "activity" }); for (let at = 3000, i = 0; at < 3600; at += 20, i++) { happens("join", "J" + i, at); if (i % 2) happens("share", "S" + i, at + 1); await page.pass(300); }
  check("a new row comes about every minute while other things happen, so one sees who joins", count("join") >= 7 && count("join") <= 10 && feed.children.slice(-4).some((node) => node.dataset.type === "join"), lines(feed).slice(-6));
  check("nobody is lost or counted twice", feed.children.filter((node) => node.dataset.type === "join").map((node) => node.querySelector("[data-own-title]").title.split(", ").length).reduce((a, b) => a + b, 0) === 30);
  page.news("live_cleared", { what: "activity" }); for (let at = 4000, i = 0; at < 4240; at += 20, i++) { happens("join", "K" + i, at); await page.pass(300); } check("while nothing else happens it is one row", lines(feed).join() === "K11 and 11 others joined", lines(feed));
  for (let at = 4240, i = 12; at < 4400; at += 20, i++) { happens("join", "K" + i, at); await page.pass(300); } check("but not for longer than five minutes: it remembers everybody in it", lines(feed).length === 2 && lines(feed)[1] === "K19 and 3 others joined", lines(feed));
  check("nothing broke", page.errors.length === 0, page.errors);
});
// The list as the server hands it out: after a reload in a busy stream, after a restart, and when something comes in between.
await part(async () => {
  const tappers = Array.from({ length: 30 }, (_x, i) => ({ username: "t" + i, nickname: "T" + i, avatar_url: "", total: 500 + i, at: NOON + 100 - i / 10, since: NOON - 900 + i })), page = await start({ events: Array.from({ length: 12 }, (_x, i) => logged(i + 1, i % 3 ? "gift" : "follow", "V" + i, i * 8, i % 3 ? { gift: "Rose", diamonds: 1, repeat_count: 1 } : {})), likes: tappers });
  const { $, said } = page, feed = $("#live-feed"), happens = (...what) => page.news("live_event", event(...what)), kinds = () => feed.children.map((node) => node.dataset.type), end = () => kinds().slice(-12).every((type) => type === "gift" || type === "follow");
  check("after a reload the gifts and follows are at the end, not everybody who still taps", feed.children.length === 42 && end(), kinds()); happens("like", "T3", 101, { count: 1, user_likes_after: 504 }); await page.pass(400); check("and they stay there", end() && lines(feed).includes("T3 sent 504 likes so far"));
  said.likes = []; page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.pass(400); check("a restarted app has no likes before it is back in the stream", feed.children.length === 12, feed.children.length);
  said.likes = tappers; page.news("live_restored", {}); await page.pass(400); check("then the list is filled once more", feed.children.length === 42 && end(), kinds());
  // asked twice, answered in the wrong order
  said.likes = []; said.hold = "/api/events"; page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.pass(100); said.hold = null; said.likes = tappers.slice(0, 5); page.news("live_restored", {}); await page.pass(400); check("the newest answer counts", feed.children.length === 17, feed.children.length); said.release(); await page.pass(400); check("an older one that comes later changes nothing", feed.children.length === 17, feed.children.length);
  said.hold = "/api/events"; said.likes = []; page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.pass(100); said.likes = [{ ...tappers[0], since: NOON + 20 }]; page.news("live_restored", {}); await page.pass(100); said.hold = null; said.release(); await page.pass(400);
  check("two answers one after the other: every row at its place", feed.children.length === 13 && kinds().indexOf("like") === 3, kinds());
  // the same gift several times in a minute, while the list is on its way
  const rose = { gift: "Rose", diamonds: 1, repeat_count: 1 }, comes = { gift: "Rose", count: 1, diamonds_total: 1 }, kind = $("#live-kind"); said.events = [1, 2, 3].map((id) => logged(id, "gift", "Mia", 200 + id, rose)); said.events.push(logged(4, "gift", "Mia", 204, rose));
  said.hold = "/api/events?live=1&type=gift"; page.mouse($('[data-kind="gift"]')); await page.settle(); happens("gift", "Mia", 204, comes); await page.pass(200); said.hold = null; said.release(); await page.settle(); check("the same gift four times is four rows, the one that came meanwhile only once", lines(kind).join() === Array(4).fill("Mia sent Rose").join(), lines(kind));
  // what a narrow list leaves out can be left out
  const parts = kind.children[0].querySelector("[data-does]"); check("in a gift row the gift stands apart from the words around it", parts.children.every((node) => node.classList.contains("lv-verb")) && parts.nodes.filter((node) => node.nodeType === 3).map((node) => node.nodeValue).join("") === "Rose" && kind.children[0].querySelector("[data-line]").title === "Mia sent Rose", parts.textContent);
  check("nothing broke", page.errors.length === 0, page.errors);
});
// The words of the filter: only where all of them fit.
await part(async () => {
  const page = await start(), { $ } = page, line = $(".lv-filter"), kinds = $("#live-kinds"), noise = $("#live-noise"), wide = (node, width) => { node.getBoundingClientRect = () => ({ width: width() }); };
  let card = 0; wide(line, () => card); wide(kinds, () => line.dataset.words ? 420 : 190); wide(noise, () => noise.classList.contains("hidden") ? 0 : line.dataset.words === "all" ? 144 : 72);
  const at = (width) => { card = width; page.resize(true); return line.dataset.words; };
  check("a full window shows the words of the choice, a wider one also those of the switches, a small one only signs", [at(553), at(600), at(437), at(498), at(497)].join() === "kinds,all,,kinds,", [at(553), at(600), at(437), at(498), at(497)]);
  page.mouse($('[data-kind="gift"]')); await page.settle(); check("without the switches it stays as it is, so nothing jumps", at(497) === "" && noise.classList.contains("hidden")); at(553); at(0); check("on another tab it is left alone", line.dataset.words === "kinds");
});

// ── The gifts of this stream, and who followed ───────────────────────────────
await part(async () => {
  const who = (name) => ({ username: name.toLowerCase(), nickname: name, avatar_url: "" }), at = "2026-12-22T20:00:00", none = { gifts: 0, coins: 0, viewers: 0, entries: 0, kinds: 0, each: [], by_viewer: [], by_gift: [] };
  const page = await start({ gifts: none, followed: [] }), { $, said } = page, open = async () => { page.mouse($('[data-action="live.gifts"]')); await page.settle(); }, view = async (name) => { page.mouse($('[data-view="' + name + '"]')); await page.settle(); }, body = (name) => $('[data-gifts="' + name + '"] tbody'), asked = () => page.calls.filter((call) => call.url === "/api/stats/gifts").length;
  page.news("live_event", event("gift", "Mia", 1, { gift: "Rose", count: 1, diamonds_total: 1 })); page.news("gift_stats", {}); await page.pass(3000); check("nobody asks for the gifts while the dialog is closed", asked() === 0);
  await open(); check("the tile Gifts opens them", page.shows("gifts-modal")); check("a stream without gifts says so", page.shows("gifts-modal-empty") && $("#gifts-modal-empty").textContent.startsWith("No gifts yet") && $("#gifts-modal-sum").textContent === "0 gifts · 0 coins · from 0 viewers", $("#gifts-modal-sum").textContent);
  said.gifts = { gifts: 1005, coins: 1004, viewers: 1, entries: 1002, kinds: 1, each: [{ ...who("Mia"), gift: "Rose", image_url: "/rose.png", count: 5, coins: 5, to_guest: null, counted: true, created_at: at }, { ...who("<i>Tom</i>"), gift: "Lion", image_url: "", count: 1, coins: 29999, to_guest: who("Eva"), counted: false, created_at: at }],
    by_viewer: [{ ...who("Mia"), count: 1005, coins: 1004, gifts: [{ gift: "Rose", image_url: "/rose.png", count: 1005 }] }], by_gift: [{ gift: "Rose", price: 1, image_url: "/rose.png", count: 1005, coins: 1004, from: { ...who("Mia"), count: 1005 } }] };
  const before = asked(); for (let i = 0; i < 20; i++) { page.news("live_event", event("gift", "Mia", 2 + i, { gift: "Rose", count: 1, diamonds_total: 1 })); page.news("gift_stats", {}); await page.pass(50); } check("an open one does not ask for every gift", asked() === before, asked() - before); await page.pass(1500); check("but follows them", asked() === before + 1 && !page.shows("gifts-modal-empty") && body("each").children.length === 2, asked() - before);
  check("the sums stand above", $("#gifts-modal-sum").textContent === "1,005 gifts · 1,004 coins · from 1 viewer", $("#gifts-modal-sum").textContent);
  const [counted, aside] = body("each").children; check("one by one: who, what and how much", /Mia.*Rose.*5.*5/s.test(counted.textContent) && counted.querySelector("img[data-gift-picture]").getAttribute("src") === "/rose.png" && !counted.textContent.includes("not counted"), counted.textContent);
  check("a gift for a guest names the guest, and that it was not counted", aside.textContent.includes("to Eva") && aside.textContent.includes("not counted") && aside.textContent.includes("<i>Tom</i>") && !counted.textContent.includes("to "), aside.textContent);
  check("a long list says that it is not all", page.shows("gifts-modal-more") && $("#gifts-modal-more").textContent.startsWith("2 of 1,002 are listed."), $("#gifts-modal-more").textContent);
  await view("by_viewer"); check("by viewer", !$('[data-gifts="by_viewer"]').classList.contains("hidden") && $('[data-gifts="each"]').classList.contains("hidden") && body("by_viewer").textContent.includes("Mia") && body("by_viewer").querySelector("img[data-gift-picture]") && !page.shows("gifts-modal-more") && $('[data-view="by_viewer"]').classList.contains("active"));
  await view("by_gift"); check("by gift, with who gave most of it", /Rose.*1.*1,005.*1,004.*Mia.*1,005×/s.test(body("by_gift").textContent), body("by_gift").textContent);
  body("by_gift").querySelector("img[data-gift-picture]").dispatchEvent(new page.window.Event("error")); check("a picture TikTok took away gives way to the sign", !body("by_gift").querySelector("img[data-gift-picture]") && body("by_gift").querySelector("i").classList.contains("fa-gift"));
  said.gifts = none; page.news("gift_stats", null); await page.pass(1600); check("counters that were reset empty it", page.shows("gifts-modal-empty") && $("#gifts-modal-sum").textContent.startsWith("0 gifts"));
  page.key("Escape"); await page.settle(); check("Escape closes it", !page.shows("gifts-modal"));
  page.mouse($('[data-action="live.followers"]')); await page.settle(); check("the tile New followers opens a list", page.shows("list-modal") && $("#list-modal").textContent.includes("Nobody yet.")); page.key("Escape"); await page.settle();
  said.followed = [{ ...who("Tom"), created_at: at }, { ...who("Mia"), created_at: at }]; page.mouse($('[data-action="live.followers"]')); await page.settle(); check("of who followed, the newest first", /@tom.*@mia/s.test($("#list-modal").textContent), $("#list-modal").textContent);
  check("nothing broke", page.errors.length === 0, page.errors);
});

// ── The match on the Live page ───────────────────────────────────────────────
const face = (name) => ({ name, avatar_url: "" }), side = (names, points, helpers = []) => ({ people: [names].flat().map(face), points, helpers: helpers.map(face) });
const played = (sides, more) => ({ sides, left: 161, most: 300, bonus: null, over: false, result: "", ...more });
await part(async () => {
  const page = await start({ match: played([side("Melis", 4820, ["Tom", "Lina", "Kai"]), side("Mia", 3950, ["Jo", "Ana"])], { bonus: { times: 2, in: 20.4 } }) }), { $, said } = page;
  const at = (name) => $(`#live-match [data-match="${name}"]`), told = (name) => at(name).textContent.replace(/\s+/g, " ").trim(), widths = () => $(".mk-bar").children.map((one) => one.style.flexGrow).join(), list = (name) => at(name).querySelector(".mk-list").textContent;
  check("a match that runs when the page opens is there", page.shows("live-match") && told("ourPoints") === "4,820" && told("theirPoints") === "3,950", [told("ourPoints"), told("theirPoints")]);
  check("with both streamers and their helpers", at("ours").querySelector("b").textContent === "Melis" && list("ours") === "Tom, Lina, Kai" && at("theirs").querySelector("b").textContent === "Mia" && list("theirs") === "Jo, Ana", [told("ours"), told("theirs")]);
  check("the clock, and when the points count twice", told("clock") === "2:41" && told("note") === "x2 in 0:21", [told("clock"), told("note")]); check("the bar is as wide as the points", widths() === "4820,3950", widths());
  await page.pass(20000); check("the seconds go down without a word from the app", told("clock") === "2:21" && told("note") === "x2 in 0:01", [told("clock"), told("note")]);
  page.news("match", played([side("Melis", 4900), side("Mia", 3950)], { left: 140, bonus: { times: 2, for: 30 } })); check("now they do", told("note") === "x2 for 0:30" && told("ourPoints") === "4,900" && list("ours") === "", [told("note"), told("ourPoints")]);
  const seen = at("theirs").querySelector("b"); page.news("match", played([side("Melis", 4900), side("Mia", 3950)], { left: 12 })); check("what did not change is not painted again, or the pictures would flicker", at("theirs").querySelector("b") === seen && told("note") === "");
  await page.pass(15000); check("it never counts below zero", told("clock") === "0:00", told("clock"));
  page.news("match", played([side("Melis", 0), side("Mia", 0)], { left: 304.5 })); const first = [told("clock")]; for (let i = 0; i < 6; i++) { await page.pass(1000); first.push(told("clock")); }
  check("a beginning that is told ahead of time: the clock waits, and never goes up", first.join() === "5:00,5:00,5:00,5:00,5:00,5:00,4:59", first);
  // names are only names
  page.news("match", played([side("<b>Melis</b>", 0, ["<img src=x onerror=alert(1)>"]), side("ميا من البث", null, [])])); check("no name is markup", at("ours").querySelectorAll("img").length === 0 && at("ours").querySelector("b").textContent === "<b>Melis</b>" && list("ours").startsWith("<img"), told("ours"));
  check("a name that is written from right to left stands in a box of its own", at("theirs").querySelector("b").getAttribute("dir") === "auto");
  page.news("match", played([side("Melis", 1, ["نور الهدى", "Kim"]), side("Mia", 0)])); check("each helper as well, without the comma", at("ours").querySelectorAll(".mk-list bdi").map((one) => one.textContent).join("|") === "نور الهدى|Kim" && list("ours") === "نور الهدى, Kim", list("ours"));
  page.news("match", played([side("<b>Melis</b>", 0, ["<img src=x onerror=alert(1)>"]), side("ميا من البث", null, [])])); check("points nobody told are no zero", told("ourPoints") === "0" && told("theirPoints") === "–" && widths() === "1,1", [told("theirPoints"), widths()]);
  page.news("match", played([side("Melis", 1), side("", 0)], { left: null })); check("a streamer whose name did not come, and no clock", told("theirs").includes("Opponent") && told("clock") === "" && told("note") === "Match", [told("theirs"), told("note")]);
  // more than two
  page.news("match", played([side(["Melis", "Jonas"], 7340, ["Tom"]), side(["Mia", "Ana"], 9120)])); check("teams", at("ours").querySelectorAll("b").map((one) => one.textContent).join() === "Melis,Jonas" && told("theirPoints") === "9,120" && widths() === "7340,9120", told("ours"));
  check("two on a side are both named", !at("ours").querySelector("em") && !at("ours").querySelector(".many"));
  page.news("match", played([side(["Melis", "Aa", "Bb", "Cc"], 7340), side("Dd", 9120)])); check("of more than two, a small window can say how many there are besides the first", at("ours").querySelector(".many em").textContent === "+3" && at("ours").querySelectorAll("b").length === 4 && !at("theirs").querySelector("em"), told("ours"));
  page.news("match", played([side("Melis", 50, ["Tom"]), side("Jo", 90, ["Kim"]), side("Ana", 70), side("Mia", 20)])); check("everybody against everybody: the best of the others, and how the rest stands", told("theirs").includes("Jo") && list("theirs") === "Ana 70 · Mia 20" && widths() === "50,90,70,20", [list("theirs"), widths()]);
  page.news("match", played([side("Melis", 50), ...["Jo", "Ana", "Mia", "Cleo", "Dani"].map((name, index) => side(name, 9000 - index))])); check("and of very many only the best, with how many more there are", list("theirs") === "Ana 8,999 · Mia 8,998 · +2", list("theirs"));
  // the end
  for (const [result, words] of [["won", "You won"], ["lost", "You lost"], ["draw", "A draw"], ["", ""]]) { page.news("match", played([side("Melis", 2), side("Mia", 1)], { left: null, over: true, result })); check("the end: " + (words || "who won was not told"), told("clock") === words && told("note") === "The match is over", [told("clock"), told("note")]); }
  const timers = page.timers.length; page.news("match", {}); check("and then the bar goes, and nothing counts any more", !page.shows("live-match") && page.timers.length === timers - 1, page.timers.length - timers);
  // the app was away
  said.match = played([side("Melis", 3), side("Mia", 4)]); page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.settle(); check("the app is back in the middle of a match", page.shows("live-match") && told("theirPoints") === "4");
  said.hold = "/api/chat"; page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.settle(); page.news("match", {}); said.hold = null; said.release(); await page.settle();
  check("a match that ended while the page still waited for an answer does not come back", !page.shows("live-match"));
  page.mouse($('[data-action="live.sim"][data-type="match"]')); await page.settle(); check("there is one to try out", page.posts("/api/simulate").at(-1).body.type === "match");
  check("nothing broke", page.errors.length === 0, page.errors);
});
await part(async () => {
  const page = await start({}, { language: "de", words: { "x{0} in {1}": "x{0} in {1}", "You won": "Gewonnen", "Opponent": "Gegner", "Tom": "Falsch", "The match is over": "Das Match ist vorbei" } }), at = (name) => page.$(`#live-match [data-match="${name}"]`);
  check("without a match there is no bar", !page.shows("live-match"));
  page.news("match", played([side("Tom", 4820, ["Opponent"]), side("", 1)], { bonus: { times: 3, in: 65 } })); await page.settle();
  check("in another language: the words of the app are translated, a name never", at("ours").querySelector("b").textContent === "Tom" && at("ours").querySelector(".mk-list").textContent === "Opponent" && at("theirs").querySelector("b").textContent === "Gegner", [at("ours").textContent, at("theirs").textContent]);
  check("points and seconds as they are written there", at("ourPoints").textContent === "4.820" && at("note").textContent.trim() === "x3 in 1:05", [at("ourPoints").textContent, at("note").textContent]);
  page.news("match", played([side("Tom", 2), side("Mia", 1)], { left: null, over: true, result: "won" })); await page.settle(); check("so is the result", at("clock").textContent === "Gewonnen" && at("note").textContent === "Das Match ist vorbei", [at("clock").textContent, at("note").textContent]);
  check("nothing broke", page.errors.length === 0, page.errors);
});

// ── The search in the chat of the Live page ──────────────────────────────────
await part(async () => {
  const page = await start({ chat: [message(1, { message: "Hello Rose" }), message(2), message(3, { message: "roses are red" })] }), { $, said } = page, chat = $("#live-chat"), found = $("#live-found"), field = $("#live-words"), ids = (box) => box.children.map((row) => Number(row.dataset.key)).join();
  const searches = () => page.calls.filter((call) => call.url.includes("search=")).map((call) => call.url), told = () => $("#live-found-count").textContent, write = async (text) => { field.focus(); page.write(text); await page.pass(320); };
  page.mouse($("#live-look")); await page.settle(); check("the magnifier opens the line, with the focus in it", page.shows("live-look-line") && page.focused() === field && $("#live-look").getAttribute("aria-expanded") === "true" && !page.shows("live-chat-clear"));
  page.write("r"); await page.pass(100); page.write("ro"); await page.pass(100); page.write("rose"); await page.pass(100); check("the chat stays while one types", searches().length === 0 && page.shows("live-chat")); await page.pass(300);
  check("then it is looked for once, in everything that was stored", searches().join() === "/api/chat?search=rose&limit=100", searches()); check("what was found is shown, the newest at the end", ids(found) === "1,3" && page.shows("live-found") && !page.shows("live-chat") && told() === "2 messages found", [ids(found), told()]);
  check("a message of another day says of which", found.children[0].textContent.includes(page.window.TN.fmt.date("2026-12-22T20:00:00")) && !chat.children[0].textContent.includes(page.window.TN.fmt.date("2026-12-22T20:00:00")), found.children[0].textContent);
  page.news("chat_message", message(4, { message: "A ROSE for you", created_at: new Date().toISOString() })); page.news("chat_message", message(5, { message: "something else" })); page.news("chat_message", message(6, { nickname: "Rosemarie", message: "hi" })); page.news("chat_message", message(7, { translated: "my rose", message: "meine Blume" })); await page.pass(300);
  check("new messages that match are added: by text, name and translation", ids(found) === "1,3,4,6,7" && told() === "5 messages found", [ids(found), told()]); check("the chat goes on behind it", ids(chat) === "1,2,3,4,5,6,7", ids(chat));
  check("the tools of a row are there", found.children[0].dataset.user === "u1" && found.children[0].querySelector('[data-action="moderation.hide"]') && found.children[0].querySelectorAll("button").length === chat.children[0].querySelectorAll("button").length);
  page.news("chat_translated", { id: 1, translated: "Hallo Rose", language: "en" }); page.news("chat_removed", { ids: [3], usernames: [] }); check("a translation and a removal reach it, too", found.children[0].textContent.includes("Hallo Rose") && found.children[1].classList.contains("tn-gone"));
  // answers that come in the wrong order
  said.hold = "/api/chat?search=red"; await write("red"); said.hold = null; await write("line"); check("another word", ids(found) === "2" && told() === "1 message found", [ids(found), told()]); said.release(); await page.settle(); check("an older answer does not come over a newer one", ids(found) === "2", ids(found));
  said.hold = "/api/chat?search=rose"; await write("rose"); page.news("chat_message", message(8, { message: "late rose" })); await page.pass(200); said.chat.push(message(8, { message: "late rose" }), message(9, { message: "last rose" })); said.hold = null; page.news("chat_message", message(9, { message: "last rose" })); said.release(); await page.pass(200);
  check("what comes while the app is looking is there once", ids(found) === "1,3,8,9" && told() === "4 messages found", [ids(found), told()]);
  await write("nowhere"); check("nothing found says so", found.children.length === 0 && told() === "No messages found" && !page.shows("live-chat-empty"), told());
  await write(""); check("an empty field shows the chat", page.shows("live-chat") && !page.shows("live-found") && !page.shows("live-found-count") && page.shows("live-look-line"));
  // Clear in another window, and the app that was away
  await write("rose"); page.news("live_cleared", { what: "chat" }); await page.settle(); check("Clear empties the chat, not what was found: the log keeps everything", chat.children.length === 0 && found.children.length === 4 && !page.shows("live-chat-empty"));
  said.chat.push(message(10, { message: "rose while away" })); page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.settle(); check("after a break the word is looked for again", ids(found) === "1,3,8,9,10" && page.shows("live-found"), ids(found)); check("and the chat is filled behind it", ids(chat).endsWith("10"), ids(chat));
  said.gone = true; await write("line"); check("no answer: the chat is shown", page.shows("live-chat") && !page.shows("live-found")); said.gone = false; page.document.dispatchEvent(new page.window.CustomEvent("tn:back")); await page.settle(); check("the app is back: the word that still stands in the field is looked for", ids(found) === "2" && page.shows("live-found") && told() === "1 message found", [ids(found), told()]);
  page.key("Escape"); await page.settle(); check("Escape closes it: the chat is back, at its end, and the focus on the magnifier", !page.shows("live-look-line") && page.shows("live-chat") && !page.shows("live-found") && page.shows("live-chat-clear") && page.focused().id === "live-look" && chat.scrollTop >= chat.scrollHeight - chat.clientHeight && $("#live-look").getAttribute("aria-expanded") === "false", page.focused().id);
  page.news("chat_message", message(11, { message: "rose" })); await page.pass(200); check("and goes on as ever", ids(chat).endsWith("10,11") && found.children.length === 0);
  // closed while an answer is on its way, by the x
  page.mouse($("#live-look")); await page.settle(); said.hold = "/api/chat?search=rose"; await write("rose"); page.mouse($('[data-action="live.searchEnd"]')); said.hold = null; said.release(); await page.settle(); check("the x closes it, and a late answer does not open it again", page.shows("live-chat") && !page.shows("live-found") && found.children.length === 0 && !page.shows("live-look-line"));
  page.mouse($("#live-look")); await write("rose"); page.window.TN.modal.open("goal-modal"); await page.settle(); page.key("Escape"); await page.settle(); check("Escape closes what lies on top first", !page.shows("goal-modal") && page.shows("live-found"));
  check("nothing broke", page.errors.length === 0, page.errors);
});

console.log(failed ? failed + " failed" : "all fine");
process.exit(failed ? 1 : 0);
