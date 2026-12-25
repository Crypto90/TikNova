// The Companion as a streamer uses it on a phone and a tablet: the real pages and all of their scripts, with a made-up server and
// a clock that only moves when a check says so. Run by tests/test_companion_page.py, or by hand:
// node tests/companion_check.mjs <the page> <the page that asks for the code> <the dashboard>, each as a file.
// At its end it writes down every request and every event the pages asked for: the test compares them with what the second door lets through.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "./mini_dom.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const [PAGE, DOOR, DASHBOARD] = process.argv.slice(2, 5).map((name) => fs.readFileSync(name, "utf8"));
const scripts = (html, wanted) => [...html.matchAll(/<script src="\/(static\/js\/[\w/-]+\.js)">/g)].map((match) => match[1]).filter((name) => wanted.test(name)).map((name) => path.join(ROOT, name));
let failed = 0;
const calls = [], events = new Set();
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };
async function part(run) { try { await run(); } catch (error) { failed++; console.log("FAIL broke off: " + error.message + (error.stack.match(/companion_check\.mjs:\d+/) || [""])[0].replace(/^.*:/, " in line ")); } }

/** What mini_dom.mjs leaves out: the size of the screen, a visit's own memory, a clock of its own, and answers with a number. */
const MISSING = { code: `
  var BROAD = false, innerWidth = 390, innerHeight = 844, WENT = [], AbortController = class { abort() {} };
  matchMedia = window.matchMedia = () => ({ get matches() { return BROAD; } });
  sessionStorage = window.sessionStorage = { all: {}, getItem(key) { return this.all[key] ?? null; }, setItem(key, value) { this.all[key] = String(value); }, removeItem(key) { delete this.all[key]; } };
  location.replace = (to) => { WENT.push(to); };
  getSelection = () => "";
  Date.now = () => 1798000000000 + performance.now();
  { const plain = fetch; fetch = window.fetch = async (url, init) => { const answer = await plain(url, init), said = await answer.json(); answer.status = said.status || 200; answer.ok = answer.status < 400; answer.json = async () => said; return answer; }; }
  { const line = io(); line.connect = () => {}; }
` };

const RULES = [{ id: 1, name: "Confetti", enabled: true }, { id: 2, name: "Applause", enabled: false }];
const SONGS = [{ id: 4, video_id: "aaa", title: "One", channel: "C", duration: 100, requester: "mia", platform: "youtube", is_playing: true, thumbnail_url: "" },
  { id: 5, video_id: "bbb", title: "Two", channel: "C", duration: 100, requester: "leo", platform: "youtube", is_playing: false, thumbnail_url: "" }, { id: 6, video_id: "ccc", title: "Three", channel: "C", duration: 100, requester: "ida", platform: "youtube", is_playing: false, thumbnail_url: "" }];
const round = (more) => ({ enabled: true, open: true, phase: "play", deck: "living", begun: true, next: "", stay: "", after: "vote", total: 1000, dirt: 400, elapsed: 65, ready: true, ...more });
function server(more = {}) {
  const say = { gone: false, away: false, home: round({ enabled: false, open: false, begun: false }), running: null, rules: RULES, songs: SONGS, spotify: { running: false, can: [] }, give: { phase: "idle", count: 0, left: null, winners: [] }, refuse: {}, chat: [
    { id: 1, username: "mia", nickname: "Mia", message: "hello <b>you</b>", avatar_url: "", language: "en", language_name: "English" }, { id: 2, username: "sofia", nickname: "Sofia", message: "hola", translated: "hello", language: "es", language_name: "Spanish", avatar_url: "" }], ...more };
  say.answer = async (url, body, method) => {
    if (say.gone) throw new Error("gone");
    const at = url.split("?")[0];
    calls.push([method, at, body === undefined ? [] : Object.keys(body)]);
    if (say.away) return { success: false, status: 401, error: "" };
    if (say.refuse[at]) return { success: false, error: say.refuse[at] };
    if (at === "/api/status") return { state: "connected", username: "me", error: "", began: 1797999000, stats: { viewers: 12, peak_viewers: 40, likes: 900, diamonds: 50, followers: 3, gifts: 4, shares: 1, subscribers: 0 } };
    if (at === "/api/timer") return { timer: { remaining: 90, running: false, server_time: 1798000000, ends_at: 0 } };
    if (at === "/api/goals") return { goals: [{ id: 1, name: "Roses", current_value: 5, target_value: 10, active: true }] };
    if (at === "/api/chat") return { messages: [...say.chat].reverse() };
    if (at === "/api/events") return { events: [] };
    if (at === "/api/music") return { queue: say.songs, playback_state: "playing", settings: { enabled: true, volume: 60, here: true }, where: "songs", stuck: false, spotify: say.spotify, position: { song: 4, position: 10, duration: 100, blocked: false } };
    if (at === "/api/search") return { results: [{ video_id: "zzz", title: "Found", channel: "C", duration: 60, thumbnail_url: "", platform: "youtube", secret: "x" }] };
    if (at === "/api/add_manual") return { id: 9, title: "Found" };
    if (at === "/api/actions") return { rules: say.rules };
    if (at === "/api/giveaway") return { state: say.give, config: {} };
    if (at === "/api/games") return { games: { wingoal: { wins: 2, target: 10 }, poll: { running: true } } };
    if (at === "/api/arcade") return { games: [{ key: "titan", name: "Titan Raid" }, { key: "home", name: "VacuumAdventure" }, { key: "shine", name: "Station Shine" }, { key: "lamp", name: "Lamplighter" }], running: say.running };
    if (at === "/api/play") return { remembered: [] };
    if (at === "/api/play/open") return { window: "app" };
    if (at === "/api/home/places") return { places: [{ deck: "living", picture: "/a.webp" }, { deck: "garden", picture: "/b.webp" }, { deck: "newer", picture: "/c.webp", name: "Newer than the app" }] };
    if (at === "/api/shine/places") return { places: [] };
    if (/^\/api\/(home|shine)\/then$/.test(at)) { say.home = { ...say.home, next: body.deck }; return { state: say.home }; }
    if (/^\/api\/(home|shine)(\/\w+)?$/.test(at)) return { state: say.home, config: {} };
    if (at === "/api/translate/reply") return { reply: { translated: "Hola", language_name: "Spanish" } };
    if (at === "/companion/me") return { name: "iPhone" };
    if (at === "/companion/pair") return {};
    return {};
  };
  return say;
}
async function start(more = {}, options = {}) {
  const said = server(more), before = { code: MISSING.code + (options.code || "") }, shown = scripts(PAGE, /overlay|companion\//);
  const page = open(PAGE, [before, ...shown], said.answer, options);
  page.said = said;
  await page.settle();
  page.socket.connected = true; page.news("connect");
  await page.settle();
  Object.keys(page.socket.on).forEach((name) => events.add(name));
  page.all = (selector) => page.document.querySelectorAll(selector);
  page.press = async (area, label) => {
    const button = page.all((area === "" ? "" : area === "sheet" ? "#sheet " : ".area-" + area + " ") + "button").find((node) => (node.getAttribute("aria-label") || node.textContent) === label && !node.hidden && !node.closest("[hidden]"));
    if (!button) throw new Error("no button " + label + " in " + area);
    page.mouse(button); await page.settle();
    return button;
  };
  page.has = (area, label) => page.all(".area-" + area + " button").some((node) => (node.getAttribute("aria-label") || node.textContent) === label && !node.hidden && !node.closest("[hidden]"));
  page.posts = (url) => page.calls.filter((call) => call.method === "POST" && (!url || call.url === url));
  page.tab = async (name) => { page.mouse(page.all(".tab").find((node) => node.querySelector(".name").textContent === name)); await page.settle(); };
  page.sees = () => page.all("#desk .area").map((node) => node.className.match(/area-(\w+)/)[1]).join();
  page.kept = () => JSON.parse(page.store.get("tiknova_companion") || "{}");
  return page;
}

// ── A phone, upright ─────────────────────────────────────────────────────────
await part(async () => {
  const page = await start(), { $ } = page;
  check("the page starts without an error", page.errors.length === 0, page.errors);
  check("a phone shows one area, and six in the bar", page.sees() === "live" && page.all(".tab").length === 6, page.sees());
  check("the figures of the stream are there", /12/.test($(".hero").textContent) && /900/.test($(".tiles").textContent) && $("#air-word").textContent === "Connected", $("#air-word").textContent);
  check("a goal shows how far it is", /Roses/.test($(".goals").textContent) && $(".goal").querySelector("i").style.width === "50%");
  await page.tab("Chat");
  check("the bar changes the area, and the device remembers it", page.sees() === "chat" && page.kept().tab === "chat", page.kept());
  await page.tab("Music");
  page.news("chat_message", { id: 3, username: "leo", nickname: "Leo", message: "are you there?" });
  check("news in an area that is not in sight is counted in the bar", page.all(".tab.new").length === 1 && page.all(".tab.new")[0].querySelector(".news").textContent === "1");
  await page.tab("Chat");
  check("and gone when it is looked at", page.all(".tab.new").length === 0);
  const again = await start({}, { store: { tiknova_companion: '{"tab":"gone","panes":["chat","chat","no"],"many":7}' } });
  check("a memory that names what is not there does no harm", again.sees() === "live" && again.errors.length === 0, again.errors);
});

// ── Chat ─────────────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"chat"}' } }), { $ } = page, rows = () => page.all(".msg");
  check("a message is text, never markup", rows()[0].querySelector(".said").textContent === "hello <b>you</b>" && rows()[0].querySelector(".said").children.length === 0);
  check("its translation stands under it", rows()[1].querySelector(".translation").textContent === "eshello");
  page.news("chat_translated", { id: 1, translated: "hallo", language: "en", language_name: "English" });
  check("a translation that comes later finds its message", rows()[0].querySelector(".translation").textContent === "enhallo");
  page.mouse(rows()[1].querySelector(".said")); await page.settle();
  check("a touch picks a message to answer", !$(".tray").hidden && /Sofia/.test($(".to").textContent));
  $(".tray").querySelector("input").focus(); page.type("thank you");
  page.news("disconnect"); page.news("connect"); await page.settle();
  check("an answer survives a Wi-Fi that is away for a moment", !$(".tray").hidden && $(".tray").querySelector("input").value === "thank you");
  await page.press("chat", "Say it");
  const sent = page.posts("/api/translate/reply")[0];
  check("the answer goes to this viewer in their language", sent && sent.body.text === "thank you" && sent.body.username === "sofia" && sent.body.language === "es", sent);
  check("and the field is empty for the next one", $(".tray").querySelector("input").value === "");
  page.said.refuse["/api/translate/reply"] = "No translator is set up.";
  $(".tray").querySelector("input").focus(); page.type("see you"); await page.press("chat", "Say it");
  check("an answer that failed is not lost, and it says why", $(".tray").querySelector("input").value === "see you" && /No translator/.test($("#word").textContent), $("#word").textContent);
  await page.press("chat", "Ignore this viewer");
  check("ignoring somebody asks first", page.posts("/api/ignored").length === 0 && /Are you sure/.test($(".tools").textContent));
  await page.pass(200); await page.press("chat", "Are you sure?");
  check("a double tap does not count as yes", page.posts("/api/ignored").length === 0);
  await page.pass(500); await page.press("chat", "Are you sure?");
  check("the second touch does it", page.posts("/api/ignored").length === 1 && page.posts("/api/ignored")[0].body.username === "sofia");
  await page.press("chat", "Off the stream");
  check("a message is taken off the stream by its number", page.posts("/api/chat/remove")[0].body.id === 2);
  page.news("chat_removed", { ids: [2] });
  check("and struck out here", rows()[1].classList.contains("gone") && !rows()[0].classList.contains("gone"));
});

// ── Activity ─────────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"activity"}' } });
  ["gift", "follow", "share", "subscribe"].forEach((type, index) => page.news("live_event", { id: index + 1, type, username: "ida", nickname: "Ida", gift: "Rose", count: 3, diamonds_total: 3, created_at: "2026-12-25T20:00:00" }));
  await page.settle();
  check("gifts, follows, shares and subscribers are listed", (page.$(".area-activity").textContent.match(/Ida/g) || []).length === 4 && /Rose/.test(page.$(".area-activity").textContent), page.$(".area-activity").textContent.slice(0, 200));
});

// ── Music ────────────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"music"}' } }), { $ } = page;
  check("what plays, and what waits", /One/.test($(".song-now").textContent) && page.all(".song").length === 2 && /0:10 \/ 1:40/.test($(".time").textContent), $(".song-now").textContent);
  await page.press("music", "Pause");
  check("pause", page.posts("/api/music/pause").length === 1);
  page.news("queue_update", { queue: SONGS, playback_state: "paused" });
  await page.press("music", "Play");
  check("and on again", page.posts("/api/music/play").length === 1);
  await page.press("music", "Next song"); await page.press("music", "Play next"); await page.press("music", "Remove");
  check("skip, play next and remove name the right song", page.posts("/api/music/skip").length === 1 && JSON.stringify(page.posts("/api/action").map((call) => call.body)) === '[{"action":"first","id":6},{"action":"remove","id":5}]', page.posts("/api/action"));
  await page.press("music", "Play now");
  check("a song of the list plays at once", page.posts("/api/music/play_now")[0].body.value === 5);
  const slider = $(".volume").querySelector("input");
  slider.focus(); page.write("30"); await page.pass(300);
  check("the volume follows the finger", page.posts("/api/songs/config")[0].body.volume === 30);
  page.news("music_settings", { enabled: true, volume: 60, here: true });
  check("news from the computer does not pull it out from under the finger", slider.value === "30");
  await page.pass(2000); page.news("music_settings", { enabled: true, volume: 60, here: true });
  check("later it does follow", slider.value === "60", slider.value);
  $(".area-music form input").focus(); page.write("moon"); await page.press("music", "Search"); await page.press("music", "Add to the queue");
  check("a song that was found is added, and only with its named fields", page.posts("/api/add_manual").length === 1 && !("secret" in page.posts("/api/add_manual")[0].body), page.posts("/api/add_manual"));
  await page.press("music", "Viewers may request songs");
  check("requests can be switched off", page.posts("/api/songs/config").at(-1).body.enabled === false);
  page.news("spotify_state", { running: true, can: ["play", "pause", "next", "previous", "volume"], playing: true, title: "Song", artist: "Artist", volume: 20, position: 1, duration: 10 });
  await page.press("music", "Spotify"); await page.press("music", "Pause"); await page.press("music", "Next song"); await page.press("music", "Previous song");
  check("Spotify has buttons of its own", ["pause", "next", "previous"].every((what) => page.posts("/api/spotify/" + what).length === 1));
  slider.focus(); page.write("44"); await page.pass(300);
  check("and its own volume", page.posts("/api/spotify/volume")[0].body.value === 44);
});

// ── Controls ─────────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"controls"}' } }), { $ } = page;
  const button = await page.press("controls", "Confetti");
  check("a rule is a button, and shows that it worked", page.posts("/api/actions/1/run").length === 1 && button.classList.contains("done"));
  page.said.refuse["/api/actions/2/run"] = "The sound file is missing.";
  const bad = await page.press("controls", "Applause");
  check("one that fails says so on itself and in words", bad.classList.contains("failed") && /sound file is missing/.test($("#word").textContent));
  const same = page.all(".own button")[0];
  page.news("setup_loaded"); await page.settle();
  check("rules that did not change keep their buttons", page.all(".own button")[0] === same);
  check("the timer shows the time that is left", $(".part .clock").textContent === "00:01:30", $(".part .clock").textContent);
  await page.press("controls", "Start"); await page.press("controls", "+5 min");
  check("it can be started and lengthened", page.posts("/api/timer/start").length === 1 && page.posts("/api/timer/add")[0].body.seconds === 300);
  page.news("timer_updated", { remaining: 60, running: true, server_time: 1798000000, ends_at: 1798000060 });
  await page.press("controls", "Pause"); await page.press("controls", "Reset");
  check("resetting it asks first", page.posts("/api/timer/pause").length === 1 && page.posts("/api/timer/reset").length === 0);
  check("a giveaway that is not running can only be opened", page.has("controls", "Open the giveaway") && !page.has("controls", "Draw the winners"));
  await page.press("controls", "Open the giveaway");
  page.news("giveaway_updated", { state: { phase: "open", count: 3, left: 30, prize: "A mug", winners: [] } });
  check("one that is open can be closed and drawn", page.has("controls", "Close the entries") && page.has("controls", "Draw the winners") && /3 entrants/.test($(".area-controls").textContent));
  await page.press("controls", "Draw the winners");
  page.news("giveaway_updated", { state: { phase: "draw", count: 3, left: null, prize: "A mug", winners: [{ nickname: "Ida", status: "drawn", avatar_url: "" }] } });
  check("the winner is not told before the wheel has", !/Ida/.test($(".winners").textContent));
  page.news("giveaway_updated", { state: { phase: "done", count: 3, left: null, prize: "A mug", winners: [{ nickname: "Ida", status: "confirmed", avatar_url: "" }] } });
  check("and then with the name", /Ida/.test($(".winners").textContent));
  for (const label of ["Spin the wheel", "Stop speech", "Skip sound", "One more", "One less"]) await page.press("controls", label);
  check("wheel, sounds and wins", page.posts("/api/wheel/spin").length + page.posts("/api/audio/clear").length + page.posts("/api/audio/skip").length === 3 && page.posts("/api/games/wingoal/add").map((call) => call.body.amount).join() === "1,-1");
  await page.press("controls", "Stop");
  check("a poll that runs is ended by the same button", page.posts("/api/games/poll/stop").length === 1);
  for (const [key, names] of Object.entries({ titan: ["Titan rally"], comet: ["Start comet race", "Boost my comet"], treasure: ["Fill dig energy"], skyline: ["Send a storm"], quiz: ["Start a quiz round"], island: ["Send the island wave"], drift: ["Steer left", "Steer right"],
    guard: ["Call the next wave", "Repair the gate"], stardrop: ["Star Drop bonus round"], pond: ["Feeding frenzy", "Change the pond's weather"], lamp: ["Fire the flare", "Break the ice"], versus: ["1", "7"] })) {
    page.said.running = { key, name: key }; page.news("arcade_changed"); await page.settle();
    const before = page.posts().length;
    for (const name of names) await page.press("controls", name);
    check("the buttons of the game that runs: " + key, page.posts().length === before + names.length);
  }
  page.said.running = null; page.news("arcade_changed"); await page.settle();
  check("no game, no buttons for it", !page.has("controls", "1"));
});

// ── Games ────────────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"games"}' } }), { $ } = page, order = () => page.posts().map((call) => call.url.replace("/api/", "") + " " + JSON.stringify(call.body));
  check("a level has the name it has in the dashboard, a newer one its own", /Garden/.test($(".levels").textContent) && /Newer than the app/.test($(".levels").textContent), $(".levels").textContent);
  await page.press("games", "Start playing");
  check("starting switches the game on and opens its window", order().join(" · ") === 'home/config {"enabled":true} · play/open {"game":"home","shape":"landscape"}', order());
  page.said.home = round(); page.said.running = { key: "home", name: "VacuumAdventure" }; await page.pass(1600);
  check("it finds out that the window is there", /60% clean · 1:05/.test($(".playing").textContent) && page.has("games", "To the game"), $(".playing").textContent);
  page.mouse(page.all(".level")[1]); await page.settle();
  check("a level says what it costs to change now", /Running now: Living room/.test($("#sheet").textContent), $("#sheet").textContent);
  const before = page.posts().length;
  await page.press("sheet", "Play here now");
  check("and asks a second time, as the round is lost", page.posts().length === before);
  await page.press("sheet", "Play it next");
  check("it can be the next one instead", page.posts("/api/home/then")[0].body.deck === "garden" && /Garden/.test($(".later").textContent) && $("#cover").hidden);
  await page.press("games", "Do not play it next");
  check("and that can be taken back", page.posts("/api/home/then")[1].body.deck === "" && /The chat votes/.test($(".later").textContent));
  page.mouse(page.all(".level")[1]); await page.settle();
  await page.press("sheet", "Play here now"); await page.pass(500); await page.press("sheet", "Are you sure?");
  check("the second touch goes there", page.posts("/api/home/play")[0].body.deck === "garden" && page.posts("/api/play/open").at(-1).body.shape === "front", page.posts("/api/play/open"));
  await page.press("games", "Deep breath"); await page.press("games", "On to the next level");
  check("skipping a round asks, a deep breath does not", page.posts("/api/home/pulse").length === 1 && page.posts("/api/home/new").length === 0);
  await page.press("games", "Arcade"); await page.press("games", "Start");
  check("an Arcade game is switched on", page.posts("/api/titan/config")[0].body.enabled === true && !/VacuumAdventure/.test($(".arcade").textContent));
  page.said.running = { key: "lamp", name: "Lamplighter" }; page.news("arcade_changed"); await page.settle();
  await page.press("games", "Open"); await page.press("games", "Stop");
  check("one with a window can be opened, and every one stopped", page.posts("/api/play/open").at(-1).body.game === "lamp" && page.posts("/api/lamp/config")[0].body.enabled === false);
});

// ── A tablet ─────────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { code: "BROAD = true; innerWidth = 1180; innerHeight = 820;" }), { $ } = page;
  check("a tablet shows two areas beside each other", page.sees() === "chat,live", page.sees());
  page.mouse($("#split")); await page.settle();
  check("or three, and remembers it", page.sees() === "chat,live,activity" && page.kept().many === 3);
  page.mouse(page.all(".pick")[0]); await page.settle(); await page.press("sheet", "Music");
  check("the streamer says what stands where", page.sees() === "music,live,activity" && page.kept().panes[0] === "music", page.sees());
  page.mouse(page.all(".pick")[0]); await page.settle(); await page.press("sheet", "Live");
  check("one that stands somewhere else changes places", page.sees() === "live,music,activity", page.sees());
  const small = await start({}, { code: "BROAD = true; innerWidth = 740; innerHeight = 360;", store: { tiknova_companion: '{"many":3}' } });
  check("a small phone sideways has room for two", small.sees() === "chat,live" && small.$("#split").hidden, small.sees());
});

// ── The connection, and this device ──────────────────────────────────────────
await part(async () => {
  const page = await start(), { $ } = page;
  check("nothing is said while all is well", $("#away").hidden);
  page.socket.connected = false; page.said.gone = true; page.news("disconnect"); await page.pass(1000);
  check("a blink is not worth a word", $("#away").hidden);
  await page.pass(3000);
  check("a lost connection is told", !$("#away").hidden && /not answering/.test($("#away").textContent) && $("#air-word").textContent === "No connection", $("#air-word").textContent);
  await page.pass(30000);
  check("and after a while what to look for", /same Wi-Fi/.test($("#away").textContent) && /scan it/.test($("#away").textContent));
  page.said.gone = false; page.socket.connected = true; page.news("connect"); await page.pass(1000);
  check("it goes on by itself when the computer is back", $("#away").hidden && $("#air-word").textContent === "Connected", $("#air-word").textContent);
  page.mouse($("#gear")); await page.settle(); await page.press("sheet", "Disconnect this device"); await page.pass(500); await page.press("sheet", "Are you sure?");
  check("a device can let go by itself", page.posts("/companion/leave").length === 1 && page.window.WENT[0] === "/companion");
  const other = await start();
  other.said.away = true; other.socket.connected = false; other.news("disconnect"); await other.pass(500);
  check("a device that was removed goes to the door and is told why", other.window.WENT[0] === "/companion" && other.window.sessionStorage.getItem("tiknova_removed") === "1");
});

// ── The page that asks for the code ──────────────────────────────────────────
await part(async () => {
  const door = async (hash, answers, code = "") => {
    const asked = { me: 0, pair: [] };
    const page = open(DOOR, [{ code: MISSING.code + code }, ...scripts(DOOR, /companion\//)], async (url, body, method) => {
      calls.push([method, url, body === undefined ? [] : Object.keys(body)]);
      if (url === "/companion/me") return answers.known && asked.me++ >= answers.known - 1 ? {} : { success: false, status: 401 };
      asked.pair.push(body); return answers.pair || {};
    }, { hash });
    page.asked = asked;
    await page.settle();
    return page;
  };
  let page = await door("#abcd2345", { known: 2 });
  check("the code of the QR code is used by itself", page.asked.pair.length === 1 && page.asked.pair[0].code === "ABCD-2345" && page.window.WENT.join() === "/companion", page.asked);
  check("and taken out of the address", page.window.location.hash === "");
  page = await door("", { known: 1 });
  check("a device that is known goes straight in", page.window.WENT.join() === "/companion" && page.asked.pair.length === 0);
  page = await door("", { pair: { success: false, error: "This code is not right." } });
  page.$("#code").focus(); page.write("abc"); page.mouse(page.$("#go")); await page.settle();
  check("half a code is not sent", page.asked.pair.length === 0 && /eight/.test(page.$("#said").textContent));
  page.$("#code").focus(); page.write("wxyz 6789"); page.mouse(page.$("#go")); await page.settle();
  check("a typed one is, and a wrong one is told", page.asked.pair[0].code === "WXYZ-6789" && /not right/.test(page.$("#said").textContent) && page.window.WENT.length === 0 && !page.$("#go").disabled, page.$("#said").textContent);
  page = await door("#ABCD2345", {});
  check("a browser that keeps no cookies is told, not sent round in circles", /cookies/.test(page.$("#said").textContent) && page.window.WENT.length === 0);
  check("a new device reads nothing of a removal", page.$("#removed").hidden);
  page = await door("", {}, 'sessionStorage.setItem("tiknova_removed", "1");');
  check("a removed one does, once", !page.$("#removed").hidden && page.window.sessionStorage.getItem("tiknova_removed") === null);
});

// ── The dashboard ────────────────────────────────────────────────────────────
await part(async () => {
  const state = { on: false, problem: "", address: "", port: 0, code: false, system: "win32", devices: [], addresses: [{ address: "192.168.1.5", card: "Wi-Fi", virtual: false }, { address: "10.8.0.2", card: "tun0", virtual: true }] };
  const VERSION = DASHBOARD.match(/data-version="([^"]+)"/)[1], sent = [];
  const page = open(DASHBOARD, [{ code: "Date.now = () => 1798000000000 + performance.now();" }, ...scripts(DASHBOARD, /speaker|dashboard\//)], async (url, body, method) => {
    if (method === "POST" && url.startsWith("/api/companion")) sent.push([url.replace("/api/companion/", ""), body]);
    if (url === "/api/companion/config") Object.assign(state, body.on === false ? { on: false, address: "", port: 0, code: false } : { on: true, address: body.address || "192.168.1.5", port: 5050 });
    if (url === "/api/companion/code") { state.code = true; return { rows: ["101", "010", "111"], code: "ABCD-2345", address: "http://192.168.1.5:5050", seconds: 300 }; }
    if (url === "/api/companion/remove") state.devices = [];
    if (url.startsWith("/api/companion")) return structuredClone(state);
    if (url === "/api/app") return { version: VERSION, started_at: 1 };
    if (url === "/api/worldclock") return { config: { places: [], on_live: true }, hours: [], languages: [], most: 12 };
    if (url === "/api/stats") return { stats: { leaders: {} }, gifts: {}, lastx: {} };
    return { state: "idle", error: "", username: "me", clients: {}, events: [], messages: [], rules: [], goals: [], queue: [], config: {}, voices: [], languages: [], update: { available: false }, presets: [], settings: {} };
  }, { store: { tiknova_welcome_seen: "1" }, hash: "#companion" }), { $ } = page, hidden = (id) => $(id).classList.contains("hidden");
  page.window.TN.start(); await page.settle();
  page.socket.connected = true; page.news("connect"); await page.settle();
  const press = async (action) => { page.mouse($('[data-action="companion.' + action + '"]')); await page.settle(); }, yes = async () => { page.mouse($("#confirm-ok")); await page.settle(); };
  check("off, the dashboard says what switching on means, and what Windows asks", !hidden("#companion-off") && hidden("#companion-on") && page.document.querySelectorAll('#companion-off [data-system]').filter((node) => !node.classList.contains("hidden")).map((node) => node.dataset.system).join() === "win32");
  await press("on");
  check("switching on shows a code at once", sent.map((one) => one[0]).join() === "config,code" && !hidden("#companion-code") && $("#companion-typed").textContent === "ABCD-2345" && $("#companion-address").textContent === "http://192.168.1.5:5050", sent);
  const path_ = $("#companion-qr").querySelectorAll("path")[1].getAttribute("d");
  check("the QR code has its light edge", $("#companion-qr").querySelector("svg").getAttribute("viewbox") === "0 0 11 11" && path_ === "M4 4h1v1h-1zM6 4h1v1h-1zM5 5h1v1h-1zM4 6h3v1h-3z", path_);
  check("several networks can be chosen from", !hidden("#companion-networks") && $("#companion-network").querySelectorAll("option").length === 2 && $("#companion-network").value === "192.168.1.5");
  await page.pass(60000);
  check("it says how long the code is good", /4:00/.test($("#companion-left").textContent), $("#companion-left").textContent);
  state.code = false; state.devices = [{ id: "a1", name: "Android phone 2", added: 1, seen: 1798000000, here: true }];
  page.news("companion_updated", structuredClone(state)); await page.settle();
  check("a code that was used is gone, and the device is listed", hidden("#companion-code") && $("#companion-qr").textContent === "" && /Android phone 2/.test($("#companion-devices").textContent) && /Connected now/.test($("#companion-devices").textContent), $("#companion-devices").textContent);
  await press("code"); await page.pass(301000);
  check("one that ran out is taken away", hidden("#companion-code") && !hidden("#companion-show"));
  await press("remove");
  check("removing a device asks, by its name", /Android phone 2/.test($("#confirm-title").textContent) && sent.at(-1)[0] !== "remove");
  await yes();
  check("and then does it", sent.at(-1)[0] === "remove" && sent.at(-1)[1].id === "a1" && /No device/.test($("#companion-devices").textContent), sent.at(-1));
  await press("off");
  check("switching off closes everything", sent.at(-1)[1].on === false && !hidden("#companion-off") && hidden("#companion-on") && hidden("#companion-help"));
  check("the dashboard has no error from it", !page.errors.some((line) => /companion/.test(line)), page.errors.slice(0, 3));
});

console.log("CALLS " + JSON.stringify([...new Set(calls.map((call) => JSON.stringify(call)))].map((call) => JSON.parse(call))));
console.log("EVENTS " + JSON.stringify([...events]));
process.exit(failed ? 1 : 0);
