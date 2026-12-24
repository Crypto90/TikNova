/* Runs the scripts of a few pages against a made-up page and a clock that only moves when a check moves it.
   Started by tests/test_round2_giveaway.py; prints "ok" and ends with 0 if everything holds. */
"use strict";
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.dirname(__dirname);

// ── A page that is just enough for these scripts ─────────────────────────────
let clock = 0, waiting = [], number = 0;
const later = function (fn, ms, again) { waiting.push({ id: ++number, at: clock + (ms || 0), fn: fn, again: again }); return number; };
const forget = function (id) { waiting = waiting.filter(function (entry) { return entry.id !== id; }); };
function advance(ms) {                                              // time passes, and whatever is due happens in its order
  const until = clock + ms;
  for (;;) {
    const due = waiting.filter(function (entry) { return entry.at <= until; }).sort(function (a, b) { return a.at - b.at || a.id - b.id; })[0];
    if (!due) break;
    clock = Math.max(clock, due.at);
    if (due.again) due.at += due.again; else forget(due.id);
    due.fn();
  }
  clock = until;
}
class Node {
  constructor(text) {
    this.names = new Set(); this.children = []; this.dataset = {}; this.style = { setProperty() {} }; this.own = text || "";
    const names = this.names;
    this.classList = { add: function () { [].forEach.call(arguments, function (name) { names.add(name); }); }, remove: function () { [].forEach.call(arguments, function (name) { names.delete(name); }); },
      toggle: function (name, on) { if (on === undefined ? !names.has(name) : on) names.add(name); else names.delete(name); }, contains: function (name) { return names.has(name); } };
    this.clientWidth = 800; this.clientHeight = 350; this.width = 1200;
  }
  get className() { return Array.from(this.names).join(" "); }
  set className(text) { this.names.clear(); text.split(" ").filter(Boolean).forEach(function (name) { this.names.add(name); }, this); }
  get textContent() { return this.own + this.children.map(function (child) { return child.textContent === undefined ? child : child.textContent; }).join(""); }
  set textContent(text) { this.own = String(text); this.children = []; }
  append() { this.children.push.apply(this.children, arguments); }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren() { this.own = ""; this.children = Array.from(arguments); }
  querySelector(name) { this.parts = this.parts || {}; return this.parts[name] = this.parts[name] || new Node(); }
  getAnimations() { return []; }
  animate() { return {}; }
  remove() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
  getContext() { return this.pen = this.pen || pen(); }
}
function pen() {                                                    // a canvas that only remembers what was written on it
  const words = [];
  return new Proxy({ words: words }, { get: function (own, name) {
    if (name in own) return own[name];
    if (name === "fillText") return function (text) { words.push(text); };
    if (name === "measureText") return function () { return { width: 10 }; };
    return function () { return { addColorStop() {} }; };
  }, set: function (own, name, value) { own[name] = value; return true; } });
}
function overlay(name, answers, flags) {
  clock = 0; waiting = [];
  const nodes = {}, heard = {}, nothing = new Proxy({}, { get: function (_own, key) { return key === "centre" ? function () { return { x: 0, y: 0 }; } : function () {}; } });
  const page = { nodes: nodes, get: function (id) { return nodes[id] = nodes[id] || new Node(); }, send: function (event, data) { heard[event](data); } };
  const document = { getElementById: page.get, querySelector: function () { return new Node(); }, createElement: function () { return new Node(); }, createTextNode: function (text) { return new Node(text); }, documentElement: new Node() };
  const say = function (text, values) { return text.replace(/\{(\d+)\}/g, function (all, index) { return values && values[index] !== undefined ? values[index] : all; }); };
  const TN = { say: say, plural: function (count, one, many) { return count === 1 ? one : many; }, preview: false, param: function () { return ""; },
    sayWith: function (text, nodes) { return text.split(/(\{\d+\})/).filter(Boolean).map(function (part) { const gap = /^\{(\d+)\}$/.exec(part); return gap ? nodes[Number(gap[1])] : part; }); }, flag: function (_key, usual) { return usual; }, on: function (event, fn) { heard[event] = fn; }, sync: function (fn) { page.ready = fn(); }, onReturn() {}, onSight() {}, hidden: function () { return false; },
    get: async function (url) { return answers[url.replace("/api/", "")]; }, art: function () { return new Node(); }, avatar: function () { return new Node(); }, format: String, short: String,
    el: function (_tag, names, text) { const node = new Node(text); node.className = names || ""; return node; } };
  const source = fs.readFileSync(path.join(ROOT, "templates", "overlays", name + ".html"), "utf8").match(/\{% block script %\}([\s\S]*?)\{% endblock %\}/)[1];
  vm.runInNewContext(source, { document: document, TN: Object.assign(TN, flags), FX: nothing, SFX: nothing, ART: { medal: function () { return ""; } }, window: { addEventListener() {} }, console: console,
    performance: { now: function () { return clock; } }, getComputedStyle: function () { return { fontSize: "16px" }; }, requestAnimationFrame: function () {},
    setTimeout: later, setInterval: function (fn, ms) { return later(fn, ms, ms); }, clearTimeout: forget, clearInterval: forget, Date: { now: function () { return clock; } } });
  return page;
}

// ── The checks ───────────────────────────────────────────────────────────────
async function wheel() {
  const segments = [{ label: "Common", color: "#112233", weight: 999 }, { label: "Never", color: "#112233", weight: 0 }, { label: "Rare", color: "#112233", weight: 1 }];
  const page = overlay("wheel", { wheel: { wheel: { segments: segments, look: "gold", auto_hide: true } } });
  await page.ready;
  assert.ok(page.get("stage").classList.contains("away"), "a wheel that hides itself is hidden while nothing spins");
  const written = page.get("wheel").getContext().words;
  assert.ok(written.includes("Rare") && !written.includes("Never"), "a segment without a chance is not on the wheel");
  const spin = { segments: segments, index: 2, label: "Rare", target_angle: 10, turns: 5, duration_ms: 6000, hold_ms: 4000, triggered_by: "Anna", auto_hide: true, look: "gold" };
  page.send("wheel_spin", spin);
  advance(6150);
  assert.ok(page.get("result").classList.contains("show"));
  advance(3900);                                                    // a slow computer: the next spin comes before the last card was put away
  page.send("wheel_spin", Object.assign({}, spin, { triggered_by: "Bob" }));
  advance(3000);
  assert.ok(!page.get("stage").classList.contains("away"), "the wheel vanished during the next spin");
  assert.ok(page.get("stage").classList.contains("spinning"));
  advance(3150);
  assert.ok(page.get("result").classList.contains("show") && page.get("result-who").textContent === "Bob won", "the second result was not shown");
  advance(4000);
  assert.ok(page.get("stage").classList.contains("away") && !page.get("result").classList.contains("show"));
}
async function penalty() {
  const state = function (goals, extra) { return Object.assign({ title: "Penalty Battle", running: true, goals: goals, saves: 0, keeper: null, ranking: [{ nickname: "Mia", goals: goals, shots: goals }] }, extra); };
  const shot = { nickname: "Mia", corner: "left", dive: "right", goal: true };
  const page = overlay("penalty", { "games/penalty": { state: state(0) } });
  await page.ready;
  for (let goals = 1; goals <= 3; goals++) page.send("game_updated", { game: "penalty", event: "shot", state: state(goals), shot: shot });
  advance(900);
  assert.strictEqual(page.get("goals").textContent, "1");
  page.send("game_updated", { game: "penalty", event: "keeper", state: state(3, { keeper: { nickname: "Kim", saves: 0 } }) });
  assert.ok(page.get("tag").textContent.includes("Kim"), "the new keeper is shown at once");
  assert.strictEqual(page.get("goals").textContent, "1", "the score does not run ahead of the kicks");
  advance(2300);
  assert.ok(page.get("tag").textContent.includes("Kim"), "a kick that waited took the keeper out of the picture again");
  assert.strictEqual(page.get("goals").textContent, "2");
  page.send("game_updated", { game: "penalty", event: "stop", state: state(3, { running: false, keeper: { nickname: "Kim", saves: 0 } }) });
  advance(6000);
  assert.strictEqual(page.get("goals").textContent, "3");
  assert.strictEqual(page.get("hint").textContent, "The battle has not started yet");
  page.send("game_updated", { game: "penalty", event: "shot", state: state(4), shot: shot });
  advance(200);
  page.send("game_updated", { game: "penalty", event: "reset", state: state(0, { running: false, ranking: [] }) });
  advance(3000);
  assert.strictEqual(page.get("goals").textContent, "0", "a kick in the air brought the old score back after a reset");
}
async function clocks() {
  const poll = { question: "What next?", options: ["A", "B"], counts: [1, 0], total: 1, running: true, winner: null, remaining: 40, server_time: 0, held: false };
  let page = overlay("poll", { "games/poll": { state: poll } });
  await page.ready;
  advance(5000);
  assert.strictEqual(page.get("clock").textContent, "0:35");
  page.send("game_updated", { game: "poll", event: "clock", state: Object.assign({}, poll, { remaining: 35, server_time: 5, held: true }) });
  advance(20000);
  assert.strictEqual(page.get("clock").textContent, "0:35", "the clock of the poll waits while nobody can vote");
  page.send("game_updated", { game: "poll", event: "vote", choices: [0, 1], state: Object.assign({}, poll, { remaining: 35, server_time: 25 }) });

  const giveaway = { phase: "open", prize: "A headset", word: "!win", count: 3, latest: [], left: 90, span: 300, paused: false, held: false, claim_seconds: 30, refused: {}, winners: [], sound: { on: false, volume: 0 },
    terms: { price: 30, currency: "Coins", who: "followers", level: 3, minutes: 0 } };
  page = overlay("giveaway", { giveaway: { state: giveaway, config: {} }, "giveaway/pool": { stars: [], all: 0 } });
  await page.ready;
  assert.strictEqual(page.get("terms").textContent, "Entering costs 30 Coins · Followers only · Level 3 needed");
  advance(10000);
  assert.strictEqual(page.get("time").textContent, "1:20");
  page.send("giveaway_updated", { event: "clock", state: Object.assign({}, giveaway, { left: 80, held: true }) });
  advance(30000);
  assert.strictEqual(page.get("time").textContent, "1:20", "the countdown waits while the chat is not connected");
  assert.ok(page.get("terms").textContent.includes("not connected"));
  page.send("giveaway_updated", { event: "winners", state: Object.assign({}, giveaway, { phase: "claim", held: true, winners: [{ username: "mia", nickname: "Mia", status: "waiting", left: 25, shows_in: 0 }] }) });
  advance(60000);
  const card = page.get("winners").children[0];
  assert.strictEqual(card.querySelector(".left").textContent, "25", "and so does a winner's time to answer");
}
async function late() {                                             // a winner is there after all while somebody else is being drawn for them
  const base = { phase: "claim", prize: "A headset", word: "!win", count: 4, latest: [], left: null, span: 0, paused: false, held: false, claim_seconds: 30, refused: {}, terms: null, sound: { on: false, volume: 0 } };
  const mia = { username: "mia", nickname: "Mia", status: "missed", left: 0, shows_in: 0 }, max = { username: "max", nickname: "Max", status: "drawn", left: 0, shows_in: 6 };
  const other = { username: "ada", nickname: "Ada", status: "waiting", left: 200, shows_in: 0 };
  const show = async function (turnsUp) {
    const page = overlay("giveaway", { giveaway: { state: Object.assign({}, base, { winners: [mia, other] }), config: {} }, "giveaway/pool": { stars: [], all: 0 } });
    await page.ready;
    page.send("giveaway_updated", { event: "redraw", reel: [{ nickname: "Kim" }], state: Object.assign({}, base, { phase: "draw", winners: [mia, other, max] }) });
    advance(2000);
    if (turnsUp) page.send("giveaway_updated", { event: "confirmed", state: Object.assign({}, base, { winners: [Object.assign({}, mia, { status: "confirmed" }), other] }) });
    advance(3800);
    return page.get("tag");
  };
  assert.strictEqual((await show(false)).textContent, "Max");
  const tag = await show(true);
  assert.ok(tag.textContent !== "Max" && !tag.classList.contains("won") && !tag.classList.contains("on"), "the one who stepped back is still announced as the winner");
}
async function chances() {                                          // the Wheel tab: a chance beyond the limits, and prizes that pay nothing
  const handlers = {}, nodes = {}, page = { activeElement: null };
  let tab = null, segments = null, saves = null, markup = "";
  const row = function (label, more) {
    const parts = { '[name="label"]': new Node(), '[name="weight"]': new Node(), "[data-share]": new Node() };
    parts['[name="label"]'].value = label; parts['[name="weight"]'].value = "1";
    return { parts: parts, read: Object.assign({ label: label, color: "#112233", rule_id: "", coins: 0 }, more) };
  };
  const rows = [row("Jackpot"), row("50 Stars")];
  const $ = function (name, inside) { return inside ? inside.parts[name] : nodes[name] = nodes[name] || new Node(); };
  const TN = { $: $, $$: function () { return rows; }, html: String.raw, raw: String, setHTML: function (_name, text) { markup = text; }, overlayUrl: String, linkUrl: String, t: function (text, values) { return text.replace("{0}", values && values[0]); },
    count: String, toast() {}, confirm() {}, mark() {}, typing() {}, refuse: function (why) { return new Error(why); }, debounce: function (fn) { saves = fn; return function () {}; }, socket: { on() {} }, tab: function (_name, own) { tab = own; }, on: function (name, fn) { handlers[name] = fn; },
    api: async function (url) { return url === "/api/wheel" ? { wheel: { segments: [{ label: "Jackpot", color: "#112233", weight: 1 }] }, waiting: { count: 0, left_over: 0, names: [] }, currency: "Stars" } : { rules: [] }; },
    post: async function (_url, data) { segments = data.segments; return { wheel: { segments: data.segments.map(function (s) { return Object.assign({}, s, { weight: Math.min(100000, s.weight) }); }) } }; },
    form: { fill() {}, read: function (from) { return from.read ? Object.assign({}, from.read, { weight: Number(from.parts['[name="weight"]'].value) }) : {}; } } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "static", "js", "dashboard", "wheel.js"), "utf8"), { TN: TN, document: page, console: console });
  await tab.show();
  assert.ok(/name="weight"[^>]*data-change="wheel\.changed"/.test(markup), "leaving the field has to save again, or it goes on showing what was typed");
  assert.ok($("#wheel-empty").textContent.includes("50 Stars"), "a prize in the streamer's own currency that pays nothing");
  rows[1].read.rule_id = "7";
  const field = rows[0].parts['[name="weight"]'];
  field.value = "300000";
  page.activeElement = field;
  handlers["wheel.changed"](field);
  assert.strictEqual($("#wheel-empty").textContent, "", "a rule may pay the coins");
  assert.strictEqual(rows[0].parts["[data-share]"].textContent, "> 99.9 %");
  saves(); await new Promise(setImmediate);
  assert.strictEqual(segments[0].weight, 300000);
  assert.strictEqual(field.value, "300000", "nobody's field changes while they type in it");
  page.activeElement = null;
  await handlers["wheel.save"]();
  assert.ok(segments[0].weight === 300000 && field.value === 100000, "the field shows what counts");
}
async function missed() {                                           // the Timer tab: what is said about an end nobody saw
  const nodes = {}, $ = function (name) { return nodes[name] = nodes[name] || new Node(); }, heard = {};
  let tab = null, timer = { running: false, remaining: 0, server_time: 0, ends_at: 0, on_end_rule: 0, missed_end: 0, gift_times: [], default_seconds: 60, max_seconds: 0 };
  const TN = { $: $, $$: function () { return []; }, html: String.raw, setHTML() {}, overlayUrl: String, linkUrl: String, t: function (text, values) { return text.replace("{0}", values && values[0]); }, form: { fill() {}, read() { return {}; } }, toast() {},
    api: async function (url) { return url === "/api/timer" ? { timer: timer } : { rules: [] }; }, socket: { on: function (name, fn) { heard[name] = fn; } }, tab: function (_name, own) { tab = own; }, on() {}, debounce: function (fn) { return fn; }, fillRules: async function () {}, gifts: { check() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "static", "js", "dashboard", "timer.js"), "utf8"), { TN: TN, setInterval() {}, clearInterval() {}, Date: { now: function () { return 0; } }, console: console });
  tab.init();
  await tab.show();
  assert.strictEqual($("#timer-missed").textContent, "The timer ran out while TikNova was not running.");
  heard.timer_updated(Object.assign({}, timer, { on_end_rule: 3, missed_end: 540 }));
  assert.strictEqual($("#timer-missed").textContent, "The timer ran out while TikNova was not running. The rule for its end was not run. When TikNova last ran, 00:09:00 were left.");
  heard.timer_updated(Object.assign({}, timer, { missed_end: null }));
  assert.strictEqual($("#timer-missed").textContent, "");
}
async function fields() {                                           // the Games tab: a field shows what was stored
  const handlers = {}, posted = [], toasts = [];
  let tab = null, answer = null;
  const nodes = {}, $ = function (name) { return nodes[name] = nodes[name] || new Node(); }, state = { running: false, winners: [], command: "!get", left: 0 };
  const TN = { $: $, $$: function (name) { return name === '[data-do="start"]' ? [$("start")] : []; }, html: String.raw, setHTML() {}, fmt: { num: String }, avatar() {}, t: String, toast: function (text) { toasts.push(text); },
    api: async function () { return { games: { pointsdrop: state } }; }, post: async function (_url, data) { posted.push(data); if (!answer) throw new Error("refused"); return { state: answer }; },
    form: { fill() {}, read() { return {}; } }, socket: { on() {} }, tab: function (_name, own) { tab = own; }, on: function (name, fn) { handlers[name] = fn; } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "static", "js", "dashboard", "games.js"), "utf8"), { TN: TN, setInterval() {}, clearInterval() {}, console: console });
  await tab.show();
  const input = { type: "text", name: "command", value: "drop", dataset: { game: "pointsdrop" } };
  answer = Object.assign({}, state, { command: "!drop" });
  await handlers["games.config"](input);
  assert.strictEqual(input.value, "!drop", "the field goes on showing a command nobody can use");
  answer = null; input.value = "other";
  await assert.rejects(handlers["games.config"](input));
  assert.strictEqual(input.value, "other", "what was typed is marked by the page, not lost (tests/round2_rules_check.js)");
  answer = Object.assign({}, state, { command: "!drop", running: true });
  await handlers["games.do"]({ dataset: { game: "pointsdrop", do: "start" } });
  assert.strictEqual($("start").disabled, true, "Start stays active while a round runs");
  assert.ok($("#games-held").classList.contains("hidden"));
  answer = Object.assign({}, state, { running: true, held: true });
  await handlers["games.config"](input);
  assert.ok($("#pointsdrop-state").textContent === "paused" && !$("#games-held").classList.contains("hidden"), "the tab says why a clock stands still");
}

const checks = { wheel: wheel, penalty: penalty, clocks: clocks, late: late, chances: chances, missed: missed, fields: fields };
checks[process.argv[2]]().then(function () { console.log("ok"); }).catch(function (error) { console.error(error.stack || error); process.exit(1); });
