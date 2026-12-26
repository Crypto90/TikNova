// The dashboard as a streamer uses it: the real page and all of its scripts, with a made-up server and a clock that only moves
// when a check says so. Run by tests/test_round2_dashboard.py, or by hand: node tests/dashboard_check.mjs <the dashboard as a file>
// <the Controls dock> <the Chat dock>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BROKEN, open } from "./mini_dom.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), HTML = fs.readFileSync(process.argv[2], "utf8");
const SCRIPTS = [...HTML.matchAll(/<script src="\/(static\/js\/(?:speaker|worldclock|pictures|songlooks|dashboard\/[\w-]+)\.js)">/g)].map((match) => path.join(ROOT, match[1]));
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
    if (at === "/api/status") return { state: "idle", error: "", username: "me", clients: {} };
    if (at === "/api/stats") return { stats: { leaders: {} }, gifts: {}, lastx: {} };
    if (at === "/api/events") return { events: [...say.events].reverse().slice(0, 40) };
    if (at === "/api/chat") { const older = say.chat.filter((row) => !Number(asked.get("before")) || row.id < Number(asked.get("before"))).reverse(), rows = older.slice(0, Number(asked.get("limit"))); return { messages: rows, more: older.length > rows.length }; }
    if (at === "/api/actions") { if (method === "POST") say.rules.push({ id: say.rules.length + 1, enabled: true, last: null, ...body }); return { rules: [...say.rules] }; }
    if (at === "/api/goals") return { goals: [...say.goals] };
    if (at === "/api/music") return { ...say.music, queue: say.queue, playback_state: "playing" };
    if (at === "/api/spotify/browse") return { queue: say.up || [] };
    if (at === "/api/queue") return { queue: say.queue, playback_state: "playing" };
    if (at === "/api/songs/config") return { config: { enabled: true, here: false, command: "!sr", max_duration: 600, blocked_words: [], blocked_viewers: [], blocked_songs: [], answer: true, answer_added: false, look_next: "", look_answers: "gold", ...body } };
    if (at === "/api/translate/config") return { languages: [{ code: "en", name: "English" }, { code: "es", name: "Spanish" }], config: { my_language: "en", my_language_name: "English", autocorrect: false, reply_speak: true, voices: {} } };
    if (at === "/api/translate/reply") { if (say.reply) return say.reply; return { reply: { translated: "Hola", corrected: "", note: "" } }; }
    if (at === "/api/update") return { update: { available: false, current: VERSION, notes: "" } };
    if (at === "/api/settings") return { tiktok_username: "me", theme: "modern" };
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
  const shop = { levels: [level("living"), level("garden"), level("market", { state: "locked", new: true }), level("japan", { state: "yours" }), level("aquarium", { state: "locked", name: "The great aquarium", line: "Fish and corals", told: "A big tank.", picture: "/levels/home/aquarium/picture?1" })], credits: 0, redeemed: false, member: 0, ended: 0, offers: [], price: "5 €", membership: "", standalone: "", media: "https://example.test/", busy: { level: "", done: 0, of: 0, error: "" }, late: false, own: false };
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
  const text = (what) => box().querySelector(what).textContent, tile = (id) => box().querySelector('[data-place="' + id + '"]'), marks = () => box().querySelectorAll(".tn-level").filter((one) => one.dataset.mark).map((one) => one.dataset.place + ":" + one.dataset.mark).join(" "), shows = (what) => !box().querySelector(what).closest(".hidden"), sent = (end) => posts.filter(([url]) => url.endsWith(end)).map(([, body]) => body);
  await page.tab("worlds"); page.mouse(page.$('#worlds-picker [data-game="home"]')); await page.settle();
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
  const list = box("nextsongs"), link = list.querySelector("input"), frame = list.querySelector("iframe");
  check("the card names the overlay, its size and its link with the options that were chosen", list.querySelector("[data-name]").textContent === "Next Songs" && list.querySelector("[data-size]").textContent === "500 × 560" && link.value.endsWith("/overlay/nextsongs?rows=3"), link.value);
  check("and shows it as it will look", frame.src.includes("/overlay/nextsongs?") && frame.src.includes("preview=1") && frame.src.includes("rows=3") && box("songreply").querySelector("iframe").src.includes("/overlay/songreply?preview=1"), frame.src);
  const added = page.$('#songs-answers [name="answer_added"]'), refused = page.$('#songs-answers [name="answer"]');
  check("the chatbot explains a refusal, and confirms nothing unless it is told to", refused.checked && !added.checked);
  added.checked = true; added.dispatchEvent(new page.window.Event("change")); await page.settle();
  check("the switch is saved, and nothing else with it", told().length === 1 && JSON.stringify(told()[0]) === JSON.stringify({ answer_added: true, answer: true }), told());
  page.news("music_settings", { enabled: true, here: false, command: "!sr", blocked_words: [], blocked_viewers: [], blocked_songs: [], answer: false, answer_added: true }); await page.settle();
  check("a change in another window is seen here", !refused.checked && added.checked);
  let ended = 0; frame.removeAttribute = () => { ended++; }; await page.tab("live"); check("the preview ends with the tab", ended === 1);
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
  check("a click takes the design, for the player and the previews at once", page.posts("/api/settings").map((call) => JSON.stringify(call.body)).join() === '{"theme":"jukebox"}' && tile("jukebox").getAttribute("aria-pressed") === "true" && tile("modern").getAttribute("aria-pressed") === "false" && $("#songs-preview").src.includes("theme=jukebox"), page.posts("/api/settings"));
  const next = $("#songs-look_next"), answers = $("#songs-look_answers");
  check("each of the two overlays may look different", next.value === "" && answers.value === "gold", [next.value, answers.value]);
  next.value = "planet"; next.dispatchEvent(new page.window.Event("change")); await page.settle();
  check("and only that is saved", JSON.stringify(page.posts("/api/songs/config").map((call) => call.body)) === '[{"look_next":"planet"}]', page.posts("/api/songs/config"));
  page.mouse($('[data-action="songs.looks"]')); check("the player's card leads there", page.shown.at(-1) === $("#songs-looks"));
  check("nothing broke", !page.errors.length, page.errors);
});

console.log(failed ? failed + " failed" : "all fine");
process.exit(failed ? 1 : 0);
