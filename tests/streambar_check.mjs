// The stream bar over a 3D game (templates/streambar.html): the strip, the plates under it and the chat, with the real page and its scripts, a made-up
// server and a clock that only moves when a check says so. Nothing is drawn here, so how wide a text is gets counted from its letters.
// Run by tests/test_cockpit_page.py, or by hand: node tests/streambar_check.mjs <the page as a file> <folder with the languages, static/i18n>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "./mini_dom.mjs";

const JS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "static/js/"), HTML = fs.readFileSync(process.argv[2], "utf8"), WORDS = process.argv[3];
const OWN = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).find((code) => code.includes("PART"));
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };
const alike = (one, two) => JSON.stringify(one) === JSON.stringify(two), START = 1.8e9;

const BAR = { live: "on", mic: "", key: "F8", chat: true, gift_from: 1000, program: "studio", match: null, note: "" };
const side = (points, ...names) => ({ people: names.map((name) => ({ name, avatar_url: "" })), points, helpers: [] });
const MATCH = { sides: [side(4820, "Melis"), side(3950, "Mia")], left: 161, most: 299, bonus: { times: 2, in: 20 }, over: false, result: "" };
const line = (id, nickname, message, more) => ({ id, username: nickname.toLowerCase(), nickname, message, translated: "", language: "", badges: [], ...more });
const gift = (nickname, diamonds_total, more) => ({ type: "gift", username: nickname.toLowerCase(), nickname, gift: "Galaxy", count: 1, diamonds_total, gift_image: "/user/gifts/galaxy.png", ...more });

/** One of the two windows. `tell` is a piece of news of the server, `bar` the state of the bar as the server says it from now on. */
async function start(part, { bar = {}, stats = {}, chat = [], words = {}, language = "en", wide = 600 } = {}) {
  const said = { bar: { ...BAR, ...bar }, stats: { began: START - 5048, viewers: 128, diamonds: 42310, ...stats }, chat };
  const before = `Date.now = () => ${START * 1000} + performance.now(); location.pathname = "/streambar/${part}"; innerWidth = ${wide}; innerHeight = ${part === "chat" ? 200 : 220}; Image = function () { return document.createElement("img"); };`;
  const page = open(HTML, [{ code: before }, JS + "overlay.js", JS + "art.js", { code: OWN }], (url) => url === "/api/cockpit/bar" ? structuredClone(said) : {}, { words, language });
  const { $ } = page;
  page.font = () => parseFloat($("#strip").style.fontSize) || 15;
  /** About as wide as Windows draws it: bold letters, digits of one width, and signs of East Asia as wide as they are high. */
  const letters = (text) => [...text].reduce((all, one) => all + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(one) ? 1 : /\p{M}/u.test(one) ? 0 : /[ .,:]/.test(one) ? 0.3 : /\p{Lu}/u.test(one) ? 0.7 : 0.6), 0) * page.font();
  Object.defineProperty($("#strip"), "offsetWidth", { get() {
    const strip = $("#strip"), has = (name) => strip.classList.contains(name), one = (id, sign) => $(id).hidden ? 0 : letters($(id).textContent.trim()) + sign * page.font() + 6 + 18;
    const live = letters($("#live-time").textContent) + 17 + (has("close") && $("#live").className === "on" ? 0 : letters($("#live-word").textContent) + 5) + 18;
    return Math.round(24 + live + one("#viewers", 1) + one("#coins", 1) + one("#mic", 1) + ($("#key").hidden ? -10 : letters($(has("brief") ? "#key .less" : "#key .more").textContent) * .867 + 24 + 7 + 26));
  } });
  Object.defineProperty($("#chat"), "offsetHeight", { get: () => 22 + $("#chat").children.reduce((all, row) => all + 20 * Math.min(2, Math.ceil(letters(row.textContent) / 300)) + 5, -5) });
  page.socket.connected = true; page.news("connect");
  await page.pass(300);
  page.bar = async (more) => { Object.assign(said.bar, more); page.news("bar", structuredClone(said.bar)); await page.settle(); };
  page.is = (id) => $(id).classList.contains("on");
  page.rows = () => $("#chat").children.map((row) => row.textContent.replace(/\s+/g, " ").trim());
  page.strip = () => ["#live", "#viewers", "#coins", "#mic", "#key"].filter((id) => !$(id).hidden).map((id) => $(id).textContent.trim());
  return page;
}
async function part(run) { try { await run(); } catch (error) { failed++; console.log("FAIL broke off: " + error.message + (error.stack.match(/streambar_check\.mjs:\d+/) || [""])[0].replace(/^.*:/, " in line ")); } }

// ── The strip ──
await part(async () => {
  const page = await start("top"), { $ } = page;
  check("live: the time, viewers, coins, the key", alike(page.strip(), ["Live1:24:08", "128", "42,310", "F8Control panelPanel"]) && $("#live").className === "on", page.strip());
  check("without OBS nobody knows about the microphone, so it is not there", $("#mic").hidden);
  await page.pass(3000); check("the time goes on by itself, once a second", $("#live-time").textContent === "1:24:11", $("#live-time").textContent);
  await page.bar({ mic: "on" }); check("OBS says the microphone is on", $("#mic").textContent.trim() === "on" && $("#mic").className === "on" && $("#mic-cross").style.display === "none");
  await page.bar({ mic: "off" }); check("… and off: in red, with the crossed-out sign", $("#mic").textContent.trim() === "off" && $("#mic").className === "off" && $("#mic-cross").style.display === "");
  await page.bar({ live: "paused" }); check("paused: said so, and the time stays", $("#live").className === "paused" && /^Paused1:24:/.test($("#live").textContent.trim()), $("#live").textContent);
  await page.bar({ live: "off", mic: "", key: "" }); check("not live: no time, no viewers; F8 is one of her own keys: not promised here", alike(page.strip(), ["Not live", "42,310"]) && $("#strip").classList.contains("open"), page.strip());
  await page.bar({ live: "on", key: "F8" }); page.news("stats", { began: START - 65, viewers: 1204, diamonds: 999999 }); await page.pass(1100);
  check("news of the numbers", $("#live-time").textContent.startsWith("1:0") && $("#viewers").textContent.trim() === "1,204" && $("#coins").textContent.trim() === "999,999", page.strip());
  page.news("stats", { began: START - 65, viewers: 1204, diamonds: 1234567 }); await page.pass(1100); check("from a million on they are said shorter", $("#coins").textContent.trim() === "1.2M", $("#coins").textContent);
  check("each part has a name for people who hear it", ["#live", "#viewers", "#coins", "#mic"].every((id) => $(id).getAttribute("aria-label")) && page.document.querySelectorAll("[title]").length === 0);
  check("no plate without a reason", ["#match", "#gift", "#note", "#chat"].every((id) => !page.is(id)));
  check("nothing went wrong in the script", page.errors.length === 0, page.errors);
});

// ── One line in every language ──
await part(async () => {
  const codes = fs.readdirSync(WORDS).filter((name) => /^[a-z]{2}(-[A-Z]{2})?\.json$/.test(name)), over = [], cut = [];
  for (const file of codes) for (const live of ["on", "paused"]) {
    const page = await start("top", { bar: { live, mic: "off" }, stats: { began: START - 45048, viewers: 128000, diamonds: 999999 }, words: JSON.parse(fs.readFileSync(path.join(WORDS, file), "utf8")), language: file.slice(0, -5) });
    const strip = page.$("#strip"); if (strip.offsetWidth > 600) over.push([file, live, strip.offsetWidth]);
    if (live === "paused" && !page.$("#live-word").textContent) cut.push(file);
  }
  check(`the longest numbers in all ${codes.length} languages: never wider than the window`, codes.length >= 25 && over.length === 0 && cut.length === 0, [over, cut]);
  const words = { "Control panel": "Bedienungsoberfläche", "Panel": "Bedienung", "Live": "Live", "off": "ausgeschaltet" }, page = await start("top", { words, language: "de" }), { $ } = page, strip = $("#strip");
  check("a long word has its room as long as it fits", !strip.classList.contains("close") && !strip.classList.contains("brief") && !strip.style.fontSize, strip.offsetWidth);
  await page.bar({ mic: "off" }); check("then the word “Live” goes first", strip.classList.contains("close") && strip.offsetWidth <= 600, [strip.className, strip.offsetWidth]);
  page.news("stats", { began: START - 45048, viewers: 128000, diamonds: 999999 }); await page.pass(1100);
  check("then the name of the panel gets shorter, and the letters only after that", strip.classList.contains("brief") && strip.offsetWidth <= 600, [strip.className, strip.offsetWidth, strip.style.fontSize]);
  await page.bar({ mic: "" }); page.news("stats", { began: START - 65, viewers: 8, diamonds: 10 }); await page.pass(1100); check("and all of it comes back", !strip.classList.contains("close") && !strip.classList.contains("brief") && !strip.style.fontSize, strip.className);
});

// ── The match ──
await part(async () => {
  const page = await start("top"), { $ } = page, clock = () => $("#match-clock").children.map((node) => node.textContent), sides = () => page.document.querySelectorAll(".versus bdi").map((node) => node.textContent), points = () => page.document.querySelectorAll(".versus b").map((node) => node.textContent);
  await page.bar({ match: MATCH });
  check("a match: names, points, the time, and when the points count double", page.is("#match") && alike(sides(), ["Melis", "Mia"]) && alike(points(), ["4,820", "3,950"]) && alike(clock(), ["2:41", "x2 in 0:20"]), [sides(), points(), clock()]);
  await page.pass(5300); check("it counts by itself", alike(clock(), ["2:36", "x2 in 0:15"]), clock());
  await page.bar({ mic: "on" }); check("other news of the bar does not set the clock back", alike(clock(), ["2:36", "x2 in 0:15"]), clock());
  await page.bar({ match: { ...MATCH, left: 140, bonus: { times: 3, for: 12 }, sides: [side(5000, "Melis"), side(10000, "Mia")] } });
  check("news of the match: from now on that counts", alike(clock(), ["2:20", "x3 for 0:12"]) && $("#match-bar").children.map((node) => node.style.flexGrow).join() === "5000,10000", clock());
  await page.bar({ match: { ...MATCH, left: null, bonus: null, sides: [side(null, "Melis"), side(null, "")] } }); check("before anybody knows more: no made-up numbers, and a name for the other one", alike(points(), ["–", "–"]) && alike(sides(), ["Melis", "Opponent"]) && alike(clock(), ["Match", ""]) && $("#match-bar").children.every((node) => node.style.flexGrow === 1), [points(), sides(), clock()]);
  await page.bar({ match: { ...MATCH, left: 0, bonus: null, over: true, result: "won" } }); check("over: who won", alike(clock(), ["You won", "The match is over"]), clock());
  await page.bar({ match: { ...MATCH, over: true, bonus: null, result: "" } }); check("over, and nobody knows how", alike(clock(), ["The match is over", ""]), clock());
  await page.bar({ match: { ...MATCH, sides: [side(1, "Melis", "Eva"), side(2, "Mia"), side(3, "Zoe"), side(4, "Ada")] } });
  check("with more than two sides: the first two, how many more, and all of them in the line", alike(sides(), ["Melis & Eva", "Mia"]) && $(".versus em").textContent === "+2" && $("#match-bar").children.length === 4, [sides(), $(".versus em").textContent]);
  await page.bar({ match: null }); check("the match goes: so does its plate", !page.is("#match")); await page.pass(400); check("… and is gone after a moment", !$("#match").classList.contains("gone"));
  check("nothing went wrong in the script", page.errors.length === 0, page.errors);
});

// ── Large gifts and notes ──
await part(async () => {
  const page = await start("top"), { $ } = page, shown = () => page.is("#gift") ? $("#gift bdi").textContent : "", words = () => $("#gift small").textContent;
  page.news("live_event", gift("Ben", 999)); page.news("live_event", { type: "like", count: 5000, nickname: "Lea", username: "lea" }); await page.settle(); check("a small gift is none for the plate, and a like is no gift", shown() === "");
  page.news("live_event", gift("Mia", 30000, { to_guest: "tina" })); await page.settle(); check("neither is one for a guest", shown() === "");
  page.news("live_event", gift("Tom", 1000)); await page.settle(); check("one of a thousand coins is", shown() === "Tom" && words() === "Galaxy · 1,000 coins" && $("#gift img").src === "/user/gifts/galaxy.png", [shown(), $("#gift").textContent]);
  check("its name is a piece of its own, which gets shorter alone: what it is worth is never cut off, and an Arabic name turns nothing round", $("#gift small").children.map((node) => node.tagName + ":" + node.textContent).join("|") === "BDI:Galaxy|SPAN: · |SPAN:1,000|SPAN: coins", $("#gift small").children.map((node) => node.tagName + ":" + node.textContent));
  page.news("live_event", gift("Kai", 6000, { count: 6 })); await page.pass(3000); check("the next one waits", shown() === "Tom");
  await page.pass(3500); check("and comes after six seconds, with its number", shown() === "Kai" && words() === "6× Galaxy · 6,000 coins", $("#gift").textContent);
  await page.pass(6500); check("then the plate goes", shown() === "");
  [1000, 5000, 1000, 2000, 9000, 3000, 7000, 1000].forEach((coins, n) => page.news("live_event", gift("P" + n + "-" + coins, coins)));
  const seen = []; for (let n = 0; n < 9; n++) { await page.settle(); if (shown()) seen.push(shown()); await page.pass(6300); }
  check("in a flood the largest stay, in their order, and at most five wait", alike(seen, ["P0-1000", "P1-5000", "P3-2000", "P4-9000", "P5-3000", "P6-7000"]), seen);
  page.news("live_event", gift("Tom", 29999)); await page.pass(1000); await page.bar({ note: "LIVE Studio is not running." });
  check("what she has to know takes the place of a gift", page.is("#note") && $("#note").textContent === "LIVE Studio is not running." && shown() === "", shown());
  page.news("live_event", gift("Kai", 5000)); await page.pass(3000); check("and nothing comes over it", shown() === "");
  await page.bar({ note: "" }); await page.pass(400); check("then the gift comes back", !page.is("#note") && shown() === "Tom", shown());
  await page.pass(6500); check("and the others after it", shown() === "Kai", shown()); await page.pass(6500);
  await page.bar({ gift_from: 1 }); page.news("live_event", gift("Lea", 1, { gift: "<img src=x onerror=alert(1)>", nickname: "<b>Lea</b>" })); await page.settle();
  check("from one coin on, if she wants that; and a name is text, whatever stands in it", shown() === "<b>Lea</b>" && words().startsWith("<img src=x") && $("#gift").querySelectorAll("img").length === 1 && $("#gift").querySelectorAll("b").length === 0, $("#gift").textContent);
  await page.pass(6500); page.news("live_event", gift("Zoe", 5, { gift: "", gift_image: "" })); await page.settle(); check("a gift nobody knows the name of", shown() === "Zoe" && words() === "a gift · 5 coins" && $("#gift img"), words());
  check("nothing went wrong in the script", page.errors.length === 0, page.errors);
});

// ── The chat ──
await part(async () => {
  const page = await start("chat", { chat: [line(3, "Max", "Grüße aus Wien"), line(2, "Carlos", "hola", { translated: "hello", language: "es" }), line(1, "Tom", "hi")] }), { $ } = page;
  check("the last lines are there, the newest at the bottom", page.is("#chat") && alike(page.rows(), ["Tom hi", "Carlos eshello", "Max Grüße aus Wien"]), page.rows());
  check("a translation is marked, and stands for what was written", $("#chat .told").textContent === "hello" && $("#chat em").textContent === "es");
  await page.pass(600);
  for (let n = 4; n < 24; n++) page.news("chat_message", line(n, "N" + n, "line " + n)); await page.pass(10);
  check("a flood: only the newest are put in", alike(page.rows(), [19, 20, 21, 22, 23].map((n) => `N${n} line ${n}`)), page.rows());
  page.news("chat_message", line(24, "N24", "line 24")); await page.pass(300); const soon = page.rows().at(-1); await page.pass(300); check("and the next ones wait half a second", soon === "N23 line 23" && page.rows().at(-1) === "N24 line 24", [soon, page.rows()]);
  let drawings = 0; const one = page.document.createElement; page.document.createElement = (tag) => { if (tag === "p") drawings++; return one(tag); };
  for (let n = 0; n < 100; n++) { page.news("chat_message", line(100 + n, "F" + n, "x")); await page.pass(20); }
  check("a hundred lines in two seconds are at most five pictures of five lines", drawings <= 25 && page.rows().at(-1).startsWith("F"), drawings); page.document.createElement = one; await page.pass(600);
  page.news("chat_removed", { ids: [198] }); await page.settle(); check("a line that was removed goes at once", !page.rows().includes("F98 x") && page.rows().length === 4, page.rows());
  page.news("chat_message", line(300, "Bad", "bad")); page.news("chat_message", line(301, "Bad", "worse")); page.news("chat_message", line(302, "Good", "good")); page.news("chat_removed", { usernames: ["bad"] }); await page.pass(700);
  check("also one that was still waiting: it never comes", !page.rows().some((row) => row.startsWith("Bad")) && page.rows().includes("Good good"), page.rows());
  page.news("chat_translated", { id: 302, translated: "gut", language: "en" }); await page.settle(); check("a translation that comes later takes its line", page.rows().includes("Good engut"), page.rows());
  page.news("chat_removed", { all: true }); await page.settle(); check("all of them: no plate", page.rows().length === 0 && !page.is("#chat"));
  await page.pass(600); page.news("chat_message", line(400, "<img src=x onerror=alert(1)>", "<script>alert(1)</script>")); await page.pass(10);
  check("a name and a line are text, whatever stands in them", $("#chat").querySelectorAll("img").length === 0 && $("#chat").querySelectorAll("script").length === 0 && page.rows()[0] === "<img src=x onerror=alert(1)> <script>alert(1)</script>", page.rows());
  await page.pass(600); page.news("chat_message", line(401, "نور", "مرحبا بالجميع")); await page.pass(10); check("Arabic runs its own way, and the line around it does not", $("#chat").lastElementChild.querySelectorAll("span").find((node) => node.textContent === "مرحبا بالجميع").dir === "auto" && $("#chat").lastElementChild.querySelector("bdi").textContent === "نور");
  await page.pass(600); page.news("live_event", gift("Tom", 29999, { gift: "Lion" })); page.news("live_event", gift("Ben", 5)); page.news("live_event", gift("Mia", 5000, { to_guest: "x" })); await page.pass(600);
  check("a large gift for her gets a golden line", $("#chat .gold").textContent === "Tom sent Lion" && $("#chat").querySelectorAll(".gold").length === 1, page.rows());
  page.news("chatbot_message", { id: "bot-1", text: "Hello!" }); await page.pass(600); check("what the chatbot says is there, too", page.rows().at(-1) === "TikNova Hello!", page.rows());
  page.news("chat_message", line(402, "Ed", "badges", { badges: [{ kind: "level", level: 21 }] })); page.news("chat_message", line(402, "Ed", "badges")); await page.pass(600); check("a line that is said twice is there once", page.rows().filter((row) => row.includes("badges")).length === 1, page.rows());
  for (let n = 0; n < 5; n++) page.news("chat_message", line(500 + n, "Long" + n, "word ".repeat(30))); await page.pass(600); check("long lines take the room of two, and the oldest make room for them", $("#chat").offsetHeight <= 200 && page.rows().length < 5 && page.rows().at(-1).startsWith("Long4"), [page.rows().length, $("#chat").offsetHeight]);
  await page.bar({ chat: false }); check("the chat is switched off: no plate", !page.is("#chat")); await page.bar({ chat: true }); check("and on again", page.is("#chat"));
  page.news("connect"); await page.pass(600); check("after TikNova was away the lines are asked for anew, and none is there twice", page.rows().length === 3 && page.rows()[0] === "Tom hi", page.rows());
  check("nothing went wrong in the script", page.errors.length === 0, page.errors);
});

console.log(failed ? `${failed} failed` : "all fine");
process.exit(failed ? 1 : 0);
