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

const SEEN = { enabled: true, volume: 60, here: true, answer: true, answer_added: false, show_next: true, show_answers: false, look: "modern", look_next: "", look_answers: "gold" };      // the settings of the songs a device knows
const RULES = [{ id: 1, name: "Confetti", enabled: true }, { id: 2, name: "Applause", enabled: false }];
const SONGS = [{ id: 4, video_id: "aaa", title: "One", channel: "C", duration: 100, requester: "mia", platform: "youtube", is_playing: true, thumbnail_url: "" },
  { id: 5, video_id: "bbb", title: "Two", channel: "C", duration: 100, requester: "leo", platform: "youtube", is_playing: false, thumbnail_url: "" }, { id: 6, video_id: "ccc", title: "Three", channel: "C", duration: 100, requester: "ida", platform: "youtube", is_playing: false, thumbnail_url: "" }];
const round = (more) => ({ enabled: true, open: true, phase: "play", deck: "living", begun: true, next: "", stay: "", after: "vote", total: 1000, dirt: 400, elapsed: 65, ready: true, ...more });
const TRACK = (letter, title) => ({ video_id: "spotify:track:" + letter.repeat(22), platform: "spotify", title, channel: "Artist", duration: 200, thumbnail_url: "https://i.scdn.co/image/" + letter });
const PLAYED = Array.from({ length: 45 }, (_none, n) => ({ id: 100 - n, video_id: "old" + n + "xxxx", title: "Old " + n, requester: n ? "v" + n : "", channel: "C", duration: 90, platform: "youtube", thumbnail_url: "", played_at: n < 2 ? new Date(1798000000000 - n * 60000).toISOString() : "2026-11-05T20:00:00Z" }));
function server(more = {}) {
  const sets = [["busy", "", 1, 29999], ["even", "", 1, 2150], ["earn", "", 5, 5000], ["big", "", 30, 29999], ["0a1b2c3d", "Friday <b>night</b>", 5, 5], ["1b2c3d4e", "Nobody knows", 0, 0]].map(([id, name, least, most]) => ({ id, name, least, most }));
  const say = { together: true, gifts: Object.fromEntries(["home", "shine", "lamp"].map((game) => [game, { preset: "busy", changed: false, mixture: false, sets: structuredClone(sets) }])), gone: false, away: false, home: round({ enabled: false, open: false, begun: false }), running: null, rules: RULES, songs: SONGS, played: PLAYED, spotify: { running: false, can: [] }, give: { phase: "idle", count: 0, left: null, winners: [] }, spins: { count: 0, left_over: 0, names: [] }, refuse: {}, reply: {}, speaks: { mia: "en", sofia: "es" },
    answers: { my_language: "en", my_language_name: "English", chat: false, autocorrect: true, reply_speak: true, reply_show: false, voices: {} },
    speech: { enabled: false, voice: "en_us_001", volume: 80, permissions: "everyone", read_name: true, random_voice: false, read_translation: false }, clocks: { places: [{ zone: "Europe/Berlin", country: "DE", main: true }, { zone: "Asia/Tokyo", country: "JP", main: false }], on_live: true }, chat: [
    { id: 1, username: "mia", nickname: "Mia", message: "hello <b>you</b>", avatar_url: "", language: "en", language_name: "English" }, { id: 2, username: "sofia", nickname: "Sofia", message: "hola", translated: "hello", language: "es", language_name: "Spanish", avatar_url: "" }], ...more };
  say.answer = async (url, body, method) => {
    if (say.gone) throw new Error("gone");
    const at = url.split("?")[0];
    calls.push([method, at, body === undefined ? {} : body]);
    if (say.away) return { success: false, status: 401, error: "" };
    if (say.slow) await say.slow[at];                        // an answer that waits until the check lets it go
    if (say.refuse[at]) return { success: false, error: say.refuse[at] };
    if (at === "/api/status") return { state: "connected", username: "me", error: "", began: 1797999000, stats: { viewers: 12, peak_viewers: 40, likes: 900, diamonds: 50, followers: 3, gifts: 4, shares: 1, subscribers: 0 }, ...say.status };
    if (at === "/api/stats") return { stats: {}, gifts: {}, match: structuredClone(say.match || null) };
    if (at === "/api/gifts/choice" || at === "/api/gifts/choose") {
      const game = body ? body.game : new URLSearchParams(url.split("?")[1]).get("game"), one = say.gifts[game];
      if (body) { if (!one.sets.some((set) => set.id === body.id)) return { success: false, error: "There is no preset with that name." }; for (const key of say.together ? Object.keys(say.gifts) : [game]) Object.assign(say.gifts[key], { preset: body.id, changed: false, mixture: false }); }
      return { game, all: say.together, ...structuredClone(one) };
    }
    if (at === "/api/timer") return { timer: { remaining: 90, running: false, server_time: 1798000000, ends_at: 0 } };
    if (at === "/api/goals") return { goals: [{ id: 1, name: "Roses", current_value: 5, target_value: 10, active: true }] };
    if (at === "/api/chat") {
      const asked = new URLSearchParams(url.split("?")[1]), before = Number(asked.get("before")), word = (asked.get("search") || "").toLowerCase(), limit = Number(asked.get("limit"));
      const all = [...say.chat].reverse().filter((one) => (!before || one.id < before) && (!word || (one.nickname + " " + one.message).toLowerCase().includes(word)) && (!asked.get("commands_only") || one.is_command));
      return { messages: structuredClone(all.slice(0, limit)), more: all.length > limit };
    }
    if (at === "/api/events") return { events: structuredClone(say.events || []) };
    if (at === "/api/ignored") {
      if (method === "POST") say.ignored = (say.ignored || []).filter((one) => one.username !== body.username).concat(body.remove ? [] : [{ username: body.username, nickname: body.nickname }]);
      return { viewers: structuredClone(say.ignored || []) };
    }
    if (at === "/api/stats/gifts") return structuredClone(say.given || { gifts: 0, coins: 0, viewers: 0, entries: 0, each: [], by_viewer: [], by_gift: [] });
    if (at === "/api/stats/followers") return { total: 3, viewers: [{ username: "leo", nickname: "Leo", avatar_url: "", created_at: "2026-12-25T20:00:00Z" }, { username: "ida", nickname: "Ida", avatar_url: "", created_at: "2026-12-25T19:00:00Z" }] };
    if (at === "/api/stats/top") { const asked = new URLSearchParams(url.split("?")[1]), top = say.top || {}; return { by: asked.get("by"), known: 0, total: 0, recent: [], ...top, viewers: (top.viewers || []).slice(0, Number(asked.get("limit"))) }; }
    if (at === "/api/music") return { queue: say.songs, playback_state: "playing", settings: { ...SEEN, ...say.seen }, where: "songs", stuck: false, left: say.left || 0, spotify: say.spotify, position: { song: 4, position: 10, duration: 100, blocked: false } };
    if (at === "/api/search") return { results: [{ video_id: "dQw4w9WgXcQ", title: "Found", channel: "C", duration: 60, thumbnail_url: "", platform: "youtube", secret: "x" }] };
    if (at === "/api/add_manual") return { id: 9, title: "Found" };
    if (at === "/api/spotify/search") return { results: say.hits || [TRACK("A", "Moon"), { ...TRACK("B", "An album"), video_id: "spotify:album:" + "B".repeat(22) }] };
    if (at === "/api/spotify/browse") return /what=playlists/.test(url) ? { playlists: say.lists || [{ uri: "spotify:playlist:" + "L".repeat(22), title: "Evening" }] } : { queue: say.next || [{ ...TRACK("C", "By hand"), queued: true }, { ...TRACK("D", "From the list"), queued: false }] };
    if (at === "/api/history") { const asked = new URLSearchParams(url.split("?")[1]), all = say.played.filter((song) => (song.title + song.requester).toLowerCase().includes(asked.get("search"))), size = Number(asked.get("limit")), from = (Number(asked.get("page")) - 1) * size; return { total: all.length, history: all.slice(from, from + size) }; }
    if (at === "/api/history/readd") return { title: "Again" };
    if (at === "/api/actions") return { rules: say.rules };
    if (at === "/api/giveaway") return { state: say.give, config: {} };
    if (at === "/api/wheel") return { spinning: false, waiting: structuredClone(say.spins) };
    if (/^\/api\/wheel\/waiting\//.test(at)) { say.spins = { ...say.spins, count: at.endsWith("spin") ? say.spins.left_over : 0, left_over: 0, names: [] }; return { waiting: structuredClone(say.spins) }; }
    if (at === "/api/timer/add") return { timer: { remaining: 90 + body.seconds, running: false, server_time: 1798000000, ends_at: 0, added: say.full ? 0 : body.seconds } };
    if (at === "/api/goals/1/change") return { goal: { id: 1, name: "Roses", current_value: body.mode === "add" ? 6 : 4, target_value: 10, active: true } };
    if (at === "/api/games") return { games: say.small || { wingoal: { wins: 2, target: 10 }, poll: { running: true } } };
    if (at === "/api/arcade") return { games: [{ key: "titan", name: "Titan Raid" }, { key: "home", name: "VacuumAdventure" }, { key: "shine", name: "Station Shine" }, { key: "lamp", name: "Lamplighter" }], running: say.running };
    if (at === "/api/play") return { remembered: [] };
    if (at === "/api/play/open") return { window: "app" };
    if (at === "/api/home/places") return { places: [{ deck: "living", picture: "/a.webp" }, { deck: "garden", picture: "/b.webp" }, { deck: "newer", picture: "/c.webp", name: "Newer than the app" }] };
    if (at === "/api/shine/places") return { places: [] };
    if (/^\/api\/(home|shine)\/then$/.test(at)) { say.home = { ...say.home, ...(body.deck === "tour" ? { next: "", stay: "", after: "vote" } : { next: body.deck }) }; return { state: say.home }; }
    if (/^\/api\/(home|shine)(\/\w+)?$/.test(at)) return { state: say.home, config: {} };
    if (at === "/api/translate/config") { if (method === "POST") Object.assign(say.answers, body); return { config: { ...say.answers }, languages: [["en", "English"], ["es", "Spanish"], ["fr", "French"]].map(([code, name]) => ({ code, name })) }; }
    if (at === "/api/translate/voice") { say.answers.voices = { ...say.answers.voices, [body.language]: body.voice }; return { config: { ...say.answers } }; }
    if (at === "/api/tts/voices") return { voices: [["en_us_001", "English (US) - Female 1", "English", "en-US"], ["edge:en-GB-SoniaNeural", "Sonia - English (United Kingdom)", "Microsoft", "en-GB"], ["es_002", "Spanish - Male", "Spanish", "es-ES"], ["edge:es-ES-ElviraNeural", "Elvira - Spanish (Spain)", "Microsoft", "es-ES"]].map(([id, label, group, locale]) => ({ id, label, group, locale })) };
    if (at === "/api/tts/config") { if (method === "POST") Object.assign(say.speech, body); return { config: { ...say.speech } }; }
    if (at === "/api/worldclock") return { config: structuredClone(say.clocks), hours: say.hours || [], languages: [{ language: "de", viewers: 7 }], most: 12 };
    if (at === "/api/worldclock/config") { say.clocks.on_live = body.on_live; return { config: structuredClone(say.clocks) }; }
    if (at === "/api/worldclock/place") {
      const { zone, country, main, remove } = body, there = say.clocks.places.findIndex((one) => one.zone === zone);
      if (remove) say.clocks.places.splice(there, 1); else if (there < 0) say.clocks.places.push({ zone, country, main }); else say.clocks.places[there] = { zone, country, main };
      return { config: structuredClone(say.clocks) };
    }
    if (at === "/api/translate/language") { const code = say.speaks[new URLSearchParams(url.split("?")[1]).get("username")] || ""; return { language: code, language_name: code }; }
    if (at === "/api/translate") return { translated: body.target === "en" ? "I love it" : "Hola a todos", corrected: body.mine && say.answers.autocorrect && /teh/.test(body.text) ? body.text.replace("teh", "the") : "", language: body.target === "en" ? "fr" : "en", language_name: body.target === "en" ? "French" : "English" };
    if (at === "/api/translate/reply") return { reply: { translated: "Hola", language_name: "Spanish", corrected: "", spoken: say.answers.reply_speak, shown: say.answers.reply_show, ...say.reply } };
    if (at === "/companion/me") return { name: "iPhone" };
    if (at === "/companion/pair") return {};
    return {};
  };
  return say;
}
async function start(more = {}, options = {}) {
  const said = server(more), before = { code: MISSING.code + (options.code || "") }, shown = scripts(PAGE, /overlay|worldclock|gift_sets|companion\//);
  const page = open(PAGE, [before, ...shown], said.answer, options);
  page.said = said;
  if (!options.quick) await page.settle();                   // quick: the connection stands before the first answer is here, as on a phone in the same room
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
  page.tab = async (name) => {
    const one = page.all(".tab").find((node) => node.querySelector(".name").textContent === name);
    page.mouse(one || page.all(".tab").at(-1)); await page.settle();
    if (!one) await page.press("sheet", name);
  };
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

// ── Live: the match ──────────────────────────────────────────────────────────
const MATCH = (more) => ({ sides: [{ people: [{ name: "Nova", avatar_url: "" }], points: 1480 }, { people: [{ name: "Luna <b>x</b>", avatar_url: "https://p16.tiktokcdn.com/luna.jpg" }], points: 390 }], left: 100.4, most: 299, bonus: null, over: false, result: "", ...more });
await part(async () => {
  const page = await start({}, { code: "var JUMP = 0; { const real = Date.now; Date.now = () => real() + JUMP; }" }), { $ } = page, box = $(".match"), text = (name) => $(".match ." + name).textContent;
  check("without a match there is nothing", box.hidden && page.calls.filter((call) => call.url === "/api/stats").length === 1);
  page.news("match", MATCH());
  check("it stands above the figures, with names and points", !box.hidden && box.nextElementSibling === $(".hero") && text("names-of.ours") === "Nova" && text("names-of.theirs") === "Luna <b>x</b>" && page.all(".match .points").map((one) => one.textContent).join() === "1,480,390", box.textContent);
  check("a name is text, never markup", !$(".match .names-of b") && $(".match .theirs img").src === "https://p16.tiktokcdn.com/luna.jpg");
  check("the bar shows who leads", page.all(".match .forces i").map((one) => one.style.flexGrow).join() === "1480,390" && $(".match .bonus").hidden);
  check("the time is there", text("left") === "1:41", text("left"));
  page.news("match", MATCH({ left: 300.6 })); check("a match of five minutes begins with 4:59, as on TikTok", text("left") === "4:59", text("left")); await page.pass(1000); check("and stands there until its clock has come so far", text("left") === "4:59", text("left"));
  page.news("match", MATCH());
  await page.pass(30000); check("and runs on without any news", text("left") === "1:11", text("left"));
  const face = $(".match .theirs img"); page.news("match", MATCH({ left: 60, bonus: { times: 2, in: 12 } }));
  check("what comes is said, too", text("bonus") === "x2 in 0:12" && !$(".match .bonus").hidden && !$(".match .bonus").classList.contains("now"), text("bonus"));
  check("a picture stays while the points change", $(".match .theirs img") === face);
  await page.pass(5000); check("with its own seconds", text("bonus") === "x2 in 0:07" && text("left") === "0:55", [text("bonus"), text("left")]);
  page.news("match", MATCH({ left: 40, bonus: { times: 3, for: 20 } })); check("and what counts now", text("bonus") === "x3 for 0:20" && $(".match .bonus").classList.contains("now"), text("bonus"));
  await page.pass(90000); check("no clock runs below nothing", text("left") === "0:00" && text("bonus") === "x3 for 0:00", [text("left"), text("bonus")]);
  for (const [result, said] of [["won", "You won"], ["lost", "You lost"], ["draw", "A draw"], ["", "The match is over"]]) { page.news("match", MATCH({ left: null, over: true, result })); check("the end: " + said, text("left") === said && $(".match .bonus").hidden && box.dataset.end === (result || "over"), text("left")); }
  check("words stand above the pictures, a clock between them", $(".match .sides").classList.contains("above"), $(".match .sides").className); page.news("match", MATCH()); check("the clock comes back between them", !$(".match .sides").classList.contains("above") && !$(".match .left").classList.contains("word"));
  const wide = () => Number($(".match .scores").style["--wide"]), few = wide(); page.news("match", MATCH({ sides: [1284500, 1096300].map((points, n) => ({ people: [{ name: "P" + n, avatar_url: "" }], points })) })); check("numbers get smaller when they are long", few > 4 && few < 6 && wide() > 10 && wide() < 11, [few, wide()]);
  page.news("match", MATCH({ left: 50 })); page.window.JUMP = 40000; await page.pass(1000); check("a phone that puts its time of day right counts on as before", text("left") === "0:49", text("left"));
  page.news("match", MATCH({ left: null, sides: MATCH().sides.map((one) => ({ ...one, points: null })) })); check("what nobody has told is not made up", text("left") === "Match" && page.all(".match .points").every((one) => one.textContent === "–") && page.all(".match .forces i").every((one) => String(one.style.flexGrow) === "1"), box.textContent);
  page.news("match", {}); check("afterwards it is gone again", box.hidden);
  check("nothing broke", !page.errors.length, page.errors);
});
await part(async () => {                                    // one that runs already, a connection that was lost, and somebody who is ignored
  const page = await start({ match: MATCH({ left: 50 }) }, { quick: true }), { $ } = page, box = $(".match"), names = (side) => page.all(".match .names-of." + side + " bdi").map((one) => one.textContent).join("|"), asked = (from) => page.calls.slice(from).filter((call) => call.url === "/api/stats").length;
  check("a match that runs when the page is opened is there", !box.hidden && $(".match .left").textContent === "0:50", box.textContent);
  page.socket.connected = false; page.news("disconnect"); page.said.match = MATCH({ left: 20, bonus: { times: 2, for: 9 } }); await page.pass(4000);
  page.socket.connected = true; page.news("connect"); await page.settle(); check("back after a lost connection it is how it stands now", $(".match .left").textContent === "0:20" && $(".match .bonus").textContent === "x2 for 0:09", box.textContent);
  page.said.match = null; page.news("connect"); await page.settle(); check("or gone, if it ended meanwhile", box.hidden);
  let let_go; page.said.match = MATCH({ left: 30 }); page.said.slow = { "/api/stats": new Promise((done) => { let_go = done; }) };
  page.news("connect"); await page.settle(); page.news("match", MATCH({ left: null, over: true, result: "won" })); let_go(); await page.settle(); check("an answer from before the last news does not turn time back", $(".match .left").textContent === "You won", $(".match .left").textContent);
  page.news("match", MATCH({ sides: [{ people: [{ name: "Nova", avatar_url: "" }, { name: "Friend", avatar_url: "" }], points: 5 }, { people: [{ name: "", avatar_url: "" }, { name: "Luna", avatar_url: "https://a/b.jpg" }], points: 7 }] }));
  check("teams stand together, each with a line of their own, and who has no name is the opponent", names("ours") === "Nova|Friend" && names("theirs") === "Opponent|Luna", $(".match .players").textContent);
  const team = page.said.match = MATCH({ left: 30, sides: [{ people: [{ name: "Nova", avatar_url: "" }], points: 5 }, { people: [{ name: "", avatar_url: "" }, { name: "", avatar_url: "" }], points: 7 }] }); await page.pass(5000); page.news("leaderboard_changed"); await page.pass(1100);
  check("somebody the computer ignores from now on is gone from the bar", names("theirs") === "Opponent|Opponent" && !$(".match .theirs img"), names("theirs"));
  const looked = page.calls.length; page.said.match = { ...team, sides: [team.sides[0], { people: [{ name: "Luna", avatar_url: "" }], points: 7 }] }; for (let n = 0; n < 4; n++) { page.news("leaderboard_changed"); await page.pass(1200); } check("a busy stream does not make it ask all the time", asked(looked) <= 1, asked(looked)); await page.pass(1500); check("until they are not ignored any more", names("theirs") === "Luna", names("theirs"));
  page.said.match = { ...team, left: 12 }; page.document.dispatchEvent(new page.window.Event("visibilitychange")); await page.settle(); check("a phone that was asleep asks how it stands", $(".match .left").textContent === "0:12", $(".match .left").textContent);
  page.news("match", MATCH({ sides: [9, 80, 70, 6].map((points, n) => ({ people: [{ name: "P" + n, avatar_url: "" }], points })) }));
  check("everybody against everybody: the others stand below", page.all(".match .chip").map((one) => one.textContent).join() === "P270,P36" && page.all(".match .forces i").length === 4, page.all(".match .chip").map((one) => one.textContent));
  page.news("match", MATCH({ sides: [["Nova", "Mika", "Kim"], ["Luna"]].map((people) => ({ people: people.map((name) => ({ name, avatar_url: "" })), points: 1 })) })); check("three of a team need the room of the clock", $(".match .sides").classList.contains("above") && page.all(".match .faces.ours > *").length === 3 && page.all(".match .faces > *").every((one) => one.style.width === "36px"));
  await page.pass(5000); const looks = page.calls.length; page.news("match", {}); page.news("leaderboard_changed"); await page.pass(1100); check("without a match nobody is asked about it", !asked(looks));
  check("nothing broke", !page.errors.length, page.errors);
});

// ── Live: the viewers of this stream ─────────────────────────────────────────
await part(async () => {
  const words = { "Too many connections to TikTok in a short time. The next try follows by itself in {0} min.": "Zu oft. In {0} Min. noch einmal.", "Level 2 of 9": "Stufe 2 von 9" };
  const page = await start({}, { language: "de", words }), why = () => page.$(".area-live p.why").textContent, go = async (error) => { page.said.status = { state: "error", error }; page.news("tiktok_status", {}); await page.settle(); };
  await go("Too many connections to TikTok in a short time. The next try follows by itself in 30 min."); check("a reason with a number in it is said in the language of the app", why() === "Zu oft. In 30 Min. noch einmal.", why());
  await go("Level 2 of 9"); check("a number that belongs to the text stays in it", why() === "Stufe 2 von 9", why());
  await go("Nobody 7 knows <b>this</b> {0}"); check("what the words do not have is said as it came", why() === "Nobody 7 knows <b>this</b> {0}", why());
});

await part(async () => {
  const who = (n, more) => ({ username: "v" + n, nickname: "V" + n, avatar_url: "", coins: 5000 - n * 10, likes: n, messages: 1, shares: 0, time: 60 * n, new: n === 1, ...more });
  const page = await start({ top: { viewers: Array.from({ length: 30 }, (_none, n) => who(n + 1)) } }), part_ = page.$(".area-live .part"), rows = () => part_.querySelectorAll(".viewer"), seen = (node) => !node.closest("[hidden]");
  const asked = () => page.calls.filter((call) => /^\/api\/stats\/top/.test(call.url)).map((call) => call.url);
  check("messages have a tile of their own", (page.news("stats", { messages: 77 }), page.all(".area-live .tile").some((node) => node.textContent === "77Messages")));
  check("the viewers who gave most are listed, the first ten", asked().join() === "/api/stats/top?by=coins&limit=11" && rows().length === 10 && /^1VV1new4,990$/.test(rows()[0].textContent), [asked(), rows()[0].textContent]);
  const first = rows()[0];
  let moved = 0; const list = page.$(".people"), plain = list.replaceChildren; list.replaceChildren = function (...nodes) { moved++; plain.apply(this, nodes); };
  page.news("leaderboard_changed"); page.news("stats", { likes: 901 }); await page.pass(4000);
  check("news do not make it ask all the time", asked().length === 1, asked());
  page.said.top.viewers[0].coins = 6000; await page.pass(7000);
  check("it asks again after ten seconds, and a row stays the same row", asked().length === 2 && rows()[0] === first && moved === 0 && /6,000$/.test(first.textContent), [asked().length, moved, first.textContent]);
  await page.pass(15000); check("without news it rests", asked().length === 2, asked().length);
  await page.pass(16000); check("and looks again after half a minute", asked().length === 3, asked().length);
  const thirty = page.said.top.viewers; page.said.top.viewers = thirty.slice(0, 10); page.news("leaderboard_changed"); await page.pass(11000);
  check("exactly ten are all of them", rows().length === 10 && !page.has("live", "Load more"));
  page.said.top.viewers = thirty; page.news("leaderboard_changed"); await page.pass(11000);
  await page.press("live", "Load more");
  check("more of them with a touch", asked().at(-1).endsWith("by=coins&limit=100") && rows().length === 30 && !page.has("live", "Load more"), asked().at(-1));
  await page.press("live", "Time here");
  check("another choice asks at once, and the device remembers it", asked().at(-1) === "/api/stats/top?by=time&limit=11" && page.kept().rank === "time" && /1 min$/.test(rows()[0].textContent), [asked().at(-1), rows()[0].textContent]);
  page.said.top = { known: 2, total: 40, viewers: [who(1, { time: 3900, ago: 20, sign: "like" }), who(2, { ago: null, sign: "" })], recent: [who(3, { ago: 900, sign: "chat" })] };
  await page.press("live", "Here now");
  check("who is here, and what they did last", /V1newliked · just now1:05 h/.test(rows()[0].textContent) && /in TikTok's own viewer list/.test(rows()[1].textContent) && /40 are watching, 2 of them/.test(part_.textContent), part_.textContent);
  check("who went quiet is folded away", rows().length === 2 && page.has("live", "Recently here1"));
  await page.press("live", "Recently here1");
  check("and shown with a touch", rows().length === 3 && /last seen 15 min ago/.test(rows()[2].textContent), rows().length);
  page.mouse(rows()[0]); await page.settle();
  check("a touch on a viewer shows everything they did", page.$("#sheet-title").textContent === "V1" && /4,990Gift coins/.test(page.$("#sheet-body").textContent) && /1:05 hTime here/.test(page.$("#sheet-body").textContent), page.$("#sheet-body").textContent);
  await page.press("sheet", "Ignore this viewer"); await page.pass(500); await page.press("sheet", "Are you sure?");
  check("and offers to ignore them, asking first", JSON.stringify(page.posts("/api/ignored").map((call) => call.body)) === '[{"username":"v1","nickname":"V1"}]' && /V1 is ignored from now on/.test(page.$("#word").textContent), page.posts("/api/ignored"));
  const before = asked().length; await page.pass(600);
  check("after that the list is asked for again", asked().length === before + 1, asked().length - before);
  await page.pass(800); await page.press("sheet", "No longer ignore");
  check("the same place takes it back", page.posts("/api/ignored").at(-1).body.remove === true && page.all("#sheet button").some((node) => node.textContent === "Ignore this viewer"));
  page.said.top = {}; await page.press("sheet", "Close"); await page.press("live", "Likes");
  check("nobody yet is said", rows().length === 0 && [...part_.querySelectorAll(".nothing")].every(seen) && !page.has("live", "Recently here1"), part_.textContent);
  page.said.refuse["/api/stats/top"] = "Unknown ranking."; await page.press("live", "Shares");
  check("a choice that failed says why", /Unknown ranking/.test(page.$("#word").textContent), page.$("#word").textContent);
  await page.tab("Music"); const rest = asked().length; await page.pass(60000);
  check("out of sight it asks for nothing", asked().length === rest && page.errors.length === 0, [asked().length - rest, page.errors]);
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
  check("the language is the one the viewer writes in", $(".to").querySelector("select").value === "es", $(".to").querySelector("select").value);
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

/** The chat with the tray at its foot, and short names for what is in it. */
async function chatting(more = {}) {
  const page = await start(more, { store: { tiknova_companion: '{"tab":"chat"}' } }), tray = page.$(".tray");
  Object.assign(page, { tray, field: tray.querySelector("input"), language: tray.querySelector("select"), answer: tray.querySelector(".answer"), note: tray.querySelector(".hint") });
  page.pick = async (row) => { page.mouse(page.all(".msg")[row].querySelector(".said")); await page.settle(); };
  page.choose = async (code) => { page.language.value = code; page.language.dispatchEvent(new page.window.Event("change")); await page.settle(); };
  page.write = async (text) => { page.field.focus(); page.field.value = ""; page.type(text); await page.settle(); };
  page.flip = (label) => page.all(".tray .flip").find((node) => node.textContent === label);
  page.on = () => page.all(".tray .flip").map((node) => node.getAttribute("aria-checked")).join();
  page.last = (url) => { const all = page.posts(url); return all.length ? all[all.length - 1].body : null; };
  return page;
}
await part(async () => {                                    // chat runs on while somebody is answered
  const many = Array.from({ length: 60 }, (_none, n) => ({ id: n + 1, username: "v" + n, nickname: "V" + n, message: "number " + n, avatar_url: "" })), page = await chatting({ chat: many }), list = page.$(".list"), jump = page.$(".jump");
  const low = () => list.scrollTop + list.clientHeight >= list.scrollHeight - 60, news = (id) => page.news("chat_message", { id, username: "leo", nickname: "Leo", message: "more" });
  check("the newest message is in sight", low() && jump.hidden, [list.scrollTop, list.clientHeight, list.scrollHeight]);
  await page.pick(55); const at = list.scrollTop;
  for (let id = 100; id < 110; id++) news(id); await page.settle();
  check("the list stands still while a message is answered, and counts the new ones", list.scrollTop === at && !jump.hidden && /10/.test(jump.textContent), [at, list.scrollTop, jump.textContent]);
  await page.press("chat", "Close"); news(110);
  check("and goes on afterwards", low() && jump.hidden, [list.scrollTop, list.scrollHeight]);
});
await part(async () => {                                    // to everyone, the languages, the preview and the correction
  const page = await chatting(), { field, language, answer, tray } = page, open = () => !tray.querySelector(".to").hidden;
  check("the field for everyone is always there, and small", !tray.hidden && !open() && page.all(".flips")[0].hidden && page.all(".tools")[0].hidden && /everyone/.test(field.placeholder), field.placeholder);
  await page.write("teh stream");
  check("who types speaks to everyone, in the streamer's own language", open() && tray.querySelector(".to b").textContent === "To everyone" && language.value === "en", language.value);
  await page.choose("es"); await page.press("chat", "Only translate, do not say it");
  check("the preview asks for a translation and says nothing", page.last("/api/translate").text === "teh stream" && page.last("/api/translate").target === "es" && page.last("/api/translate").mine === true && page.posts("/api/translate/reply").length === 0, page.last("/api/translate"));
  check("it shows the translation and what was corrected", /Hola a todos/.test(answer.textContent) && /Corrected:.*the stream/.test(answer.textContent) && field.value === "the stream", [answer.textContent, field.value]);
  field.focus(); page.type("s"); await page.settle();
  check("a preview is over with the next letter", answer.children.length === 0, answer.textContent);
  await page.press("chat", "Say it");
  check("an answer to everyone names nobody", page.last("/api/translate/reply").username === "" && page.last("/api/translate/reply").language === "es" && page.last("/api/translate/reply").text === "the streams", page.last("/api/translate/reply"));
  check("what was said stands there, in which language", /Said in Spanish.*Hola/.test(answer.textContent) && field.value === "", answer.textContent);
  page.said.reply = { spoken: false, shown: true }; await page.write("again"); await page.press("chat", "Say it");
  check("an answer nobody could speak says so", /no voice for Spanish/.test(answer.textContent), answer.textContent);
  check("the device remembers the language for everyone", page.kept().language === "es", page.kept());
  await page.pick(1); await page.pick(1);
  check("and takes it again after an answer to one viewer", language.value === "es" && !open(), language.value);
  await page.press("chat", "Only translate, do not say it").catch(() => {});
  check("without a text nothing is asked", page.posts("/api/translate").length === 1, page.posts("/api/translate").length);
});
await part(async () => {                                    // one viewer, and never by mistake everyone
  const page = await chatting({ speaks: {}, chat: [{ id: 1, username: "leo", nickname: "Leo", message: "lol", avatar_url: "" }, { id: 2, username: "ida", nickname: "Ida", message: "j'adore", avatar_url: "" }] }), { field, language, tray } = page;
  await page.pick(0);
  check("a viewer whose language is not known is answered in the streamer's own", language.value === "en", language.value);
  await page.write("hi Leo"); page.said.chat = []; page.news("disconnect"); page.news("connect"); await page.settle();
  check("an answer goes to the same viewer though the message is gone from the list", tray.querySelector(".to b").textContent === "To Leo" && field.value === "hi Leo", tray.querySelector(".to b").textContent);
  await page.press("chat", "Say it");
  check("and is sent to this one", page.last("/api/translate/reply").username === "leo" && page.last("/api/translate/reply").language === "en", page.last("/api/translate/reply"));
  await page.write("half"); await page.press("chat", "Close");
  check("who lets go of a viewer sees that it goes to everyone now", tray.querySelector(".to b").textContent === "To everyone" && field.value === "half", tray.querySelector(".to b").textContent);
  field.value = ""; await page.press("chat", "Close");
  check("an empty field closes the tray", tray.querySelector(".to").hidden);
});
await part(async () => {                                    // the language of a viewer comes later, or was chosen by hand
  const page = await chatting({ speaks: { mia: "fr" } }), { language } = page;
  await page.pick(0);
  check("a short message counts as the language the viewer last wrote in", language.value === "fr" && page.calls.some((call) => /\/api\/translate\/language\?username=mia&id=1$/.test(call.url)), language.value);
  await page.choose("es"); page.news("translation_config", { ...page.said.answers, my_language: "fr", my_language_name: "French" }); page.news("disconnect"); page.news("connect"); await page.settle();
  check("a language chosen by hand stays", language.value === "es", language.value);
  await page.pick(1);
  check("until the next message", language.value === "es" || language.value === "fr", language.value);
});
await part(async () => {                                    // the three switches are the settings of the computer
  const page = await chatting(), { note } = page;
  await page.pick(1);
  check("the switches show the settings of the computer", page.on() === "true,true,false", page.on());
  page.mouse(page.flip("Autocorrect")); await page.settle();
  check("a touch changes this one setting and no other", JSON.stringify(page.last("/api/translate/config")) === '{"autocorrect":false}' && page.on() === "false,true,false", [page.last("/api/translate/config"), page.on()]);
  page.said.refuse["/api/translate/config"] = "No."; page.mouse(page.flip("Subtitle")); await page.settle();
  check("a switch that failed goes back", page.on() === "false,true,false", page.on());
  page.news("translation_config", { my_language: "en", my_language_name: "English", autocorrect: true, reply_speak: false, reply_show: false });
  check("what is changed on the computer is seen here", page.on() === "true,false,false", page.on());
  check("both off is said: nobody would notice the answer", !note.hidden && /nobody/.test(note.textContent), note.textContent);
  page.said.answers.reply_speak = page.said.answers.reply_show = false; await page.write("hm"); await page.press("chat", "Say it");
  check("and such an answer is not called said", !/Said in/.test(page.answer.textContent) && /Hola/.test(page.answer.textContent), page.answer.textContent);
});
await part(async () => {                                    // read aloud, and translated for the streamer
  const page = await chatting({ chat: [{ id: 1, username: "ida", nickname: "Ida", message: "j'adore", avatar_url: "" }, { id: 2, username: "sofia", nickname: "Sofia", message: "hola", translated: "hello", language: "es", language_name: "Spanish", avatar_url: "" }] });
  await page.pick(1); await page.press("chat", "Read message aloud");
  check("a message is read aloud in its own language", JSON.stringify(page.last("/api/tts/message")) === '{"id":2,"translated":false}', page.last("/api/tts/message"));
  await page.press("chat", "Read message aloud"); check("a second touch does not read it twice", page.posts("/api/tts/message").length === 1);
  await page.pass(1600); await page.press("chat", "Read translation aloud");
  check("or in the streamer's", JSON.stringify(page.last("/api/tts/message")) === '{"id":2,"translated":true}', page.last("/api/tts/message"));
  page.said.refuse["/api/tts/message"] = "There is nothing to read in this message."; await page.pass(1600); await page.press("chat", "Read message aloud");
  check("why nothing was read is said", /nothing to read/.test(page.$("#word").textContent), page.$("#word").textContent);
  await page.pick(0);
  check("without a translation there is none to read", !page.has("chat", "Read translation aloud"));
  await page.press("chat", "Translate");
  check("a touch translates this one message for the streamer", page.last("/api/translate").target === "en" && page.last("/api/translate").text === "j'adore" && page.all(".msg")[0].querySelector(".translation").textContent === "frI love it", page.all(".msg")[0].textContent);
  check("then its language is known, and it can be read", page.language.value === "fr" && page.has("chat", "Read translation aloud") && !page.has("chat", "Translate"), page.language.value);
  check("a person who is picked says nothing by that", page.posts("/api/translate/reply").length === 0);
});

/** Holds back the answers of one address. The returned function lets them go. */
function hold(page, url) { let go; page.said.slow = { [url]: new Promise((done) => { go = done; }) }; return async () => { page.said.slow = null; go(); await page.settle(); }; }
await part(async () => {                                    // a language the translator does not offer, but chat knows
  const page = await chatting({ speaks: {}, chat: [{ id: 1, username: "tiit", nickname: "Tiit", message: "tere hommikust", translated: "good morning", language: "et", language_name: "ET", avatar_url: "" }, { id: 2, username: "mia", nickname: "Mia", message: "hello", language: "en", avatar_url: "" }] }), { language } = page;
  const offered = () => language.querySelectorAll("option").map((node) => node.value).join();
  await page.pick(0);
  check("a viewer is answered in a language that is not in the list", language.value === "et" && /Estonian/.test(language.querySelectorAll("option").at(-1).textContent), [language.value, offered()]);
  await page.write("I am fine"); await page.press("chat", "Only translate, do not say it");
  check("and the preview knows its name", page.last("/api/translate").target === "et" && /Estonian/.test(page.answer.textContent) && page.errors.length === 0, [page.answer.textContent, page.errors]);
  await page.press("chat", "Say it");
  check("the answer is sent in it", page.last("/api/translate/reply").language === "et", page.last("/api/translate/reply"));
  await page.pick(1);
  check("it is in the list for this viewer only", language.value === "en" && !/et/.test(offered()), offered());
});
await part(async () => {                                    // answers that come late
  const page = await chatting(), { field, tray } = page;
  await page.pick(1); await page.write("only for Sofia");
  let go = hold(page, "/api/translate/reply"); page.said.refuse["/api/translate/reply"] = "No translation service answered.";
  await page.press("chat", "Say it"); await page.press("chat", "Close"); await go();
  check("an answer that failed does not come back for somebody else", field.value === "" && /Not said: only for Sofia/.test(page.$("#word").textContent), [field.value, page.$("#word").textContent]);
  await page.write("hello all"); go = hold(page, "/api/translate/reply"); await page.press("chat", "Say it"); await page.press("chat", "Close"); await go();
  check("one for everyone does, and says for whom it is", field.value === "hello all" && !tray.querySelector(".to").hidden && tray.querySelector(".to b").textContent === "To everyone", field.value);
  go = hold(page, "/api/translate"); await page.choose("es"); await page.write("helo"); await page.press("chat", "Only translate, do not say it");
  await page.write("hello"); await page.press("chat", "Only translate, do not say it"); await go();
  check("a text that was corrected and pressed again is translated again", page.last("/api/translate").text === "hello" && /Hola a todos/.test(page.answer.textContent), [page.last("/api/translate"), page.answer.textContent]);
});

/** A long chat: every tenth message is a command. */
const log = (from, to) => Array.from({ length: to - from + 1 }, (_none, n) => from + n).map((id) => ({ id, username: "v" + id % 3, nickname: "V" + id % 3, message: (id % 10 ? "number " : "!song ") + id, is_command: id % 10 === 0, avatar_url: "", created_at: "2026-12-25T20:00:00Z" }));
await part(async () => {                                    // looking for something, while chat runs on
  const page = await chatting({ chat: log(1, 150) }), [live, hits] = page.all(".area-chat .list"), rows = (list) => list.querySelectorAll(".msg"), word = page.$(".lookup input");
  const asked = () => page.calls.filter((call) => /^\/api\/chat\?/.test(call.url)).map((call) => call.url), look = async (text) => { word.focus(); word.value = ""; page.type(text); await page.settle(); }, bar = () => !page.$(".lookup").hidden;
  check("the search is behind a sign", !bar() && page.has("chat", "Search chat"));
  live.scrollTop = 0; live.dispatchEvent(new page.window.Event("scroll"));      // somebody read further up before
  await page.press("chat", "Search chat");
  check("a touch opens it, ready to type", bar() && page.document.activeElement === word && !page.has("chat", "Search chat"));
  await look("num"); await page.pass(200); await look("number 14"); await page.pass(300);
  check("typing waits a moment before it asks", asked().length === 1 && !live.hidden, asked());
  await page.pass(200);
  check("then it asks once, and shows what was found", asked().length === 2 && asked()[1] === "/api/chat?limit=60&search=number%2014" && live.hidden && !hits.hidden && rows(hits).length === 10, [asked(), rows(hits).length]);
  check("a message that was found says when it was", hits.querySelector("time").textContent !== "" && !live.querySelector("time"));
  page.news("chat_message", { id: 151, username: "leo", nickname: "Leo", message: "number 14 as well" });
  check("a new message does not disturb the search", rows(hits).length === 10 && rows(live).length === 81 && page.$(".jump").hidden, [rows(hits).length, rows(live).length]);
  page.mouse(rows(hits)[0].querySelector(".said")); await page.settle();
  check("a message that was found can be answered", /To V/.test(page.$(".to").textContent) && rows(hits)[0].classList.contains("picked"), page.$(".to").textContent);
  const to = page.$(".to").textContent; page.news("chat_translated", { id: 14, translated: "vierzehn", language: "en" }); await page.press("chat", "Close");
  check("closing the search brings the live chat back, at its newest message", !live.hidden && hits.hidden && !bar() && live.scrollTop + live.clientHeight >= live.scrollHeight - 60 && word.value === "", [live.scrollTop, live.scrollHeight]);
  check("and the answer still goes to the same viewer", page.$(".to").textContent === to, page.$(".to").textContent);
  await page.press("chat", "Close"); await page.press("chat", "Search chat"); await page.press("chat", "Commands only");
  check("commands only, without a word", asked().at(-1) === "/api/chat?limit=60&commands_only=true" && rows(hits).length === 15, [asked().at(-1), rows(hits).length]);
  await look("no such thing"); page.key("Enter"); await page.settle();
  check("nothing found is said", rows(hits).length === 0 && /No messages found/.test(hits.textContent), hits.textContent);
  const go = hold(page, "/api/chat"); await look("song 1"); await page.pass(500); page.said.slow = null; await look("song 15"); await page.pass(500);
  check("the next search is answered first", rows(hits).length === 1, rows(hits).length);
  await go(); check("then the answer to the older one is dropped", rows(hits).length === 1, rows(hits).length);
  await page.press("chat", "Commands only"); page.said.refuse["/api/chat"] = "TikNova is not answering."; await look("number 9"); await page.pass(500);
  check("a search that failed says so, and what was found before stays", /not answering/.test(page.$("#word").textContent) && rows(hits).length > 0, [page.$("#word").textContent, rows(hits).length]);
  page.said.refuse = {}; page.news("disconnect"); page.news("connect"); await page.settle();
  check("it is asked again when the connection is back", !hits.hidden && rows(hits).length === 10 && /number 9$/.test(rows(hits)[0].querySelector(".said").textContent), rows(hits).length);
  await look(""); await page.pass(500);
  check("without a word the live chat is there again", !live.hidden && hits.hidden && bar() && page.errors.length === 0, page.errors);
});
await part(async () => {                                    // older messages, and the end of the list
  const page = await chatting({ chat: log(1, 150) }), live = page.$(".area-chat .list"), rows = () => live.querySelectorAll(".msg"), said = (node) => node.querySelector(".said").textContent;
  const scroll = (to) => { live.scrollTop = to; live.dispatchEvent(new page.window.Event("scroll")); }, news = (from, to) => log(from, to).forEach((one) => { page.said.chat.push(one); page.news("chat_message", one); });
  check("there are older ones, and a button for them", rows().length === 80 && page.has("chat", "Load older messages"));
  scroll(0); const top = rows()[0];
  await page.press("chat", "Load older messages");
  check("they come from before the first one that is shown", page.calls.at(-1).url === "/api/chat?limit=60&before=71" && rows().length === 140 && said(rows()[0]) === "number 11", [page.calls.at(-1).url, rows().length]);
  check("and the place that is being read stays where it is", rows()[60] === top && live.scrollTop === 60 * 20, live.scrollTop);
  news(151, 230);
  check("while somebody reads, new messages take nothing away", rows().length === 220 && live.scrollTop === 60 * 20 && /80/.test(page.$(".jump").textContent), [rows().length, page.$(".jump").textContent]);
  page.said.chat.push(...log(231, 232)); page.news("disconnect"); page.news("connect"); await page.settle();
  check("nor does a Wi-Fi that is away for a moment: what was missed is added", rows().length === 222 && live.scrollTop === 60 * 20 && said(rows().at(-1)) === "number 232" && /82/.test(page.$(".jump").textContent), [rows().length, live.scrollTop, page.$(".jump").textContent]);
  page.mouse(page.$(".jump")); news(233, 233);
  check("back at the newest the list has its end again, and the button for the rest", rows().length === 200 && said(rows().at(-1)) === "number 233" && page.has("chat", "Load older messages") && page.$(".jump").hidden, rows().length);
  scroll(0); await page.press("chat", "Load older messages");
  check("the last step back takes the button away", said(rows()[0]) === "number 1" && !page.has("chat", "Load older messages"), said(rows()[0]));
  scroll(live.scrollHeight); news(234, 234);
  check("and it is there again when the list loses its first ones", rows().length === 200 && page.has("chat", "Load older messages"), rows().length);
  page.said.chat = log(400, 500); page.news("disconnect"); page.news("connect"); await page.settle();
  check("after a long time away the list starts anew", rows().length === 80 && said(rows()[0]) === "number 421", rows().length);
  page.said.chat = []; const go = hold(page, "/api/chat"); page.news("disconnect"); page.news("connect"); await page.settle();
  news(1, 1); await go();
  check("a message that comes while the chat is asked for stands there once", rows().length === 1 && said(rows()[0]) === "number 1", rows().length);
  const more = hold(page, "/api/chat"); page.news("disconnect"); page.news("connect"); await page.settle(); page.news("chat_message", log(2, 2)[0]); page.news("chat_removed", { ids: [1] }); await more();
  check("and one the answer does not have yet is not lost", rows().length === 2 && rows()[0].classList.contains("gone"), rows().length);
});
await part(async () => {                                    // the bot, and what a viewer is
  const page = await chatting(), { field } = page, rows = () => page.all(".area-chat .msg"), signs = (node) => node.querySelectorAll("[role=img]").map((one) => one.getAttribute("aria-label")).join();
  const way = (label) => page.press("chat", label);
  check("the bot is not in the way", !page.has("chat", "Say something as the bot"));
  await page.write("Welcome!"); await way("Say something as the bot");
  check("the bot writes, so there is no language and nothing to read out", page.language.hidden && page.all(".flips")[0].hidden && /does not write into the TikTok chat/.test(page.note.textContent) && !page.has("chat", "Only translate, do not say it"), page.note.textContent);
  await page.press("chat", "Say it");
  check("the message goes to the bot and is spoken by nobody", JSON.stringify(page.last("/api/chatbot/say")) === '{"text":"Welcome!"}' && page.posts("/api/translate/reply").length === 0 && field.value === "", page.last("/api/chatbot/say"));
  page.news("chatbot_message", { id: 3, text: "Welcome!", created_at: "2026-12-25T20:00:00Z" });
  check("it stands in the chat as it happens, with the sign of the bot", /TikNovaWelcome!/.test(rows()[2].textContent) && rows()[2].classList.contains("own") && signs(rows()[2]) === "Chatbot", [rows()[2].textContent, signs(rows()[2])]);
  page.said.chat.push({ id: 3, username: "TikNova", nickname: "TikNova", message: "Welcome!", avatar_url: "" }); page.news("disconnect"); page.news("connect"); await page.settle();
  check("and not twice after a reconnect", rows().length === 3, rows().length);
  page.said.refuse["/api/chatbot/say"] = "Type a message first."; await page.write("Again"); await page.press("chat", "Say it");
  check("what the bot could not write is not lost", field.value === "Again" && /Type a message/.test(page.$("#word").textContent) && page.language.hidden, field.value);
  const go = hold(page, "/api/chatbot/say"); await page.press("chat", "Say it"); await page.press("chat", "Close"); check("a closed tray speaks with the voice again", page.all(".tray .choice")[0].hidden);
  await go(); check("but what comes back is still for the bot", field.value === "Again" && page.language.hidden && !page.all(".tray .choice")[0].hidden, field.value);
  await page.pick(0); await page.press("chat", "Close");
  check("after an answer to a viewer the voice speaks again", field.value === "Again" && !page.language.hidden && page.has("chat", "Say something as the bot"));
  page.news("chat_message", { id: 4, username: "leo", nickname: "Leo", message: "hi", roles: { moderator: true, subscriber: true, fan_level: 12 } });
  page.news("chat_message", { id: 5, username: "ida", nickname: "Ida", message: "hi", roles: { moderator: false, subscriber: true, fan_level: 0 } });
  page.news("chat_message", { id: 6, username: "mia", nickname: "Mia", message: "hi", roles: { moderator: false, subscriber: false, fan_level: 0 } });
  check("moderators, subscribers and the Fan Club have their signs", signs(rows()[3]) === "Is a moderator,Fan Club level 12" && signs(rows()[4]) === "Is a Super Fan (subscriber)" && signs(rows()[5]) === "", rows().map(signs));
  const worn = [{ kind: "team", side: "left", text: "Nova" }, { kind: "moderator", side: "right", icon: "https://x.example/m.png" }], kinds = (node) => node.querySelectorAll("[data-badge]").map((one) => one.getAttribute("data-badge")).join();
  page.news("chat_message", { id: 7, username: "leo", nickname: "Leo", message: "hi", roles: { moderator: true, subscriber: true, fan_level: 12 }, badges: worn });
  check("what TikTok's own badges say is not said twice", kinds(rows()[6]) === "team,moderator" && signs(rows()[6]) === "Is a Super Fan (subscriber)", [kinds(rows()[6]), signs(rows()[6])]);
  page.said.chat = log(100, 101).concat({ id: 102, username: "leo", nickname: "Leo", message: "back", avatar_url: "" }); page.news("disconnect"); page.news("connect"); await page.settle();
  check("they stay when the messages come from the log, which does not know them", rows().length === 3 && signs(rows()[2]) === "Is a moderator,Fan Club level 12", rows().map(signs));
});
await part(async () => {                                    // everyone who is ignored
  const page = await chatting({ ignored: [{ username: "troll", nickname: "Troll" }] }), sheet = page.$("#sheet-body"), names = () => sheet.querySelectorAll(".row").map((node) => node.textContent), sent = () => page.posts("/api/ignored").map((call) => JSON.stringify(call.body));
  await page.pick(0); await page.press("chat", "Ignore this viewer"); await page.pass(500); await page.press("chat", "Are you sure?");
  check("who is ignored can be taken back at once", /Mia is ignored/.test(page.$("#word").textContent) && page.has("chat", "No longer ignore") && !page.has("chat", "Ignore this viewer"), page.$("#word").textContent);
  await page.press("chat", "No longer ignore");
  check("the second tap of a finger that has just said yes does not", sent().length === 1 && page.has("chat", "No longer ignore"), sent());
  await page.press("chat", "Close"); await page.press("chat", "Search chat"); await page.press("chat", "Ignored viewers"); await page.pass(700);
  check("a list shows everyone who is ignored", page.$("#sheet-title").textContent === "Ignored viewers" && names().join() === "Troll@trollNo longer ignore,Mia@miaNo longer ignore", names());
  await page.press("sheet", "No longer ignore");
  check("a touch takes one back, and no other name moves under the finger", sent().at(-1) === '{"username":"troll","remove":true}' && names().join() === "Troll@trollIgnore,Mia@miaNo longer ignore", [sent(), names()]);
  await page.press("sheet", "Ignore"); await page.pass(500); await page.press("sheet", "Are you sure?");
  check("a mistake is put right in the same place", sent().at(-1) === '{"username":"troll","nickname":"Troll"}' && /^Troll@trollNo longer ignore/.test(names().join()), [sent(), names()]);
  page.said.ignored = [{ username: "mia", nickname: "Mia" }, { username: "bot9", nickname: "Bot 9" }]; await page.pass(6000); page.news("leaderboard_changed"); await page.settle();
  check("what is changed on the computer is seen in it", names().join() === "Troll@trollIgnore,Mia@miaNo longer ignore,Bot 9@bot9No longer ignore", names());
  page.said.refuse["/api/ignored"] = "Enter the viewer's TikTok username."; await page.press("sheet", "No longer ignore");
  check("one that failed stays and says why", /Enter the viewer/.test(page.$("#word").textContent) && /Mia@miaNo longer/.test(names().join()), names());
  page.said.refuse = {}; page.said.ignored = []; await page.press("sheet", "Close"); page.news("disconnect"); page.news("connect"); await page.settle(); await page.press("chat", "Ignored viewers");
  check("an empty list says so", names().length === 0 && /Nobody yet/.test(sheet.textContent) && page.errors.length === 0, [sheet.textContent, page.errors]);
});

// ── Activity ─────────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"activity"}' } });
  ["gift", "follow", "share", "subscribe"].forEach((type, index) => page.news("live_event", { id: index + 1, type, username: "ida", nickname: "Ida", gift: "Rose", count: 3, diamonds_total: 3, created_at: "2026-12-25T20:00:00" }));
  await page.settle();
  check("gifts, follows, shares and subscribers are listed", (page.$(".area-activity").textContent.match(/Ida/g) || []).length === 4 && /Rose/.test(page.$(".area-activity").textContent), page.$(".area-activity").textContent.slice(0, 200));
});

await part(async () => {                                    // the wheel, and the many likes and joins
  const page = await start({ events: [{ id: 9, type: "wheel", username: null, nickname: null, avatar_url: "", created_at: "2026-12-25T20:00:00Z", data: { label: "Ten push-ups" } }] }, { store: { tiknova_companion: '{"tab":"activity"}' } }), rows = () => page.all(".act"), text = () => rows().map((node) => node.querySelector(".words").textContent.replace(/\d+:\d+.*$/, "")).join();
  let second = 0; const event = (type, more) => page.news("live_event", { type, username: "ida", nickname: "Ida", created_at: new Date(Date.UTC(2026, 11, 25, 20, 0, ++second)).toISOString(), ...more }), marked = () => page.all(".tab.new").length;
  check("where the wheel stopped is in the list", text() === "TikNovawheel landed on Ten push-ups", text());
  event("wheel", { label: "A song" }); event("like", { count: 5 }); event("join");
  check("and comes as it happens; likes and joins stay out", text() === "Idawheel landed on A song,TikNovawheel landed on Ten push-ups", text());
  await page.press("activity", "Likes"); await page.press("activity", "Join");
  check("the streamer may have them, too, and the device remembers it", JSON.stringify(page.kept().also) === '["like","join"]', page.kept());
  event("like", { count: 1 }); check("one like", /^Idasent 1 like,/.test(text()), text());
  event("join"); event("like", { count: 1500 }); event("join");
  check("likes of one viewer are one row that counts on, and so are joins", rows().length === 4 && /^Idajoined,Idasent 1,501 likes,/.test(text()), text());
  await page.pass(119000); event("like", { count: 1, user_likes_after: 1902 }); check("with all likes of this stream, while the viewer goes on tapping", /^Idajoined,Idasent 1,902 likes so far,/.test(text()), text());
  await page.pass(121000); event("like", { count: 2 }); check("a while later they are a new row", /^Idasent 2 likes,Idajoined/.test(text()), text());
  for (let n = 0; n < 60; n++) event("join", { username: "j" + n, nickname: "J" + n }); event("join", { username: "j3", nickname: "J3" });
  check("whoever joins one after the other is one row, the latest by name", /^J3 and 59 others joined,Idasent 2 likes/.test(text()) && rows().length === 6, text());
  for (let n = 0; n < 60; n++) event("like", { username: "j" + n, nickname: "J" + n });
  check("they never push out the rest", /A song.*Ten push-ups/.test(text()) && rows().length === 42, rows().length);
  page.said.events.unshift({ id: 10, type: "wheel", username: "ida", nickname: "Ida", avatar_url: "", created_at: "2026-12-25T20:00:01Z", data: { label: "A song" } });
  const noise = text(); page.news("disconnect"); page.news("connect"); await page.settle();
  check("they are still there when the connection comes back, each at its place", rows().length === 42 && text() === noise, [rows().length, text()]);
  await page.press("activity", "Gifts");
  check("beside one kind they would change nothing", !page.has("activity", "Likes"));
  await page.press("activity", "All"); await page.press("activity", "Join"); await page.press("activity", "Likes");
  check("switched off they are gone at once", rows().length === 2 && JSON.stringify(page.kept().also) === "[]", rows().length);
  await page.press("activity", "Likes"); await page.tab("Music"); event("like", { count: 3 }); check("likes are no news for the bar", marked() === 0, marked());
  event("follow"); check("a follower is", marked() === 1, marked());
  const gift = { gift: "Rose", count: 3, diamonds_total: 3 }, go = hold(page, "/api/events"); page.news("disconnect"); page.news("connect"); await page.settle();
  page.said.events.unshift({ id: 11, type: "gift", username: "ida", nickname: "Ida", avatar_url: "", created_at: "2026-12-25T20:05:00Z", data: { gift: "Rose", repeat_count: 3, diamonds: 1 } }); event("gift", gift); event("share"); await go();
  check("what happens while the log is asked for is there once", text() === "Idashared the stream,Idasent 3× Rose,Idasent 3 likes,Idawheel landed on A song,TikNovawheel landed on Ten push-ups" && page.errors.length === 0, [text(), page.errors]);
});

await part(async () => {                                    // the lists behind the numbers
  const mia = { username: "mia", nickname: "Mia", avatar_url: "" }, rose = (n) => ({ gift: "Rose", image_url: "", count: n }), at = "2026-12-25T20:00:00Z";
  const given = { gifts: 53, coins: 1052, viewers: 2, entries: 51, by_gift: [{ ...rose(52), coins: 52, from: { ...mia, count: 52 } }],
    each: [{ ...mia, ...rose(1), coins: 1000, counted: false, created_at: at, to_guest: { nickname: "Tom" } }].concat(Array.from({ length: 50 }, () => ({ ...mia, ...rose(2), coins: 2, counted: true, created_at: at, to_guest: null }))),
    by_viewer: [{ ...mia, count: 53, coins: 1052, gifts: Array.from({ length: 8 }, (_none, n) => rose(n + 1)) }] };
  const page = await start({ given }), box = page.$("#sheet-body"), rows = () => box.querySelectorAll(".act").map((node) => node.textContent), asked = () => page.calls.filter((call) => call.url === "/api/stats/gifts").length;
  const tiles = page.all(".area-live .tile.opens"); check("two numbers can be pressed", tiles.map((node) => node.tagName).join() === "BUTTON,BUTTON" && /New followers/.test(tiles[0].textContent) && /Gifts/.test(tiles[1].textContent), tiles.length);
  tiles[1].click(); await page.settle();
  check("behind the gifts stands every one of them", page.$("#sheet-title").textContent === "Gifts of this stream" && /53 gifts · 1,052 coins · from 2 viewers/.test(box.textContent) && rows().length === 40 && /^MMiasent Rose to Tom.*not counted/.test(rows()[0]) && /^MMia2× Rose/.test(rows()[1]), rows().slice(0, 2));
  await page.press("sheet", "Load more"); check("all of them with a touch", rows().length === 51, rows().length);
  await page.press("sheet", "By viewer"); check("by viewer, with what they gave", rows().length === 1 && /^MMia123456\+2/.test(rows()[0]), rows());
  await page.press("sheet", "By gift"); check("and by gift, with who gave most of it", /^52× RoseMost of them from Mia52$/.test(rows()[0]), rows());
  const before = asked(); for (let n = 0; n < 9; n++) page.news("live_event", { type: "gift", ...mia, gift: "Rose", count: 1 }); page.said.given.gifts = 62; await page.pass(6000);
  check("an open list goes on with the stream, and asks once for many gifts", asked() === before + 1 && /62 gifts/.test(box.textContent), [asked() - before, box.textContent.slice(0, 60)]);
  box.scrollTop = 200; page.news("live_event", { type: "gift", ...mia, gift: "Rose", count: 1 }); await page.pass(12000); check("nothing moves while somebody reads further down", asked() === before + 1, asked() - before);
  box.scrollTop = 0; await page.pass(6000); check("back at the top it goes on", asked() === before + 2, asked() - before);
  page.said.given.gifts = 0; page.news("stats", { gifts: 0 }); await page.pass(6000); check("and starts from zero with the counters", asked() === before + 3, asked() - before);
  await page.press("sheet", "Close"); page.news("live_event", { type: "gift", ...mia, gift: "Rose", count: 1 }); await page.pass(12000); check("a closed one asks no more", asked() === before + 3, asked() - before);
  tiles[0].click(); await page.settle(); check("behind the followers stands who they are", rows().length === 2 && /^LLeo@leo/.test(rows()[0]) && /The latest 2 of 3 are listed/.test(box.textContent) && page.errors.length === 0, [rows(), page.errors]);
  page.said.given = null; tiles[1].click(); await page.settle(); check("and a stream without gifts says so", /No gifts yet/.test(box.textContent) && rows().length === 0, box.textContent);
  await page.press("sheet", "Close"); page.said.refuse["/api/stats/gifts"] = "Too fast."; tiles[1].click(); await page.settle(); check("a list that does not come says why", /Too fast\./.test(box.textContent), box.textContent);
  delete page.said.refuse["/api/stats/gifts"]; await page.pass(6000); check("and comes a little later", /No gifts yet/.test(box.textContent), box.textContent);
});
await part(async () => {                                    // rows that count on, for a whole evening
  const page = await start({}, { store: { tiknova_companion: '{"tab":"activity","also":["like","join"]}' } }), rows = () => page.all(".act"), text = (node) => node.querySelector(".words").textContent.replace(/\d\d:\d\d [AP]M/, "");
  const event = (type, who, more) => page.news("live_event", { type, username: who, nickname: who, created_at: "2026-12-25T20:00:00Z", ...more }), count = (what) => rows().filter((node) => node.classList.contains(what)).length;
  for (let n = 0; n < 6; n++) { event("join", "a" + n); await page.pass(30000); }
  check("joins stay one row while nothing comes above it", count("join") === 1 && /^a5 and 5 others joined/.test(text(rows()[0])), rows().map(text));
  event("gift", "mia", { gift: "Rose", count: 1, diamonds_total: 1 }); event("join", "b1");
  check("under other things, and after a minute, they begin a new row on top", count("join") === 2 && /^b1joined/.test(text(rows()[0])), rows().map(text));
  for (let n = 0; n < 13; n++) { await page.pass(30000); event("join", "c" + n); }
  check("and after five minutes in any case", count("join") === 3, rows().map(text));
  for (let n = 0; n < 90; n++) { event("like", "t" + n, { user_likes_after: 5 }); event("join", "d" + n); }
  check("however many tap, the row that counts on stays", count("join") >= 1 && rows().some((node) => /^d89 and/.test(text(node))) && count("like") + count("join") === 40, [count("like"), count("join")]);
  event("like", "t89", { user_likes_after: 6 }); await page.press("activity", "Join"); event("like", "t89", { user_likes_after: 7 });
  check("one kind switched off, the other counts on", count("join") === 0 && rows().filter((node) => /^t89/.test(text(node))).length === 1 && /^t89sent 7 likes so far/.test(text(rows().find((node) => /^t89/.test(text(node))))) && page.errors.length === 0, page.errors);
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
  await page.press("music", "Next song"); await page.press("music", "Play next");
  page.mouse(page.all(".area-music .song")[0].querySelectorAll("button").at(-1)); await page.settle(); await page.press("sheet", "Remove from queue");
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
await part(async () => {
  const slow = '{ const quick = fetch; fetch = window.fetch = async (url, init) => { const answer = await quick(url, init); if (init && init.method === "POST" && url === "/api/songs/config") await new Promise((done) => { window.letGo = done; }); return answer; }; }';
  const page = await start({}, { store: { tiknova_companion: '{"tab":"music"}' }, code: slow }), slider = page.$(".volume").querySelector("input"), loud = () => page.posts("/api/songs/config").map((call) => call.body.volume).join();
  for (const value of ["30", "35", "40", "45"]) { slider.focus(); page.write(value); await page.pass(300); }
  check("a slow computer is asked for one volume at a time", loud() === "30", loud());
  page.window.letGo(); await page.pass(300);
  check("and then for where the finger is now, not for every place it has been", loud() === "30,45", loud());
  page.window.letGo(); await page.pass(300);
  check("and for nothing more", loud() === "30,45" && page.errors.length === 0, [loud(), page.errors]);
});
const APP = { running: true, search: true, can: ["next", "pause", "play", "previous", "queue", "repeat", "seek", "shuffle", "start", "volume"], playing: true, title: "Song", artist: "Artist", cover: "", ad: false, volume: 20, position: 30, duration: 200, shuffle: false, repeat: "off" };
/** The area Music, and short names for what is in it. */
async function music(more = {}) {
  const page = await start(more, { store: { tiknova_companion: '{"tab":"music"}' } }), pull = page.$(".seek input");
  Object.assign(page, { pull, note: page.$(".area-music .why") });
  page.word = () => page.$("#word").textContent; page.sheet = () => (page.$("#cover").hidden ? "" : page.$("#sheet").textContent);
  page.menu = async (row) => { page.mouse(row < 0 ? page.$(".transport").querySelectorAll("button").at(-1) : page.all(".area-music .song")[row].querySelectorAll("button").at(-1)); await page.settle(); };
  page.drag = (to) => { pull.value = String(to); pull.dispatchEvent(new page.window.Event("input")); };
  page.drop = async () => { pull.dispatchEvent(new page.window.Event("pointerup")); pull.dispatchEvent(new page.window.Event("change")); await page.settle(); };
  page.last = (url) => { const all = page.posts(url); return all.length ? JSON.stringify(all.at(-1).body) : null; };
  page.gets = (url) => page.calls.filter((call) => call.method === "GET" && call.url.startsWith(url));
  page.look = async (words) => { page.$(".area-music form input").focus(); page.write(words); await page.press("music", "Search"); };
  page.off = (label) => page.all("#sheet button").find((node) => node.textContent === label).disabled;
  return page;
}
await part(async () => {                                    // one song: its sheet, and what it can do when the queue goes on meanwhile
  const page = await music();
  await page.menu(0);
  check("a waiting song has a sheet of its own", /Two/.test(page.sheet()) && /@leo · 1:40/.test(page.sheet()) && page.off("Play next") && !page.off("Play now"), page.sheet());
  await page.press("sheet", "Play now");
  check("play now closes it", page.last("/api/music/play_now") === '{"value":5}' && page.sheet() === "", page.last("/api/music/play_now"));
  await page.menu(1); await page.press("sheet", "Play next");
  check("play next names the song of the sheet", page.last("/api/action") === '{"action":"first","id":6}', page.last("/api/action"));
  await page.menu(1); await page.press("sheet", "Never play this song again");
  check("never again asks first", page.posts("/api/songs/block").length === 0 && /Are you sure/.test(page.sheet()));
  page.said.refuse["/api/songs/block"] = "That song is not in the queue any more."; await page.pass(500); await page.press("sheet", "Are you sure?");
  check("if it fails the sheet stays, and it says why", page.last("/api/songs/block") === '{"id":6}' && page.sheet() !== "" && /not in the queue/.test(page.word()), page.word());
  page.said.refuse = {}; await page.press("sheet", "Never play this song again"); await page.pass(500); await page.press("sheet", "Are you sure?");
  check("and then it does it", page.posts("/api/songs/block").length === 2 && page.sheet() === "" && /cannot request this song/.test(page.word()), page.word());
  await page.menu(0); page.news("queue_update", { queue: [{ ...SONGS[1], is_playing: true }, SONGS[2]], playback_state: "playing" }); await page.settle();
  check("a song that began meanwhile cannot be removed by mistake", page.off("Remove from queue") && page.off("Play now") && !page.off("Never play this song again") && /Playing now/.test(page.sheet()), page.sheet());
  page.news("queue_update", { queue: [SONGS[2]], playback_state: "playing" }); await page.settle();
  check("one that is gone says so", /not in the queue any more/.test(page.sheet()), page.sheet());
  await page.press("sheet", "Close"); page.news("queue_update", { queue: SONGS, playback_state: "playing" }); await page.settle();
  await page.menu(-1); await page.press("sheet", "Back to the start");
  check("the song that plays has a sheet as well", page.last("/api/music/seek") === '{"value":0}' && page.sheet() === "", page.last("/api/music/seek"));
  await page.menu(-1); await page.press("sheet", "Never play this song again"); await page.pass(500); await page.press("sheet", "Are you sure?");
  check("and can be barred, too", page.last("/api/songs/block") === '{"id":4}', page.last("/api/songs/block"));
  await page.press("music", "Clear queue");
  check("clearing the queue asks first", !page.posts("/api/action").some((call) => call.body.action === "clear") && page.has("music", "Are you sure?"));
  await page.pass(500); await page.press("music", "Are you sure?");
  check("and then does it", page.last("/api/action") === '{"action":"clear"}', page.last("/api/action"));
  page.news("queue_update", { queue: [], playback_state: "playing" }); await page.settle();
  check("an empty queue has nothing to clear", !page.has("music", "Clear queue") && !page.has("music", "More") && page.pull.disabled && page.$(".time").textContent === "");
  check("no error in all this", page.errors.length === 0, page.errors);
});
await part(async () => {                                    // what the viewers see of the requests: overlays, chatbot and design
  const page = await music(), sent = () => page.posts("/api/songs/config").map((call) => JSON.stringify(call.body)).join();
  await page.press("music", "What your viewers see");
  const switches = () => page.all("#sheet .toggle").map((node) => node.getAttribute("aria-checked")).join(), looks = () => page.all("#sheet select"), values = () => looks().map((node) => node.value).join("|"), options = (at) => looks()[at].children;
  check("the sheet shows how it stands", switches() === "true,false,false,true" && values() === "modern||gold", [switches(), values()]);
  check("every design has the name it has on the computer", options(0).length >= 32 && options(0)[0].textContent === "Record player" && options(1).length === options(0).length + 1 && options(1)[0].textContent === "The same as the player", options(0).length);
  const flip = async (at) => { page.mouse(page.all("#sheet .toggle")[at]); await page.settle(); }, choose = async (at, look) => { looks()[at].value = look; looks()[at].dispatchEvent(new page.window.Event("change")); await page.settle(); };
  for (const at of [0, 1, 2, 3]) await flip(at);
  check("four switches, each saved by itself", sent() === '{"show_next":false},{"show_answers":true},{"answer_added":true},{"answer":false}' && switches() === "false,true,true,false", sent());
  page.calls.length = 0; await choose(0, "vinyl"); await choose(1, "gold"); await choose(2, "");
  check("and three designs", sent() === '{"look":"vinyl"},{"look_next":"gold"},{"look_answers":""}', sent());
  const first = options(0)[0]; page.news("queue_update", { queue: SONGS, playback_state: "playing" }); page.news("music_settings", { ...SEEN, show_next: false, look: "comic", look_answers: "" }); await page.settle();
  check("a change on the computer is seen here, and a list that is open stays open", switches() === "false,false,false,true" && values() === "comic||" && options(0)[0] === first, [switches(), values()]);
  page.said.refuse["/api/songs/config"] = "That did not work."; await choose(0, "led"); await flip(0);
  check("what failed goes back, and it is said", values() === "comic||" && switches() === "false,false,false,true" && /did not work/.test(page.word()), [values(), switches(), page.word()]);
  page.news("music_settings", { ...SEEN, look: "neon-old" }); await page.settle();
  check("a design of an older version stands there by its name", looks()[0].value === "neon-old" && options(0).at(-1).textContent === "neon-old", looks()[0].value);
  await page.press("sheet", "Close"); page.news("music_settings", {}); await page.press("music", "What your viewers see");
  check("before the computer has answered there is no nameless design", options(0).every((option) => option.value), options(0).length);
  await page.press("sheet", "Close"); page.news("music_settings", SEEN); await page.settle();
  check("nothing broke", page.sheet() === "" && page.errors.length === 0, page.errors);
});
await part(async () => {                                    // songs left from last time, a player that is stuck, a request that was refused
  const page = await music({ songs: SONGS.slice(1), left: 6 });
  check("songs from last time wait for the streamer", /left from last time/.test(page.note.textContent) && page.has("music", "Play them"), page.note.textContent);
  await page.press("music", "Play them");
  check("a touch plays them", page.posts("/api/music/play").length === 1);
  page.news("music_left", { id: 0 });
  check("then nothing is said any more", page.note.hidden, page.note.textContent);
  page.news("music_player", { where: "" }); page.news("music_stuck", { stuck: true });
  check("a player that is stuck is told at once", !page.note.hidden && /does not reach YouTube/.test(page.note.textContent) && !page.has("music", "Play them"), page.note.textContent);
  page.news("music_stuck", { stuck: false });
  check("and when it is well again", page.note.hidden, page.note.textContent);
  page.news("song_request_result", { success: true, message: "One", requester: "mia" });
  check("a request that worked needs no word", page.word() === "");
  page.news("song_request_result", { success: false, message: "The queue is full.", requester: "leo" });
  check("a refused one says why", page.word() === "Request by @leo: The queue is full." && /Request by @leo: The queue is full\./.test(page.$(".area-music").textContent), page.word());
  await page.tab("Chat"); page.news("song_request_result", { success: false, message: "No song found.", requester: "ida" });
  check("but not over another area", !/ida/.test(page.word()), page.word());
  await page.tab("Music");
  check("there it can be read later", /Request by @ida: No song found\./.test(page.$(".area-music").textContent));
  await page.pass(301000);
  check("and after a while it is old", page.all(".area-music .hint").filter((node) => /ida/.test(node.textContent)).every((node) => node.hidden));
  const go = hold(page, "/api/music"); page.news("disconnect"); page.news("connect"); await page.settle();
  page.news("queue_update", { queue: [SONGS[2]], playback_state: "playing" }); await go();
  check("news that came while everything was asked for are not lost", page.all(".area-music .song").length === 1 && /Three/.test(page.$(".area-music .song").textContent), page.all(".area-music .song").length);
});
await part(async () => {                                    // the line of the song under a finger
  const page = await music(), { pull } = page, time = () => page.$(".time").textContent;
  check("the line can be pulled", !pull.disabled && pull.max === 100 && Number(pull.value) === 10, [pull.disabled, pull.max, pull.value]);
  page.drag(70); await page.pass(2000); page.news("music_position", { song: 4, position: 13, duration: 100, blocked: false });
  check("under the finger it does not run on, and says where it is", Number(pull.value) === 70 && time() === "1:10 / 1:40" && page.posts("/api/music/seek").length === 0, [pull.value, time()]);
  await page.drop();
  check("it is sent once, when the finger lets go", page.posts("/api/music/seek").length === 1 && page.last("/api/music/seek") === '{"value":70}', page.posts("/api/music/seek"));
  await page.pass(5000);
  check("and runs on from there", time() === "1:15 / 1:40", time());
  page.drag(20); pull.dispatchEvent(new page.window.Event("pointerup")); await page.pass(1000);
  check("a finger that changed nothing leaves the line to the song", time() === "1:16 / 1:40" && page.posts("/api/music/seek").length === 1, time());
  page.said.refuse["/api/music/seek"] = "Nothing is playing."; page.drag(30); await page.drop();
  check("if it fails the line goes back", time() === "1:16 / 1:40" && /Nothing is playing/.test(page.word()), [time(), page.word()]);
  page.drag(50); page.news("queue_update", { queue: [{ ...SONGS[1], is_playing: true }], playback_state: "playing" }); await page.drop();
  check("a finger that began in the song before does nothing to the next", page.posts("/api/music/seek").length === 2 && time() === "0:00 / 1:40", [page.posts("/api/music/seek").length, time()]);
  page.news("spotify_state", { ...APP, can: ["play"] }); await page.press("music", "Spotify");
  check("where Spotify cannot do it, the line is only looked at", pull.disabled && time() === "0:30 / 3:20", time());
  page.news("spotify_state", APP); page.drag(120); await page.drop();
  check("in Spotify it is Spotify that is asked", page.last("/api/spotify/seek") === '{"value":120}' && time() === "2:00 / 3:20", [page.last("/api/spotify/seek"), time()]);
});
await part(async () => {                                    // Spotify: shuffle, repeat, what comes next and the playlists
  const page = await music({ spotify: APP });
  check("what only Spotify can do is not shown for requests", !page.has("music", "Shuffle") && !page.has("music", "Repeat") && !page.has("music", "Playlists") && page.gets("/api/spotify/browse").length === 0);
  await page.press("music", "Spotify"); await page.press("music", "Shuffle");
  check("shuffle is switched on", page.last("/api/spotify/shuffle") === '{"value":true}', page.last("/api/spotify/shuffle"));
  const pressed = (label) => page.all(".area-music button").find((node) => node.getAttribute("aria-label") === label).getAttribute("aria-pressed"), wish = [];
  page.news("spotify_state", { ...APP, shuffle: true });
  check("and shows it when Spotify says so", pressed("Shuffle") === "true" && pressed("Repeat") === "false");
  for (const now of ["off", "all", "one"]) { page.news("spotify_state", { ...APP, shuffle: true, repeat: now }); await page.press("music", "Repeat"); wish.push(JSON.parse(page.last("/api/spotify/repeat")).value); }
  check("repeat goes round: all, one, off", wish.join() === "all,one,off" && pressed("Repeat") === "true", wish);
  wish.length = 0; page.news("spotify_state", { ...APP, repeat: "off" });
  for (let n = 0; n < 3; n++) { await page.press("music", "Repeat"); wish.push(JSON.parse(page.last("/api/spotify/repeat")).value); page.news("spotify_state", { ...APP, repeat: wish[n] === "off" ? "off" : "all" }); }
  check("on a Mac, which cannot repeat one song, too", wish.join() === "all,one,off", wish);
  page.news("spotify_state", { ...APP, can: ["play"], shuffle: null, repeat: null, search: false });
  check("what Spotify cannot do here has no button", !page.has("music", "Shuffle") && !page.has("music", "Repeat") && !page.has("music", "Playlists"));
  page.news("spotify_state", APP); const go = hold(page, "/api/spotify/browse"); await page.press("music", "Up next");
  check("Spotify is asked when the list is opened, and it shows that it works", page.gets("/api/spotify/browse").length === 1 && page.all("#sheet .waits").length === 1, page.sheet());
  await go(); await page.pass(60000);
  check("what comes next is listed, and not asked for again", page.all("#sheet .song").length === 2 && /By hand.*From the list/.test(page.sheet()) && page.all("#sheet .waits").length === 0 && page.gets("/api/spotify/browse").length === 1, page.sheet());
  page.said.refuse["/api/spotify/jump"] = "Spotify does not answer. Close it and open it again."; page.mouse(page.all("#sheet .song")[1]); await page.settle();
  check("a song that did not start leaves the list open", page.sheet() !== "" && /does not answer/.test(page.word()), page.word());
  page.said.refuse = {}; const late = hold(page, "/api/spotify/jump"); page.mouse(page.all("#sheet .song")[1]); page.mouse(page.all("#sheet .song")[0]); await page.settle();
  check("while Spotify is led there a second one is not asked for", page.posts("/api/spotify/jump").length === 2 && page.all("#sheet .song")[1].classList.contains("works"), page.posts("/api/spotify/jump").length);
  await late();
  check("a touch plays it from its place in the list", page.last("/api/spotify/jump") === JSON.stringify({ value: "spotify:track:" + "D".repeat(22), place: 1 }) && page.sheet() === "", page.last("/api/spotify/jump"));
  await page.press("music", "Playlists"); page.mouse(page.all("#sheet .song")[0]); await page.settle();
  check("a playlist is played", page.last("/api/spotify/start") === JSON.stringify({ value: "spotify:playlist:" + "L".repeat(22) }) && page.sheet() === "", page.last("/api/spotify/start"));
  page.said.lists = page.said.next = []; await page.press("music", "Playlists");
  check("no playlists are said", /No playlists found/.test(page.sheet()), page.sheet());
  await page.press("sheet", "Close"); await page.press("music", "Up next");
  check("nothing to come, too", /Nothing is waiting in Spotify/.test(page.sheet()), page.sheet());
  page.said.refuse["/api/spotify/browse"] = "Spotify could not do that."; await page.press("sheet", "Close"); await page.press("music", "Up next");
  check("and what went wrong", /could not do that/.test(page.sheet()) && page.all("#sheet .waits").length === 0, page.sheet());
  check("the page has no error from it", page.errors.length === 0, page.errors);
});
await part(async () => {                                    // the search, on YouTube or in Spotify
  const page = await music({ spotify: APP }), hits = () => page.all(".area-music .songs .songs .song");
  await page.look("moon");
  check("requests are searched on YouTube first", page.posts("/api/search").length === 1 && page.posts("/api/spotify/search").length === 0 && /Found/.test(hits()[0].textContent));
  const other = async (label) => { page.mouse(page.all(".area-music .head .choice button").find((node) => node.textContent === label)); await page.settle(); };
  await other("Spotify");
  check("a touch looks for the same in Spotify", page.last("/api/spotify/search") === '{"query":"moon"}' && hits().length === 2 && page.kept().songs === "spotify", page.last("/api/spotify/search"));
  check("and the field says where the next search goes", /Search in Spotify/.test(page.$(".area-music form input").placeholder));
  const press = async (row, label) => { page.mouse(hits()[row].querySelectorAll("button").find((node) => node.getAttribute("aria-label") === label)); await page.settle(); };
  await press(0, "Add to the queue");
  check("from there a song goes into the queue of requests", page.posts("/api/add_manual").at(-1).body.platform === "spotify" && page.posts("/api/add_manual").at(-1).body.video_id === "spotify:track:" + "A".repeat(22) && page.word() === "Added to the queue.", page.posts("/api/add_manual"));
  await press(0, "Play now");
  check("or plays at once as a request", page.last("/api/music/play_now") === '{"value":9}' && page.posts("/api/spotify/start").length === 0, page.last("/api/music/play_now"));
  await press(1, "Play now");
  check("an album is for Spotify itself, and no queue takes it", page.last("/api/spotify/start") === JSON.stringify({ value: "spotify:album:" + "B".repeat(22) }) && !hits()[1].querySelectorAll("button").some((node) => node.getAttribute("aria-label") === "Add to the queue"), page.last("/api/spotify/start"));
  const many = page.posts("/api/add_manual").length; await page.press("music", "Spotify"); await press(0, "Add to the queue");
  check("in the view of Spotify it goes into Spotify's own queue", page.last("/api/spotify/queue") === JSON.stringify({ value: "spotify:track:" + "A".repeat(22) }) && page.posts("/api/add_manual").length === many && page.word() === "Added to the queue in Spotify.", page.word());
  await press(0, "Play now");
  check("and is played there", page.last("/api/spotify/start") === JSON.stringify({ value: "spotify:track:" + "A".repeat(22) }), page.last("/api/spotify/start"));
  const go = hold(page, "/api/spotify/search"); await page.look("sun"); await other("YouTube"); await go();
  check("an answer that comes too late does not take the place of the new one", /Found/.test(hits()[0].textContent) && hits().length === 1, hits().map((node) => node.textContent));
  await page.look("https://youtu.be/dQw4w9WgXcQ");
  check("a link goes where it leads", page.last("/api/search") === '{"query":"https://youtu.be/dQw4w9WgXcQ"}', page.last("/api/search"));
  page.said.hits = []; await page.look("nothing");
  check("nothing found is said", /Nothing found/.test(page.$(".area-music").textContent));
  page.said.refuse["/api/spotify/search"] = "Spotify does not answer. Close it and open it again."; await page.look("star");
  check("and so is a Spotify that does not answer", /does not answer/.test(page.$(".area-music").textContent) && page.all(".area-music .waits").length === 0);
  page.news("spotify_state", { ...APP, search: false }); await page.look("star");
  check("without the search of Spotify there is nothing to choose", page.last("/api/search") === '{"query":"star"}' && page.all(".area-music .head .choice").length === 0, page.last("/api/search"));
});
await part(async () => {                                    // the songs that were played
  const page = await music(), rows = () => page.all("#sheet .song"), field = () => page.$("#sheet-body input");
  await page.press("music", "Played");
  check("the last songs, the newest first", rows().length === 30 && /Old 0/.test(rows()[0].textContent) && /You, in Spotify/.test(rows()[0].textContent) && /@v1 · /.test(rows()[1].textContent), rows().length);
  check("an older one says its day", /Nov/.test(rows()[2].textContent) && !/Nov|Dec/.test(rows()[1].textContent), [rows()[1].textContent, rows()[2].textContent]);
  page.said.played = [{ ...PLAYED[0], id: 101, title: "Just now", requester: "mia" }, ...PLAYED]; const kept = rows()[0];
  page.news("queue_update", { queue: SONGS, playback_state: "paused" }); await page.settle();
  check("a pause is no reason to ask again", page.gets("/api/history").length === 1, page.gets("/api/history").length);
  page.news("history_update"); await page.settle();
  check("a song that is over comes on top, and the others keep their rows", rows().length === 31 && /Just now/.test(rows()[0].textContent) && rows()[1] === kept, rows().length);
  await page.press("sheet", "Load more");
  check("older ones are loaded, none of them twice", rows().length === 46 && new Set(rows().map((node) => node.querySelector("b").textContent)).size === 46 && page.all("#sheet button").find((node) => node.textContent === "Load more").hidden, rows().length);
  field().focus(); page.write("v44"); await page.pass(500);
  check("a viewer or a title can be looked for", page.gets("/api/history").at(-1).url.endsWith("&search=v44") && rows().length === 1 && /Old 44/.test(rows()[0].textContent), page.gets("/api/history").at(-1).url);
  page.mouse(rows()[0].querySelectorAll("button").at(-1)); await page.settle();
  check("a touch puts it into the queue again", page.last("/api/history/readd") === '{"id":56}' && page.word() === "Added to the queue.", page.last("/api/history/readd"));
  page.said.refuse["/api/history/readd"] = "That song is already in the queue."; page.mouse(rows()[0].querySelectorAll("button").at(-1)); await page.settle();
  check("if it is there already it says so", /already in the queue/.test(page.word()), page.word());
  field().focus(); page.write("nobody"); page.mouse(field()); page.$("#sheet-body form").dispatchEvent(new page.window.Event("submit")); await page.settle();
  check("nothing found is said here, too", /No song found/.test(page.sheet()), page.sheet());
  await page.press("sheet", "Close"); const many = page.gets("/api/history").length; page.news("history_update"); await page.settle();
  check("a closed list is not asked for any more", page.gets("/api/history").length === many);
  page.said.played = []; await page.press("music", "Played");
  check("an empty one says so", /No songs have been played yet/.test(page.sheet()), page.sheet());
  check("the area has no error", page.errors.length === 0, page.errors);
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
  await page.press("controls", "Close the entries");
  check("the second tap of the one that opened it does not close it", page.posts("/api/giveaway/open").length === 1 && page.posts("/api/giveaway/close").length === 0);
  await page.pass(3200); await page.press("controls", "Draw the winners");
  check("drawing ends the entries, so it asks first", page.posts("/api/giveaway/draw").length === 0);
  await page.pass(500); await page.press("controls", "Are you sure?");
  check("and draws with the second touch", page.posts("/api/giveaway/draw").length === 1);
  page.news("giveaway_updated", { state: { phase: "draw", count: 3, left: null, prize: "A mug", winners: [{ nickname: "Ida", status: "drawn", avatar_url: "" }] } });
  check("the winner is not told before the wheel has", !/Ida/.test($(".winners").textContent));
  page.news("giveaway_updated", { state: { phase: "done", count: 3, left: null, prize: "A mug", winners: [{ nickname: "Ida", status: "confirmed", avatar_url: "" }] } });
  check("and then with the name", /Ida/.test($(".winners").textContent));
  for (const label of ["Spin the wheel", "Stop speech", "Skip sound", "One more", "One less"]) await page.press("controls", label);
  check("wheel, sounds and wins", page.posts("/api/wheel/spin").length + page.posts("/api/audio/clear").length + page.posts("/api/audio/skip").length === 3 && page.posts("/api/games/wingoal/add").map((call) => call.body.amount).join() === "1,-1");
  await page.press("controls", "Stop");
  check("a poll that runs is ended in the same place, after a second touch", page.posts("/api/games/poll/stop").length === 0);
  await page.pass(500); await page.press("controls", "Are you sure?");
  check("and then it ends", page.posts("/api/games/poll/stop").length === 1);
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
const CONTROLS = { store: { tiknova_companion: '{"tab":"controls"}' } };
const twice = async (page, area, label) => { await page.press(area, label); await page.pass(500); await page.press(area, "Are you sure?"); await page.pass(1600); };
const section = (page, title) => page.all(".area-controls .part").find((node) => node.querySelector("h3").textContent === title), partOf = (page, title) => section(page, title).textContent;
const buttonOf = (page, title, label) => section(page, title).querySelectorAll("button").find((node) => node.textContent === label);
await part(async () => {                                    // the giveaway: its clock, and what is done about a winner
  const page = await start({}, CONTROLS), { $ } = page, news = (more) => page.news("giveaway_updated", { state: { count: 3, left: null, prize: "A mug", paused: false, held: false, winners: [], ...more } }), sent = (what) => page.posts("/api/giveaway/" + what);
  const winner = (name, status, more) => ({ username: name.toLowerCase(), nickname: name, avatar_url: "", status, left: 0, here: false, again: true, ...more });
  news({ phase: "open", left: 90 });
  await page.pass(10000);
  check("the clock of an open giveaway runs down", /A mug · 3 entrants · 1:20/.test(partOf(page, "Giveaway")), partOf(page, "Giveaway"));
  const more = buttonOf(page, "Giveaway", "+1 min");
  page.mouse(more); await page.settle(); await page.press("controls", "Pause / go on");
  check("it gets another minute, and can be paused", sent("more")[0].body.seconds === 60 && sent("pause").length === 1);
  news({ phase: "open", left: 80, paused: true }); await page.pass(5000);
  check("paused, it stands still", /1:20 · paused/.test(partOf(page, "Giveaway")), partOf(page, "Giveaway"));
  news({ phase: "open", left: 80, held: true }); await page.pass(5000);
  check("and so it does without TikTok, which is said", /1:20/.test(partOf(page, "Giveaway")) && page.all(".warn").some((node) => !node.hidden && /TikTok is not connected/.test(node.textContent)));
  news({ phase: "open" });
  check("one without an end has no minutes to add", more.hidden && !page.has("controls", "Pause / go on"));
  await page.pass(1000); await page.press("controls", "Cancel");
  check("cancelling asks first", sent("cancel").length === 0);
  await page.pass(500); await page.press("controls", "Are you sure?");
  check("and then does it", sent("cancel").length === 1);
  news({ phase: "claim", winners: [winner("Ida", "waiting", { left: 30, here: true }), winner("Leo", "confirmed")] });
  await page.pass(5000);
  check("how long a winner still has counts down", /has to answer in chat · 0:25/.test($(".winners").textContent), $(".winners").textContent);
  const here = page.all(".winner button")[0];
  news({ phase: "claim", winners: [winner("Ida", "waiting", { left: 20, here: true }), winner("Leo", "confirmed")] });
  check("their buttons stay the same ones under the finger", page.all(".winner button")[0] === here && /0:20/.test($(".winners").textContent));
  await page.press("controls", "Is here"); await twice(page, "controls", "Draw again");
  check("a winner is told to be here, or drawn again after a second touch", sent("confirm")[0].body.username === "ida" && sent("redraw")[0].body.username === "ida", page.posts());
  news({ phase: "done", count: 1, winners: [winner("Ida", "missed", { here: true })] });
  check("with nobody left there is nothing to draw again", !page.has("controls", "Draw again") && page.has("controls", "Is here"));
  await page.pass(800); await page.press("controls", "Take it off the screen");
  check("when it is over it is taken off the screen", sent("clear").length === 1 && !page.has("controls", "Cancel"));
  let go; const again = () => { page.said.slow = { "/api/giveaway": new Promise((done) => { go = done; }) }; page.news("disconnect"); page.news("connect"); };
  again(); await page.settle(); news({ phase: "open", count: 2, left: 60 }); go(); await page.settle();
  check("news that came first are not undone by a late answer", /2 entrants/.test(partOf(page, "Giveaway")) && page.has("controls", "Close the entries"), partOf(page, "Giveaway"));
  page.said.give = { phase: "closed", count: 2, left: null, prize: "A mug", winners: [] };
  again(); await page.settle(); page.news("giveaway_entered", { count: 7 }); go(); await page.settle();
  check("whoever came in meanwhile is counted, and the rest of the answer still taken", /entries closed/.test(partOf(page, "Giveaway")) && /7 entrants/.test(partOf(page, "Giveaway")), partOf(page, "Giveaway"));
});
await part(async () => {                                    // the small games: how they stand, and what came out
  const PEOPLE = ["Ida", "Leo", "Mia", "Zoe"].map((name) => ({ username: name.toLowerCase(), nickname: name, avatar_url: "" }));
  const poll = { running: true, question: "Tea or coffee?", options: ["Tea", "Coffee"], counts: [3, 1], total: 4, winner: null, remaining: 45 };
  const page = await start({ small: { wingoal: { wins: 0, target: 3 }, poll, pointsdrop: { running: false, left: 0, winners: [] }, battle: { running: false, left: 0, right: 0, left_label: "Red", right_label: "Blue" }, penalty: { running: false, goals: 0, saves: 0, ranking: [] }, coinmatch: { running: false, ranking: [] } } }, CONTROLS);
  const news = (game, state) => page.news("game_updated", { game, state }), one = (name) => page.all(".small .one").find((node) => node.textContent.startsWith(name));
  await page.pass(5000);
  check("a poll shows its question, its bars and its time", /voting · 0:40/.test(one("Poll").textContent) && /Tea or coffee\?/.test(one("Poll").textContent) && /3 votes · 75%/.test(one("Poll").textContent) && /1 vote · 25%/.test(one("Poll").textContent) && one("Poll").querySelector("i").style.width === "75%", one("Poll").textContent);
  const bar = one("Poll").querySelector(".tally");
  news("poll", { ...poll, counts: [3, 5], total: 8 });
  check("a vote moves the bars that are there", one("Poll").querySelector(".tally") === bar && bar.querySelector("i").style.width === "38%");
  news("poll", { ...poll, held: true, remaining: 30 }); await page.pass(3000);
  check("without TikTok its time stands still", /paused · 0:30/.test(one("Poll").textContent), one("Poll").textContent);
  news("poll", { ...poll, running: false, counts: [3, 5], total: 8, winner: 1 });
  check("and at the end the winner", /decided/.test(one("Poll").textContent) && page.all(".tally.won").length === 1 && /Coffee/.test(page.all(".tally.won")[0].textContent));
  check("a game without a result shows none", one("Points drop").querySelector(".outcome").hidden && one("Gift Battle").querySelector(".outcome").hidden && one("Coin Match").querySelector(".outcome").hidden && one("Penalty Battle").querySelector(".outcome").hidden);
  news("pointsdrop", { running: true, left: 2, winners: [PEOPLE[0]], remaining: 0 });
  check("Points Drop: who caught something, and how many are left", /2 left/.test(one("Points drop").textContent) && /Ida/.test(one("Points drop").textContent));
  await page.pass(1100); await page.press("controls", "End now"); await page.pass(500); await page.press("controls", "Are you sure?");
  check("it can be ended", page.posts("/api/games/pointsdrop/stop").length === 1);
  news("pointsdrop", { running: false, left: 0, winners: PEOPLE.slice(0, 2) });
  check("and says who it was", /Caught last time: Ida, Leo/.test(one("Points drop").textContent), one("Points drop").textContent);
  await page.pass(1100);
  news("coinmatch", { running: true, remaining: 60, ranking: PEOPLE.map((who, n) => ({ ...who, coins: 40 - n * 10 })) });
  check("Coin Match: the best three with their coins", /Ida40 coins/.test(one("Coin Match").textContent) && page.all(".ranked").length === 3 && !/Zoe/.test(one("Coin Match").textContent), one("Coin Match").textContent);
  news("coinmatch", { running: false, winner: PEOPLE[1], ranking: PEOPLE.map((who, n) => ({ ...who, coins: 40 - n * 10 })) });
  check("and who won", /won by Leo/.test(one("Coin Match").textContent));
  news("penalty", { running: true, goals: 3, saves: 1, keeper: { nickname: "Mia", saves: 1 }, ranking: [{ ...PEOPLE[0], goals: 2, shots: 3 }] });
  check("Penalty: goals, saves, the keeper and who shot", /Goals scored: 3 · Saves: 1 · In goal: Mia/.test(one("Penalty Battle").textContent) && /2 \/ 3/.test(one("Penalty Battle").textContent), one("Penalty Battle").textContent);
  news("battle", { running: false, left: 30, right: 10, left_label: "Red", right_label: "Blue", winner: "left" });
  check("Gift Battle: both sides and who won", /Red won/.test(one("Gift Battle").textContent) && /30 · 75%/.test(one("Gift Battle").textContent), one("Gift Battle").textContent);
});
await part(async () => {                                    // a second tap does not end what the first one has started
  const page = await start({ small: { wingoal: { wins: 0, target: 3 }, poll: { running: false } } }, CONTROLS), press = async () => { page.mouse(page.all(".small .one")[1].querySelectorAll("button").find((node) => !node.hidden)); await page.settle(); };
  await press(); page.news("game_updated", { game: "poll", state: { running: true, options: ["A"], counts: [0], total: 0 } });
  await press(); await page.pass(500); await press();
  check("a double tap starts a poll and lets it run", page.posts("/api/games/poll/start").length === 1 && page.posts("/api/games/poll/stop").length === 0);
  await page.pass(3500); await press(); await page.pass(500); await press();
  check("two taps after that end it", page.posts("/api/games/poll/stop").length === 1);
  page.news("game_updated", { game: "poll", state: { running: false, question: "Tea?", options: ["A"], counts: [4], total: 4, winner: 0 } }); await press();
  check("and one more does not start it again, which would wipe the votes", page.posts("/api/games/poll/start").length === 1);
  await page.pass(1100); await press();
  check("a moment later it can be started again", page.posts("/api/games/poll/start").length === 2);
});
await part(async () => {                                    // everything else that can be done in the game that runs
  const page = await start({}, CONTROLS), runs = async (key) => { page.said.running = key && { key, name: key }; page.news("arcade_changed"); await page.settle(); };
  const ONCE = { titan: { "Titan strikes now": "strike" }, clash: { "Asteroid storm": "storm" }, skyline: { "Call the storm off": "calm" }, vault: { "One more attempt": "extra" }, island: { "Open the line-up, or start now": "start", "Rescue the last one who went under": "rescue" },
    drift: { "Throw in asteroids": "asteroids" }, stardrop: { "Move the craters": "shuffle" }, sprint: { "Show the answer now": "skip" }, quiz: { "Show the answer now": "skip" } };
  const TWICE = { titan: { "Next Titan": "next" }, clash: { "End the round now": "finish" }, comet: { "End the race now": "finish" }, treasure: { "Bury a new treasure": "new", "Show where it is": "show" }, skyline: { "Start a new tower": "new" }, vault: { "A new vault": "new", "Show the code": "show" },
    versus: { "New game": "new" }, island: { "End the game": "stop" }, drift: { "New flight": "new" }, lamp: { "New night": "night" }, ...Object.fromEntries(["sprint", "quiz", "guess"].map((key) => [key, { "Not this one": "drop", "End the round": "stop", ...(key === "guess" && { "Show the answer now": "skip" }) }])) };
  for (const key of new Set([...Object.keys(ONCE), ...Object.keys(TWICE)])) {
    await runs(key);
    const count = (what) => page.posts("/api/" + key + "/" + what).length, fine = [];
    for (const [label, what] of Object.entries(ONCE[key] || {})) { await page.press("controls", label); fine.push(count(what) === 1); }
    for (const [label, what] of Object.entries(TWICE[key] || {})) { await page.press("controls", label); fine.push(count(what) === 0); await page.pass(500); await page.press("controls", "Are you sure?"); fine.push(count(what) === 1); await page.pass(1600); }
    check("what else the streamer can do in it, and what ends something asks first: " + key, fine.every(Boolean), fine);
  }
  // A question of their own
  const type = (label, value) => { page.all("#sheet input").find((node) => node.getAttribute("aria-label") === label && !node.value).focus(); page.write(value); };
  await runs("quiz"); await page.press("controls", "Ask a question now");
  type("Question", "Who is it?"); type("Right answer", "Me"); type("Wrong answer", "You"); type("Wrong answer", "They");
  await page.press("sheet", "Ask it now");
  check("a quiz question needs all its answers", page.posts("/api/quiz/ask").length === 0);
  type("Wrong answer", "Nobody");
  page.said.refuse["/api/quiz/ask"] = "Another question is on its way.";
  await page.press("sheet", "Ask it now");
  check("one that was refused is not lost", page.$("#cover").hidden === false && page.all("#sheet input")[0].value === "Who is it?" && /Another question/.test(page.$("#word").textContent));
  page.said.refuse = {}; await page.pass(3000); await page.press("sheet", "Ask it now");
  check("it is asked with the right answer in front", JSON.stringify(page.posts("/api/quiz/ask").at(-1).body) === '{"text":"Who is it?","answers":["Me","You","They","Nobody"]}' && page.$("#cover").hidden, page.posts("/api/quiz/ask").at(-1).body);
  await runs("guess");
  check("no question is open, so none can be answered", !page.has("controls", "The answer of the open question"));
  await page.press("controls", "Ask your own question"); type("Question with a number as its answer", "How many push-ups?"); await page.press("sheet", "Ask it now");
  check("a guess may be asked without its answer", JSON.stringify(page.posts("/api/guess/ask")[0].body) === '{"text":"How many push-ups?","answer":""}', page.posts("/api/guess/ask"));
  check("showing its answer would throw it away, so there is no button for that", !page.has("controls", "Show the answer now"));
  await page.press("controls", "The answer of the open question"); type("The answer of the open question", "42"); await page.press("sheet", "That is the answer");
  check("which is given when it is known, as a text", page.posts("/api/guess/solve")[0].body.answer === "42" && page.$("#cover").hidden && !page.has("controls", "The answer of the open question") && page.has("controls", "Show the answer now"));
  await page.press("controls", "Ask your own question"); type("Question with a number as its answer", "And sit-ups?"); await page.press("sheet", "Ask it now");
  await twice(page, "controls", "Not this one");
  check("a question that was dropped waits for no answer", !page.has("controls", "The answer of the open question"));
});
await part(async () => {                                    // wheel, goals and timer
  const page = await start({ spins: { count: 2, left_over: 1, names: ["Mia"] }, events: [{ id: 3, type: "wheel", username: "leo", nickname: "Leo", data: { label: "Dance" }, created_at: "2026-12-23T10:00:00Z" }] }, CONTROLS), { $ } = page, wheel = () => partOf(page, "Wheel of Fortune"), clock = () => $(".part .clock").textContent;
  check("the wheel: where it stopped, who waits and what is left over", /Last result: Dance \(spun by Leo\)/.test(wheel()) && /2 spins are waiting/.test(wheel()) && /1 spin is left over from the last time\. Mia/.test(wheel()), wheel());
  await page.press("controls", "Spin them now");
  check("those are spun now", page.posts("/api/wheel/waiting/spin").length === 1 && !page.has("controls", "Spin them now") && /1 spin is waiting/.test(wheel()), wheel());
  await twice(page, "controls", "Clear");
  check("or cleared, after a second touch", page.posts("/api/wheel/waiting/clear").length === 1 && !page.has("controls", "Clear"));
  page.news("wheel_waiting", { count: 1, left_over: 0, names: [] }); page.news("live_event", { type: "wheel", username: "", nickname: "", label: "Sing" });
  check("and news from the wheel are seen", /Last result: Sing(?! \()/.test(wheel()) && /1 spin is waiting/.test(wheel()), wheel());
  const plus = await page.press("controls", "Roses: One more");
  check("a goal can be counted by hand", JSON.stringify(page.posts("/api/goals/1/change")[0].body) === '{"mode":"add","amount":1}' && /Roses6 \/ 10/.test(partOf(page, "Goals")), partOf(page, "Goals"));
  await page.press("controls", "Roses: One less");
  page.news("goals_updated", { goals: [{ id: 1, name: "Roses", current_value: 0, target_value: 10, active: true }, { id: 2, name: "Likes", current_value: 1, target_value: 5, active: false }] });
  check("both ways, never below nothing, and with the same button as before", page.posts("/api/goals/1/change")[1].body.mode === "subtract" && /0 \/ 10/.test(partOf(page, "Goals")) && !/Likes/.test(partOf(page, "Goals")) && section(page, "Goals").querySelectorAll("button")[1] === plus && section(page, "Goals").querySelectorAll("button")[0].disabled);
  page.news("goals_updated", { goals: [] });
  check("without goals there is no place for them", section(page, "Goals").hidden);
  const added = () => page.posts("/api/timer/add").map((call) => call.body.seconds).join();
  await page.press("controls", "+30 min"); await page.press("controls", "−5 min");
  check("the timer: half an hour more, five minutes less", added() === "1800,-300", added());
  await page.press("controls", "Other…"); $("#sheet input").focus(); page.write("2,5"); await page.press("sheet", "Add");
  await page.press("controls", "Other…"); $("#sheet input").focus(); page.write("7"); await page.press("sheet", "Remove");
  check("or any number of minutes", added() === "1800,-300,150,-420" && $("#cover").hidden, added());
  page.said.full = true; await page.press("controls", "Other…"); $("#sheet input").focus(); page.write("9"); $("#sheet input").dispatchEvent(Object.assign(new page.window.Event("keydown"), { key: "Enter" })); await page.settle();
  check("the key on the phone's keyboard adds them, and what was typed stays if nothing was added", added().endsWith(",540") && !$("#cover").hidden && $("#sheet input").value === "9", [added(), $("#sheet input").value]);
  await page.press("sheet", "Close");
  await page.press("controls", "+1 min");
  check("one that is at its limit says so", /at its limit/.test($("#word").textContent), $("#word").textContent);
  page.news("timer_updated", { remaining: 0, running: false, server_time: 1798000100, ends_at: 0 }); page.news("timer_ended", {});
  check("and so does one that reached zero, with nothing left to take away", /reached zero/.test($("#word").textContent) && clock() === "00:00:00" && buttonOf(page, "Timer", "−5 min").disabled && /Finished/.test(partOf(page, "Timer")));
});
await part(async () => {                                    // many rules
  const many = Array.from({ length: 13 }, (_none, n) => ({ id: n + 1, name: n === 7 ? "Big Confetti rain" : "Rule " + n, enabled: true })), page = await start({ rules: many }, CONTROLS), seen = () => page.all(".own button").filter((node) => !node.hidden).map((node) => node.textContent).join();
  const field = page.all(".area-controls input").find((node) => node.getAttribute("aria-label") === "Search rules");
  check("many rules can be searched", !field.closest("[hidden]") && page.all(".own button").length === 13);
  field.focus(); page.write("rain conf");
  check("by all the words that are typed", seen() === "Big Confetti rain", seen());
  page.said.rules = many.map((rule) => ({ ...rule })).concat({ id: 20, name: "Confetti and rain", enabled: true }); page.news("setup_loaded"); await page.settle();
  check("rules that come meanwhile are searched as well", seen() === "Big Confetti rain,Confetti and rain", seen());
  page.write("nothing like it");
  check("and nothing found is said", seen() === "" && page.all(".area-controls .nothing").some((node) => !node.hidden && /No rule has these words/.test(node.textContent)));
  await page.press("controls", "Clear");
  check("one touch brings all of them back", page.all(".own button").every((node) => !node.hidden));
  const few = await start({}, CONTROLS);
  check("a few need no search", few.all(".area-controls input").find((node) => node.getAttribute("aria-label") === "Search rules").closest("[hidden]"));
});

// ── Games ────────────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"games"}' } }), { $ } = page, order = () => page.posts().map((call) => call.url.replace("/api/", "") + " " + JSON.stringify(call.body));
  check("a level has the name it has in the dashboard, a newer one its own", /Garden/.test($(".levels").textContent) && /Newer than the app/.test($(".levels").textContent), $(".levels").textContent);
  await page.press("games", "Start playing");
  check("starting switches the game on and opens its window", order().join(" · ") === 'home/config {"enabled":true} · play/open {"game":"home","shape":"last"}', order());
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
  await page.pass(4000);
  const again = await page.press("games", "Start over");
  page.news("home_updated", { state: { ...page.said.home, elapsed: 70 } }); await page.pass(500);
  check("the button that has asked is still there when the game reports", page.all(".playing button").includes(again) && /Are you sure/.test(again.textContent) && page.posts("/api/home/play").length === 1);
  page.mouse(again); await page.settle();
  check("starting over is the same level from its beginning", page.posts("/api/home/play").length === 2 && page.posts("/api/home/play")[1].body.deck === "living", page.posts("/api/home/play"));
  check("on the tour nobody has to choose it", !page.has("games", "Random tour"));
  page.said.home = round({ after: "same", stay: "living" }); await page.pass(4500);
  check("whoever stays in a level", /Living room/.test($(".later").textContent), $(".later").textContent);
  await page.press("games", "Random tour");
  check("goes on the tour with one touch", page.posts("/api/home/then").at(-1).body.deck === "tour" && /The random tour is on/.test($("#word").textContent) && /The chat votes/.test($(".later").textContent) && !page.has("games", "Random tour"), $("#word").textContent);
  await page.press("games", "Arcade"); await page.press("games", "Start");
  check("an Arcade game is switched on", page.posts("/api/titan/config")[0].body.enabled === true && !/VacuumAdventure/.test($(".arcade").textContent));
  page.said.running = { key: "lamp", name: "Lamplighter" }; page.news("arcade_changed"); await page.settle();
  await page.press("games", "Open"); await page.press("games", "Stop");
  check("one with a window can be opened where it was, and every one stopped", JSON.stringify(page.posts("/api/play/open").at(-1).body) === '{"game":"lamp","shape":"last"}' && page.posts("/api/lamp/config")[0].body.enabled === false);
});

await part(async () => {                                    // the window opens where it was the last time, unless somebody chooses another shape
  const page = await start({}, { store: { tiknova_companion: '{"tab":"games"}' } }), shapes = () => page.posts("/api/play/open").map((call) => call.body.shape).join(), on = () => page.$(".shapes .on").textContent;
  page.said.running = { key: "home", name: "VacuumAdventure" }; page.news("arcade_changed"); await page.settle();
  await page.press("games", "Start playing");
  check("the computer is asked for the last window even if this page knows of none", shapes() === "last" && on() === "Wide window", [shapes(), on()]);
  page.news("play_windows", { remembered: ["home"] });
  check("closing a game makes it known here", on() === "Window as last time" && page.has("games", "Window as last time"), on());
  await page.press("games", "Start playing");
  check("and it stays the one that is taken", shapes() === "last,last", shapes());
  await page.press("games", "Tall window"); await page.press("games", "Station Shine"); await page.press("games", "VacuumAdventure");
  check("a choice holds while somebody looks around", on() === "Tall window", on());
  await page.press("games", "Start playing"); await page.press("games", "Station Shine"); await page.press("games", "VacuumAdventure"); await page.press("games", "Start playing");
  check("for one start, then it is the last window again", shapes() === "last,last,portrait,last", shapes());
});

await part(async () => {                                    // what gifts do: a preset with one touch
  const page = await start({}, { store: { tiknova_companion: '{"tab":"games"}' } }), { $ } = page, box = $(".gift-sets"), sets = () => page.all(".preset"), lit = () => sets().filter((one) => one.getAttribute("aria-pressed") === "true" && one.classList.contains("on")).map((one) => one.querySelector("b").textContent).join(), touch = async (n) => { page.mouse(sets()[n]); await page.settle(); };
  const posts = () => page.posts("/api/gifts/choose").map((call) => call.body), asked = () => page.calls.filter((call) => /gifts\/choice/.test(call.url)).length;
  check("the presets stand above the levels, one of them is lit", !box.hidden && box.nextElementSibling === $(".levels") && lit() === "Lots going on", lit());
  check("each has its name and what its gifts cost", sets().map((one) => one.textContent).join("|") === "Lots going on1 to 29,999|Balanced1 to 2,150|Earn more5 to 5,000|Big gifts30 to 29,999|Friday <b>night</b>5|Nobody knows–", sets().map((one) => one.textContent));
  check("it says which games a touch changes", /VacuumAdventure, Station Shine and Lamplighter together/.test(box.textContent) && $(".gift-sets h3").textContent === "Gifts in VacuumAdventure", box.textContent);
  check("nothing can be made, renamed or deleted here", page.all(".gift-sets button").filter((one) => !one.closest("[hidden]") && !one.hidden).length === 6);
  const second = sets()[1]; await touch(1);
  check("one touch chooses, without a question", JSON.stringify(posts()) === '[{"game":"home","id":"even"}]' && lit() === "Balanced" && sets()[1] === second, posts());
  await page.press("games", "Station Shine"); check("the other game has it, too", lit() === "Balanced" && $(".gift-sets h3").textContent === "Gifts in Station Shine", lit());
  await touch(4); check("one of the streamer's own as well", posts()[1].id === "0a1b2c3d" && posts()[1].game === "shine" && lit() === "Friday <b>night</b>" && !$(".preset b b"), lit());
  page.said.together = false; Object.assign(page.said.gifts.shine, { preset: "big" }); const before = asked(); ["home_updated", "shine_updated"].forEach((name) => page.news(name, { state: page.said.home, event: "config" })); page.news("gift_choice", {}); await page.pass(300);
  check("what is chosen on the computer is lit here, with one question", lit() === "Big gifts" && asked() === before + 1, [lit(), asked() - before]);
  check("and the switch of the computer counts", /changes only the gifts in Station Shine\./.test(box.textContent), box.textContent);
  page.news("shine_updated", { state: page.said.home, event: "beat" }); await page.pass(300); check("a round that goes on asks nothing", asked() === before + 1);
  Object.assign(page.said.gifts.shine, { changed: true }); page.news("shine_updated", { state: page.said.home, event: "config" }); await page.pass(300); check("a gift that was exchanged is told", /Big gifts is changed\./.test(box.textContent) && lit() === "Big gifts", box.textContent);
  Object.assign(page.said.gifts.shine, { preset: "", changed: false, mixture: true, sets: page.said.gifts.shine.sets.slice(0, 5).concat({ id: "before", name: "", least: 1, most: 9 }) }); page.news("gift_presets", {}); await page.pass(300);
  check("a mixture, and what was there before", lit() === "" && /This is your own mixture\./.test(box.textContent) && sets().at(-1).textContent === "What you had before1 to 9" && sets().length === 6, box.textContent);
  await touch(5); check("comes back with a touch", posts().at(-1).id === "before");
  page.said.gifts.home.sets.splice(4, 1); await page.press("games", "VacuumAdventure"); page.said.gifts.home.sets.splice(0, 0); check("a deleted one is gone when the game is shown again", sets().length === 5 && !/Friday/.test(box.textContent), box.textContent);
  page.said.refuse["/api/gifts/choose"] = "There is no preset with that name."; await touch(2); check("a refusal is told, and nothing is lit that does not count", $("#word").textContent === "There is no preset with that name." && lit() !== "Earn more", [lit(), $("#word").textContent]);
  page.said.refuse = {}; await page.press("games", "Arcade"); check("those of Lamplighter stand below the list of games", $(".gift-sets h3").textContent === "Gifts in Lamplighter" && !box.hidden && $(".arcade").nextElementSibling === box);
  page.said.running = { key: "lamp", name: "Lamplighter" }; page.news("arcade_changed"); await page.settle(); check("and above it while it runs", box.nextElementSibling === $(".arcade"));
  await touch(3); check("they are chosen for Lamplighter", posts().at(-1).game === "lamp"); await page.press("games", "VacuumAdventure"); check("then the levels come behind them again", box.nextElementSibling === $(".levels"));
  page.said.gifts.home.sets = page.said.gifts.home.sets.concat(Array.from({ length: 12 }, (_none, n) => ({ id: "own" + n, name: "Own " + n, least: 1, most: 2 }))); page.news("gift_presets", {}); await page.pass(300);
  check("many are folded", sets().length === 10 && page.has("games", "Load more"), sets().length); await page.press("games", "Load more"); check("and unfolded", sets().length === 17 && !page.has("games", "Load more"), sets().length);
  await page.tab("Live"); const still = asked(); page.news("gift_choice", {}); await page.pass(300); check("nobody is asked while something else is open", asked() === still); await page.tab("Games"); check("but when it is opened again", asked() === still + 1, asked() - still);
  check("nothing broke", !page.errors.length, page.errors);
});
await part(async () => {                                    // the page is opened where the presets are
  const page = await start({}, { store: { tiknova_companion: '{"tab":"games"}' }, quick: true }), { $ } = page, asked = () => page.calls.filter((call) => /gifts\/choice/.test(call.url)).length;
  check("the presets are there without a touch, for one question", !$(".gift-sets").hidden && page.all(".preset").length === 6 && asked() === 1, [$(".gift-sets").hidden, asked()]);
  await page.press("games", "Station Shine"); check("another game is asked for once as well", $(".gift-sets h3").textContent === "Gifts in Station Shine" && asked() === 2, asked());
  page.news("connect"); await page.settle(); check("and once more after a lost connection", asked() === 3, asked());
  check("a short list has no name in its head", $(".gift-sets .count").textContent === "", $(".gift-sets .count").textContent);
  check("nothing broke", !page.errors.length, page.errors);
});
await part(async () => {                                    // the one that counts is always in sight, and an answer that comes late counts for nothing
  const page = await start({}, { store: { tiknova_companion: '{"tab":"games"}' } }), { $ } = page, lit = () => page.all(".preset").filter((one) => one.classList.contains("on")).map((one) => one.querySelector("b").textContent).join();
  page.said.gifts.home.sets = page.said.gifts.home.sets.concat(Array.from({ length: 12 }, (_none, n) => ({ id: "own" + n, name: "Own " + n, least: 1, most: 2 }))); page.said.gifts.home.preset = "own9"; page.news("gift_choice", {}); await page.pass(300);
  check("also behind the fold, and the head names it", lit() === "Own 9" && page.all(".preset").length === 18 && $(".gift-sets .count").textContent === "Own 9", [lit(), page.all(".preset").length, $(".gift-sets .count").textContent]);
  let let_go; page.said.slow = { "/api/gifts/choice": new Promise((done) => { let_go = done; }) }; page.news("gift_choice", {}); await page.pass(300); page.said.slow = {};
  page.mouse(page.all(".preset")[1]); await page.settle(); check("a touch counts at once", lit() === "Balanced", lit());
  page.said.gifts.home.preset = "big"; let_go(); await page.settle(); check("whatever was asked for before it", lit() === "Balanced", lit());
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

// ── The areas behind "More" ──────────────────────────────────────────────────
await part(async () => {
  const page = await start(), { $ } = page, last = () => page.all(".tab").at(-1);
  check("the last place of the bar is for all others", last().querySelector(".name").textContent === "More" && !last().classList.contains("on"));
  page.mouse(last()); await page.settle();
  check("it offers what has no place of its own", page.all("#sheet .pickme").map((node) => node.textContent).join() === "Games,Translator,Text-to-Speech,World Clock", page.all("#sheet .pickme").map((node) => node.textContent));
  await page.press("sheet", "World Clock");
  check("a touch opens it, and the bar says which one is open", page.sees() === "clock" && $("#cover").hidden && last().querySelector(".name").textContent === "World Clock" && last().classList.contains("on") && page.kept().tab === "clock", page.sees());
  await page.tab("Chat");
  check("and it is More again afterwards", last().querySelector(".name").textContent === "More" && !last().classList.contains("on"));
  check("no area starts with an error", page.errors.length === 0, page.errors);
});

// ── Translator ───────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"translator"}' } }), area = page.$(".area-translator"), [from, into, voice, mine] = area.querySelectorAll("select"), text = area.querySelector("textarea"), said = area.querySelector(".said");
  const last = (url) => { const all = page.posts(url); return all.length ? all[all.length - 1].body : null; }, choose = async (node, value) => { node.value = value; node.dispatchEvent(new page.window.Event("change")); await page.settle(); };
  const type = async (words) => { text.focus(); text.value = ""; page.type(words); await page.settle(); };
  check("the field stands above the settings", area.children.indexOf(text) < area.children.findIndex((node) => node.classList.contains("part")));
  check("from the streamer's language into another one", from.value === "en" && into.value === "es" && mine.value === "en" && area.querySelector(".result").hidden, [from.value, into.value]);
  await type("teh stream"); await page.press("translator", "Translate");
  check("it translates", last("/api/translate").source === "en" && last("/api/translate").target === "es" && said.textContent === "Hola a todos" && !area.querySelector(".result").hidden, last("/api/translate"));
  await page.press("translator", "Say on stream");
  check("and says on stream what stands there, in a voice of that language", page.posts("/api/translate").length === 1 && JSON.stringify(last("/api/tts/speak")) === '{"text":"Hola a todos","voice":"edge:es-ES-ElviraNeural","on_stream":true}', last("/api/tts/speak"));
  await type("something else");
  check("an old translation does not stay under new words", area.querySelector(".result").hidden);
  await page.press("translator", "Say on stream");
  check("one touch translates and says it", page.posts("/api/translate").length === 2 && page.posts("/api/tts/speak").length === 2);
  await choose(voice, "es_002"); await page.press("translator", "Say on stream");
  check("another voice is used at once, and the computer remembers it", JSON.stringify(last("/api/translate/voice")) === '{"language":"es","voice":"es_002"}' && last("/api/tts/speak").voice === "es_002", last("/api/tts/speak"));
  await page.press("translator", "Swap the languages");
  check("the languages change places, and the translation is the text now", from.value === "es" && into.value === "en" && text.value === "Hola a todos", [from.value, into.value, text.value]);
  await choose(into, "fr"); await page.press("translator", "Say on stream");
  check("a language without a voice says so and nothing is sent", page.posts("/api/tts/speak").length === 3 && /no voice/.test(page.$("#word").textContent), page.$("#word").textContent);
  check("the device remembers the language", page.kept().into === "fr", page.kept());
  await page.press("translator", "Clear"); await page.press("translator", "Translate");
  check("nothing typed, nothing asked", text.value === "" && /Type something/.test(page.$("#word").textContent), page.$("#word").textContent);
  const flip = area.querySelectorAll(".toggle"); page.mouse(flip[0]); await page.settle();
  check("the switches are the settings of the computer", JSON.stringify(last("/api/translate/config")) === '{"chat":true}' && flip[0].getAttribute("aria-checked") === "true" && flip[1].getAttribute("aria-checked") === "true" && flip[2].getAttribute("aria-checked") === "false", last("/api/translate/config"));
  page.said.refuse["/api/translate/config"] = "No."; page.mouse(flip[2]); await page.settle();
  check("one that failed goes back", flip[2].getAttribute("aria-checked") === "false");
  page.news("translation_config", { ...page.said.answers, my_language: "es", my_language_name: "Spanish" });
  check("another language of the streamer is followed", from.value === "es" && mine.value === "es" && into.value === "fr", [from.value, mine.value, into.value]);
  text.focus(); page.write("wait"); check("a text that is being written is not lost to a new page", await page.window.TN.busy() === true);
  text.blur(); check("one that is done with is no reason to wait", await page.window.TN.busy() === false);
});

await part(async () => {                                    // answers that come late
  const page = await start({}, { store: { tiknova_companion: '{"tab":"translator"}' } }), area = page.$(".area-translator"), text = area.querySelector("textarea"), asked = () => page.posts("/api/translate").map((call) => call.body.text).join();
  const type = async (words) => { text.focus(); text.value = ""; page.type(words); await page.settle(); };
  await type("helo"); let go = hold(page, "/api/translate"); await page.press("translator", "Translate"); await type("hello"); await page.press("translator", "Translate"); await go();
  check("a text that was corrected and pressed again is translated again", asked() === "helo,hello" && !area.querySelector(".result").hidden, asked());
  await type("good"); go = hold(page, "/api/translate"); await page.press("translator", "Translate"); await type("good night"); await go();
  check("one that is only typed on is not", asked() === "helo,hello,good" && area.querySelector(".result").hidden, asked());
  go = hold(page, "/api/translate"); await page.press("translator", "Say on stream"); await type("good night and"); await page.press("translator", "Say on stream"); await go();
  check("what stood there when it was touched is said, once, though more is being typed", page.posts("/api/tts/speak").length === 1 && asked() === "helo,hello,good,good night" && text.value === "good night and", [page.posts("/api/tts/speak").map((call) => call.body), asked()]);
});

// ── Text-to-Speech ───────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"speech"}' } }), area = page.$(".area-speech"), field = area.querySelector("input"), slider = area.querySelector("input[type=range]"), [language, voice, who] = area.querySelectorAll("select"), flip = area.querySelectorAll(".toggle");
  const last = (url) => { const all = page.posts(url); return all.length ? all[all.length - 1].body : null; }, choose = async (node, value) => { node.value = value; node.dispatchEvent(new page.window.Event("change")); await page.settle(); };
  check("it shows how speech is set", flip[0].getAttribute("aria-checked") === "false" && language.value === "en" && voice.value === "en_us_001" && who.value === "everyone" && slider.value === "80", [language.value, voice.value, who.value, slider.value]);
  page.mouse(flip[0]); await page.settle();
  check("chat is read aloud with one touch, and no other setting is sent", JSON.stringify(last("/api/tts/config")) === '{"enabled":true}' && flip[0].getAttribute("aria-checked") === "true", last("/api/tts/config"));
  field.focus(); page.type("Welcome"); page.key("Enter"); page.key("Enter"); await page.settle();
  check("a line is said once, in this voice and as loud", page.posts("/api/tts/speak").length === 1 && JSON.stringify(last("/api/tts/speak")) === '{"text":"Welcome","on_stream":true,"voice":"en_us_001","volume":80}' && field.value === "", last("/api/tts/speak"));
  page.said.refuse["/api/tts/speak"] = "No voice service answered."; field.focus(); page.type("again"); page.key("Enter"); await page.settle();
  check("a line that was not said comes back", field.value === "again" && /No voice service/.test(page.$("#word").textContent), field.value);
  await choose(language, "es");
  check("another language brings its first voice", last("/api/tts/config").voice === "es_002" && voice.value === "es_002" && voice.querySelectorAll("option").length === 2, last("/api/tts/config"));
  await choose(who, "moderators"); check("who may use it", JSON.stringify(last("/api/tts/config")) === '{"permissions":"moderators"}');
  slider.focus(); page.write("30"); await page.pass(300); check("how loud", JSON.stringify(last("/api/tts/config")) === '{"volume":30}', last("/api/tts/config"));
  page.said.refuse["/api/tts/config"] = "No."; await choose(voice, "edge:es-ES-ElviraNeural");
  check("a voice the computer refused goes back", voice.value === "es_002", voice.value);
  page.news("tts_config", { ...page.said.speech, enabled: false, voice: "en_us_001" });
  check("what is changed on the computer is seen here", flip[0].getAttribute("aria-checked") === "false" && voice.value === "en_us_001" && language.value === "en", [voice.value, language.value]);
  await page.press("speech", "Skip this one"); await page.press("speech", "Stop all speech");
  check("speech is stopped", page.posts("/api/audio/skip").length === 1 && page.posts("/api/audio/clear").length === 1);
});

// ── The World Clock ──────────────────────────────────────────────────────────
await part(async () => {
  const page = await start({}, { store: { tiknova_companion: '{"tab":"clock"}' } }), area = page.$(".area-clock"), add = area.querySelector("select"), rows = () => area.querySelectorAll(".place"), last = () => page.posts("/api/worldclock/place").at(-1).body;
  check("a clock for every audience", rows().length === 2 && /Germany/.test(rows()[0].textContent) && /Japan/.test(rows()[1].textContent) && /\d/.test(rows()[1].querySelector(".time").textContent), area.textContent.slice(0, 200));
  check("when to go live: today, this week and for each day", area.querySelectorAll(".best").length === 2 && area.querySelectorAll(".daily .row").length === 7 && area.querySelectorAll(".days:not(.axis)").length === 7 && area.querySelectorAll(".days:not(.axis) .hour").length === 168, area.querySelectorAll(".days .hour").length);
  check("an hour is as good as in the dashboard", new Set(area.querySelectorAll(".days .hour").map((node) => node.dataset.level)).size > 2 && area.querySelectorAll(".hour.now").length === 1, area.querySelectorAll(".days .hour").map((node) => node.dataset.level).join(""));
  add.value = "BR America/Sao_Paulo"; add.dispatchEvent(new page.window.Event("change")); await page.settle();
  check("a country is added", rows().length === 3 && JSON.stringify(last()) === '{"country":"BR","zone":"America/Sao_Paulo","main":false}' && add.value === "", last());
  const press = async (row, sign) => { page.mouse(rows()[row].querySelectorAll("button")[sign]); await page.settle(); };
  await press(2, 0); check("the most important one gets a star", last().main === true && rows()[2].querySelector(".star").getAttribute("aria-pressed") === "true", last());
  await page.pass(500); await press(1, 1); check("and one is taken away", last().remove === true && last().zone === "Asia/Tokyo" && rows().length === 2, last());
  await page.pass(500); add.value = "FR Europe/Paris"; add.dispatchEvent(new page.window.Event("change")); await page.settle(); await page.pass(500);
  await press(0, 1); await press(0, 1);
  check("a double tap takes one country away, not the next one too", rows().length === 2 && last().zone === "Europe/Berlin", last());
  await page.pass(500); await press(0, 0); await press(0, 0);
  check("and gives a star once", page.posts("/api/worldclock/place").filter((call) => call.body.zone === "America/Sao_Paulo").length === 3, page.posts("/api/worldclock/place").map((call) => call.body));
  await page.pass(500);
  page.said.refuse["/api/worldclock/place"] = "No."; await press(1, 1);
  check("what the computer refused stays", rows().length === 2);
  page.news("worldclock_updated", { places: [], on_live: true });
  check("without an audience it says what this is for", rows().length === 0 && /Choose the countries/.test(area.textContent) && area.querySelectorAll(".part")[0].hidden);
  const live = await start(), chips = live.$(".area-live .chips");
  check("the clocks stand in the area Live, too", !chips.hidden && chips.children.length === 2 && /Germany/.test(chips.children[0].textContent), chips.textContent);
  live.news("worldclock_updated", { places: live.said.clocks.places, on_live: false });
  check("unless the streamer does not want them there", chips.hidden);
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
      calls.push([method, url, body === undefined ? {} : body]);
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
  const page = open(DASHBOARD, [{ code: "Date.now = () => 1798000000000 + performance.now();" }, ...scripts(DASHBOARD, /speaker|worldclock|gift_sets|dashboard\//)], async (url, body, method) => {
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
  const read = $("#translation-read"); page.news("tts_config", { enabled: true, voice: "en_us_001", volume: 80, read_translation: true });
  check("chat read in the streamer's language, switched on a phone, shows under Translator", read.checked === true);
  page.news("tts_config", { enabled: true, voice: "en_us_001", volume: 80, read_translation: false }); check("and off again", read.checked === false);
  await press("off");
  check("switching off closes everything", sent.at(-1)[1].on === false && !hidden("#companion-off") && hidden("#companion-on") && hidden("#companion-help"));
  check("the dashboard has no error from it", !page.errors.some((line) => /companion/.test(line)), page.errors.slice(0, 3));
});

console.log("CALLS " + JSON.stringify([...new Set(calls.map((call) => JSON.stringify(call)))].map((call) => JSON.parse(call))));
console.log("EVENTS " + JSON.stringify([...events]));
process.exit(failed ? 1 : 0);
